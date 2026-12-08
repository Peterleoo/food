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
  { pattern: /(坚果|核桃|杏仁|腰果|芝麻)/, unit: '包', base: 0.25, category: 'other' }
];

const pantryExactSet = new Set([
  '生抽', '老抽', '酱油', '蒸鱼豉油', '蚝油', '料酒', '醋', '米醋', '陈醋', '香醋', '白醋',
  '盐', '食盐', '低钠盐', '糖', '白糖', '冰糖', '红糖', '绵白糖',
  '油', '食用油', '植物油', '橄榄油', '花生油', '玉米油', '菜籽油', '香油', '芝麻油', '核桃油', '亚麻籽油',
  '淀粉', '玉米淀粉', '生粉', '胡椒', '胡椒粉', '白胡椒', '黑胡椒', '五香粉', '十三香',
  '花椒', '八角', '桂皮', '香叶', '孜然', '辣椒粉', '辣椒面', '豆瓣酱', '番茄酱', '沙拉酱',
  '蜂蜜', '味精', '鸡精', '松鲜鲜', '清水', '温水', '开水', '冷水', '水',
  '葱花', '小葱', '香葱', '葱丝', '葱段', '姜', '姜片', '姜丝', '蒜', '蒜末', '蒜瓣'
]);

const descriptorOnlyPattern = /^(无添加|低钠|低盐|低糖|无糖|少糖|新鲜|有机|天然|即食|原味|熟|生|去皮|去骨|切片|切块|洗净|焯水|冷冻|常温|少量|适量)$/;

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
    .replace(/\d+(\.\d+)?\s*(g|克|kg|千克|ml|毫升|个|颗|根|片|朵|瓣|条|勺|汤匙|茶匙|小勺|大勺|杯|碗|少许|适量)(\/人)?/gi, '')
    .replace(/(x\s*\d+人|\/\s*人|少量|适量|半个|半根|少许)/gi, '')
    .replace(/[,，、;；。]/g, ' ')
    .trim();
}

function isPantryIngredient(name: string) {
  return pantryExactSet.has(name);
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

export function createShoppingList(meals: MealHistory[], profileValue: unknown, language: 'zh' | 'en' = 'zh'): ShoppingListItem[] {
  const profile = normalizeUserProfile(profileValue);
  const servingFactor = getServingFactor(profile);
  const itemMap = new Map<string, { unit: Unit; amount: number; category: ShoppingCategory; dishes: Set<string> }>();

  meals.forEach(meal => {
    meal.ingredients.forEach(rawIngredient => {
      const cleanName = sanitizeIngredient(rawIngredient);
      if (!cleanName) return;
      if (isPantryIngredient(cleanName)) return;
      if (isDescriptorOnly(cleanName)) return;

      const rule = getRule(cleanName);
      const name = rule.name || cleanName;
      const existing = itemMap.get(name);
      const amount = rule.base * servingFactor;

      if (existing) {
        existing.amount += amount;
        existing.dishes.add(meal.dishName);
      } else {
        itemMap.set(name, {
          unit: rule.unit,
          amount,
          category: rule.category,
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
