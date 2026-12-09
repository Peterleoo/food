import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarPlus, Check, ChefHat, ImagePlus, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { clsx } from 'clsx';
import { CustomRecipe, db } from '../db';
import { type MealType } from '../data/localRecipes';
import { useLanguage } from '../contexts/LanguageContext';
import TutorialModal from '../components/TutorialModal';
import { generateCustomRecipeDraft } from '../services/ai';
import { buildRecipeMarkdown } from '../recipeDisplay';
import { notifyMealDataChanged } from '../services/sync';
import { compressImageFile } from '../utils/image';
import { getLocalDateString } from '../utils/date';

type MealTypeValue = CustomRecipe['mealType'];
type MealFilterValue = 'all' | 'breakfast' | 'lunch' | 'snack' | 'dinner';

const emptyForm = {
  dishName: '',
  mealType: 'any' as MealTypeValue,
  ingredients: '',
  tutorial: '',
  nutritionTips: '',
  cautions: '',
  audience: '',
  imageDataList: [] as string[]
};

function splitList(value: string) {
  return value
    .split(/[,，\n]/)
    .map(item => item.trim())
    .filter(Boolean);
}

export default function Preferences() {
  const { language, t } = useLanguage();
  const recipes = useLiveQuery(() => db.customRecipes.orderBy('dishName').toArray());
  const isRecipesLoading = recipes === undefined;
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [useAiAdd, setUseAiAdd] = useState(false);
  const [aiMode, setAiMode] = useState<'direct' | 'ingredients'>('direct');
  const [aiInput, setAiInput] = useState('');
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [isRecipeOpen, setIsRecipeOpen] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState<CustomRecipe | null>(null);
  const [recipeTitle, setRecipeTitle] = useState('');
  const [recipeContent, setRecipeContent] = useState('');
  const [recipeImages, setRecipeImages] = useState<string[]>([]);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mealFilter, setMealFilter] = useState<MealFilterValue>('all');
  const [slotPickerRecipe, setSlotPickerRecipe] = useState<CustomRecipe | null>(null);
  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setForm(emptyForm);
      setEditingId(null);
      setUseAiAdd(false);
      setAiMode('direct');
      setAiInput('');
      setAiError('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen && !slotPickerRecipe) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (slotPickerRecipe) setSlotPickerRecipe(null);
        else if (isOpen) setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, slotPickerRecipe]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(''), 2000);
  };

  const openEdit = (recipe: CustomRecipe) => {
    setEditingId(recipe.id || null);
    setForm({
      dishName: recipe.dishName,
      mealType: recipe.mealType || 'any',
      ingredients: recipe.ingredients.join('\n'),
      tutorial: recipe.tutorial || '',
      nutritionTips: (recipe.nutritionTips || recipe.tags || []).join('\n'),
      cautions: (recipe.cautions || []).join('\n'),
      audience: recipe.audience.join('\n'),
      imageDataList: recipe.imageDataList || (recipe.imageData ? [recipe.imageData] : [])
    });
    setIsOpen(true);
  };

  const handleAiGenerate = async () => {
    setIsAiGenerating(true);
    setAiError('');
    try {
      const inputItems = splitList(aiInput);
      const draft = await generateCustomRecipeDraft({
        language,
        mode: aiMode,
        mealType: form.mealType,
        dishName: form.dishName,
        ingredients: aiMode === 'ingredients' ? inputItems : splitList(form.ingredients),
        note: aiInput
      });

      setForm(prev => ({
        ...prev,
        dishName: draft.dishName || prev.dishName,
        mealType: draft.mealType || prev.mealType,
        ingredients: draft.ingredients.join('\n'),
        tutorial: draft.steps.join('\n'),
        nutritionTips: draft.nutritionTips.join('\n'),
        cautions: draft.cautions.join('\n'),
        audience: draft.audience.join('\n')
      }));
    } catch (error) {
      console.error(error);
      setAiError(error instanceof Error ? error.message : t('aiGenerateFailed'));
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    Promise.all(files.map(file => compressImageFile(file))).then(images => {
      setForm(prev => ({ ...prev, imageDataList: [...prev.imageDataList, ...images.filter(Boolean)] }));
    });
    event.target.value = '';
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.dishName.trim()) return;

    const payload: CustomRecipe = {
      dishName: form.dishName.trim(),
      mealType: form.mealType || 'any',
      ingredients: splitList(form.ingredients),
      tutorial: form.tutorial.trim(),
      nutritionTips: splitList(form.nutritionTips),
      cautions: splitList(form.cautions),
      tags: splitList(form.nutritionTips),
      audience: splitList(form.audience),
      imageData: form.imageDataList[0],
      imageDataList: form.imageDataList
    };

    if (editingId) {
      await db.customRecipes.put({ ...payload, id: editingId });
    } else {
      await db.customRecipes.add(payload);
    }
    notifyMealDataChanged();
    setIsOpen(false);
  };

  const handleDeleteRecipe = async (id: number) => {
    if (!window.confirm(t('deleteRecipeConfirm'))) return;
    await db.customRecipes.delete(id);
    notifyMealDataChanged();
  };

  const buildCustomRecipeMarkdown = (recipe: CustomRecipe) => {
    const steps = (recipe.tutorial || '')
      .split('\n')
      .map(step => step.trim())
      .filter(Boolean);
    const nutritionTips = recipe.nutritionTips || recipe.tags || [];
    const cautions = recipe.cautions || [];

    return buildRecipeMarkdown({
      title: recipe.dishName,
      ingredients: recipe.ingredients,
      steps,
      nutritionTips,
      cautions,
      audience: recipe.audience,
      t
    });
  };

  const addRecipeToToday = async (recipe: CustomRecipe, slot: MealType) => {
    const today = getLocalDateString();
    await db.mealHistory.add({
      date: today,
      mealType: slot,
      dishName: recipe.dishName,
      status: 'pending',
      archived: false,
      ingredients: recipe.ingredients || [],
      tutorial: buildCustomRecipeMarkdown(recipe),
      imageData: recipe.imageData || recipe.imageDataList?.[0],
      imageDataList: recipe.imageDataList || (recipe.imageData ? [recipe.imageData] : [])
    });
    notifyMealDataChanged();
    setSlotPickerRecipe(null);
    setIsRecipeOpen(false);
    showToast(`${t('addedToPlan')} · ${t(slot)}`);
  };

  const handleRequestAddToToday = (recipe: CustomRecipe) => {
    if (recipe.mealType && recipe.mealType !== 'any') {
      void addRecipeToToday(recipe, recipe.mealType);
    } else {
      setSlotPickerRecipe(recipe);
    }
  };

  const openRecipe = (recipe: CustomRecipe) => {
    setSelectedRecipe(recipe);
    setRecipeTitle(recipe.dishName);
    setRecipeContent(buildCustomRecipeMarkdown(recipe));
    setRecipeImages(recipe.imageDataList || (recipe.imageData ? [recipe.imageData] : []));
    setIsRecipeOpen(true);
  };

  const mealOptions: Array<{ value: MealTypeValue; label: string }> = [
    { value: 'any', label: t('anyMeal') },
    { value: 'breakfast', label: t('breakfast') },
    { value: 'lunch', label: t('lunch') },
    { value: 'snack', label: t('snack') },
    { value: 'dinner', label: t('dinner') }
  ];

  const filterTabs: Array<{ value: MealFilterValue; label: string }> = [
    { value: 'all', label: t('allMeals') },
    { value: 'breakfast', label: t('breakfast') },
    { value: 'lunch', label: t('lunch') },
    { value: 'snack', label: t('snack') },
    { value: 'dinner', label: t('dinner') }
  ];

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredRecipes = useMemo(() => {
    const list = recipes || [];
    return list.filter(recipe => {
      const matchesFilter = mealFilter === 'all' || recipe.mealType === mealFilter || recipe.mealType === 'any';
      if (!matchesFilter) return false;
      if (!normalizedSearch) return true;
      const title = recipe.dishName.toLowerCase();
      const ingredients = recipe.ingredients.join(' ').toLowerCase();
      return title.includes(normalizedSearch) || ingredients.includes(normalizedSearch);
    });
  }, [recipes, mealFilter, normalizedSearch]);

  return (
    <div className="max-w-2xl mx-auto space-y-5 px-2 pb-6">
      <div className="px-2 flex h-11 items-center justify-between gap-4">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-black">{t('customTitle')}</h2>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setIsSearchOpen(prev => !prev)}
            className={clsx(
              "flex h-10 w-10 items-center justify-center bg-white rounded-full shadow-sm transition-colors active:scale-95",
              isSearchOpen ? "text-[#007AFF]" : "text-gray-500 hover:text-black"
            )}
            title={t('searchRecipe')}
          >
            <Search size={19} />
          </button>
          <button
            onClick={() => setIsOpen(true)}
            className="flex h-10 w-10 items-center justify-center bg-[#007AFF] text-white rounded-full shadow-sm hover:bg-[#0056b3] transition-colors active:scale-95"
            title={t('addRecipe')}
          >
            <Plus size={19} />
          </button>
        </div>
      </div>

      {isSearchOpen && (
        <div className="px-2">
          <div className="flex items-center gap-3 rounded-[22px] bg-white px-4 py-3 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
            <Search size={18} className="shrink-0 text-gray-400" />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('searchRecipePlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-black placeholder-gray-400 focus:outline-none"
            />
            {!!searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} className="rounded-full bg-[#F2F2F7] p-1.5 text-gray-400 active:scale-95">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      {!!recipes?.length && (
        <div className="flex gap-2 overflow-x-auto px-2 pb-1">
          {filterTabs.map(tab => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setMealFilter(tab.value)}
              className={clsx(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                mealFilter === tab.value
                  ? "bg-black text-white"
                  : "bg-white text-gray-500 shadow-[0_2px_10px_rgb(0,0,0,0.03)] hover:text-black"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-4 px-2">
        {isRecipesLoading ? (
          [1, 2, 3].map(item => (
            <div key={item} className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] animate-pulse space-y-3">
              <div className="h-5 w-16 rounded-md bg-gray-200/80" />
              <div className="h-6 w-2/5 rounded-lg bg-gray-200/80" />
              <div className="h-4 w-4/5 rounded bg-gray-100" />
            </div>
          ))
        ) : !recipes.length ? (
          <div className="bg-white rounded-[28px] p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
            <div className="w-16 h-16 bg-[#FF9500]/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <ChefHat className="text-[#FF9500]" size={32} />
            </div>
            <h3 className="text-xl font-semibold text-black mb-2 tracking-tight">{t('noItemsAdded')}</h3>
            <p className="text-gray-500 text-sm">{t('customDesc')}</p>
          </div>
        ) : !filteredRecipes.length ? (
          <div className="bg-white rounded-[28px] p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
            <div className="w-16 h-16 bg-[#007AFF]/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <Search className="text-[#007AFF]" size={30} />
            </div>
            <h3 className="text-xl font-semibold text-black tracking-tight">{t('noSearchResults')}</h3>
          </div>
        ) : (
          filteredRecipes.map(recipe => (
            <div key={recipe.id} className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                {(recipe.imageDataList?.[0] || recipe.imageData) && (
                  <button
                    type="button"
                    onClick={() => openRecipe(recipe)}
                    className="h-28 w-full overflow-hidden rounded-[22px] bg-[#F2F2F7] sm:h-24 sm:w-24 sm:shrink-0"
                  >
                    <img
                      src={recipe.imageDataList?.[0] || recipe.imageData}
                      alt={recipe.dishName}
                      className="h-full w-full object-cover"
                    />
                  </button>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap gap-2 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#FF9500] bg-[#FF9500]/10 px-2.5 py-1 rounded-md">
                      {recipe.mealType && recipe.mealType !== 'any' ? t(recipe.mealType as any) : t('anyMeal')}
                    </span>
                    {recipe.audience.map(item => (
                      <span key={item} className="text-xs font-bold text-[#007AFF] bg-[#007AFF]/10 px-2.5 py-1 rounded-md">
                        {item}
                      </span>
                    ))}
                  </div>
                  <h3 className="text-xl font-bold text-black leading-tight mb-2 tracking-tight">{recipe.dishName}</h3>
                  <p className="text-sm text-gray-500 leading-relaxed line-clamp-2">
                    {recipe.ingredients.length ? recipe.ingredients.join(', ') : t('ingredients')}
                  </p>
                  {!!(recipe.nutritionTips || recipe.tags || []).length && (
                    <p className="text-xs text-gray-400 mt-2 line-clamp-1">{(recipe.nutritionTips || recipe.tags || []).join(' · ')}</p>
                  )}
                </div>
                <div className="flex items-center space-x-2 sm:flex-col sm:space-x-0 sm:space-y-2 shrink-0">
                  <button
                    onClick={() => handleRequestAddToToday(recipe)}
                    className="flex-1 sm:flex-none flex items-center justify-center space-x-1.5 bg-[#007AFF]/10 text-[#007AFF] px-4 py-2.5 rounded-full text-sm font-semibold hover:bg-[#007AFF]/20 transition-colors active:scale-95"
                  >
                    <CalendarPlus size={16} />
                    <span>{t('addToPlan')}</span>
                  </button>

                  <div className="flex space-x-2 flex-1 sm:flex-none">
                    <button
                      onClick={() => openRecipe(recipe)}
                      className="flex-1 sm:flex-none flex items-center justify-center p-2.5 bg-[#F2F2F7] text-black rounded-full hover:bg-gray-200 active:scale-95 transition-all"
                      title={t('recipe')}
                    >
                      <ChefHat size={18} />
                    </button>
                    <button
                      onClick={() => openEdit(recipe)}
                      className="flex-1 sm:flex-none flex items-center justify-center p-2.5 bg-[#F2F2F7] text-gray-500 rounded-full hover:bg-gray-200 active:scale-95 transition-all"
                      title={t('editRecipe')}
                    >
                      <Pencil size={18} />
                    </button>
                    <button
                      onClick={() => recipe.id && handleDeleteRecipe(recipe.id)}
                      className="flex-1 sm:flex-none flex items-center justify-center p-2.5 bg-[#F2F2F7] text-gray-400 rounded-full hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] active:scale-95 transition-all"
                      title={t('deleteRecipe')}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {isOpen && (
        <div
          className="pwa-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4 backdrop-blur-sm"
          onClick={() => setIsOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(event) => event.stopPropagation()}
            className="ios-modal-panel bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-5 border-b border-black/5">
              <h2 className="text-xl font-bold tracking-tight text-black">{editingId ? t('editRecipe') : t('addRecipe')}</h2>
              <button type="button" onClick={() => setIsOpen(false)} className="p-2 bg-[#F2F2F7] text-gray-500 hover:text-black hover:bg-gray-200 rounded-full transition-colors active:scale-95">
                <X size={20} />
              </button>
            </div>

            <div className="ios-modal-scroll flex-1 overflow-y-auto p-6 space-y-5">
              {!editingId && (
                <div className="rounded-[24px] bg-[#F2F2F7] p-4 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#007AFF]/10 text-[#007AFF]">
                        <Sparkles size={20} />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-black">{t('aiAddRecipe')}</p>
                        <p className="text-xs font-medium text-gray-500">{t('aiAddRecipeDesc')}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUseAiAdd(prev => !prev)}
                      aria-pressed={useAiAdd}
                      className={clsx(
                        "relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30 active:scale-95",
                        useAiAdd ? "bg-[#007AFF]" : "bg-gray-300"
                      )}
                    >
                      <span className={clsx(
                        "absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                        useAiAdd ? "translate-x-6" : "translate-x-0"
                      )} />
                    </button>
                  </div>

                  {useAiAdd && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2 rounded-[20px] bg-white p-1">
                        <button
                          type="button"
                          onClick={() => setAiMode('direct')}
                          className={clsx("rounded-[16px] py-2.5 text-sm font-semibold transition-colors", aiMode === 'direct' ? "bg-[#007AFF]/10 text-[#007AFF]" : "text-gray-500")}
                        >
                          {t('directGenerate')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiMode('ingredients')}
                          className={clsx("rounded-[16px] py-2.5 text-sm font-semibold transition-colors", aiMode === 'ingredients' ? "bg-[#007AFF]/10 text-[#007AFF]" : "text-gray-500")}
                        >
                          {t('ingredientsGenerate')}
                        </button>
                      </div>
                      <textarea
                        value={aiInput}
                        onChange={(event) => setAiInput(event.target.value)}
                        rows={3}
                        placeholder={aiMode === 'ingredients' ? t('aiIngredientsPlaceholder') : t('aiDirectPlaceholder')}
                        className="w-full bg-white border-0 rounded-[20px] px-5 py-3.5 text-black placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      {aiError && <p className="text-sm font-medium text-[#FF3B30]">{aiError}</p>}
                      <button
                        type="button"
                        onClick={handleAiGenerate}
                        disabled={isAiGenerating || (aiMode === 'ingredients' && !aiInput.trim())}
                        className={clsx(
                          "flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#007AFF] py-3 text-sm font-semibold text-white shadow-sm transition-colors active:scale-95",
                          (isAiGenerating || (aiMode === 'ingredients' && !aiInput.trim())) && "cursor-not-allowed opacity-50"
                        )}
                      >
                        <Sparkles size={18} className={clsx(isAiGenerating && "animate-pulse")} />
                        <span>{isAiGenerating ? t('aiGeneratingRecipe') : t('aiFillForm')}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <label className="block space-y-2">
                <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('dishName')}</span>
                <input
                  value={form.dishName}
                  onChange={(event) => setForm(prev => ({ ...prev, dishName: event.target.value }))}
                  className="w-full bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  required
                />
              </label>

              <div className="space-y-2">
                <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('recipeImage')}</span>
                {form.imageDataList.length ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      {form.imageDataList.map((image, index) => (
                        <div key={`${image.slice(0, 24)}-${index}`} className="relative aspect-square overflow-hidden rounded-[18px] bg-[#F2F2F7]">
                          <img src={image} alt={`${form.dishName || t('recipeImage')} ${index + 1}`} className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setForm(prev => ({ ...prev, imageDataList: prev.imageDataList.filter((_, imageIndex) => imageIndex !== index) }))}
                            className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-[20px] bg-[#F2F2F7] px-5 py-3 text-sm font-semibold text-gray-600 active:scale-95">
                      <ImagePlus size={18} />
                      <span>{t('uploadMoreImages')}</span>
                      <input type="file" accept="image/*" multiple onChange={handleImageChange} className="sr-only" />
                    </label>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-[20px] bg-[#F2F2F7] px-5 py-4 text-sm font-semibold text-gray-600 active:scale-95">
                    <ImagePlus size={18} />
                    <span>{t('uploadImage')}</span>
                    <input type="file" accept="image/*" multiple onChange={handleImageChange} className="sr-only" />
                  </label>
                )}
              </div>

              <label className="block space-y-2">
                <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('mealType')}</span>
                <select
                  value={form.mealType}
                  onChange={(event) => setForm(prev => ({ ...prev, mealType: event.target.value as MealTypeValue }))}
                  className="w-full bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                >
                  {mealOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>

              <label className="block space-y-2">
                <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('ingredients')}</span>
                <textarea
                  value={form.ingredients}
                  onChange={(event) => setForm(prev => ({ ...prev, ingredients: event.target.value }))}
                  placeholder={t('onePerLine')}
                  rows={4}
                  className="w-full bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </label>

              <label className="block space-y-2">
                <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{t('cookingSteps')}</span>
                <textarea
                  value={form.tutorial}
                  onChange={(event) => setForm(prev => ({ ...prev, tutorial: event.target.value }))}
                  rows={5}
                  placeholder={t('stepsPlaceholder')}
                  className="w-full bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </label>

              {[
                ['nutritionTips', t('nutritionTips')],
                ['cautions', t('cautions')],
                ['audience', t('suitablePeople')]
              ].map(([key, label]) => (
                <label key={key} className="block space-y-2">
                  <span className="text-sm font-bold text-gray-700 uppercase tracking-wider">{label}</span>
                  <textarea
                    value={(form as any)[key]}
                    onChange={(event) => setForm(prev => ({ ...prev, [key]: event.target.value }))}
                    placeholder={key === 'audience' ? t('optionalComma') : t('onePerLine')}
                    rows={3}
                    className="w-full bg-[#F2F2F7] border-0 rounded-[20px] px-5 py-3.5 text-black placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </label>
              ))}
            </div>

            <div className="p-6 border-t border-black/5">
              <button
                type="submit"
                disabled={!form.dishName.trim()}
                className={clsx(
                  "w-full bg-[#007AFF] text-white py-3.5 rounded-[20px] font-semibold shadow-sm hover:bg-[#0056b3] transition-colors active:scale-95",
                  !form.dishName.trim() && "opacity-50 cursor-not-allowed"
                )}
              >
                {t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {slotPickerRecipe && (
        <div
          className="pwa-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-5 backdrop-blur-sm"
          onClick={() => setSlotPickerRecipe(null)}
        >
          <div
            className="w-full max-w-xs rounded-[28px] bg-white p-5 shadow-[0_24px_80px_rgba(0,0,0,0.22)] space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-black">{t('chooseMealSlot')}</h3>
              <button type="button" onClick={() => setSlotPickerRecipe(null)} className="rounded-full bg-[#F2F2F7] p-1.5 text-gray-500">
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(['breakfast', 'lunch', 'snack', 'dinner'] as MealType[]).map(slot => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => void addRecipeToToday(slotPickerRecipe, slot)}
                  className="rounded-[18px] bg-[#F2F2F7] py-3 text-sm font-semibold text-black hover:bg-[#007AFF]/10 hover:text-[#007AFF] active:scale-95 transition-colors"
                >
                  {t(slot)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <TutorialModal
        isOpen={isRecipeOpen}
        onClose={() => setIsRecipeOpen(false)}
        title={recipeTitle}
        content={recipeContent}
        imageDataList={recipeImages}
        isLoading={false}
        footerAction={selectedRecipe ? (
          <button
            type="button"
            onClick={() => handleRequestAddToToday(selectedRecipe)}
            className="flex w-full items-center justify-center gap-2 rounded-[20px] bg-[#007AFF] py-3.5 text-sm font-semibold text-white active:scale-95 transition-transform"
          >
            <CalendarPlus size={18} />
            <span>{t('addToPlan')}</span>
          </button>
        ) : undefined}
      />

      {toastMessage && (
        <div className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/85 px-4 py-2 text-xs font-semibold text-white shadow-lg">
          <Check size={14} className="text-[#34C759]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
