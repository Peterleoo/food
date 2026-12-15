import { db } from '../db';
import { findLocalRecipe, type MealType } from '../data/localRecipes';
import { getHealthProfilePrompt } from '../profile';
import { getTastePreferencePrompt } from '../tastePreferences';
import {
  AI_TIMEOUT_MS,
  GEMINI_DAILY_MAX_TOKENS,
  GEMINI_SINGLE_MAX_TOKENS,
  GEMINI_TEXT_MAX_TOKENS,
  QWEN_JSON_MAX_TOKENS,
  QWEN_TEXT_MAX_TOKENS,
  getAiSettings,
  getBabyProfile,
  getCachedAvailableModels,
  getDailyMealSlots,
  getMealStructurePrompt,
  getProfileDescription,
  getTastePreferences,
  mealTypes,
  normalizeApiKey,
  normalizeModel,
  saveCachedAvailableModels,
  saveSelectedSharedModel,
  shouldUseAI,
  type AiSettings
} from './aiConfig';
import {
  generateAiFallbackDailyPlan,
  generateLocalDailyPlan,
  generateLocalReport,
  generateLocalSingleMeal,
  getMealContext
} from './aiLocal';

export { getBabyProfile };

type GeneratedMealInput = {
  mealType?: string;
  dishName?: string;
  ingredients?: unknown;
  steps?: unknown;
  nutritionTips?: unknown;
  cautions?: unknown;
  audience?: unknown;
  tutorial?: string;
  imageData?: string;
  imageDataList?: string[];
};

async function loadGoogleGenAI() {
  return import('@google/genai');
}

async function getAI() {
  const { GoogleGenAI } = await loadGoogleGenAI();
  return new GoogleGenAI({ apiKey: getAiSettings().apiKey });
}

function withTimeout<T>(task: Promise<T>, timeoutMs = AI_TIMEOUT_MS) {
  return Promise.race([
    task,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error('AI request timed out')), timeoutMs);
    })
  ]);
}

function cleanJsonText(value: string) {
  const trimmed = String(value || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function parseJsonObject<T = any>(value: string, label: string): T | null {
  try {
    return JSON.parse(cleanJsonText(value || '{}')) as T;
  } catch (error) {
    console.warn(`${label} returned invalid JSON; using local fallback.`, error);
    return null;
  }
}

function getSharedAiBase() {
  return String(import.meta.env.VITE_AI_API_BASE || '').replace(/\/$/, '');
}

let inFlightModelsFetch: Promise<{ models: string[]; recommended: string }> | null = null;

export async function fetchAvailableModels(forceRefresh = false): Promise<{ models: string[]; recommended: string }> {
  const base = getSharedAiBase();
  if (!base) return { models: [], recommended: '' };

  if (!forceRefresh && inFlightModelsFetch) {
    return inFlightModelsFetch;
  }

  const task = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${base}/api/ai/models${forceRefresh ? '?refresh=1' : ''}`, {
        method: 'GET',
        signal: controller.signal
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Models request failed: ${response.status}`);
      }
      const data = await response.json() as { models?: unknown; recommended?: unknown };
      const models = Array.isArray(data?.models)
        ? data.models.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        : [];
      const recommended = typeof data?.recommended === 'string' && data.recommended.trim()
        ? data.recommended.trim()
        : (models[0] || '');

      if (models.length) {
        saveCachedAvailableModels(models);
        const currentModel = getAiSettings().model;
        if (!currentModel || !models.includes(currentModel)) {
          if (recommended) saveSelectedSharedModel(recommended);
        }
      }
      return { models, recommended };
    } finally {
      window.clearTimeout(timer);
    }
  })();

  if (!forceRefresh) {
    inFlightModelsFetch = task;
  }
  try {
    return await task;
  } finally {
    if (!forceRefresh) inFlightModelsFetch = null;
  }
}

export async function initializeAiModels() {
  if (!getSharedAiBase()) return;
  try {
    await fetchAvailableModels(true);
  } catch (error) {
    console.warn('Background AI model discovery failed:', error);
  }
}

async function requestSharedOnce(base: string, prompt: string, expectJson: boolean, model?: string) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 240000);
  try {
    const response = await fetch(`${base}/api/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ prompt, expectJson, ...(model ? { model } : {}) })
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `AI request failed: ${response.status}`);
    }
    if (!response.body) throw new Error('AI 未返回数据流');
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '', text = '', completed = false;
    const event = (block: string) => {
      const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!data) return;
      const message = JSON.parse(data);
      if (message.type === 'delta' && typeof message.text === 'string') text += message.text;
      if (message.type === 'error') throw new Error(message.error || 'AI 请求失败');
      if (message.type === 'done') completed = true;
    };
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) event(block);
      if (done) break;
    }
    if (buffer.trim()) event(buffer);
    if (!completed || !text.trim()) throw new Error('AI 响应中断或内容为空');
    return text;
  } finally {
    window.clearTimeout(timer);
  }
}

async function sharedChat(prompt: string, expectJson = false, preferredModel?: string) {
  const base = getSharedAiBase();
  if (!base) throw new Error('AI 服务尚未配置，请联系管理员');

  let activeModel = String(preferredModel ?? getAiSettings().model ?? '').trim();
  if (!activeModel) {
    try {
      const discovered = await fetchAvailableModels();
      activeModel = discovered.recommended || discovered.models[0] || '';
    } catch {}
  }

  try {
    return await requestSharedOnce(base, prompt, expectJson, activeModel || undefined);
  } catch (firstError) {
    const tried = new Set(activeModel ? [activeModel] : []);
    let candidates: string[] = [];
    try {
      const refreshed = await fetchAvailableModels(true);
      candidates = refreshed.models;
    } catch {
      candidates = getCachedAvailableModels();
    }

    const fallbacks = candidates.filter(candidate => candidate && !tried.has(candidate)).slice(0, 2);
    let lastError = firstError;
    for (const candidate of fallbacks) {
      try {
        const result = await requestSharedOnce(base, prompt, expectJson, candidate);
        saveSelectedSharedModel(candidate);
        return result;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  }
}

async function qwenChat(prompt: string, expectJson = false) {
  const settings = getAiSettings();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(new Error('AI request timed out')), AI_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${normalizeApiKey(settings.apiKey)}`
      },
      body: JSON.stringify({
        model: normalizeModel('qwen', settings.model),
        messages: [
          {
            role: 'system',
            content: expectJson
              ? 'You are a user meal planning assistant. Return only valid JSON with no markdown. Every string value must be single-line JSON text with no raw line breaks.'
              : 'You are a user meal planning assistant.'
          },
          { role: 'user', content: prompt }
        ],
        response_format: expectJson ? { type: 'json_object' } : undefined,
        temperature: expectJson ? 0.6 : 0.7,
        max_tokens: expectJson ? QWEN_JSON_MAX_TOKENS : QWEN_TEXT_MAX_TOKENS
      })
    });
  } catch (error: any) {
    if (error?.name === 'AbortError' || error?.message === 'AI request timed out') {
      throw new Error('AI request timed out');
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    let errorText = '';
    try {
      errorText = await response.text();
    } catch {}

    if (response.status === 401 || response.status === 403) {
      throw new Error('千问请求被拒绝，请检查 DashScope API Key、模型权限、账户额度，或确认已选择可用模型。');
    }
    throw new Error(`千问请求失败：${response.status}${errorText ? ` ${errorText}` : ''}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

function toStringArray(value: unknown) {
  if (Array.isArray(value)) {
    return value
      .map(item => String(item || '').trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[\n,，;；]/)
      .map(item => item.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeMealType(value: unknown, fallback: MealType = 'breakfast') {
  const rawValue = String(value || '').trim().toLowerCase();
  const mealTypeAliases: Record<string, MealType> = {
    breakfast: 'breakfast',
    morning: 'breakfast',
    '早餐': 'breakfast',
    '早饭': 'breakfast',
    lunch: 'lunch',
    noon: 'lunch',
    midday: 'lunch',
    '午餐': 'lunch',
    '午饭': 'lunch',
    '中饭': 'lunch',
    '中餐': 'lunch',
    snack: 'snack',
    snacks: 'snack',
    '加餐': 'snack',
    '点心': 'snack',
    '零食': 'snack',
    dinner: 'dinner',
    supper: 'dinner',
    evening: 'dinner',
    '晚餐': 'dinner',
    '晚饭': 'dinner'
  };
  const normalized = (mealTypeAliases[rawValue] || rawValue) as MealType;
  return mealTypes.includes(normalized) ? normalized : fallback;
}

function detectMealTypeIntent(text: string) {
  const value = String(text || '').toLowerCase();
  if (/(早餐|早饭|breakfast|morning)/i.test(value)) return 'breakfast';
  if (/(午餐|午饭|中餐|中饭|lunch|noon|midday)/i.test(value)) return 'lunch';
  if (/(加餐|点心|零食|snack)/i.test(value)) return 'snack';
  if (/(晚餐|晚饭|dinner|supper|evening)/i.test(value)) return 'dinner';
  return null;
}

function getMealTypeInstruction(mealType: MealType | 'any', language: 'zh' | 'en') {
  if (mealType === 'any') {
    return language === 'zh'
      ? '不限餐次。请根据用户备注中的中文餐次词（如早餐、午餐、中餐、晚餐、加餐）判断；只有明确要求早餐时才生成早餐。'
      : 'Any meal. Choose breakfast, lunch, snack, or dinner based on the user note. Do not default to breakfast unless breakfast is requested.';
  }

  const zhLabels: Record<MealType, string> = {
    breakfast: '早餐',
    lunch: '午餐/中餐',
    snack: '加餐/点心',
    dinner: '晚餐'
  };
  const enLabels: Record<MealType, string> = {
    breakfast: 'breakfast',
    lunch: 'lunch',
    snack: 'snack',
    dinner: 'dinner'
  };

  return language === 'zh'
    ? `${zhLabels[mealType]}。请按这个中文餐次生成食谱，JSON mealType 字段必须填写内部值 "${mealType}"。`
    : `${enLabels[mealType]}. Generate the recipe for this meal type, and set JSON mealType exactly to "${mealType}".`;
}

function buildGeneratedTutorial(meal: GeneratedMealInput, language: 'zh' | 'en') {
  if (meal.tutorial?.trim()) {
    const tutorial = meal.tutorial.trim();
    const dishName = String(meal.dishName || '').trim();
    if (!dishName || new RegExp(`^#{1,3}\\s+${dishName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'm').test(tutorial)) {
      return tutorial;
    }
    return `## ${dishName}\n\n${tutorial}`;
  }

  const ingredients = toStringArray(meal.ingredients);
  const steps = toStringArray(meal.steps);
  const nutritionTips = toStringArray(meal.nutritionTips);
  const cautions = toStringArray(meal.cautions);

  if (language === 'zh') {
    return [
      meal.dishName ? `## ${meal.dishName}` : '',
      ingredients.length ? `### 食材\n${ingredients.map(item => `- ${item}`).join('\n')}` : '',
      steps.length ? `### 做法步骤\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : '',
      nutritionTips.length ? `### 营养提示\n${nutritionTips.map(item => `- ${item}`).join('\n')}` : '',
      cautions.length ? `### 注意事项\n${cautions.map(item => `- ${item}`).join('\n')}` : ''
    ].filter(Boolean).join('\n\n');
  }

  return [
    meal.dishName ? `## ${meal.dishName}` : '',
    ingredients.length ? `### Ingredients\n${ingredients.map(item => `- ${item}`).join('\n')}` : '',
    steps.length ? `### Cooking steps\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : '',
    nutritionTips.length ? `### Nutrition tips\n${nutritionTips.map(item => `- ${item}`).join('\n')}` : '',
    cautions.length ? `### Cautions\n${cautions.map(item => `- ${item}`).join('\n')}` : ''
  ].filter(Boolean).join('\n\n');
}

function normalizeGeneratedMeal(meal: GeneratedMealInput, language: 'zh' | 'en', fallbackMealType: MealType) {
  const ingredients = toStringArray(meal.ingredients);
  return {
    mealType: normalizeMealType(meal.mealType, fallbackMealType),
    dishName: String(meal.dishName || '').trim(),
    ingredients,
    tutorial: buildGeneratedTutorial(meal, language),
    imageData: meal.imageData,
    imageDataList: meal.imageDataList
  };
}

function normalizeGeneratedMeals(meals: GeneratedMealInput[], language: 'zh' | 'en') {
  const fallbackMealSlots = getDailyMealSlots(getBabyProfile());
  return meals
    .map((meal, index) => normalizeGeneratedMeal(meal, language, fallbackMealSlots[index] || mealTypes[index % mealTypes.length] || 'breakfast'))
    .filter(meal => meal.dishName);
}

function normalizeGeneratedRecipeDraft(meal: GeneratedMealInput, fallbackMealType: MealType | 'any') {
  const detectedMealType = detectMealTypeIntent(String(meal.mealType || ''));
  const mealType: MealType | 'any' = fallbackMealType === 'any'
    ? detectedMealType || 'any'
    : fallbackMealType;

  return {
    dishName: String(meal.dishName || '').trim(),
    mealType,
    ingredients: toStringArray(meal.ingredients),
    steps: toStringArray(meal.steps),
    nutritionTips: toStringArray(meal.nutritionTips),
    cautions: toStringArray(meal.cautions),
    audience: toStringArray(meal.audience)
  };
}

export async function generateDailyPlan(date: string, language: 'zh' | 'en', refreshSeed = 0) {
  if (!shouldUseAI()) {
    return generateLocalDailyPlan(date, refreshSeed);
  }

  const { likes, dislikes, allergies, rejected, eaten } = await getMealContext();
  const langInstruction = language === 'zh' ? 'The response MUST be in Chinese (Simplified).' : 'The response MUST be in English.';
  const profile = getBabyProfile();
  const profileDescription = getProfileDescription(profile);
  const mealStructurePrompt = getMealStructurePrompt(profile);
  const specialDietPrompt = getHealthProfilePrompt(profile);
  const tastePreferencePrompt = getTastePreferencePrompt(getTastePreferences());
  const customRecipes = await db.customRecipes.limit(20).toArray();
  const customRecipeNames = customRecipes.map(item => item.dishName).filter(Boolean);

  const prompt = `
Generate a healthy daily meal plan for ${profileDescription} for the date ${date}.
Variation token: ${refreshSeed}. Use it to provide a meaningfully different set when regenerating.
The user has the following preferences:
- Likes: ${likes.join(', ') || 'None specified'}
- Dislikes: ${dislikes.join(', ') || 'None specified'}
- Allergies: ${allergies.join(', ') || 'None specified'}

Special dietary constraints:
${specialDietPrompt}

Cuisine and flavor preferences:
${tastePreferencePrompt}

Meal structure and portion guidance:
${mealStructurePrompt}

Recently disliked meals (avoid these or similar): ${rejected.join(', ') || 'None'}
Recently liked meals (use as preference signals, but don't repeat exactly): ${eaten.join(', ') || 'None'}
User's saved custom recipes (optional inspiration if appropriate): ${customRecipeNames.join(', ') || 'None'}

Requirements:
- Meals must be healthy, low in sodium and sugar, suitable for the target people, and nutritionally balanced.
- Prefer common everyday ingredients that are easy to buy in ordinary markets or supermarkets.
- Avoid rare, expensive, imported, seasonal-only, or hard-to-buy ingredients unless the user explicitly asks for them.
- Follow cuisine and flavor preferences when possible, but keep the meals practical and healthy.
- Respect special dietary constraints when selecting ingredients, seasonings, portions, and cooking methods.
- Keep medical guidance conservative and food-focused. Do not claim treatment, cure, or diagnosis.
- For infants, provide 4 meal entries: breakfast, lunch, snack, dinner.
- For adults or elderly people, provide breakfast and a people-count-aware number of separate lunch/dinner entries. Use 1-2 lunch entries and 1-2 dinner entries for 1 person, 3 entries for 2 people, and 4 entries for 3+ people. Do not include snack by default. Lunch and dinner entries must each be one dish or one soup only, not a combined meal set.
- For 1 person, a single balanced dish is acceptable; one dish plus one soup is also acceptable. Do not force two dishes and one soup.
- Each lunch or dinner dish must be a separate JSON object with its own dishName, ingredients, steps, nutritionTips, and cautions.
- Do not put "一荤一素", "两菜一汤", "三菜一汤", "家常午餐", "均衡晚餐", or multiple dish names in one dishName.
- Each meal must include complete recipe details because the generated menu will be saved locally and viewed later without another AI call.
- For each meal, provide these fixed JSON fields: mealType, dishName, ingredients, steps, nutritionTips, cautions.
- Every JSON string value must be single-line text. Do not put raw line breaks inside any string value.
- ingredients must contain 3-6 concise items.
- steps must contain 3-4 short practical cooking steps, one action per item.
- nutritionTips must contain exactly 1 short nutrition note.
- cautions must contain exactly 1 short safety, allergy, texture, or serving note.
- Use user/target-people wording. Do not say baby or toddler unless the target group is infant.
- The response MUST be a valid JSON object matching the requested schema.
- ${langInstruction}
  `;

  try {
    if (getAiSettings().provider === 'shared' || getAiSettings().provider === 'qwen') {
      const content = await (getAiSettings().provider === 'shared' ? sharedChat(prompt, true) : qwenChat(prompt, true));
      const data = parseJsonObject<{ meals?: GeneratedMealInput[] }>(content, 'Qwen daily meal plan');
      if (!data) return generateAiFallbackDailyPlan(date, refreshSeed);
      const meals = normalizeGeneratedMeals(data.meals || [], language);
      return meals.length ? meals : generateAiFallbackDailyPlan(date, refreshSeed);
    }

    const { Type } = await loadGoogleGenAI();
    const ai = await getAI();
    const response = await withTimeout(ai.models.generateContent({
      model: getAiSettings().model,
      contents: prompt,
      config: {
        temperature: 0.6,
        maxOutputTokens: GEMINI_DAILY_MAX_TOKENS,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            meals: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  mealType: { type: Type.STRING, description: 'breakfast, lunch, snack, or dinner' },
                  dishName: { type: Type.STRING },
                  ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
                  steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  nutritionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                  cautions: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ['mealType', 'dishName', 'ingredients', 'steps', 'nutritionTips', 'cautions']
              }
            }
          },
          required: ['meals']
        }
      }
    }));

    const data = parseJsonObject<{ meals?: GeneratedMealInput[] }>(response.text || '{}', 'Google daily meal plan');
    if (!data) return generateAiFallbackDailyPlan(date, refreshSeed);
    const meals = normalizeGeneratedMeals(data.meals || [], language);
    return meals.length ? meals : generateAiFallbackDailyPlan(date, refreshSeed);
  } catch (e) {
    if (e instanceof Error && e.message === 'AI request timed out') {
      console.warn('AI meal plan timed out; using local fallback.');
    } else {
      console.error('Failed to generate AI meal plan', e);
    }
    return generateAiFallbackDailyPlan(date, refreshSeed);
  }
}

export async function generateSingleMeal(date: string, mealType: string, language: 'zh' | 'en', excludedDishNames: string[] = []) {
  if (!shouldUseAI()) {
    return generateLocalSingleMeal(mealType, date, excludedDishNames);
  }

  const { likes, dislikes, allergies, rejected, eaten } = await getMealContext();
  const langInstruction = language === 'zh' ? 'The response MUST be in Chinese (Simplified).' : 'The response MUST be in English.';
  const profile = getBabyProfile();
  const profileDescription = getProfileDescription(profile);
  const mealStructurePrompt = getMealStructurePrompt(profile);
  const specialDietPrompt = getHealthProfilePrompt(profile);
  const tastePreferencePrompt = getTastePreferencePrompt(getTastePreferences());
  const customRecipes = await db.customRecipes.limit(20).toArray();
  const customRecipeNames = customRecipes.map(item => item.dishName).filter(Boolean);

  const prompt = `
Generate a healthy ${mealType} for ${profileDescription} for the date ${date}.
The user has the following preferences:
- Likes: ${likes.join(', ') || 'None specified'}
- Dislikes: ${dislikes.join(', ') || 'None specified'}
- Allergies: ${allergies.join(', ') || 'None specified'}

Special dietary constraints:
${specialDietPrompt}

Cuisine and flavor preferences:
${tastePreferencePrompt}

Meal structure and portion guidance:
${mealStructurePrompt}

Recently disliked meals (avoid these or similar): ${rejected.join(', ') || 'None'}
Recently liked meals (use as preference signals, but don't repeat exactly): ${eaten.join(', ') || 'None'}
User's saved custom recipes (optional inspiration if appropriate): ${customRecipeNames.join(', ') || 'None'}
Already planned today (do not repeat): ${excludedDishNames.join(', ') || 'None'}

Requirements:
- Meals must be healthy, low in sodium and sugar, suitable for the target people, and nutritionally balanced.
- Prefer common everyday ingredients that are easy to buy in ordinary markets or supermarkets.
- Avoid rare, expensive, imported, seasonal-only, or hard-to-buy ingredients unless the user explicitly asks for them.
- Follow cuisine and flavor preferences when possible, but keep the meal practical and healthy.
- Respect special dietary constraints when selecting ingredients, seasonings, portions, and cooking methods.
- Keep medical guidance conservative and food-focused. Do not claim treatment, cure, or diagnosis.
- Include complete recipe details because the generated menu will be saved locally and viewed later without another AI call.
- Provide these fixed JSON fields: mealType, dishName, ingredients, steps, nutritionTips, cautions.
- Every JSON string value must be single-line text. Do not put raw line breaks inside any string value.
- ingredients must contain 3-6 concise items.
- steps must contain 3-4 short practical cooking steps, one action per item.
- nutritionTips must contain exactly 1 short nutrition note.
- cautions must contain exactly 1 short safety, allergy, texture, or serving note.
- Use user/target-people wording. Do not say baby or toddler unless the target group is infant.
- The response MUST be a valid JSON object matching the requested schema.
- ${langInstruction}
  `;

  try {
    if (getAiSettings().provider === 'shared' || getAiSettings().provider === 'qwen') {
      const content = await (getAiSettings().provider === 'shared' ? sharedChat(prompt, true) : qwenChat(prompt, true));
      const meal = parseJsonObject<GeneratedMealInput>(content, 'Qwen single meal');
      if (!meal) return generateLocalSingleMeal(mealType, date, excludedDishNames);
      return normalizeGeneratedMeal(meal, language, normalizeMealType(meal.mealType, mealType.toLowerCase() as MealType));
    }

    const { Type } = await loadGoogleGenAI();
    const ai = await getAI();
    const response = await withTimeout(ai.models.generateContent({
      model: getAiSettings().model,
      contents: prompt,
      config: {
        temperature: 0.6,
        maxOutputTokens: GEMINI_SINGLE_MAX_TOKENS,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mealType: { type: Type.STRING },
            dishName: { type: Type.STRING },
            ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
            steps: { type: Type.ARRAY, items: { type: Type.STRING } },
            nutritionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
            cautions: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ['mealType', 'dishName', 'ingredients', 'steps', 'nutritionTips', 'cautions']
        }
      }
    }));

    const meal = parseJsonObject<GeneratedMealInput>(response.text || '{}', 'Google single meal');
    if (!meal) return generateLocalSingleMeal(mealType, date, excludedDishNames);
    return normalizeGeneratedMeal(meal, language, normalizeMealType(meal.mealType, mealType.toLowerCase() as MealType));
  } catch (e) {
    console.error('Failed to parse single meal JSON', e);
    return generateLocalSingleMeal(mealType, date, excludedDishNames);
  }
}

export async function generateCustomRecipeDraft(options: {
  language: 'zh' | 'en';
  mode: 'direct' | 'ingredients';
  mealType?: MealType | 'any';
  dishName?: string;
  ingredients?: string[];
  note?: string;
}) {
  if (!shouldUseAI()) {
    throw new Error('AI is not enabled');
  }

  const langInstruction = options.language === 'zh' ? 'The response MUST be in Chinese (Simplified).' : 'The response MUST be in English.';
  const profile = getBabyProfile();
  const profileDescription = getProfileDescription(profile);
  const specialDietPrompt = getHealthProfilePrompt(profile);
  const tastePreferencePrompt = getTastePreferencePrompt(getTastePreferences());
  const ingredientText = options.ingredients?.length ? options.ingredients.join(', ') : 'None specified';
  const requestedMealType = options.mealType && options.mealType !== 'any'
    ? options.mealType
    : detectMealTypeIntent([options.note, options.dishName, ingredientText].filter(Boolean).join(' ')) || 'any';
  const mealTypeText = getMealTypeInstruction(requestedMealType, options.language);
  const modeInstruction = options.mode === 'ingredients'
    ? `Create a recipe mainly using these ingredients: ${ingredientText}. You may add only small common pantry ingredients if necessary.`
    : 'Create a complete recipe idea from scratch.';

  const prompt = `
Generate one healthy custom recipe draft for ${profileDescription}.
Meal type preference / 餐次偏好: ${mealTypeText}
Existing dish name, if any: ${options.dishName || 'None specified'}.
Extra user note: ${options.note || 'None specified'}.
${modeInstruction}

Special dietary constraints:
${specialDietPrompt}

Cuisine and flavor preferences:
${tastePreferencePrompt}

Requirements:
- Return one recipe only.
- If the meal type preference is breakfast, lunch, snack, or dinner, the JSON mealType MUST exactly equal that value.
- If the user note mentions 早餐/午餐/中餐/中饭/晚餐/加餐 or breakfast/lunch/dinner/snack, honor that meal type.
- The recipe must be practical for home cooking and suitable for the target people.
- Prefer common everyday ingredients that are easy to buy in ordinary markets or supermarkets.
- Avoid rare, expensive, imported, seasonal-only, or hard-to-buy ingredients unless the user explicitly asks for them.
- Follow cuisine and flavor preferences when possible, but keep the recipe practical and healthy.
- Avoid added salt and sugar where possible.
- Respect special dietary constraints when selecting ingredients, seasonings, portions, and cooking methods.
- Keep medical guidance conservative and food-focused. Do not claim treatment, cure, or diagnosis.
- Provide these fixed JSON fields: mealType, dishName, ingredients, steps, nutritionTips, cautions, audience.
- Every JSON string value must be single-line text. Do not put raw line breaks inside any string value.
- ingredients must contain 3-6 concise items.
- steps must contain 3-4 short practical cooking steps, one action per item.
- nutritionTips must contain exactly 1 short note.
- cautions must contain exactly 1 safety, allergy, texture, or serving note.
- audience must contain 1-2 suitable people labels.
- Use user/target-people wording. Do not say baby or toddler unless the target group is infant.
- The response MUST be a valid JSON object matching the requested schema.
- ${langInstruction}
  `;

  if (getAiSettings().provider === 'shared' || getAiSettings().provider === 'qwen') {
    const content = await (getAiSettings().provider === 'shared' ? sharedChat(prompt, true) : qwenChat(prompt, true));
    const meal = parseJsonObject<GeneratedMealInput>(content, 'Qwen custom recipe draft');
    if (!meal) throw new Error('AI returned invalid JSON');
    return normalizeGeneratedRecipeDraft(meal, requestedMealType);
  }

  const { Type } = await loadGoogleGenAI();
  const ai = await getAI();
  const response = await withTimeout(ai.models.generateContent({
    model: getAiSettings().model,
    contents: prompt,
    config: {
      temperature: 0.6,
      maxOutputTokens: GEMINI_SINGLE_MAX_TOKENS,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          mealType: { type: Type.STRING },
          dishName: { type: Type.STRING },
          ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
          steps: { type: Type.ARRAY, items: { type: Type.STRING } },
          nutritionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
          cautions: { type: Type.ARRAY, items: { type: Type.STRING } },
          audience: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ['mealType', 'dishName', 'ingredients', 'steps', 'nutritionTips', 'cautions', 'audience']
      }
    }
  }));

  const meal = parseJsonObject<GeneratedMealInput>(response.text || '{}', 'Google custom recipe draft');
  if (!meal) throw new Error('AI returned invalid JSON');
  return normalizeGeneratedRecipeDraft(meal, requestedMealType);
}

export async function generateAudio(text: string, language: 'zh' | 'en') {
  if (!shouldUseAI() || getAiSettings().provider !== 'google') {
    return null;
  }

  try {
    const voiceName = language === 'zh' ? 'Aoede' : 'Kore';
    const ai = await getAI();
    const response = await withTimeout(ai.models.generateContent({
      model: 'gemini-2.5-flash-preview-tts',
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName }
          }
        }
      }
    }), 25000);

    const base64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    return base64 ? `data:audio/wav;base64,${base64}` : null;
  } catch (e) {
    console.error('Failed to generate audio', e);
    return null;
  }
}

export async function generateTutorial(dishName: string, ingredients: string[], language: 'zh' | 'en') {
  const localRecipe = findLocalRecipe(dishName);
  if (localRecipe) {
    return localRecipe.tutorial;
  }

  if (!shouldUseAI()) {
    return language === 'zh'
      ? `## ${dishName}\n\n### 食材\n${ingredients.map(item => `- ${item}`).join('\n')}\n\n### 做法步骤\n1. 将食材清洗干净并处理成适合入口的大小。\n2. 使用蒸、煮、炖等清淡方式烹饪至充分熟透。\n3. 根据咀嚼能力调整软硬度和颗粒大小，放温后食用。\n\n### 营养提示\n- 保持主食、蛋白质和蔬菜的搭配。\n\n### 注意事项\n- 避免额外添加盐和糖，注意过敏食材。`
      : `## ${dishName}\n\n### Ingredients\n${ingredients.map(item => `- ${item}`).join('\n')}\n\n### Cooking steps\n1. Wash and prepare ingredients into a suitable serving size.\n2. Cook thoroughly with gentle methods such as steaming, boiling, or stewing.\n3. Adjust texture and portion size for chewing ability, then serve warm.\n\n### Nutrition tips\n- Keep a balanced mix of carbohydrates, protein, and vegetables.\n\n### Cautions\n- Avoid added salt and sugar, and check allergy risks.`;
  }

  const langInstruction = language === 'zh' ? 'The tutorial MUST be written in Chinese (Simplified).' : 'The tutorial MUST be written in English.';
  const profile = getBabyProfile();
  const profileDescription = getProfileDescription(profile);
  const specialDietPrompt = getHealthProfilePrompt(profile);
  const tastePreferencePrompt = getTastePreferencePrompt(getTastePreferences());

  const prompt = `
Provide a detailed, step-by-step cooking tutorial for ${profileDescription}: "${dishName}".
Main ingredients: ${ingredients.join(', ')}.

Special dietary constraints:
${specialDietPrompt}

Cuisine and flavor preferences:
${tastePreferencePrompt}

Requirements:
- The cooking method must be healthy (e.g., steaming, boiling, light sautéing).
- Ensure the texture is appropriate for the target people.
- Prefer common everyday ingredients and practical home cooking steps.
- Follow cuisine and flavor preferences when suggesting seasonings or variations.
- Respect special dietary constraints when selecting seasonings, portion notes, and cautions.
- Keep medical guidance conservative and food-focused. Do not claim treatment, cure, or diagnosis.
- Mention any specific prep steps for the user group (e.g., cutting grapes in half, removing bones).
- Do not use added salt or sugar.
- Start with the recipe title as a level 2 Markdown heading.
- Format as Markdown with these exact sections after the title: Ingredients, Cooking steps, Nutrition tips, Cautions. Use the Chinese section names 食材, 做法步骤, 营养提示, 注意事项 when writing in Chinese.
- ${langInstruction}
  `;

  if (getAiSettings().provider === 'shared' || getAiSettings().provider === 'qwen') {
    return getAiSettings().provider === 'shared' ? sharedChat(prompt) : qwenChat(prompt);
  }

  const ai = await getAI();
  const response = await withTimeout(ai.models.generateContent({
    model: getAiSettings().model,
    contents: prompt,
    config: {
      temperature: 0.6,
      maxOutputTokens: GEMINI_TEXT_MAX_TOKENS
    }
  }));

  return response.text || '';
}

export async function generateReport(timeframe: 'daily' | 'weekly' | 'monthly', history: any[], language: 'zh' | 'en') {
  if (!shouldUseAI()) {
    return generateLocalReport(history, language);
  }

  const periodLabel = timeframe === 'monthly' ? '30 days' : timeframe === 'weekly' ? '7 days' : 'day';

  const langInstruction = language === 'zh' ? 'The report MUST be written in Chinese (Simplified).' : 'The report MUST be in English.';
  const profile = getBabyProfile();
  const profileDescription = getProfileDescription(profile);
  const specialDietPrompt = getHealthProfilePrompt(profile);
  const tastePreferencePrompt = getTastePreferencePrompt(getTastePreferences());

  const compactHistory = history.map(item => ({
    date: item.date,
    mealType: item.mealType,
    dishName: item.dishName,
    status: item.status,
    ingredients: item.ingredients
  }));

  const prompt = `
Analyze the following meal history for ${profileDescription} over the past ${periodLabel} and provide a summary report.
Status meaning: status "eaten" means the user liked the dish, status "rejected" means the user disliked the dish, status "partial" means neutral or partly liked. Treat these as preference feedback, not literal eating amount.
Special dietary constraints:
${specialDietPrompt}

Cuisine and flavor preferences:
${tastePreferencePrompt}

History:
${JSON.stringify(compactHistory)}

Provide:
1. A summary of their preference patterns (what they liked, disliked, or felt neutral about).
2. Nutritional insights (are they getting enough variety?).
3. Smart adjustments for future meals based on liked and disliked dishes.
4. Target-group-specific advice: infant reports must focus on texture and safety; adult reports should focus on balanced nutrition and routine; elderly reports should focus on digestibility, protein, calcium, fiber, hydration, and lower sodium.
5. If special dietary constraints are present, include conservative food-focused adjustments without making medical claims.
6. If cuisine and flavor preferences are present, suggest practical ways to keep variety while using common everyday ingredients.
Use user/target-people wording. Do not assume the user is an infant unless the profile says infant.
Format as Markdown. Keep the entire report concise: no more than 250 Chinese characters or 120 English words. Use at most 4 short bullet points, with one practical suggestion each.
- ${langInstruction}
  `;

  if (getAiSettings().provider === 'shared' || getAiSettings().provider === 'qwen') {
    return getAiSettings().provider === 'shared' ? sharedChat(prompt) : qwenChat(prompt);
  }

  const ai = await getAI();
  const response = await withTimeout(ai.models.generateContent({
    model: getAiSettings().model,
    contents: prompt,
    config: {
      temperature: 0.6,
      maxOutputTokens: GEMINI_TEXT_MAX_TOKENS
    }
  }));

  return response.text || '';
}

export async function testAiConnection(override?: Partial<AiSettings>) {
  const current = getAiSettings();
  const target: AiSettings = {
    enabled: true,
    provider: override?.provider || current.provider,
    apiKey: normalizeApiKey(override?.apiKey ?? current.apiKey),
    model: normalizeModel(override?.provider || current.provider, override?.model ?? current.model)
  };

  if (target.provider !== 'shared' && !target.apiKey) {
    throw new Error('Missing API Key');
  }

  const startedAt = Date.now();
  if (target.provider === 'shared') {
    await sharedChat('Reply with OK.', false, override?.model);
    return { ok: true, model: getAiSettings().model || target.model || 'shared', latencyMs: Date.now() - startedAt };
  }
  if (target.provider === 'qwen') {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(new Error('AI request timed out')), 15000);
    try {
      const response = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.apiKey}`
        },
        body: JSON.stringify({
          model: target.model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 16
        })
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}${text ? `: ${text.slice(0, 160)}` : ''}`);
      }
      return { ok: true, model: target.model, latencyMs: Date.now() - startedAt };
    } finally {
      window.clearTimeout(timer);
    }
  }

  const { GoogleGenAI } = await loadGoogleGenAI();
  const ai = new GoogleGenAI({ apiKey: target.apiKey });
  await withTimeout(ai.models.generateContent({
    model: target.model,
    contents: 'Reply with OK.',
    config: { maxOutputTokens: 16 }
  }), 15000);

  return { ok: true, model: target.model, latencyMs: Date.now() - startedAt };
}

