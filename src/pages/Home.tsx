import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import {
  Heart,
  HeartOff,
  ChefHat,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  RotateCcw,
  SlidersHorizontal
} from 'lucide-react';
import { db, type MealHistory } from '../db';
import { generateTutorial, generateSingleMeal } from '../services/ai';
const TutorialModal = lazy(() => import('../components/TutorialModal'));
import { clsx } from 'clsx';
import { useLanguage } from '../contexts/LanguageContext';
import { ensureRecipeTitle, extractRecipeSectionItems } from '../recipeDisplay';
import { createShoppingList, formatShoppingListText, type ShoppingCategory } from '../shoppingList';
import { normalizeUserProfile, USER_PROFILE_CHANGE_EVENT, USER_PROFILE_STORAGE_KEY } from '../profile';
import { NAV_PATHS, TODAY_NAV_TOGGLE_EVENT } from '../navigation';
import { clearMealPlanTaskNotice, getMealPlanTaskSnapshot, startDailyMealPlanTask, subscribeMealPlanTask } from '../mealPlanTask';
import { notifyMealDataChanged } from '../services/sync';
import { getLocalDateString, shiftLocalDate } from '../utils/date';

function readProfile() {
  try {
    return normalizeUserProfile(JSON.parse(localStorage.getItem(USER_PROFILE_STORAGE_KEY) || 'null'));
  } catch {
    return normalizeUserProfile(null);
  }
}

export default function Home() {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const [today, setToday] = useState(() => getLocalDateString());
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateString());
  const [profile, setProfile] = useState(() => readProfile());
  const [mealPlanTask, setMealPlanTask] = useState(() => getMealPlanTaskSnapshot());
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorDialog, setErrorDialog] = useState<null | { title: string; message: string }>(null);
  const [activeView, setActiveView] = useState<'meals' | 'shopping'>('meals');
  const [isCopied, setIsCopied] = useState(false);

  const shoppingBoughtStorageKey = `shoppingBought:${selectedDate}`;
  const [boughtShoppingItems, setBoughtShoppingItems] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(`shoppingBought:${getLocalDateString()}`) || '[]'));
    } catch {
      return new Set();
    }
  });

  // Tutorial state
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [tutorialTitle, setTutorialTitle] = useState('');
  const [tutorialContent, setTutorialContent] = useState('');
  const [tutorialImage, setTutorialImage] = useState<string | undefined>();
  const [tutorialImages, setTutorialImages] = useState<string[]>([]);
  const [isTutorialLoading, setIsTutorialLoading] = useState(false);

  const selectedMeals = useLiveQuery(
    async () => {
      const meals = await db.mealHistory.where('date').equals(selectedDate).toArray();
      return meals.filter(meal => !meal.archived);
    },
    [selectedDate]
  );

  const isMealsLoading = selectedMeals === undefined;
  const isGenerating = mealPlanTask.status === 'running' && mealPlanTask.date === selectedDate;

  const handleGeneratePlan = () => {
    setError(null);
    startDailyMealPlanTask(selectedDate, language, Date.now());
  };

  const handleRegenerateSingle = async (id: number, mealType: MealHistory['mealType']) => {
    setRegeneratingId(id);
    setError(null);
    try {
      const excludedDishes = (selectedMeals || []).map(meal => meal.dishName);
      const newMeal = await generateSingleMeal(selectedDate, mealType, language, excludedDishes);
      if (newMeal) {
        await db.transaction('rw', db.mealHistory, async () => {
          const currentMeal = await db.mealHistory.get(id);
          const nextMeal: Omit<MealHistory, 'id'> = {
            date: currentMeal?.date || selectedDate,
            mealType: newMeal.mealType || currentMeal?.mealType || mealType,
            dishName: newMeal.dishName,
            ingredients: newMeal.ingredients,
            status: 'pending',
            archived: false,
            tutorial: newMeal.tutorial,
            imageData: newMeal.imageData,
            imageDataList: newMeal.imageDataList
          };

          if (currentMeal && currentMeal.status !== 'pending') {
            await db.mealHistory.update(id, { archived: true });
            await db.mealHistory.add(nextMeal);
            return;
          }

          await db.mealHistory.update(id, nextMeal);
        });
        notifyMealDataChanged();
      }
    } catch (e) {
      console.error(e);
      setError(t('errorGenerate'));
    } finally {
      setRegeneratingId(null);
    }
  };

  const updateMealStatus = async (id: number, status: 'eaten' | 'rejected', currentStatus: string) => {
    await db.mealHistory.update(id, { status: currentStatus === status ? 'pending' : status });
    notifyMealDataChanged();
  };

  const openTutorial = async (
    dishName: string,
    ingredients: string[],
    existingTutorial?: string,
    id?: number,
    imageData?: string,
    imageDataList?: string[]
  ) => {
    setTutorialTitle(dishName);
    setTutorialImage(imageData);
    setTutorialImages(imageDataList || (imageData ? [imageData] : []));
    setIsTutorialOpen(true);

    if (existingTutorial) {
      setTutorialContent(ensureRecipeTitle(dishName, existingTutorial));
      setIsTutorialLoading(false);
      return;
    }

    setIsTutorialLoading(true);
    try {
      const content = await generateTutorial(dishName, ingredients, language);
      const titledContent = ensureRecipeTitle(dishName, content);
      setTutorialContent(titledContent);
      if (id) {
        await db.mealHistory.update(id, { tutorial: titledContent });
        notifyMealDataChanged();
      }
    } catch {
      setTutorialContent(t('failedTutorial'));
    } finally {
      setIsTutorialLoading(false);
    }
  };

  const mealOrder = { breakfast: 1, lunch: 2, snack: 3, dinner: 4 };
  const sortedMeals = useMemo(() => {
    if (!selectedMeals) return undefined;
    return [...selectedMeals].sort((a, b) => {
      const aOrder = mealOrder[a.mealType.toLowerCase() as keyof typeof mealOrder] || 99;
      const bOrder = mealOrder[b.mealType.toLowerCase() as keyof typeof mealOrder] || 99;
      return aOrder - bOrder;
    });
  }, [selectedMeals]);

  const relativeTag = useMemo(() => {
    if (selectedDate === today) return t('today');
    if (selectedDate === shiftLocalDate(today, -1)) return t('yesterday');
    if (selectedDate === shiftLocalDate(today, 1)) return t('tomorrow');
    return '';
  }, [selectedDate, today, t]);

  const compactDateLabel = useMemo(() => {
    if (relativeTag) return relativeTag;
    return format(parseISO(selectedDate), 'M/d');
  }, [relativeTag, selectedDate]);

  const profileSummary = useMemo(() => {
    if (profile.targetGroup === 'infant') {
      const ageLabel = profile.age >= 12
        ? `${Math.floor(profile.age / 12)}${t('years')}`
        : `${profile.age}${t('months')}`;
      return `${t('infant')} · ${ageLabel} · ${t('servings')} ${profile.peopleCount}`;
    }
    return `${t(profile.targetGroup)} · ${t('servings')} ${profile.peopleCount}`;
  }, [profile, t]);

  const shoppingList = useMemo(
    () => createShoppingList(selectedMeals || [], profile, language),
    [selectedMeals, profile, language]
  );

  const shoppingCategoryLabels: Record<ShoppingCategory, string> = {
    vegetables: t('catVegetables'),
    meat: t('catMeat'),
    fruit: t('catFruit'),
    staple: t('catStaple'),
    eggDairy: t('catEggDairy'),
    soy: t('catSoy'),
    other: t('catOther')
  };

  const shoppingCategoryOrder: ShoppingCategory[] = ['vegetables', 'meat', 'fruit', 'staple', 'eggDairy', 'soy', 'other'];
  const groupedShoppingList = useMemo(
    () => shoppingCategoryOrder
      .map(category => ({
        category,
        items: shoppingList.filter(item => item.category === category)
      }))
      .filter(group => group.items.length > 0),
    [shoppingList]
  );

  const boughtCount = useMemo(
    () => shoppingList.filter(item => boughtShoppingItems.has(item.name)).length,
    [shoppingList, boughtShoppingItems]
  );

  const toggleShoppingBought = (name: string) => {
    setBoughtShoppingItems(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const handleCopyShoppingList = async () => {
    if (!shoppingList.length) return;
    const text = formatShoppingListText(
      shoppingList,
      `${t('shoppingList')} (${selectedDate})`,
      profileSummary
    );
    try {
      await navigator.clipboard?.writeText(text);
      setIsCopied(true);
      window.setTimeout(() => setIsCopied(false), 1800);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    const syncDateAndProfile = () => {
      const nextToday = getLocalDateString();
      setToday(prev => {
        if (prev !== nextToday) {
          setSelectedDate(curr => (curr === prev ? nextToday : curr));
        }
        return nextToday;
      });
      setProfile(readProfile());
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncDateAndProfile();
    };
    window.addEventListener('focus', syncDateAndProfile);
    window.addEventListener('storage', syncDateAndProfile);
    window.addEventListener(USER_PROFILE_CHANGE_EVENT, syncDateAndProfile);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = window.setInterval(syncDateAndProfile, 60000);
    return () => {
      window.removeEventListener('focus', syncDateAndProfile);
      window.removeEventListener('storage', syncDateAndProfile);
      window.removeEventListener(USER_PROFILE_CHANGE_EVENT, syncDateAndProfile);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    try {
      setBoughtShoppingItems(new Set(JSON.parse(localStorage.getItem(shoppingBoughtStorageKey) || '[]')));
    } catch {
      setBoughtShoppingItems(new Set());
    }
  }, [shoppingBoughtStorageKey]);

  useEffect(() => {
    localStorage.setItem(shoppingBoughtStorageKey, JSON.stringify(Array.from(boughtShoppingItems)));
  }, [boughtShoppingItems, shoppingBoughtStorageKey]);

  useEffect(() => {
    const syncTask = () => setMealPlanTask(getMealPlanTaskSnapshot());
    syncTask();
    return subscribeMealPlanTask(syncTask);
  }, []);

  useEffect(() => {
    if (mealPlanTask.date !== selectedDate) return;
    if (mealPlanTask.status === 'error' && mealPlanTask.error) {
      const message = t(mealPlanTask.error);
      setError(message);
      setErrorDialog({ title: t('aiFallbackTitle'), message });
    }
    if (mealPlanTask.status === 'success') {
      setError(null);
      if (mealPlanTask.warning) {
        setErrorDialog({ title: t('aiFallbackTitle'), message: t('aiFallbackDesc') });
      }
    }
  }, [mealPlanTask, t, selectedDate]);

  useEffect(() => {
    const handleTodayNavToggle = () => {
      if (!selectedMeals?.length) return;
      setActiveView(view => (view === 'meals' ? 'shopping' : 'meals'));
    };
    window.addEventListener(TODAY_NAV_TOGGLE_EVENT, handleTodayNavToggle);
    return () => window.removeEventListener(TODAY_NAV_TOGGLE_EVENT, handleTodayNavToggle);
  }, [selectedMeals?.length]);

  return (
    <div className="space-y-4 max-w-2xl mx-auto px-2">
      <div className="flex items-center justify-between gap-2 px-2">
        <div className="inline-flex shrink-0 items-center rounded-full bg-black/[0.06] p-1">
          <button
            type="button"
            onClick={() => setActiveView('meals')}
            className={clsx(
              "flex h-8 items-center justify-center rounded-full px-3.5 text-xs font-semibold transition-all",
              activeView === 'meals'
                ? "bg-white text-black shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                : "text-gray-500 hover:text-black"
            )}
          >
            {t('mealPlanTitle')}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('shopping')}
            className={clsx(
              "flex h-8 items-center justify-center gap-1 rounded-full px-3.5 text-xs font-semibold transition-all",
              activeView === 'shopping'
                ? "bg-white text-black shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                : "text-gray-500 hover:text-black"
            )}
          >
            <span>{t('shoppingShort')}</span>
            {shoppingList.length > 0 && (
              <span className={clsx(
                "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums",
                activeView === 'shopping' ? "bg-[#007AFF]/10 text-[#007AFF]" : "bg-black/[0.06] text-gray-500"
              )}>
                {shoppingList.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="inline-flex items-center">
            <button
              type="button"
              onClick={() => setSelectedDate(prev => shiftLocalDate(prev, -1))}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-black/[0.05] hover:text-black active:scale-95 transition-colors"
              aria-label="Previous day"
            >
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(today)}
              title={selectedDate}
              className={clsx(
                "min-w-[44px] px-1 text-center text-xs font-semibold transition-colors active:opacity-70",
                selectedDate === today ? "text-gray-700" : "text-[#007AFF]"
              )}
            >
              {compactDateLabel}
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(prev => shiftLocalDate(prev, 1))}
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-black/[0.05] hover:text-black active:scale-95 transition-colors"
              aria-label="Next day"
            >
              <ChevronRight size={17} />
            </button>
          </div>

          {activeView === 'meals' ? (
            <button
              type="button"
              onClick={handleGeneratePlan}
              disabled={isGenerating}
              title={selectedMeals?.length ? t('regenerate') : t('generatePlan')}
              aria-label={selectedMeals?.length ? t('regenerate') : t('generatePlan')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/10 text-[#007AFF] hover:bg-[#007AFF]/20 transition-colors disabled:opacity-50 active:scale-95"
            >
              <RefreshCw size={16} className={clsx(isGenerating && "animate-spin")} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCopyShoppingList}
              disabled={!shoppingList.length}
              title={isCopied ? t('copied') : t('copyList')}
              aria-label={isCopied ? t('copied') : t('copyList')}
              className={clsx(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-35 active:scale-95",
                isCopied ? "bg-[#34C759]/10 text-[#34C759]" : "bg-[#007AFF]/10 text-[#007AFF] hover:bg-[#007AFF]/20"
              )}
            >
              {isCopied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-[#FF3B30]/10 text-[#FF3B30] p-4 rounded-[20px] flex items-start space-x-3 mx-2">
          <AlertCircle className="shrink-0 mt-0.5" size={20} />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {activeView === 'meals' ? (
        <>
          {(isMealsLoading || (isGenerating && !selectedMeals?.length)) && (
            <div className="space-y-4 px-2 pb-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] animate-pulse space-y-3">
                  <div className="h-5 w-14 rounded-md bg-gray-200/80" />
                  <div className="h-6 w-2/5 rounded-lg bg-gray-200/80" />
                  <div className="h-4 w-4/5 rounded bg-gray-100" />
                </div>
              ))}
            </div>
          )}

          {!isMealsLoading && !selectedMeals.length && !isGenerating && (
            <div className="bg-white rounded-[28px] p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] mx-2">
              <div className="w-16 h-16 bg-[#FF9500]/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <ChefHat className="text-[#FF9500]" size={32} />
              </div>
              <h3 className="text-xl font-semibold text-black mb-3 tracking-tight">{t('noMealsTitle')}</h3>
              <button
                type="button"
                onClick={() => navigate(NAV_PATHS.settings)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-200 transition-colors mb-6"
              >
                <SlidersHorizontal size={13} className="text-[#007AFF]" />
                <span>{profileSummary}</span>
              </button>
              <div>
                <button
                  onClick={handleGeneratePlan}
                  className="bg-[#007AFF] text-white px-8 py-3.5 rounded-full font-semibold shadow-sm hover:bg-[#0056b3] transition-colors w-full sm:w-auto active:scale-95"
                >
                  {t('createPlanBtn')}
                </button>
              </div>
            </div>
          )}

          {!isMealsLoading && !!sortedMeals?.length && (
            <div className="space-y-4 px-2 pb-6 page-skeleton">
              {sortedMeals.map((meal) => {
                const mealTypeKey = meal.mealType.toLowerCase() as keyof typeof mealOrder;
                const translatedMealType = t(mealTypeKey) !== mealTypeKey ? t(mealTypeKey) : meal.mealType;
                const nutritionTips = extractRecipeSectionItems(meal.tutorial, 'nutritionTips');

                return (
                  <div key={meal.id} className="relative bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center gap-4 transition-all">
                    <button
                      onClick={() => handleRegenerateSingle(meal.id!, meal.mealType)}
                      disabled={regeneratingId === meal.id}
                      className="absolute top-4 right-4 p-2 bg-[#F2F2F7] text-gray-500 rounded-full hover:bg-gray-200 active:scale-95 transition-all disabled:opacity-50"
                      title={t('regenerate')}
                    >
                      <RefreshCw size={16} className={clsx(regeneratingId === meal.id && "animate-spin")} />
                    </button>

                    {(meal.imageDataList?.[0] || meal.imageData) && (
                      <button
                        type="button"
                        onClick={() => openTutorial(meal.dishName, meal.ingredients, meal.tutorial, meal.id, meal.imageData, meal.imageDataList)}
                        className="h-28 w-full overflow-hidden rounded-[22px] bg-[#F2F2F7] sm:h-24 sm:w-24 sm:shrink-0"
                      >
                        <img
                          src={meal.imageDataList?.[0] || meal.imageData}
                          alt={meal.dishName}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    )}

                    <div className="flex-1 pr-10">
                      <div className="flex items-center space-x-2 mb-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#FF9500] bg-[#FF9500]/10 px-2.5 py-1 rounded-md">
                          {translatedMealType}
                        </span>
                        {meal.status !== 'pending' && (
                          <span className={clsx(
                            "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-md",
                            meal.status === 'eaten' ? "text-[#34C759] bg-[#34C759]/10" : "text-[#FF3B30] bg-[#FF3B30]/10"
                          )}>
                            {t(meal.status as any)}
                          </span>
                        )}
                      </div>
                      <h3 className="text-xl font-bold text-black leading-tight mb-2 tracking-tight">{meal.dishName}</h3>
                      <p className="text-sm text-gray-500 line-clamp-2 leading-relaxed">
                        {meal.ingredients.join(', ')}
                      </p>
                      {!!nutritionTips.length && (
                        <p className="mt-2 line-clamp-1 text-xs text-gray-400">{nutritionTips.join(' · ')}</p>
                      )}
                    </div>

                    <div className="flex items-center space-x-2 sm:flex-col sm:space-x-0 sm:space-y-2 shrink-0">
                      <button
                        onClick={() => openTutorial(meal.dishName, meal.ingredients, meal.tutorial, meal.id, meal.imageData, meal.imageDataList)}
                        className="flex-1 sm:flex-none flex items-center justify-center space-x-2 bg-[#F2F2F7] text-black px-5 py-2.5 rounded-full text-sm font-semibold hover:bg-gray-200 transition-colors active:scale-95"
                      >
                        <ChefHat size={18} />
                        <span>{t('recipe')}</span>
                      </button>

                      <div className="flex space-x-2 flex-1 sm:flex-none">
                        <button
                          onClick={() => updateMealStatus(meal.id!, 'eaten', meal.status)}
                          className={clsx(
                            "flex-1 sm:flex-none flex items-center justify-center p-2.5 rounded-full transition-colors active:scale-95",
                            meal.status === 'eaten' ? "bg-[#34C759]/10 text-[#34C759]" : "bg-[#F2F2F7] text-gray-400 hover:bg-[#34C759]/10 hover:text-[#34C759]"
                          )}
                          title={t('eaten')}
                        >
                          <Heart size={22} />
                        </button>
                        <button
                          onClick={() => updateMealStatus(meal.id!, 'rejected', meal.status)}
                          className={clsx(
                            "flex-1 sm:flex-none flex items-center justify-center p-2.5 rounded-full transition-colors active:scale-95",
                            meal.status === 'rejected' ? "bg-[#FF3B30]/10 text-[#FF3B30]" : "bg-[#F2F2F7] text-gray-400 hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                          )}
                          title={t('rejected')}
                        >
                          <HeartOff size={22} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4 px-2 pb-6 page-skeleton">
          {isMealsLoading ? (
            <div className="space-y-4">
              {[1, 2].map(group => (
                <div key={group} className="rounded-[26px] bg-white px-4 py-4 shadow-[0_8px_30px_rgb(0,0,0,0.04)] animate-pulse space-y-3">
                  <div className="h-3.5 w-12 rounded bg-gray-200/80" />
                  <div className="h-9 w-full rounded-xl bg-gray-100" />
                  <div className="h-9 w-full rounded-xl bg-gray-100" />
                </div>
              ))}
            </div>
          ) : shoppingList.length ? (
            <>
              <div className="flex h-8 items-center justify-between px-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
                  <span>{t('boughtProgress')}</span>
                  <span className="rounded-full bg-black/[0.06] px-2.5 py-0.5 font-bold text-black tabular-nums">
                    {boughtCount} / {shoppingList.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setBoughtShoppingItems(new Set())}
                  disabled={boughtCount === 0}
                  className={clsx(
                    "flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-gray-500 hover:bg-black/[0.05] hover:text-black active:scale-95 transition-opacity",
                    boughtCount > 0 ? "opacity-100" : "opacity-0 pointer-events-none"
                  )}
                >
                  <RotateCcw size={12} />
                  <span>{t('resetBought')}</span>
                </button>
              </div>

              {groupedShoppingList.map(group => (
                <section key={group.category} className="rounded-[26px] bg-white px-4 py-3 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                  <h3 className="px-1 pb-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                    {shoppingCategoryLabels[group.category]}
                  </h3>
                  <div className="divide-y divide-black/[0.04]">
                    {group.items.map(item => {
                      const isBought = boughtShoppingItems.has(item.name);
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => toggleShoppingBought(item.name)}
                          aria-pressed={isBought}
                          className={clsx(
                            "flex w-full items-center justify-between gap-3 py-3 px-1 text-left transition-opacity active:opacity-70",
                            isBought && "opacity-45"
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className={clsx(
                              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors",
                              isBought ? "bg-[#34C759]/10 text-[#34C759]" : "bg-[#F2F2F7] text-gray-300"
                            )}>
                              {isBought ? <CheckCircle2 size={18} /> : <span className="h-3.5 w-3.5 rounded-full border-2 border-current" />}
                            </span>
                            <div className="min-w-0">
                              <p className={clsx("truncate text-base font-semibold text-black", isBought && "line-through")}>
                                {item.name}
                              </p>
                              {!!item.dishes.length && (
                                <p className="truncate text-xs text-gray-400">
                                  {item.dishes.join(' · ')}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs font-bold text-gray-500">
                            {item.amount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </>
          ) : (
            <div className="rounded-[28px] bg-white px-6 py-10 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <p className="text-sm font-medium text-gray-400">{t('noShoppingList')}</p>
            </div>
          )}
        </div>
      )}

      {isTutorialOpen && (
        <Suspense fallback={null}>
          <TutorialModal
            isOpen={isTutorialOpen}
            onClose={() => setIsTutorialOpen(false)}
            title={tutorialTitle}
            content={tutorialContent}
            imageData={tutorialImage}
            imageDataList={tutorialImages}
            isLoading={isTutorialLoading}
          />
        </Suspense>
      )}

      {errorDialog && (
        <div
          className="pwa-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-5 backdrop-blur-sm"
          onClick={() => {
            setErrorDialog(null);
            clearMealPlanTaskNotice();
          }}
        >
          <div
            className="w-full max-w-sm rounded-[28px] bg-white p-6 shadow-[0_24px_80px_rgba(0,0,0,0.22)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]">
              <AlertCircle size={24} />
            </div>
            <h3 className="text-xl font-bold tracking-tight text-black">{errorDialog.title}</h3>
            <p className="mt-2 text-sm font-medium leading-relaxed text-gray-500">{errorDialog.message}</p>
            <button
              type="button"
              onClick={() => {
                setErrorDialog(null);
                clearMealPlanTaskNotice();
              }}
              className="mt-6 w-full rounded-full bg-[#007AFF] px-5 py-3 text-sm font-bold text-white transition-colors active:scale-95"
            >
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
