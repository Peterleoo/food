import { type MealType } from '../data/localRecipes';
import { USER_PROFILE_STORAGE_KEY, normalizeUserProfile, type UserProfile } from '../profile';
import { TASTE_PREFERENCES_STORAGE_KEY, normalizeTastePreferences } from '../tastePreferences';

export interface AiSettings {
  enabled: boolean;
  provider: 'google' | 'qwen' | 'shared';
  apiKey: string;
  model: string;
}

export const AI_MODELS_CHANGE_EVENT = 'ai-models-change';
export const AI_AVAILABLE_MODELS_STORAGE_KEY = 'aiAvailableModels';

export const mealTypes: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
export const AI_TIMEOUT_MS = 59000;
export const QWEN_JSON_MAX_TOKENS = 5000;
export const QWEN_TEXT_MAX_TOKENS = 900;
export const GEMINI_DAILY_MAX_TOKENS = 4500;
export const GEMINI_SINGLE_MAX_TOKENS = 900;
export const GEMINI_TEXT_MAX_TOKENS = 900;

export function getDefaultModel(provider: AiSettings['provider']) {
  if (provider === 'shared') return '';
  return provider === 'qwen' ? 'deepseek-v4-flash' : 'gemini-3-flash-preview';
}

export function normalizeApiKey(value: string) {
  return String(value || '').trim().replace(/^Bearer\s+/i, '');
}

export function normalizeModel(provider: AiSettings['provider'], model: string) {
  const cleanModel = String(model || '').trim();
  if (!cleanModel) return getDefaultModel(provider);
  if (provider === 'shared') return cleanModel;
  if (provider === 'qwen') {
    return cleanModel.startsWith('gemini-') ? getDefaultModel(provider) : cleanModel;
  }
  return (cleanModel.startsWith('qwen') || cleanModel.startsWith('deepseek') || cleanModel.startsWith('glm'))
    ? getDefaultModel(provider)
    : cleanModel;
}

export function getAiSettings(): AiSettings {
  try {
    const saved = localStorage.getItem('aiSettings');
    if (saved) {
      const parsed = JSON.parse(saved);
      const provider = 'shared';
      return {
        enabled: Boolean(parsed.enabled),
        provider,
        apiKey: normalizeApiKey(parsed.apiKey || import.meta.env.VITE_GEMINI_API_KEY || ''),
        model: normalizeModel(provider, parsed.model)
      };
    }
  } catch {}

  return {
    enabled: false,
    provider: 'shared',
    apiKey: '',
    model: ''
  };
}

export function getCachedAvailableModels(): string[] {
  try {
    const raw = localStorage.getItem(AI_AVAILABLE_MODELS_STORAGE_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : [];
  } catch {
    return [];
  }
}

export function saveCachedAvailableModels(models: string[]) {
  try {
    localStorage.setItem(AI_AVAILABLE_MODELS_STORAGE_KEY, JSON.stringify(models));
    window.dispatchEvent(new Event(AI_MODELS_CHANGE_EVENT));
  } catch {}
}

export function saveSelectedSharedModel(model: string) {
  try {
    const raw = localStorage.getItem('aiSettings');
    const parsed = raw ? JSON.parse(raw) : {};
    localStorage.setItem('aiSettings', JSON.stringify({
      ...parsed,
      provider: 'shared',
      apiKey: '',
      model: model.trim()
    }));
    window.dispatchEvent(new Event(AI_MODELS_CHANGE_EVENT));
  } catch {}
}

export function shouldUseAI() {
  const settings = getAiSettings();
  return settings.enabled && (settings.provider === 'shared' || Boolean(settings.apiKey));
}

export function getTastePreferences() {
  try {
    const data = localStorage.getItem(TASTE_PREFERENCES_STORAGE_KEY);
    if (data) return normalizeTastePreferences(JSON.parse(data));
  } catch {}
  return normalizeTastePreferences(null);
}

export function getBabyProfile() {
  try {
    const data = localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (data) return normalizeUserProfile(JSON.parse(data));
  } catch {}
  return normalizeUserProfile(null);
}

export function getTargetGroupLabel(targetGroup?: string) {
  if (targetGroup === 'adult') return 'adult';
  if (targetGroup === 'elderly') return 'elderly person';
  return 'infant';
}

function getAgeString(months: number) {
  if (months >= 12) {
    const years = Math.floor(months / 12);
    const m = months % 12;
    return m > 0 ? `${years} year and ${m} month old` : `${years} year old`;
  }
  return `${months} month old`;
}

export function getProfileDescription(profile: unknown) {
  const normalizedProfile = normalizeUserProfile(profile);
  const peopleCount = normalizedProfile.peopleCount || 1;
  const target = getTargetGroupLabel(normalizedProfile.targetGroup);
  if (target === 'infant') {
    return `${getAgeString(normalizedProfile.age || 24)} infant (${normalizedProfile.gender || 'boy'}), serving ${peopleCount} ${peopleCount > 1 ? 'people' : 'person'}`;
  }
  return `${target}, serving ${peopleCount} ${peopleCount > 1 ? 'people' : 'person'}`;
}

export function getMealStructurePrompt(profile: unknown) {
  const normalizedProfile = normalizeUserProfile(profile);
  const peopleCount = normalizedProfile.peopleCount || 1;

  if (normalizedProfile.targetGroup === 'adult') {
    return [
      `Target structure for adults serving ${peopleCount} ${peopleCount > 1 ? 'people' : 'person'}:`,
      '- Breakfast can be one balanced meal with staple food, protein, and fruit or vegetables.',
      '- Lunch and dinner should be made of multiple separate recipe entries. Each entry is exactly one dish or one soup, and will become its own card.',
      '- Do not combine dishes into one entry. Do not use dishName such as "一荤一素", "两菜一汤", "三菜一汤", "家常午餐", or "均衡晚餐".',
      '- For lunch and dinner, provide 1-2 separate entries for 1 person, 3 separate entries for 2 people, or 4 separate entries for 3+ people. Use the same mealType for each dish in that meal.',
      '- For 1 adult, one dish alone is acceptable when it is balanced; one dish plus one soup is also acceptable. Do not force two dishes and one soup.',
      '- Do not include snack by default for adults unless the user explicitly asks for snack.',
      '- Each dish should have its own ingredients and steps. Use realistic adult household portions, such as protein 100-150g/person, vegetables 200-300g per dish, and soup for the table.',
      '- Avoid baby-style names, purees, tiny gram amounts, and texture notes meant for toddlers.'
    ].join('\n');
  }

  if (normalizedProfile.targetGroup === 'elderly') {
    return [
      `Target structure for elderly people serving ${peopleCount} ${peopleCount > 1 ? 'people' : 'person'}:`,
      '- Breakfast can be a soft balanced meal with staple food and protein.',
      '- Lunch and dinner should be made of multiple separate recipe entries. Each entry is exactly one softer dish or one light soup, and will become its own card.',
      '- Do not combine dishes into one entry. Do not use dishName such as "一荤一素", "两菜一汤", "三菜一汤", "家常午餐", or "均衡晚餐".',
      '- For lunch and dinner, provide 1-2 separate entries for 1 person, 3 separate entries for 2 people, or 4 separate entries for 3+ people. Use the same mealType for each dish in that meal.',
      '- For 1 elderly person, one soft balanced dish alone is acceptable; one dish plus one light soup is also acceptable. Do not force two dishes and one soup.',
      '- Do not include snack by default for elderly people unless the user explicitly asks for snack.',
      '- Use adult household portions but keep dinner lighter; prefer soft, easy-to-chew cooking methods.',
      '- Keep sodium and oil conservative, and avoid baby/toddler wording.'
    ].join('\n');
  }

  return [
    `Target structure for infants serving ${peopleCount} ${peopleCount > 1 ? 'people' : 'person'}:`,
    '- Keep portions age-appropriate, soft, fully cooked, and easy to chew or swallow.',
    '- One compact dish per meal is acceptable for infants.',
    '- Avoid adult family-style multi-dish sets unless explicitly requested.'
  ].join('\n');
}

export function getDailyMealSlots(profile: UserProfile): MealType[] {
  if (profile.targetGroup === 'infant') return mealTypes;

  const peopleCount = Math.max(1, profile.peopleCount || 1);
  const mainDishCount = peopleCount === 1 ? 2 : peopleCount === 2 ? 3 : 4;
  return [
    'breakfast' as MealType,
    ...Array.from({ length: mainDishCount }, () => 'lunch' as MealType),
    ...Array.from({ length: mainDishCount }, () => 'dinner' as MealType)
  ];
}
