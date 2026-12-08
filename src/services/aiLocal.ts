import { CustomRecipe, db } from '../db';
import { adultLocalRecipes } from '../data/adultLocalRecipes';
import { localRecipes, type LocalRecipe, type MealType } from '../data/localRecipes';
import { normalizeUserProfile, type UserProfile } from '../profile';
import { getLocalDateDaysAgo } from '../utils/date';
import { getBabyProfile, getDailyMealSlots, mealTypes } from './aiConfig';

function scoreRecipe(
  recipe: { dishName: string; ingredients: string[] },
  likes: string[],
  dislikes: string[],
  allergies: string[],
  rejected: string[],
  eaten: string[]
) {
  const content = `${recipe.dishName} ${recipe.ingredients.join(' ')}`.toLowerCase();
  if (allergies.some(item => content.includes(item.toLowerCase()))) return -1000;
  if (dislikes.some(item => content.includes(item.toLowerCase()))) return -100;

  let score = 0;
  score += likes.filter(item => content.includes(item.toLowerCase())).length * 8;
  if (rejected.includes(recipe.dishName)) score -= 20;
  if (eaten.includes(recipe.dishName)) score -= 8;
  return score;
}

function pickLocalMeal(
  type: MealType,
  seed: number,
  likes: string[],
  dislikes: string[],
  allergies: string[],
  rejected: string[],
  eaten: string[]
) {
  const recipes = [...localRecipes[type]].sort((a, b) => {
    const scoreDiff = scoreRecipe(b, likes, dislikes, allergies, rejected, eaten) - scoreRecipe(a, likes, dislikes, allergies, rejected, eaten);
    if (scoreDiff !== 0) return scoreDiff;
    return a.dishName.localeCompare(b.dishName, 'zh-CN');
  });

  const viableRecipes = recipes.filter(recipe => scoreRecipe(recipe, likes, dislikes, allergies, rejected, eaten) > -1000);
  const pool = viableRecipes.length ? viableRecipes : recipes;
  return pool[seed % pool.length];
}

function buildCustomTutorial(recipe: CustomRecipe) {
  const steps = (recipe.tutorial || '')
    .split('\n')
    .map(step => step.trim())
    .filter(Boolean);
  const nutritionTips = recipe.nutritionTips || recipe.tags || [];
  const cautions = recipe.cautions || [];

  return [
    `## ${recipe.dishName}`,
    recipe.ingredients?.length ? `### 食材\n${recipe.ingredients.map(item => `- ${item}`).join('\n')}` : '',
    steps.length ? `### 做法步骤\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : '',
    nutritionTips.length ? `### 营养提示\n${nutritionTips.map(item => `- ${item}`).join('\n')}` : '',
    cautions.length ? `### 注意事项\n${cautions.map(item => `- ${item}`).join('\n')}` : ''
  ].filter(Boolean).join('\n\n');
}

function customRecipeToLocal(recipe: CustomRecipe, mealType: MealType) {
  return {
    mealType,
    dishName: recipe.dishName,
    ingredients: recipe.ingredients || [],
    tutorial: buildCustomTutorial(recipe),
    imageData: recipe.imageData || recipe.imageDataList?.[0],
    imageDataList: recipe.imageDataList || (recipe.imageData ? [recipe.imageData] : [])
  };
}

function getLocalRecipePool(type: MealType, profile: UserProfile) {
  return profile.targetGroup === 'infant' ? localRecipes[type] : adultLocalRecipes[type];
}

function adaptRecipeForProfile(
  recipe: LocalRecipe & { imageData?: string; imageDataList?: string[] },
  profile: UserProfile
) {
  if (profile.targetGroup === 'infant') return recipe;

  const peopleCount = Math.max(1, profile.peopleCount || 1);
  const targetNote = profile.targetGroup === 'elderly'
    ? '老年人餐食建议软烂易嚼、少油少盐。'
    : '成人午晚餐按正餐结构搭配，每张卡片只保留一道菜或一份汤。';
  const servingNote = `按 ${peopleCount} 人准备。`;

  return {
    ...recipe,
    ingredients: recipe.ingredients.map(item => item.replace(/\/人/g, peopleCount > 1 ? ` x ${peopleCount}人` : '')),
    tutorial: `${recipe.tutorial}\n\n## 份量说明\n${servingNote}${targetNote}`
  };
}

async function pickMeal(
  type: MealType,
  seed: number,
  likes: string[],
  dislikes: string[],
  allergies: string[],
  rejected: string[],
  eaten: string[],
  excluded: string[] = []
) {
  const profile = getBabyProfile();
  const customRecipes = await db.customRecipes
    .filter(recipe => !recipe.mealType || recipe.mealType === 'any' || recipe.mealType === type)
    .toArray();
  const localPool = getLocalRecipePool(type, profile);
  const customPool = customRecipes.map(recipe => customRecipeToLocal(recipe, type));
  const recipes = [...customPool, ...localPool].sort((a, b) => {
    const scoreDiff = scoreRecipe(b, likes, dislikes, allergies, rejected, eaten) - scoreRecipe(a, likes, dislikes, allergies, rejected, eaten);
    if (scoreDiff !== 0) return scoreDiff;
    return a.dishName.localeCompare(b.dishName, 'zh-CN');
  });
  const viableRecipes = recipes.filter(recipe => scoreRecipe(recipe, likes, dislikes, allergies, rejected, eaten) > -1000);
  const basePool = viableRecipes.length ? viableRecipes : recipes;
  const uniquePool = basePool.filter(recipe => !excluded.includes(recipe.dishName));
  const pool = uniquePool.length ? uniquePool : basePool;
  const picked = pool[seed % pool.length] || pickLocalMeal(type, seed, likes, dislikes, allergies, rejected, eaten);
  return adaptRecipeForProfile(picked, profile);
}

export async function getMealContext() {
  const prefs = await db.preferences.toArray();
  const likes = prefs.filter(p => p.type === 'like').map(p => p.item);
  const dislikes = prefs.filter(p => p.type === 'dislike').map(p => p.item);
  const allergies = prefs.filter(p => p.type === 'allergy').map(p => p.item);

  const threeDaysAgo = getLocalDateDaysAgo(2);
  const recentHistory = await db.mealHistory.where('date').aboveOrEqual(threeDaysAgo).toArray();

  const rejected = recentHistory.filter(h => h.status === 'rejected').map(h => h.dishName);
  const eaten = recentHistory.filter(h => h.status === 'eaten').map(h => h.dishName);

  return { likes, dislikes, allergies, rejected, eaten };
}

export async function generateLocalDailyPlan(date: string, refreshSeed = 0) {
  const { likes, dislikes, allergies, rejected, eaten } = await getMealContext();
  const seedBase = date.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) + refreshSeed;
  const profile = getBabyProfile();
  const mealSlots = getDailyMealSlots(profile);

  const usedDishNames: string[] = [];
  const meals = [];

  for (const [index, mealType] of mealSlots.entries()) {
    const recipe = await pickMeal(mealType, seedBase + index, likes, dislikes, allergies, rejected, eaten, usedDishNames);
    usedDishNames.push(recipe.dishName);
    meals.push({
      mealType: recipe.mealType,
      dishName: recipe.dishName,
      ingredients: recipe.ingredients,
      tutorial: recipe.tutorial,
      imageData: (recipe as any).imageData,
      imageDataList: (recipe as any).imageDataList
    });
  }

  return meals;
}

export async function generateAiFallbackDailyPlan(date: string, refreshSeed = 0) {
  const meals = await generateLocalDailyPlan(date, refreshSeed);
  (meals as any).__aiFallback = true;
  return meals;
}

export async function generateLocalSingleMeal(mealType: string, date: string, excludedDishNames: string[] = []) {
  const normalizedType = mealType.toLowerCase() as MealType;
  if (!mealTypes.includes(normalizedType)) return null;

  const { likes, dislikes, allergies, rejected, eaten } = await getMealContext();
  const seed = date.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) + Date.now();
  const recipe = await pickMeal(normalizedType, seed, likes, dislikes, allergies, rejected, eaten, excludedDishNames);

  return {
    mealType: recipe.mealType,
    dishName: recipe.dishName,
    ingredients: recipe.ingredients,
    tutorial: recipe.tutorial,
    imageData: (recipe as any).imageData,
    imageDataList: (recipe as any).imageDataList
  };
}

export function generateLocalReport(history: any[], language: 'zh' | 'en') {
  const liked = history.filter(item => item.status === 'eaten');
  const disliked = history.filter(item => item.status === 'rejected');
  const partial = history.filter(item => item.status === 'partial');
  const total = history.length || 1;
  const preferenceRate = Math.round((liked.length / total) * 100);
  const normalizedProfile = normalizeUserProfile(getBabyProfile());
  const target = normalizedProfile.targetGroup;

  if (language === 'zh') {
    const advice = target === 'elderly'
      ? '优先关注易消化、优质蛋白、钙和膳食纤维的搭配，减少高盐高油食物。对不喜欢的菜品，可以调整软硬度、温度和调味强度，让餐食更容易入口。'
      : target === 'adult'
        ? '优先关注主食、蛋白质、蔬菜和健康脂肪的均衡，结合实际作息控制餐量。对不喜欢的菜品，可以调整烹饪方式、口味层次或替换相近食材。'
        : '优先保留宝宝喜欢的软饭、粥、面和蒸煮类食物。对不喜欢的菜品，可以更换相近食材或改变形态，比如从块状改成泥状、从单一蔬菜改成粥饭搭配。';
    const nextPlan = target === 'elderly'
      ? '下一次餐单建议保持少油少盐、蛋白质充足、蔬菜柔软易嚼，并减少近期不喜欢的菜名或相近做法。'
      : target === 'adult'
        ? '下一次餐单建议保持主食、蛋白质和蔬菜的组合，结合喜欢的口味增加变化，并减少近期不喜欢的菜名或相近做法。'
        : '继续保持主食、蛋白质和蔬菜的组合，注意食材大小和软硬度，并减少近期不喜欢的菜名或相近做法。';

    return `## 喜好概览

- 记录餐数：${history.length}
- 喜欢：${liked.length}
- 一般：${partial.length}
- 不喜欢：${disliked.length}
- 喜欢占比：${preferenceRate}%

## 调整建议

${advice}

## 下次餐单思路

${nextPlan}`;
  }

  const advice = target === 'elderly'
    ? 'Prioritize easy-to-digest meals with quality protein, calcium, fiber, and lower sodium. For disliked meals, adjust texture, temperature, and seasoning intensity.'
    : target === 'adult'
      ? 'Prioritize balanced meals with carbohydrates, protein, vegetables, and healthy fats. For disliked meals, adjust cooking methods, flavor balance, or use similar ingredients.'
      : 'Keep soft rice, porridge, noodles, steamed dishes, and foods with liked history. For disliked meals, try similar ingredients in a softer texture or a different format.';
  const nextPlan = target === 'elderly'
    ? 'Keep meals lower in oil and sodium, with enough protein and soft vegetables, while reducing recently disliked dishes.'
    : target === 'adult'
      ? 'Keep pairing carbohydrates, protein, and vegetables with more variety, while reducing recently disliked dishes.'
      : 'Keep pairing carbohydrates, protein, and vegetables while paying attention to texture, serving size, and recently disliked dishes.';

  return `## Preference Overview

- Records: ${history.length}
- Liked: ${liked.length}
- Neutral: ${partial.length}
- Disliked: ${disliked.length}
- Liked share: ${preferenceRate}%

## Suggestions

${advice}

## Next Plan

${nextPlan}`;
}
