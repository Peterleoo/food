import { useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLanguage } from '../contexts/LanguageContext';
import { db } from '../db';
import {
  User,
  Globe,
  Trash2,
  CheckCircle2,
  Sparkles,
  Heart,
  HeartOff,
  AlertTriangle,
  Plus,
  X,
  Menu,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  ChevronRight,
  Download,
  Upload,
  Cloud,
  Copy,
  RefreshCw,
  PlugZap
} from 'lucide-react';
import { clsx } from 'clsx';
import { DEFAULT_NAV_ORDER, NAV_ORDER_CHANGE_EVENT, NAV_ORDER_STORAGE_KEY, loadNavOrder, type NavItemKey } from '../navigation';
import {
  HEALTH_CONDITION_OPTIONS,
  USER_PROFILE_CHANGE_EVENT,
  USER_PROFILE_STORAGE_KEY,
  getHealthConditionLabels,
  normalizeUserProfile,
  type HealthConditionKey
} from '../profile';
import {
  CUISINE_PREFERENCE_OPTIONS,
  TASTE_PREFERENCES_STORAGE_KEY,
  getCuisinePreferenceLabels,
  normalizeTastePreferences,
  type CuisinePreferenceKey
} from '../tastePreferences';
import {
  CLOUD_SYNC_CHANGE_EVENT,
  CLOUD_SYNC_DATA_RESTORED_EVENT,
  backupNow,
  disableCloudSync,
  enableCloudSync,
  getCloudSyncState,
  notifyMealDataChanged,
  pullCloudBackup,
  restoreFromCloudCode
} from '../services/sync';
import { fetchAvailableModels, testAiConnection } from '../services/ai';
import {
  AI_MODELS_CHANGE_EVENT,
  getCachedAvailableModels,
  saveSelectedSharedModel
} from '../services/aiConfig';

const GOOGLE_MODEL_OPTIONS = [
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-pro'
];

const QWEN_MODEL_OPTIONS = [
  'deepseek-v4-flash',
  'qwen3.7-plus',
  'qwen3.6-flash-2026-04-16',
  'qwen3.6-35b-a3b',
  'qwen3.7-max-preview',
  'glm-5.1',
  'qwen-plus',
  'qwen-turbo'
];

const EXPORT_LOCAL_STORAGE_KEYS = [
  USER_PROFILE_STORAGE_KEY,
  'aiSettings',
  TASTE_PREFERENCES_STORAGE_KEY,
  NAV_ORDER_STORAGE_KEY,
  'app_language'
];

type SettingsModalKey = 'profile' | 'app' | 'ai' | 'preferences' | 'navigation' | 'cloud' | 'data';

export default function Settings() {
  const { language, setLanguage, t } = useLanguage();
  const preferences = useLiveQuery(() => db.preferences.toArray());
  const [age, setAge] = useState(24);
  const [gender, setGender] = useState<'boy' | 'girl'>('boy');
  const [targetGroup, setTargetGroup] = useState<'infant' | 'adult' | 'elderly'>('infant');
  const [peopleCount, setPeopleCount] = useState(1);
  const [healthConditions, setHealthConditions] = useState<HealthConditionKey[]>([]);
  const [healthConditionNote, setHealthConditionNote] = useState('');
  const [enableAiGeneration, setEnableAiGeneration] = useState(false);
  const [provider, setProvider] = useState<'google' | 'qwen' | 'shared'>('shared');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [availableModels, setAvailableModels] = useState<string[]>(() => getCachedAvailableModels());
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [navOrder, setNavOrder] = useState<NavItemKey[]>(() => loadNavOrder());
  const [activeModal, setActiveModal] = useState<SettingsModalKey | null>(null);
  const [newItem, setNewItem] = useState('');
  const [activePrefTab, setActivePrefTab] = useState<'like' | 'dislike' | 'allergy'>('like');
  const [cuisinePreferences, setCuisinePreferences] = useState<CuisinePreferenceKey[]>([]);
  const [tasteNote, setTasteNote] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [isCleared, setIsCleared] = useState(false);
  const [dataMessage, setDataMessage] = useState('');
  const [cloudState, setCloudState] = useState(() => getCloudSyncState());
  const [cloudMessage, setCloudMessage] = useState('');
  const [restoreCode, setRestoreCode] = useState('');
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const data = localStorage.getItem(USER_PROFILE_STORAGE_KEY);
        if (data) {
          const profile = normalizeUserProfile(JSON.parse(data));
          setAge(profile.age);
          setGender(profile.gender);
          setTargetGroup(profile.targetGroup);
          setPeopleCount(profile.peopleCount);
          setHealthConditions(profile.healthConditions);
          setHealthConditionNote(profile.healthConditionNote);
        }
        const aiData = localStorage.getItem('aiSettings');
        if (aiData) {
          const settings = JSON.parse(aiData);
          const nextProvider = 'shared';
          setEnableAiGeneration(Boolean(settings.enabled));
          setProvider(nextProvider);
          if (settings.apiKey) { delete settings.apiKey; localStorage.setItem('aiSettings', JSON.stringify(settings)); }
          setModel(String(settings.model || ''));
        }
        const tasteData = localStorage.getItem(TASTE_PREFERENCES_STORAGE_KEY);
        if (tasteData) {
          const tastePreferences = normalizeTastePreferences(JSON.parse(tasteData));
          setCuisinePreferences(tastePreferences.cuisines);
          setTasteNote(tastePreferences.note);
        }
        setNavOrder(loadNavOrder());
      } catch {}
    };

    syncFromStorage();
    window.addEventListener(CLOUD_SYNC_DATA_RESTORED_EVENT, syncFromStorage);
    return () => window.removeEventListener(CLOUD_SYNC_DATA_RESTORED_EVENT, syncFromStorage);
  }, []);

  useEffect(() => {
    const syncCloudState = () => setCloudState(getCloudSyncState());
    window.addEventListener(CLOUD_SYNC_CHANGE_EVENT, syncCloudState);
    return () => window.removeEventListener(CLOUD_SYNC_CHANGE_EVENT, syncCloudState);
  }, []);

  useEffect(() => {
    const syncModels = () => {
      setAvailableModels(getCachedAvailableModels());
      try {
        const aiData = localStorage.getItem('aiSettings');
        if (aiData) {
          const parsed = JSON.parse(aiData);
          if (typeof parsed.model === 'string') setModel(parsed.model);
        }
      } catch {}
    };
    window.addEventListener(AI_MODELS_CHANGE_EVENT, syncModels);
    return () => window.removeEventListener(AI_MODELS_CHANGE_EVENT, syncModels);
  }, []);

  useEffect(() => {
    if (activeModal !== 'ai') return;
    if (availableModels.length === 0) {
      void handleRefreshModels(false);
    }
  }, [activeModal]);

  useEffect(() => {
    if (!activeModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveModal(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal]);

  const finishSave = () => {
    setIsSaved(true);
    setActiveModal(null);
    window.setTimeout(() => setIsSaved(false), 1800);
  };

  const handleSaveCurrentModal = () => {
    if (activeModal === 'profile') {
      localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify({
        age,
        gender,
        targetGroup,
        peopleCount,
        healthConditions,
        healthConditionNote: healthConditionNote.trim()
      }));
      window.dispatchEvent(new Event(USER_PROFILE_CHANGE_EVENT));
      notifyMealDataChanged();
      finishSave();
      return;
    }

    if (activeModal === 'preferences') {
      localStorage.setItem(TASTE_PREFERENCES_STORAGE_KEY, JSON.stringify({
        cuisines: cuisinePreferences,
        note: tasteNote.trim()
      }));
      notifyMealDataChanged();
      finishSave();
      return;
    }

    if (activeModal === 'navigation') {
      localStorage.setItem(NAV_ORDER_STORAGE_KEY, JSON.stringify(navOrder));
      window.dispatchEvent(new Event(NAV_ORDER_CHANGE_EVENT));
      notifyMealDataChanged();
      finishSave();
      return;
    }

    if (activeModal === 'ai') {
      localStorage.setItem('aiSettings', JSON.stringify({
        enabled: enableAiGeneration,
        provider,
        apiKey: '',
        model: model.trim()
      }));
      window.dispatchEvent(new Event(AI_MODELS_CHANGE_EVENT));
      finishSave();
      return;
    }

    if (activeModal === 'app') {
      notifyMealDataChanged();
      finishSave();
    }
  };

  const handleRefreshModels = async (force = true) => {
    setIsLoadingModels(true);
    setModelsError('');
    try {
      const result = await fetchAvailableModels(force);
      setAvailableModels(result.models);
      if (result.recommended && (!model || !result.models.includes(model))) {
        setModel(result.recommended);
      }
    } catch (error) {
      setModelsError(error instanceof Error ? error.message : t('noAvailableModels'));
    } finally {
      setIsLoadingModels(false);
    }
  };

  const handleTestAiConnection = async () => {
    setIsTestingAi(true);
    setAiTestResult(null);
    try {
      const result = await testAiConnection({
        provider,
        apiKey: '',
        model: model.trim()
      });
      setAiTestResult({
        ok: true,
        text: `${t('connectionSuccess')} · ${result.model} (${result.latencyMs}ms)`
      });
    } catch (error) {
      setAiTestResult({
        ok: false,
        text: `${t('connectionFailed')}: ${error instanceof Error ? error.message : String(error)}`
      });
    } finally {
      setIsTestingAi(false);
    }
  };

  const handleAddPreference = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newItem.trim()) return;
    await db.preferences.add({
      type: activePrefTab,
      item: newItem.trim().toLowerCase()
    });
    notifyMealDataChanged();
    setNewItem('');
  };

  const handleClearHistory = async () => {
    if (window.confirm(t('clearHistoryConfirm'))) {
      await db.mealHistory.clear();
      notifyMealDataChanged();
      setIsCleared(true);
      setTimeout(() => setIsCleared(false), 2000);
    }
  };

  const collectLocalStorageData = () => {
    const data: Record<string, string> = {};
    EXPORT_LOCAL_STORAGE_KEYS.forEach(key => {
      const value = localStorage.getItem(key);
      if (value !== null) data[key] = value;
    });
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('shoppingBought:')) {
        const value = localStorage.getItem(key);
        if (value !== null) data[key] = value;
      }
    }
    return data;
  };

  const handleExportData = async () => {
    const payload = {
      app: '今日餐食',
      version: 1,
      exportedAt: new Date().toISOString(),
      localStorage: collectLocalStorageData(),
      tables: {
        preferences: await db.preferences.toArray(),
        mealHistory: await db.mealHistory.toArray(),
        customRecipes: await db.customRecipes.toArray()
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `daily-meals-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setDataMessage(t('dataExported'));
    setTimeout(() => setDataMessage(''), 2000);
  };

  const handleImportData = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!window.confirm(t('importDataConfirm'))) return;

    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const tables = payload?.tables || {};
      await db.transaction('rw', db.preferences, db.mealHistory, db.customRecipes, async () => {
        await db.preferences.clear();
        await db.mealHistory.clear();
        await db.customRecipes.clear();
        if (Array.isArray(tables.preferences) && tables.preferences.length) await db.preferences.bulkAdd(tables.preferences);
        if (Array.isArray(tables.mealHistory) && tables.mealHistory.length) await db.mealHistory.bulkAdd(tables.mealHistory);
        if (Array.isArray(tables.customRecipes) && tables.customRecipes.length) await db.customRecipes.bulkAdd(tables.customRecipes);
      });
      if (payload?.localStorage && typeof payload.localStorage === 'object') {
        Object.entries(payload.localStorage).forEach(([key, value]) => {
          if (typeof value === 'string') localStorage.setItem(key, value);
        });
      }
      setDataMessage(t('dataImported'));
      window.setTimeout(() => window.location.reload(), 700);
    } catch (error) {
      console.error(error);
      setDataMessage(t('importDataFailed'));
      setTimeout(() => setDataMessage(''), 3000);
    }
  };

  const handleToggleCloudBackup = () => {
    if (cloudState.enabled) {
      disableCloudSync();
      setCloudMessage('');
      return;
    }
    enableCloudSync();
    setCloudMessage('');
  };

  const handleBackupNow = async () => {
    await backupNow();
    const next = getCloudSyncState();
    setCloudState(next);
    setCloudMessage(next.status === 'error' ? t('cloudBackupFailed') : t('cloudBackupSaved'));
  };

  const handlePullNow = async () => {
    const result = await pullCloudBackup(true);
    setCloudState(getCloudSyncState());
    if (result === 'error') {
      setCloudMessage(t('cloudBackupFailed'));
    } else if (result === 'pulled') {
      setCloudMessage(t('cloudBackupPulled'));
    } else if (result === 'empty') {
      setCloudMessage(t('cloudBackupSaved'));
    } else {
      setCloudMessage(t('cloudBackupUpToDate'));
    }
  };

  const handleRestoreCloudBackup = async () => {
    if (!restoreCode.trim()) return;
    if (!window.confirm(t('restoreBackupConfirm'))) return;
    try {
      await restoreFromCloudCode(restoreCode);
      setRestoreCode('');
      setCloudState(getCloudSyncState());
      setCloudMessage(t('cloudBackupRestored'));
    } catch (error) {
      console.error(error);
      setCloudState(getCloudSyncState());
      setCloudMessage(t('cloudBackupFailed'));
    }
  };

  const handleCopyRestoreCode = async () => {
    if (!cloudState.restoreCode) return;
    await navigator.clipboard?.writeText(cloudState.restoreCode);
    setCloudMessage(t('copied'));
  };

  const profileSummary = targetGroup === 'infant'
    ? `${t('infant')} · ${age >= 12 ? `${Math.floor(age / 12)}${t('years')}` : `${age}${t('months')}`} · ${t('servings')} ${peopleCount}`
    : `${t(targetGroup)} · ${t('servings')} ${peopleCount}`;
  const healthSummary = healthConditions.length
    ? getHealthConditionLabels(healthConditions, language).join('、')
    : t('noSpecialDiet');
  const fullProfileSummary = `${profileSummary} · ${healthSummary}`;
  const prefCounts = {
    like: preferences?.filter(item => item.type === 'like').length || 0,
    dislike: preferences?.filter(item => item.type === 'dislike').length || 0,
    allergy: preferences?.filter(item => item.type === 'allergy').length || 0
  };
  const cuisineSummary = cuisinePreferences.length
    ? getCuisinePreferenceLabels(cuisinePreferences, language).join('、')
    : t('noCuisineSelected');
  const filteredPrefs = preferences?.filter(p => p.type === activePrefTab) || [];
  const navLabels: Record<NavItemKey, string> = {
    today: t('navToday'),
    preferences: t('navPreferences'),
    reports: t('navReports'),
    settings: t('navSettings')
  };

  const moveNavItem = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= navOrder.length) return;
    const next = [...navOrder];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    setNavOrder(next);
  };

  const handlePeopleCountChange = (value: string) => {
    const nextValue = value.replace(/\D/g, '');
    setPeopleCount(nextValue ? Math.max(1, Number(nextValue)) : 1);
  };

  const toggleHealthCondition = (key: HealthConditionKey) => {
    setHealthConditions(prev => prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]);
  };

  const toggleCuisinePreference = (key: CuisinePreferenceKey) => {
    setCuisinePreferences(prev => prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]);
  };

  const getModalTitle = () => {
    if (activeModal === 'profile') return t('babyProfile');
    if (activeModal === 'preferences') return t('prefTitle');
    if (activeModal === 'app') return t('appSettings');
    if (activeModal === 'navigation') return t('bottomNavSettings');
    if (activeModal === 'cloud') return t('cloudBackup');
    if (activeModal === 'data') return t('dataManagement');
    return t('aiSettings');
  };

  const settingGroups: Array<{
    title: string;
    items: Array<{ key: SettingsModalKey; title: string; desc: string; icon: any; color: string }>;
  }> = [
    {
      title: t('settingsGroupDiet'),
      items: [
        { key: 'profile', title: t('babyProfile'), desc: fullProfileSummary, icon: User, color: '#FF9500' },
        {
          key: 'preferences',
          title: t('prefTitle'),
          desc: `${t('likes')} ${prefCounts.like} · ${t('dislikes')} ${prefCounts.dislike} · ${t('allergies')} ${prefCounts.allergy} · ${cuisineSummary}`,
          icon: Heart,
          color: '#FF2D55'
        }
      ]
    },
    {
      title: t('settingsGroupSystem'),
      items: [
        {
          key: 'ai',
          title: t('aiSettings'),
          desc: `${enableAiGeneration ? t('enabled') : t('disabled')} · ${model || t('autoSelectModel')}`,
          icon: Sparkles,
          color: '#007AFF'
        },
        { key: 'app', title: t('appSettings'), desc: language === 'zh' ? '中文' : 'English', icon: Globe, color: '#34C759' },
        { key: 'navigation', title: t('bottomNavSettings'), desc: navOrder.map(key => navLabels[key]).join(' · '), icon: Menu, color: '#5856D6' }
      ]
    },
    {
      title: t('settingsGroupData'),
      items: [
        {
          key: 'cloud',
          title: t('cloudBackup'),
          desc: cloudState.apiConfigured ? (cloudState.enabled ? t('cloudBackupEnabled') : t('cloudBackupDisabled')) : t('cloudBackupNotConfigured'),
          icon: Cloud,
          color: '#0EA5E9'
        },
        { key: 'data', title: t('dataManagement'), desc: t('exportDataDesc'), icon: Trash2, color: '#FF3B30' }
      ]
    }
  ];

  const modelSuggestions = provider === 'google' ? GOOGLE_MODEL_OPTIONS : QWEN_MODEL_OPTIONS;

  return (
    <div className="max-w-2xl mx-auto space-y-5 px-2 pb-6">
      <div className="flex h-11 items-center px-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-black">{t('settingsTitle')}</h2>
      </div>

      <div className="space-y-6 px-2">
        {settingGroups.map(group => (
          <section key={group.title} className="space-y-2.5">
            <h3 className="px-2 text-xs font-bold uppercase tracking-wider text-gray-400">{group.title}</h3>
            <div className="space-y-3">
              {group.items.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    onClick={() => {
                      setAiTestResult(null);
                      setActiveModal(item.key);
                    }}
                    className="w-full bg-white rounded-[26px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-4.5 flex items-center justify-between gap-4 text-left active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: `${item.color}1A` }}>
                        <Icon style={{ color: item.color }} size={20} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-base font-bold text-black tracking-tight">{item.title}</h4>
                        <p className="text-xs text-gray-500 truncate mt-0.5">{item.desc}</p>
                      </div>
                    </div>
                    <ChevronRight className="shrink-0 text-gray-300" size={18} strokeWidth={1.8} />
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {activeModal && (
        <div
          className="pwa-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4 backdrop-blur-sm"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="ios-modal-panel bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-5 border-b border-black/5">
              <h2 className="text-xl font-bold tracking-tight text-black">
                {getModalTitle()}
              </h2>
              <button onClick={() => setActiveModal(null)} className="p-2 bg-[#F2F2F7] text-gray-500 hover:text-black hover:bg-gray-200 rounded-full transition-colors active:scale-95">
                <X size={20} />
              </button>
            </div>

            <div className="ios-modal-scroll flex-1 overflow-y-auto p-6 space-y-6">
              {activeModal === 'profile' && (
                <>
                  <div className="space-y-3">
                    <label className="block text-sm font-bold text-gray-700 uppercase tracking-wider">{t('targetGroup')}</label>
                    <div className="grid grid-cols-3 gap-3">
                      {(['infant', 'adult', 'elderly'] as const).map(value => (
                        <button key={value} onClick={() => setTargetGroup(value)} className={clsx("py-3 px-3 rounded-[20px] font-semibold transition-all active:scale-95", targetGroup === value ? "bg-[#007AFF]/10 text-[#007AFF] ring-2 ring-[#007AFF]" : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200")}>{t(value)}</button>
                      ))}
                    </div>
                  </div>
                  {targetGroup === 'infant' && (
                    <>
                      <div className="space-y-3">
                        <label className="block text-sm font-bold text-gray-700 uppercase tracking-wider">{t('age')} ({t('months')})</label>
                        <div className="flex items-center space-x-4">
                          <input type="range" min="1" max="60" value={age} onChange={(e) => setAge(parseInt(e.target.value))} className="flex-1 h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-[#007AFF]" />
                          <span className="text-lg font-bold text-black w-20 text-right">{age}{t('months')}</span>
                        </div>
                      </div>
                      <div className="space-y-3">
                        <label className="block text-sm font-bold text-gray-700 uppercase tracking-wider">{t('gender')}</label>
                        <div className="flex space-x-4">
                          <button onClick={() => setGender('boy')} className={clsx("flex-1 py-3 px-4 rounded-[20px] font-semibold transition-all active:scale-95", gender === 'boy' ? "bg-[#007AFF]/10 text-[#007AFF] ring-2 ring-[#007AFF]" : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200")}>{t('boy')}</button>
                          <button onClick={() => setGender('girl')} className={clsx("flex-1 py-3 px-4 rounded-[20px] font-semibold transition-all active:scale-95", gender === 'girl' ? "bg-[#FF2D55]/10 text-[#FF2D55] ring-2 ring-[#FF2D55]" : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200")}>{t('girl')}</button>
                        </div>
                      </div>
                    </>
                  )}
                  <label className="block space-y-3">
                    <span className="block text-sm font-bold text-gray-700 uppercase tracking-wider">{t('servings')}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setPeopleCount(prev => Math.max(1, prev - 1))}
                        className="h-12 w-12 rounded-full bg-[#F2F2F7] text-xl font-bold text-gray-600 transition active:scale-95"
                      >
                        -
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={peopleCount}
                        onChange={(event) => handlePeopleCountChange(event.target.value)}
                        className="min-w-0 flex-1 bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-center text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      <button
                        type="button"
                        onClick={() => setPeopleCount(prev => prev + 1)}
                        className="h-12 w-12 rounded-full bg-[#F2F2F7] text-xl font-bold text-gray-600 transition active:scale-95"
                      >
                        +
                      </button>
                    </div>
                  </label>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 uppercase tracking-wider">
                        {t('specialDiet')}
                      </label>
                      <p className="mt-1 text-xs font-medium text-gray-400">
                        {t('specialDietHint')}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {HEALTH_CONDITION_OPTIONS.map(option => {
                        const selected = healthConditions.includes(option.key);
                        return (
                          <button
                            key={option.key}
                            type="button"
                            onClick={() => toggleHealthCondition(option.key)}
                            className={clsx(
                              "min-h-11 rounded-[18px] px-3 py-2 text-sm font-semibold transition-all active:scale-95",
                              selected
                                ? "bg-[#FF9500]/10 text-[#C66A00] ring-2 ring-[#FF9500]"
                                : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200"
                            )}
                          >
                            {language === 'zh' ? option.zh : option.en}
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      value={healthConditionNote}
                      onChange={(event) => setHealthConditionNote(event.target.value)}
                      rows={3}
                      placeholder={t('specialDietPlaceholder')}
                      className="w-full resize-none bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                </>
              )}

              {activeModal === 'preferences' && (
                <>
                  <div className="flex border border-black/5 rounded-[22px] overflow-hidden">
                    {[
                      ['like', t('likes'), Heart],
                      ['dislike', t('dislikes'), HeartOff],
                      ['allergy', t('allergies'), AlertTriangle]
                    ].map(([value, label, Icon]: any) => (
                      <button key={value} onClick={() => setActivePrefTab(value)} className={clsx("flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2", activePrefTab === value ? "bg-[#007AFF]/10 text-[#007AFF]" : "text-gray-500")}>
                        <Icon size={16} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleAddPreference} className="flex gap-3">
                    <input value={newItem} onChange={(event) => setNewItem(event.target.value)} className="flex-1 bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]" />
                    <button type="submit" className="bg-[#007AFF] text-white p-3.5 rounded-[20px]"><Plus size={22} /></button>
                  </form>
                  <div className="flex flex-wrap gap-2">
                    {filteredPrefs.map(pref => (
                      <span key={pref.id} className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium bg-[#F2F2F7] text-gray-700">
                        {pref.item}
                        <button onClick={async () => {
                          if (!pref.id) return;
                          await db.preferences.delete(pref.id);
                          notifyMealDataChanged();
                        }}><X size={14} /></button>
                      </span>
                    ))}
                  </div>
                  <div className="space-y-3 pt-2">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 uppercase tracking-wider">
                        {t('cuisineFlavor')}
                      </label>
                      <p className="mt-1 text-xs font-medium text-gray-400">
                        {t('cuisineFlavorHint')}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {CUISINE_PREFERENCE_OPTIONS.map(option => {
                        const selected = cuisinePreferences.includes(option.key);
                        return (
                          <button
                            key={option.key}
                            type="button"
                            onClick={() => toggleCuisinePreference(option.key)}
                            className={clsx(
                              "min-h-11 rounded-[18px] px-3 py-2 text-sm font-semibold transition-all active:scale-95",
                              selected
                                ? "bg-[#34C759]/10 text-[#1F8A3B] ring-2 ring-[#34C759]"
                                : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200"
                            )}
                          >
                            {language === 'zh' ? option.zh : option.en}
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      value={tasteNote}
                      onChange={(event) => setTasteNote(event.target.value)}
                      rows={3}
                      placeholder={t('cuisineFlavorPlaceholder')}
                      className="w-full resize-none bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                </>
              )}

              {activeModal === 'app' && (
                <div className="flex space-x-4">
                  <button onClick={() => setLanguage('zh')} className={clsx("flex-1 py-3 px-4 rounded-[20px] font-semibold transition-all active:scale-95", language === 'zh' ? "bg-[#34C759]/10 text-[#34C759] ring-2 ring-[#34C759]" : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200")}>中文</button>
                  <button onClick={() => setLanguage('en')} className={clsx("flex-1 py-3 px-4 rounded-[20px] font-semibold transition-all active:scale-95", language === 'en' ? "bg-[#34C759]/10 text-[#34C759] ring-2 ring-[#34C759]" : "bg-[#F2F2F7] text-gray-500 hover:bg-gray-200")}>English</button>
                </div>
              )}

              {activeModal === 'navigation' && (
                <div className="space-y-4">
                  <p className="text-sm font-medium text-gray-500">{t('bottomNavOrderDesc')}</p>
                  <div className="space-y-3">
                    {navOrder.map((key, index) => (
                      <div key={key} className="flex items-center gap-3 rounded-[22px] bg-[#F2F2F7] p-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-sm font-bold text-[#007AFF] shadow-sm">
                          {index + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-black">{navLabels[key]}</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => moveNavItem(index, -1)}
                            disabled={index === 0}
                            className="rounded-full bg-white p-2 text-gray-600 shadow-sm transition active:scale-95 disabled:opacity-30"
                            aria-label={t('moveUp')}
                          >
                            <ArrowUp size={18} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveNavItem(index, 1)}
                            disabled={index === navOrder.length - 1}
                            className="rounded-full bg-white p-2 text-gray-600 shadow-sm transition active:scale-95 disabled:opacity-30"
                            aria-label={t('moveDown')}
                          >
                            <ArrowDown size={18} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNavOrder(DEFAULT_NAV_ORDER)}
                    className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#F2F2F7] py-3.5 font-semibold text-gray-600 transition active:scale-95"
                  >
                    <RotateCcw size={18} />
                    <span>{t('resetNavOrder')}</span>
                  </button>
                </div>
              )}

              {activeModal === 'ai' && (
                <>
                  <label className="flex items-center justify-between gap-4">
                    <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('enableAiGeneration')}</span>
                    <button
                      type="button"
                      onClick={() => setEnableAiGeneration(prev => !prev)}
                      aria-pressed={enableAiGeneration}
                      className={clsx(
                        "relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30 active:scale-95",
                        enableAiGeneration ? "bg-[#007AFF]" : "bg-gray-300"
                      )}
                    >
                      <span className={clsx(
                        "absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                        enableAiGeneration ? "translate-x-6" : "translate-x-0"
                      )} />
                    </button>
                  </label>
                  <div className="rounded-[22px] bg-[#F2F2F7] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{t('currentModel')}</p>
                        <p className="mt-0.5 truncate text-sm font-semibold text-black">
                          {model || t('autoSelectModel')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRefreshModels(true)}
                        disabled={isLoadingModels}
                        className="flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#007AFF] shadow-xs active:scale-95 disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={clsx(isLoadingModels && "animate-spin")} />
                        <span>{isLoadingModels ? t('loadingModels') : t('refreshModels')}</span>
                      </button>
                    </div>

                    {availableModels.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {availableModels.map(item => (
                          <button
                            key={item}
                            type="button"
                            onClick={() => {
                              setModel(item);
                              saveSelectedSharedModel(item);
                              setAiTestResult(null);
                            }}
                            className={clsx(
                              "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                              model === item
                                ? "bg-[#007AFF] text-white shadow-xs"
                                : "bg-white text-gray-600 hover:text-black"
                            )}
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    ) : !isLoadingModels && (
                      <p className="text-xs text-gray-400">{modelsError || t('noAvailableModels')}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleTestAiConnection}
                      disabled={isTestingAi}
                      className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#F2F2F7] py-3 text-sm font-semibold text-[#007AFF] hover:bg-gray-200 transition-colors active:scale-95 disabled:opacity-50"
                    >
                      <PlugZap size={16} className={clsx(isTestingAi && "animate-pulse")} />
                      <span>{isTestingAi ? t('testingConnection') : t('testConnection')}</span>
                    </button>
                    {aiTestResult && (
                      <p className={clsx(
                        "rounded-[16px] px-4 py-2.5 text-xs font-semibold",
                        aiTestResult.ok ? "bg-[#34C759]/10 text-[#1F8A3B]" : "bg-[#FF3B30]/10 text-[#FF3B30]"
                      )}>
                        {aiTestResult.text}
                      </p>
                    )}
                  </div>
                </>
              )}

              {activeModal === 'cloud' && (
                <div className="space-y-4">
                  <div className="rounded-[24px] bg-[#F2F2F7] p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-bold text-black">{t('cloudBackupDesc')}</p>
                        <p className="mt-1 text-sm font-medium text-gray-500">
                          {cloudState.apiConfigured ? (cloudState.enabled ? t('cloudBackupEnabled') : t('cloudBackupDisabled')) : t('cloudBackupNotConfigured')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleCloudBackup}
                        disabled={!cloudState.apiConfigured}
                        aria-pressed={cloudState.enabled}
                        className={clsx(
                          "relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30 active:scale-95 disabled:opacity-40",
                          cloudState.enabled ? "bg-[#007AFF]" : "bg-gray-300"
                        )}
                      >
                        <span className={clsx(
                          "absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                          cloudState.enabled ? "translate-x-6" : "translate-x-0"
                        )} />
                      </button>
                    </div>
                  </div>

                  {cloudState.restoreCode && (
                    <div className="rounded-[24px] bg-[#F2F2F7] p-4">
                      <p className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('cloudBackupCode')}</p>
                      <div className="mt-3 flex items-center gap-2">
                        <code className="min-w-0 flex-1 rounded-[18px] bg-white px-3 py-3 text-sm font-bold text-black shadow-sm">
                          {cloudState.restoreCode}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyRestoreCode}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#007AFF] shadow-sm active:scale-95"
                          aria-label={t('copyList')}
                        >
                          <Copy size={18} />
                        </button>
                      </div>
                      <p className="mt-3 text-xs font-medium text-gray-400">{t('cloudBackupCodeDesc')}</p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleBackupNow}
                      disabled={!cloudState.enabled || cloudState.status === 'syncing'}
                      className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#007AFF] py-3.5 text-sm font-semibold text-white shadow-sm transition active:scale-95 disabled:opacity-50"
                    >
                      <RefreshCw size={16} className={clsx(cloudState.status === 'syncing' && "animate-spin")} />
                      <span>{t('backupNow')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePullNow}
                      disabled={!cloudState.enabled || cloudState.status === 'syncing'}
                      className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#F2F2F7] py-3.5 text-sm font-semibold text-[#007AFF] transition active:scale-95 disabled:opacity-50"
                    >
                      <Download size={16} />
                      <span>{t('pullFromCloud')}</span>
                    </button>
                  </div>

                  <div className="space-y-3 rounded-[24px] bg-[#F2F2F7] p-4">
                    <p className="font-bold text-black">{t('restoreCloudBackup')}</p>
                    <input
                      value={restoreCode}
                      onChange={(event) => setRestoreCode(event.target.value.toUpperCase())}
                      placeholder={t('restoreCodePlaceholder')}
                      className="w-full rounded-[20px] border-0 bg-white px-5 py-3.5 text-black placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                    <button
                      type="button"
                      onClick={handleRestoreCloudBackup}
                      disabled={!cloudState.apiConfigured || !restoreCode.trim() || cloudState.status === 'syncing'}
                      className="w-full rounded-[20px] bg-white py-3.5 font-semibold text-[#007AFF] shadow-sm transition active:scale-95 disabled:opacity-50"
                    >
                      {t('restoreCloudBackup')}
                    </button>
                  </div>

                  {cloudState.lastSyncedAt && (
                    <p className="text-center text-sm font-medium text-gray-400">
                      {t('lastSyncedAt')} {new Date(cloudState.lastSyncedAt).toLocaleString()}
                    </p>
                  )}
                  {!!cloudMessage && (
                    <p className="text-center text-sm font-semibold text-gray-500">{cloudMessage}</p>
                  )}
                  {cloudState.lastError && (
                    <p className="text-center text-xs font-medium text-[#FF3B30]">{cloudState.lastError}</p>
                  )}
                </div>
              )}

              {activeModal === 'data' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleExportData}
                    className="w-full rounded-[22px] bg-[#F2F2F7] p-4 text-left transition active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#007AFF] shadow-sm">
                        <Download size={20} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-black">{t('exportData')}</p>
                        <p className="text-sm font-medium text-gray-500">{t('exportDataDesc')}</p>
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="w-full rounded-[22px] bg-[#F2F2F7] p-4 text-left transition active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#34C759] shadow-sm">
                        <Upload size={20} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-black">{t('importData')}</p>
                        <p className="text-sm font-medium text-gray-500">{t('importDataDesc')}</p>
                      </div>
                    </div>
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportData}
                    className="hidden"
                  />
                  <button
                    onClick={handleClearHistory}
                    className="w-full bg-[#FF3B30]/10 text-[#FF3B30] py-3.5 rounded-[20px] font-semibold hover:bg-[#FF3B30]/20 transition-colors active:scale-95 flex items-center justify-center space-x-2"
                  >
                    {isCleared ? (
                      <>
                        <CheckCircle2 size={20} />
                        <span>{t('historyCleared')}</span>
                      </>
                    ) : (
                      <>
                        <Trash2 size={20} />
                        <span>{t('clearHistory')}</span>
                      </>
                    )}
                  </button>
                  {!!dataMessage && (
                    <p className="text-center text-sm font-semibold text-gray-500">{dataMessage}</p>
                  )}
                </div>
              )}
            </div>

            {activeModal !== 'data' && activeModal !== 'cloud' && (
              <div className="p-6 border-t border-black/5">
                <button onClick={handleSaveCurrentModal} className="w-full bg-[#007AFF] text-white py-3.5 rounded-[20px] font-semibold shadow-sm hover:bg-[#0056b3] transition-colors active:scale-95 flex items-center justify-center space-x-2">
                  {isSaved ? <><CheckCircle2 size={20} /><span>{t('saved')}</span></> : <span>{t('save')}</span>}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
