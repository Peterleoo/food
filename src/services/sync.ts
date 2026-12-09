import { db, type CustomRecipe, type MealHistory, type Preference } from '../db';
import { NAV_ORDER_CHANGE_EVENT, NAV_ORDER_STORAGE_KEY } from '../navigation';
import { USER_PROFILE_CHANGE_EVENT, USER_PROFILE_STORAGE_KEY } from '../profile';
import { TASTE_PREFERENCES_STORAGE_KEY } from '../tastePreferences';

export const CLOUD_SYNC_CHANGE_EVENT = 'cloud-sync-change';
export const CLOUD_SYNC_DATA_RESTORED_EVENT = 'cloud-sync-data-restored';

const SYNC_ID_KEY = 'meal_cloud_sync_id';
const SYNC_ENABLED_KEY = 'meal_cloud_sync_enabled';
const LAST_SYNCED_AT_KEY = 'meal_cloud_last_synced_at';
const DEFAULT_SYNC_API_BASE = 'https://daily-meals-sync.peterleo00001.workers.dev';
const API_BASE = ((import.meta as any).env?.VITE_SYNC_API_BASE || DEFAULT_SYNC_API_BASE).replace(/\/$/, '');
const VISIBILITY_PULL_THROTTLE_MS = 60 * 1000;

const SYNCABLE_SETTINGS_KEYS = [
  USER_PROFILE_STORAGE_KEY,
  TASTE_PREFERENCES_STORAGE_KEY,
  NAV_ORDER_STORAGE_KEY,
  'app_language'
] as const;

type CloudSyncStatus = 'idle' | 'syncing' | 'success' | 'error';

type BackupPayload = {
  app: '今日餐食';
  version: number;
  updatedAt: string;
  tables: {
    customRecipes: CustomRecipe[];
    mealHistory: MealHistory[];
    preferences?: Preference[];
  };
  settings?: Record<string, string>;
};

let syncStatus: CloudSyncStatus = 'idle';
let syncError = '';
let syncTimer: number | null = null;
let lastVisibilityCheckAt = 0;

function emitChange() {
  window.dispatchEvent(new Event(CLOUD_SYNC_CHANGE_EVENT));
}

function emitRestored() {
  window.dispatchEvent(new Event(USER_PROFILE_CHANGE_EVENT));
  window.dispatchEvent(new Event(NAV_ORDER_CHANGE_EVENT));
  window.dispatchEvent(new Event(CLOUD_SYNC_DATA_RESTORED_EVENT));
}

function setStatus(status: CloudSyncStatus, error = '') {
  syncStatus = status;
  syncError = error;
  emitChange();
}

function createSyncId() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, byte => byte.toString(36).padStart(2, '0')).join('').slice(0, 24).toUpperCase();
  return `MEAL-${token.slice(0, 4)}-${token.slice(4, 8)}-${token.slice(8, 12)}-${token.slice(12, 16)}-${token.slice(16, 24)}`;
}

function getSyncId() {
  return localStorage.getItem(SYNC_ID_KEY) || '';
}

function ensureSyncId() {
  const existing = getSyncId();
  if (existing) return existing;
  const next = createSyncId();
  localStorage.setItem(SYNC_ID_KEY, next);
  return next;
}

function isEnabled() {
  return localStorage.getItem(SYNC_ENABLED_KEY) === 'true';
}

function getLastSyncedAt() {
  return localStorage.getItem(LAST_SYNCED_AT_KEY) || '';
}

function setLastSyncedAt(value: string) {
  localStorage.setItem(LAST_SYNCED_AT_KEY, value);
}

function collectSyncSettings(): Record<string, string> {
  const settings: Record<string, string> = {};
  SYNCABLE_SETTINGS_KEYS.forEach(key => {
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  });
  return settings;
}

async function collectBackupData(): Promise<BackupPayload> {
  return {
    app: '今日餐食',
    version: 2,
    updatedAt: new Date().toISOString(),
    tables: {
      customRecipes: await db.customRecipes.toArray(),
      mealHistory: await db.mealHistory.toArray(),
      preferences: await db.preferences.toArray()
    },
    settings: collectSyncSettings()
  };
}

async function requestCloud<T>(path: string, options?: RequestInit): Promise<T> {
  if (!API_BASE) throw new Error('Cloud sync API is not configured');
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {})
    }
  });
  if (!response.ok) {
    let detail = '';
    try {
      const data = await response.json() as { error?: string };
      if (data?.error) detail = `: ${data.error}`;
    } catch {}
    throw new Error(`Cloud sync request failed (${response.status})${detail}`);
  }
  return response.json();
}

async function replaceLocalBackup(payload: BackupPayload) {
  const tables: Partial<BackupPayload['tables']> = payload.tables || {};
  const hasPreferences = Array.isArray(tables.preferences);

  await db.transaction('rw', db.customRecipes, db.mealHistory, db.preferences, async () => {
    await db.customRecipes.clear();
    await db.mealHistory.clear();
    if (hasPreferences) {
      await db.preferences.clear();
    }
    if (Array.isArray(tables.customRecipes) && tables.customRecipes.length) {
      await db.customRecipes.bulkPut(tables.customRecipes);
    }
    if (Array.isArray(tables.mealHistory) && tables.mealHistory.length) {
      await db.mealHistory.bulkPut(tables.mealHistory);
    }
    if (hasPreferences && tables.preferences!.length) {
      await db.preferences.bulkPut(tables.preferences!);
    }
  });

  if (payload.settings && typeof payload.settings === 'object') {
    SYNCABLE_SETTINGS_KEYS.forEach(key => {
      const val = payload.settings?.[key];
      if (typeof val === 'string') {
        localStorage.setItem(key, val);
      }
    });
  }
  emitRestored();
}

export function getCloudSyncState() {
  return {
    apiConfigured: Boolean(API_BASE),
    enabled: isEnabled(),
    lastError: syncError,
    lastSyncedAt: getLastSyncedAt(),
    restoreCode: getSyncId(),
    status: syncStatus
  };
}

export function enableCloudSync() {
  ensureSyncId();
  localStorage.setItem(SYNC_ENABLED_KEY, 'true');
  emitChange();
  scheduleCloudBackup();
}

export function disableCloudSync() {
  localStorage.setItem(SYNC_ENABLED_KEY, 'false');
  emitChange();
}

export async function backupNow() {
  if (!isEnabled()) return;
  const syncId = ensureSyncId();
  setStatus('syncing');
  try {
    const data = await collectBackupData();
    const result = await requestCloud<{ updatedAt: string }>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ syncId, data })
    });
    setLastSyncedAt(result.updatedAt || data.updatedAt);
    setStatus('success');
  } catch (error) {
    setStatus('error', error instanceof Error ? error.message : 'Cloud sync failed');
  }
}

export function scheduleCloudBackup() {
  if (!isEnabled()) return;
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void backupNow();
  }, 800);
}

export async function pullCloudBackup(force = false): Promise<'pulled' | 'upToDate' | 'empty' | 'error'> {
  const syncId = getSyncId();
  if (!isEnabled() || !syncId) return 'empty';
  setStatus('syncing');
  try {
    const result = await requestCloud<{ data?: BackupPayload; updatedAt?: string }>(`/api/sync/pull/${encodeURIComponent(syncId)}`);
    if (!result.data || !result.updatedAt) {
      await backupNow();
      return 'empty';
    }
    if (force || !getLastSyncedAt() || result.updatedAt > getLastSyncedAt()) {
      await replaceLocalBackup(result.data);
      setLastSyncedAt(result.updatedAt);
      setStatus('success');
      return 'pulled';
    }
    setStatus('success');
    return 'upToDate';
  } catch (error) {
    setStatus('error', error instanceof Error ? error.message : 'Cloud sync failed');
    return 'error';
  }
}

export async function restoreFromCloudCode(code: string) {
  const syncId = code.trim().toUpperCase();
  if (!syncId) throw new Error('Restore code is required');
  setStatus('syncing');
  try {
    const result = await requestCloud<{ data?: BackupPayload; updatedAt?: string }>(`/api/sync/pull/${encodeURIComponent(syncId)}`);
    if (!result.data || !result.updatedAt) throw new Error('No cloud backup found');
    await replaceLocalBackup(result.data);
    localStorage.setItem(SYNC_ID_KEY, syncId);
    localStorage.setItem(SYNC_ENABLED_KEY, 'true');
    setLastSyncedAt(result.updatedAt);
    setStatus('success');
  } catch (error) {
    setStatus('error', error instanceof Error ? error.message : 'Cloud sync failed');
    throw error;
  }
}

function handleVisibilityPull() {
  if (document.visibilityState !== 'visible' || !isEnabled()) return;
  const now = Date.now();
  if (now - lastVisibilityCheckAt < VISIBILITY_PULL_THROTTLE_MS) return;
  lastVisibilityCheckAt = now;
  void pullCloudBackup();
}

export function initializeCloudSync() {
  window.addEventListener('meal-data-changed', scheduleCloudBackup);
  document.addEventListener('visibilitychange', handleVisibilityPull);
  if (isEnabled()) {
    lastVisibilityCheckAt = Date.now();
    void pullCloudBackup();
  }
}

export function cleanupCloudSync() {
  window.removeEventListener('meal-data-changed', scheduleCloudBackup);
  document.removeEventListener('visibilitychange', handleVisibilityPull);
}

export function notifyMealDataChanged() {
  window.dispatchEvent(new Event('meal-data-changed'));
}
