import React, { createContext, useContext, useState, useEffect } from 'react';
import { CLOUD_SYNC_DATA_RESTORED_EVENT } from '../services/sync';

type Language = 'zh' | 'en';

interface Translations {
  [key: string]: {
    zh: string;
    en: string;
  };
}

export const translations: Translations = {
  appTitle: { zh: '今日餐食', en: 'Daily Meals' },
  navToday: { zh: '今日', en: 'Today' },
  navPreferences: { zh: '自定义', en: 'Custom' },
  navReports: { zh: '报告', en: 'Reports' },
  navSettings: { zh: '设置', en: 'Settings' },

  // Home
  todaysPlan: { zh: '今日餐单', en: "Today's Plan" },
  mealPlanTitle: { zh: '餐单', en: 'Meals' },
  yesterday: { zh: '昨天', en: 'Yesterday' },
  today: { zh: '今天', en: 'Today' },
  tomorrow: { zh: '明天', en: 'Tomorrow' },
  backToToday: { zh: '回今天', en: 'Today' },
  generatePlan: { zh: '生成餐单', en: 'Generate' },
  regenerate: { zh: '重新生成', en: 'Regenerate' },
  noMealsTitle: { zh: '暂无餐单', en: 'No meals planned' },
  noMealsDesc: { zh: '按当前饮食画像生成健康餐单', en: 'Generate a balanced plan for your profile' },
  createPlanBtn: { zh: '生成餐单', en: 'Create Plan' },
  recipe: { zh: '食谱', en: 'Recipe' },
  eaten: { zh: '喜欢', en: 'Liked' },
  rejected: { zh: '不喜欢', en: 'Disliked' },
  pending: { zh: '待定', en: 'Pending' },
  enabled: { zh: '已启用', en: 'Enabled' },
  disabled: { zh: '未启用', en: 'Disabled' },
  failedGenerate: { zh: '生成餐单失败，请重试。', en: 'Failed to generate a meal plan. Please try again.' },
  errorGenerate: { zh: '生成餐单时发生错误。', en: 'An error occurred while generating the plan.' },
  aiFallbackTitle: { zh: 'AI 生成未成功', en: 'AI generation did not complete' },
  aiFallbackDesc: { zh: '已先使用本地餐单生成，建议稍后重试或检查 AI 设置。', en: 'A local meal plan was used instead. Try again later or check AI settings.' },
  close: { zh: '关闭', en: 'Close' },

  // Shopping list
  shoppingList: { zh: '买菜清单', en: 'Shopping' },
  shoppingShort: { zh: '清单', en: 'Shop' },
  shoppingListDesc: { zh: '根据餐单和人数估算', en: 'Estimated from meals and servings' },
  noShoppingList: { zh: '当前日期暂无餐单，生成餐单后会自动汇总。', en: 'No meals for this date yet. Generate a plan to summarize ingredients.' },
  boughtProgress: { zh: '已购', en: 'Bought' },
  resetBought: { zh: '清空勾选', en: 'Reset' },
  copyList: { zh: '复制清单', en: 'Copy' },
  copied: { zh: '已复制', en: 'Copied' },
  catVegetables: { zh: '蔬菜', en: 'Vegetables' },
  catMeat: { zh: '肉食', en: 'Meat' },
  catFruit: { zh: '水果', en: 'Fruit' },
  catStaple: { zh: '米面', en: 'Staples' },
  catEggDairy: { zh: '蛋奶', en: 'Eggs & Dairy' },
  catSoy: { zh: '豆制品', en: 'Soy' },
  catOther: { zh: '其他', en: 'Other' },

  // Preferences / Custom recipes
  prefTitle: { zh: '饮食偏好', en: 'Preferences' },
  likes: { zh: '喜欢', en: 'Likes' },
  dislikes: { zh: '不喜欢', en: 'Dislikes' },
  allergies: { zh: '过敏', en: 'Allergies' },
  noItemsAdded: { zh: '暂未添加食谱', en: 'No recipes yet' },
  customTitle: { zh: '自定义食谱', en: 'Custom Recipes' },
  customDesc: { zh: '添加自己的食谱', en: 'Add your own recipes' },
  allMeals: { zh: '全部', en: 'All' },
  searchRecipe: { zh: '搜索食谱', en: 'Search recipes' },
  searchRecipePlaceholder: { zh: '搜索食谱名或食材', en: 'Search by title or ingredient' },
  noSearchResults: { zh: '没有找到匹配的食谱', en: 'No matching recipes found' },
  dishName: { zh: '食谱名', en: 'Recipe name' },
  mealType: { zh: '餐次', en: 'Meal type' },
  ingredients: { zh: '食材', en: 'Ingredients' },
  tutorial: { zh: '做法', en: 'Tutorial' },
  tags: { zh: '营养提示', en: 'Nutrition tips' },
  nutritionTips: { zh: '营养提示', en: 'Nutrition tips' },
  cautions: { zh: '注意事项', en: 'Cautions' },
  cookingSteps: { zh: '做法步骤', en: 'Cooking steps' },
  suitablePeople: { zh: '适合人群', en: 'Suitable people' },
  servings: { zh: '人数', en: 'Servings' },
  optionalComma: { zh: '可用逗号分隔', en: 'Separate with commas' },
  addRecipe: { zh: '添加食谱', en: 'Add recipe' },
  editRecipe: { zh: '编辑食谱', en: 'Edit recipe' },
  deleteRecipe: { zh: '删除食谱', en: 'Delete recipe' },
  deleteRecipeConfirm: { zh: '确定要删除这道食谱吗？', en: 'Delete this recipe?' },
  addToPlan: { zh: '加入今日', en: 'Add to Today' },
  addedToPlan: { zh: '已加入今日餐单', en: "Added to today's plan" },
  chooseMealSlot: { zh: '选择加入餐次', en: 'Choose meal slot' },
  anyMeal: { zh: '不限餐次', en: 'Any meal' },
  noRecipeContent: { zh: '暂未填写做法。', en: 'No tutorial added yet.' },
  recipeImage: { zh: '食谱图片', en: 'Recipe image' },
  uploadImage: { zh: '上传图片', en: 'Upload image' },
  uploadMoreImages: { zh: '继续上传图片', en: 'Upload more images' },
  removeImage: { zh: '移除图片', en: 'Remove image' },
  onePerLine: { zh: '每行填写一条', en: 'One item per line' },
  stepsPlaceholder: { zh: '每行填写一个步骤', en: 'One step per line' },
  aiAddRecipe: { zh: 'AI 添加', en: 'AI Add' },
  aiAddRecipeDesc: { zh: '生成后填入表单，可继续修改', en: 'Fills the form for editing' },
  directGenerate: { zh: '直接生成', en: 'Generate directly' },
  ingredientsGenerate: { zh: '按食材生成', en: 'Use ingredients' },
  aiDirectPlaceholder: { zh: '可填写口味、餐次、适合人群等要求，也可以留空直接生成。', en: 'Add taste, meal type, audience, or leave blank.' },
  aiIngredientsPlaceholder: { zh: '输入已有食材，每行一个或用逗号分隔。', en: 'Enter ingredients, one per line or separated by commas.' },
  aiFillForm: { zh: '生成并填入表单', en: 'Generate and fill form' },
  aiGeneratingRecipe: { zh: '正在生成食谱...', en: 'Generating recipe...' },
  aiGenerateFailed: { zh: 'AI 生成失败，请检查设置或稍后重试。', en: 'AI generation failed. Check settings or try again later.' },

  // Reports
  repTitle: { zh: '洞察与报告', en: 'Insights' },
  daily: { zh: '今日', en: 'Today' },
  weekly: { zh: '近7天', en: '7 Days' },
  last7Days: { zh: '近7天', en: '7D' },
  last30Days: { zh: '近30天', en: '30D' },
  totalMeals: { zh: '记录餐数', en: 'Meals' },
  likeRate: { zh: '合胃口率', en: 'Liked Rate' },
  ingredientVariety: { zh: '食材种类', en: 'Ingredients' },
  dietStructure: { zh: '膳食结构', en: 'Diet Balance' },
  proteinGroup: { zh: '肉蛋奶', en: 'Protein & Dairy' },
  topLikedDishes: { zh: '常赞菜品', en: 'Favorites' },
  topDislikedDishes: { zh: '避雷菜品', en: 'Disliked' },
  addToDislikes: { zh: '记忌口', en: 'Avoid' },
  addedToDislikes: { zh: '已记忌口', en: 'Avoided' },
  mealFootprint: { zh: '餐食足迹', en: 'Meal Log' },
  mealsEaten: { zh: '喜欢的菜', en: 'Liked' },
  mealsRejected: { zh: '不喜欢的菜', en: 'Disliked' },
  acceptanceRate: { zh: '喜好反馈', en: 'Preference Feedback' },
  partial: { zh: '一般', en: 'Neutral' },
  aiAnalysis: { zh: 'AI 分析', en: 'AI Analysis' },
  recentMeals: { zh: '近期餐食记录', en: 'Recent Meals' },
  noRecentMeals: { zh: '该时段暂无餐食记录', en: 'No meals recorded in this period' },
  generate: { zh: '生成', en: 'Generate' },
  analyzing: { zh: '正在分析饮食习惯...', en: 'Analyzing eating habits...' },
  clickGenerate: { zh: '点击生成以获取基于近期餐食的个性化洞察。', en: 'Click generate for personalized insights based on recent meals.' },
  notEnoughHistory: { zh: '没有足够的就餐历史来生成报告。', en: 'Not enough meal history to generate a report.' },
  failedReport: { zh: '生成报告失败，请重试。', en: 'Failed to generate report. Please try again.' },

  // Tutorial Modal
  recipeDetailTitle: { zh: '食材与做法', en: 'Ingredients & Steps' },
  generatingRecipe: { zh: '正在生成健康食谱...', en: 'Generating healthy recipe...' },
  failedTutorial: { zh: '加载教程失败，请重试。', en: 'Failed to load tutorial. Please try again.' },
  playAudio: { zh: '朗读食谱', en: 'Listen' },
  stopAudio: { zh: '停止朗读', en: 'Stop' },
  loadingAudio: { zh: '加载语音...', en: 'Loading audio...' },

  // Settings
  settingsTitle: { zh: '设置', en: 'Settings' },
  settingsGroupDiet: { zh: '饮食画像与偏好', en: 'Diet & Profile' },
  settingsGroupSystem: { zh: 'AI 与应用', en: 'AI & App' },
  settingsGroupData: { zh: '备份与数据', en: 'Backup & Data' },
  babyProfile: { zh: '用户资料', en: 'User Profile' },
  age: { zh: '年龄', en: 'Age' },
  months: { zh: '个月', en: 'months' },
  years: { zh: '岁', en: 'years' },
  gender: { zh: '性别', en: 'Gender' },
  targetGroup: { zh: '定位', en: 'Target' },
  infant: { zh: '婴儿', en: 'Infant' },
  adult: { zh: '成人', en: 'Adult' },
  elderly: { zh: '老年人', en: 'Elderly' },
  boy: { zh: '男孩', en: 'Boy' },
  girl: { zh: '女孩', en: 'Girl' },
  specialDiet: { zh: '特殊饮食', en: 'Special diet' },
  specialDietHint: { zh: '用于生成餐单时避开或调整食材，不替代医生建议。', en: 'Used to guide meal generation. Does not replace medical advice.' },
  specialDietPlaceholder: { zh: '其他情况、医生建议或需要避开的饮食要求（选填）', en: 'Other conditions, clinician guidance, or dietary limits (optional)' },
  noSpecialDiet: { zh: '无特殊限制', en: 'No special constraints' },
  cuisineFlavor: { zh: '菜系口味', en: 'Cuisine flavor' },
  cuisineFlavorHint: { zh: '影响 AI 生成餐单的口味方向，默认优先常见普通食材。', en: 'Guides AI meal flavor. Common everyday ingredients are preferred.' },
  cuisineFlavorPlaceholder: { zh: '补充口味偏好，比如少辣、偏软烂、不要奶香等（选填）', en: 'Flavor notes, e.g. less spicy, softer texture (optional)' },
  noCuisineSelected: { zh: '未选菜系', en: 'No cuisine selected' },
  appSettings: { zh: '应用语言', en: 'Language' },
  language: { zh: '语言', en: 'Language' },
  bottomNavSettings: { zh: '底部导航', en: 'Bottom Navigation' },
  bottomNavOrderDesc: { zh: '调整底部按钮的显示顺序。', en: 'Adjust the order of bottom navigation buttons.' },
  moveUp: { zh: '上移', en: 'Move up' },
  moveDown: { zh: '下移', en: 'Move down' },
  resetNavOrder: { zh: '恢复默认顺序', en: 'Reset default order' },
  dataManagement: { zh: '本地数据', en: 'Local Data' },
  cloudBackup: { zh: '云端备份', en: 'Cloud Backup' },
  cloudBackupDesc: { zh: '自动备份自定义食谱、偏好和餐单记录', en: 'Automatically back up recipes, preferences, and meals' },
  cloudBackupNotConfigured: { zh: '未配置同步服务', en: 'Sync service not configured' },
  cloudBackupEnabled: { zh: '已开启自动备份', en: 'Auto backup enabled' },
  cloudBackupDisabled: { zh: '未开启自动备份', en: 'Auto backup disabled' },
  cloudBackupCode: { zh: '恢复码', en: 'Restore Code' },
  cloudBackupCodeDesc: { zh: '请妥善保存，拥有恢复码的人可以恢复你的餐食数据。', en: 'Keep it safe. Anyone with this code can restore your data.' },
  backupNow: { zh: '立即备份', en: 'Back Up Now' },
  pullFromCloud: { zh: '从云端拉取', en: 'Pull Latest' },
  cloudBackupPulled: { zh: '已拉取云端最新数据', en: 'Pulled latest cloud data' },
  cloudBackupUpToDate: { zh: '当前已是最新数据', en: 'Already up to date' },
  restoreCloudBackup: { zh: '用恢复码恢复', en: 'Restore with Code' },
  restoreCodePlaceholder: { zh: '输入恢复码', en: 'Enter restore code' },
  restoreBackupConfirm: { zh: '恢复会覆盖当前本地自定义食谱、偏好和餐单记录，确定继续吗？', en: 'Restoring will replace local recipes, preferences, and meal records. Continue?' },
  cloudBackupSaved: { zh: '云端备份已完成', en: 'Cloud backup complete' },
  cloudBackupRestored: { zh: '云端数据已恢复', en: 'Cloud data restored' },
  cloudBackupFailed: { zh: '云端备份失败，请检查同步服务。', en: 'Cloud backup failed. Check the sync service.' },
  lastSyncedAt: { zh: '上次同步', en: 'Last synced' },
  clearHistory: { zh: '清除饮食记录', en: 'Clear Meal History' },
  clearHistoryConfirm: { zh: '确定要清除所有饮食记录吗？此操作不可恢复。', en: 'Are you sure you want to clear all meal history? This cannot be undone.' },
  historyCleared: { zh: '饮食记录已清除', en: 'Meal history cleared' },
  exportData: { zh: '导出本地数据', en: 'Export Local Data' },
  importData: { zh: '导入本地数据', en: 'Import Local Data' },
  exportDataDesc: { zh: '导出自定义食谱、饮食记录和本机设置', en: 'Export custom recipes, meal history, and settings' },
  importDataDesc: { zh: '从备份文件恢复，会覆盖当前本地数据', en: 'Restore from backup file and replace local data' },
  dataExported: { zh: '数据已导出', en: 'Data exported' },
  dataImported: { zh: '数据已导入', en: 'Data imported' },
  importDataConfirm: { zh: '导入会覆盖当前本地数据，确定继续吗？', en: 'Importing will replace current local data. Continue?' },
  importDataFailed: { zh: '导入失败，请确认文件格式正确。', en: 'Import failed. Please check the file format.' },
  save: { zh: '保存设置', en: 'Save Settings' },
  saved: { zh: '已保存', en: 'Saved' },
  aiSettings: { zh: 'AI 设置', en: 'AI Settings' },
  enableAiGeneration: { zh: '启用 AI 餐单生成', en: 'Enable AI Meal Generation' },
  provider: { zh: '供应商', en: 'Provider' },
  apiKey: { zh: 'API Key', en: 'API Key' },
  modelSelection: { zh: '模型选择', en: 'Model' },
  customModelHint: { zh: '或输入自定义模型 ID', en: 'Or enter a custom model ID' },
  testConnection: { zh: '测试连接', en: 'Test Connection' },
  testingConnection: { zh: '正在测试...', en: 'Testing...' },
  connectionSuccess: { zh: '连接成功', en: 'Connected' },
  connectionFailed: { zh: '连接失败', en: 'Connection failed' },
  currentModel: { zh: '当前模型', en: 'Active Model' },
  refreshModels: { zh: '刷新模型', en: 'Refresh' },
  loadingModels: { zh: '获取模型中...', en: 'Fetching models...' },
  noAvailableModels: { zh: '暂未获取到可用模型', en: 'No available models found' },
  autoSelectModel: { zh: '自动选择可用模型', en: 'Auto-select model' },
  showMoreDays: { zh: '展开更多', en: 'Show more' },
  collapseDays: { zh: '收起', en: 'Collapse' },
  mealsCountUnit: { zh: '餐', en: 'meals' },
  google: { zh: 'Google', en: 'Google' },
  qwen: { zh: '通义千问', en: 'Qwen' },

  // Meal Types
  breakfast: { zh: '早餐', en: 'Breakfast' },
  lunch: { zh: '午餐', en: 'Lunch' },
  snack: { zh: '加餐', en: 'Snack' },
  dinner: { zh: '晚餐', en: 'Dinner' }
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: keyof typeof translations) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('app_language');
    return (saved as Language) || 'zh';
  });

  useEffect(() => {
    localStorage.setItem('app_language', language);
  }, [language]);

  useEffect(() => {
    const syncLanguage = () => {
      const saved = localStorage.getItem('app_language');
      if (saved === 'zh' || saved === 'en') {
        setLanguage(saved);
      }
    };
    window.addEventListener(CLOUD_SYNC_DATA_RESTORED_EVENT, syncLanguage);
    return () => window.removeEventListener(CLOUD_SYNC_DATA_RESTORED_EVENT, syncLanguage);
  }, []);

  const t = (key: keyof typeof translations): string => {
    return translations[key]?.[language] || String(key);
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
