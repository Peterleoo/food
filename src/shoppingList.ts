import type { MealHistory } from './db';
import { normalizeUserProfile, type UserProfile } from './profile';

export type ShoppingListItem = {
  name: string;
  amount: string;
  category: ShoppingCategory;
  dishes: string[];
};

type Unit = '份' | '把' | '个' | '根' | '包' | '盒' | '袋' | '适量';
export type ShoppingCategory = 'vegetables' | 'meat' | 'fruit' | 'staple' | 'eggDairy' | 'soy' | 'other';

type IngredientRule = {
  pattern: RegExp;
  name?: string;
  unit: Unit;
  base: number;
  category: ShoppingCategory;
};

const ingredientRules: IngredientRule[] = [
  { pattern: /^(鸡蛋|土鸡蛋|蛋液)$/, name: '鸡蛋', unit: '个', base: 1, category: 'eggDairy' },
  { pattern: /(鸭蛋|鹌鹑蛋|鹅蛋|咸鸭蛋|皮蛋)/, unit: '个', base: 1, category: 'eggDairy' },
  { pattern: /^(大米|米饭|软米饭|米)$/, name: '大米', unit: '袋', base: 0.25, category: 'staple' },
  { pattern: /(糙米|小米|黑米|紫米|糯米|藜麦)/, unit: '袋', base: 0.25, category: 'staple' },
  { pattern: /(面条|细面|宝宝面|意面|挂面|乌冬|米粉|河粉|米线|全麦面包|吐司|面包|馒头|饺子皮|馄饨皮)/, unit: '包', base: 0.5, category: 'staple' },
  { pattern: /(面粉|燕麦|麦片)/, unit: '袋', base: 0.25, category: 'staple' },
  { pattern: /(牛奶|酸奶|原味酸奶|奶酪|黄油)/, unit: '盒', base: 0.5, category: 'eggDairy' },
  { pattern: /(豆浆)/, unit: '盒', base: 0.5, category: 'soy' },
  { pattern: /(鸡胸肉|鸡肉|鸡腿|牛肉|瘦肉|猪肉|排骨|里脊|肉末|鱼肉|鲈鱼|鲫鱼|鲤鱼|草鱼|龙利鱼|巴沙鱼|三文鱼|鳕鱼|带鱼|虾仁|虾|海鲜)/, unit: '份', base: 0.5, category: 'meat' },
  { pattern: /(豆腐|嫩豆腐|老豆腐|内酯豆腐|豆干|千张|腐竹)/, unit: '盒', base: 0.5, category: 'soy' },
  { pattern: /(西兰花|菜花|菠菜|青菜|小白菜|油菜|生菜|油麦菜|娃娃菜|白菜|芹菜|水芹|芦笋|空心菜|茼蒿|韭菜)/, unit: '把', base: 0.5, category: 'vegetables' },
  { pattern: /(土豆|红薯|紫薯|南瓜|冬瓜|丝瓜|苦瓜|山药|莲藕|芋头|茄子|青椒|彩椒|西葫芦|角瓜|豌豆|毛豆|四季豆|豆角)/, unit: '份', base: 0.5, category: 'vegetables' },
  { pattern: /(胡萝卜|白萝卜|水萝卜|黄瓜|玉米)/, unit: '根', base: 0.5, category: 'vegetables' },
  { pattern: /(番茄|西红柿|洋葱|牛油果)/, unit: '个', base: 1, category: 'vegetables' },
  { pattern: /(苹果|梨|香蕉|橙子|冰糖橙|橘子|猕猴桃|蓝莓|草莓|葡萄|提子|樱桃|车厘子|火龙果|芒果|桃子|桃|西瓜|柚子)/, unit: '个', base: 1, category: 'fruit' },
  { pattern: /(蘑菇|香菇|鲜香菇|金针菇|口蘑|平菇|杏鲍菇|木耳|银耳)/, unit: '盒', base: 0.5, category: 'vegetables' },
  { pattern: /(坚果|核桃|杏仁|腰果)/, unit: '包', base: 0.25, category: 'other' }
];

const nonPantryWhitelist = /(油麦菜|油菜|牛油果|奶油|黄油|水果|水萝卜|水芹|冰糖橙|糖心|咸鸭蛋|皮蛋|酱牛肉)/;

const pantryExactSet = new Set([
  '生抽', '老抽', '酱油', '蒸鱼豉油', '蚝油', '料酒', '米酒', '醋', '米醋', '陈醋', '香醋', '白醋', '苹果醋',
  '盐', '食盐', '低钠盐', '海盐', '糖', '白糖', '冰糖', '红糖', '绵白糖',
  '油', '食用油', '植物油', '橄榄油', '花生油', '玉米油', '菜籽油', '葵花籽油', '香油', '芝麻油', '核桃油', '亚麻籽油', '热油', '葱油', '花椒油', '辣椒油', '猪油',
  '淀粉', '玉米淀粉', '生粉', '胡椒', '胡椒粉', '白胡椒', '黑胡椒', '五香粉', '十三香',
  '花椒', '八角', '桂皮', '香叶', '干辣椒', '孜然', '辣椒粉', '辣椒面', '豆瓣酱', '豆豉', '番茄酱', '沙拉酱', '芝麻酱', '花生酱', '辣椒酱',
  '蜂蜜', '味精', '鸡精', '鸡粉', '松鲜鲜', '清水', '温水', '开水', '冷水', '凉白开', '白开水', '饮用水', '水', '高汤', '鸡汤', '骨汤',
  '葱', '葱花', '小葱', '香葱', '大葱', '葱丝', '葱段', '葱末',
  '姜', '生姜', '老姜', '嫩姜', '姜片', '姜丝', '姜末',
  '蒜', '大蒜', '蒜头', '蒜末', '蒜瓣', '蒜蓉', '蒜片',
  '葱姜', '姜蒜', '葱姜蒜', '香菜', '芝麻', '白芝麻', '黑芝麻', '熟芝麻'
]);

const pantrySuffixPattern = /(酱油|生抽|老抽|蚝油|豉油|料酒|米酒|食盐|海盐|味精|鸡精|鸡粉|糖粉|白糖|红糖|冰糖|绵白糖|胡椒粉|五香粉|十三香|辣椒粉|辣椒面|孜然粉|花椒粉|淀粉|生粉|豆瓣酱|番茄酱|沙拉酱|芝麻酱|花生酱|辣椒酱|陈醋|米醋|香醋|白醋|苹果醋|食用油|植物油|橄榄油|花生油|玉米油|菜籽油|葵花籽油|亚麻籽油|核桃油|芝麻油|香油|热油|葱油|花椒油|辣椒油|猪油)$/;

const descriptorOnlyPattern = /^(无添加|低钠|低盐|无盐|低糖|无糖|少糖|新鲜|有机|天然|即食|原味|熟|生|去皮|去骨|切片|切块|切段|切碎|切末|洗净|焯水|冷冻|常温|少量|适量|少许)$/;

const unitLabelsEn: Record<Unit, string> = {
  '份': 'portion',
  '把': 'bunch',
  '个': 'pc',
  '根': 'stick',
  '包': 'pack',
  '盒': 'box',
  '袋': 'bag',
  '适量': 'as needed'
};

function getServingFactor(profile: UserProfile) {
  const targetFactor = profile.targetGroup === 'infant' ? 0.45 : profile.targetGroup === 'elderly' ? 0.85 : 1;
  return Math.max(0.5, profile.peopleCount * targetFactor);
}

function sanitizeIngredient(value: string) {
  return value
    .replace(/[（(].*?[）)]/g, '')
    .replace(/\d+(\.\d+)?\s*(g|克|kg|千克|两|斤|ml|毫升|个|颗|粒|根|段|片|朵|瓣|条|勺|汤匙|茶匙|小勺|大勺|杯|碗|滴|撮|小撮|少许|适量|少量)(\/人)?/gi, '')
    .replace(/(x\s*\d+人|\/\s*人|少量|适量|少许|几滴|半个|半根|半勺|一小撮|小撮|一小勺|一大勺|一勺)/gi, '')
    .replace(/^(低钠|低盐|无盐|无糖|低糖|少糖|无添加|新鲜|有机|天然|原味|纯|热|温|冷|熟|生|切碎|切末|切片|切块|切段|去皮|去骨|洗净|焯水)+/g, '')
    .replace(/[,，、;；。]/g, ' ')
    .trim();
}

function isPantryIngredient(name: string) {
  if (nonPantryWhitelist.test(name)) return false;
  return pantryExactSet.has(name) || pantrySuffixPattern.test(name);
}

function isDescriptorOnly(name: string) {
  return descriptorOnlyPattern.test(name);
}

function getRule(name: string): IngredientRule {
  return ingredientRules.find(rule => rule.pattern.test(name)) || { pattern: /.*/, unit: '适量', base: 0, category: 'other' };
}

function roundAmount(value: number, unit: Unit) {
  if (unit === '适量') return 0;
  return Math.max(1, Math.ceil(value));
}

function formatAmount(value: number, unit: Unit, language: 'zh' | 'en' = 'zh') {
  if (unit === '适量') return language === 'en' ? unitLabelsEn['适量'] : '适量';
  const amount = roundAmount(value, unit);
  if (language === 'en') {
    const enUnit = unitLabelsEn[unit];
    const plural = amount > 1 && !enUnit.endsWith('s') ? 's' : '';
    return unit === '份' || unit === '把' || unit === '盒' || unit === '袋' || unit === '包'
      ? `~${amount} ${enUnit}${plural}`
      : `${amount} ${enUnit}${plural}`;
  }
  if (unit === '份' || unit === '把' || unit === '盒' || unit === '袋' || unit === '包') {
    return `约${amount}${unit}`;
  }
  return `${amount}${unit}`;
}

export function classifyIngredient(rawIngredient: string): { name: string; category: ShoppingCategory } | null {
  const cleanName = sanitizeIngredient(rawIngredient);
  if (!cleanName) return null;
  if (isPantryIngredient(cleanName)) return null;
  if (isDescriptorOnly(cleanName)) return null;

  const rule = getRule(cleanName);
  return {
    name: rule.name || cleanName,
    category: rule.category
  };
}

export function createShoppingList(meals: MealHistory[], profileValue: unknown, language: 'zh' | 'en' = 'zh'): ShoppingListItem[] {
  const profile = normalizeUserProfile(profileValue);
  const servingFactor = getServingFactor(profile);
  const itemMap = new Map<string, { unit: Unit; amount: number; category: ShoppingCategory; dishes: Set<string> }>();

  meals.forEach(meal => {
    meal.ingredients.forEach(rawIngredient => {
      const classified = classifyIngredient(rawIngredient);
      if (!classified) return;

      const rule = getRule(classified.name);
      const name = classified.name;
      const existing = itemMap.get(name);
      const amount = rule.base * servingFactor;

      if (existing) {
        existing.amount += amount;
        existing.dishes.add(meal.dishName);
      } else {
        itemMap.set(name, {
          unit: rule.unit,
          amount,
          category: classified.category,
          dishes: new Set([meal.dishName])
        });
      }
    });
  });

  return Array.from(itemMap.entries())
    .map(([name, item]) => ({
      name,
      amount: formatAmount(item.amount, item.unit, language),
      category: item.category,
      dishes: Array.from(item.dishes)
    }))
    .sort((a, b) => a.name.localeCompare(b.name, language === 'en' ? 'en' : 'zh-CN'));
}

export function formatShoppingListText(items: ShoppingListItem[], title: string, description: string) {
  return [
    title,
    description,
    '',
    ...items.map(item => `${item.name} ${item.amount}${item.dishes.length ? `（${item.dishes.join('、')}）` : ''}`)
  ].join('\n');
}
