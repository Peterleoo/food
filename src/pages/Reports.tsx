import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type MealHistory } from '../db';
import { generateReport } from '../services/ai';
import { FileText, RefreshCw, Heart, HeartOff, AlertCircle, Utensils, ThumbsUp, ThumbsDown, Plus, Check, ChevronDown } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { clsx } from 'clsx';
import { useLanguage } from '../contexts/LanguageContext';
import { getLocalDateDaysAgo } from '../utils/date';
import { notifyMealDataChanged } from '../services/sync';
import { ensureRecipeTitle } from '../recipeDisplay';
import { classifyIngredient, type ShoppingCategory } from '../shoppingList';

const TutorialModal = lazy(() => import('../components/TutorialModal'));

type TimeframeKey = '7d' | '30d';
type CachedReport = { content: string; updatedAt: string };
type DietGroupKey = 'vegetables' | 'protein' | 'staple' | 'fruit' | 'soy';

function getReportCacheKey(timeframe: TimeframeKey) {
  return `aiReportCache:${timeframe}`;
}

function readCachedReport(timeframe: TimeframeKey): CachedReport | null {
  try {
    const raw = localStorage.getItem(getReportCacheKey(timeframe));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedReport>;
    return typeof parsed?.content === 'string' && parsed.content ? { content: parsed.content, updatedAt: parsed.updatedAt || '' } : null;
  } catch {
    return null;
  }
}

export default function Reports() {
  const { language, t } = useLanguage();
  const [timeframe, setTimeframe] = useState<TimeframeKey>('7d');
  const [reportContent, setReportContent] = useState(() => readCachedReport('7d')?.content || '');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalMeal, setModalMeal] = useState<MealHistory | null>(null);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set());
  const [showAllDays, setShowAllDays] = useState(false);

  useEffect(() => {
    setReportContent(readCachedReport(timeframe)?.content || '');
    setError(null);
    setShowAllDays(false);
    setExpandedDates(new Set());
  }, [timeframe]);

  const history = useLiveQuery(async () => {
    const days = timeframe === '30d' ? 29 : 6;
    const startDate = getLocalDateDaysAgo(days);
    const rows = await db.mealHistory.where('date').aboveOrEqual(startDate).toArray();
    return rows.sort((a, b) => b.date.localeCompare(a.date) || (b.id || 0) - (a.id || 0));
  }, [timeframe]);

  const dislikePrefs = useLiveQuery(() => db.preferences.where('type').equals('dislike').toArray());
  const dislikeSet = useMemo(
    () => new Set((dislikePrefs || []).map(item => item.item.toLowerCase())),
    [dislikePrefs]
  );

  const isHistoryLoading = history === undefined;

  const handleGenerateReport = async () => {
    if (!history || history.length === 0) {
      setError(t('notEnoughHistory'));
      return;
    }

    setIsGenerating(true);
    setError(null);
    try {
      const content = await generateReport(timeframe === '30d' ? 'monthly' : 'weekly', history, language);
      setReportContent(content);
      try {
        localStorage.setItem(
          getReportCacheKey(timeframe),
          JSON.stringify({ content, updatedAt: new Date().toISOString() })
        );
      } catch {}
    } catch (err) {
      console.error(err);
      setError(t('failedReport'));
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleStatus = async (meal: MealHistory, status: 'eaten' | 'rejected') => {
    if (!meal.id) return;
    await db.mealHistory.update(meal.id, { status: meal.status === status ? 'pending' : status });
    notifyMealDataChanged();
  };

  const addDishToDislikes = async (dishName: string) => {
    const normalized = dishName.trim().toLowerCase();
    if (!normalized || dislikeSet.has(normalized)) return;
    await db.preferences.add({ type: 'dislike', item: normalized });
    notifyMealDataChanged();
  };

  const insights = useMemo(() => {
    const rows = history || [];
    let eaten = 0;
    let rejected = 0;
    let pending = 0;
    const uniqueIngredients = new Set<string>();
    const groupCounts: Record<DietGroupKey, number> = {
      vegetables: 0,
      protein: 0,
      staple: 0,
      fruit: 0,
      soy: 0
    };
    const likedCounts = new Map<string, number>();
    const dislikedCounts = new Map<string, number>();

    rows.forEach(meal => {
      if (meal.status === 'eaten') {
        eaten += 1;
        likedCounts.set(meal.dishName, (likedCounts.get(meal.dishName) || 0) + 1);
      } else if (meal.status === 'rejected') {
        rejected += 1;
        dislikedCounts.set(meal.dishName, (dislikedCounts.get(meal.dishName) || 0) + 1);
      } else {
        pending += 1;
      }

      meal.ingredients.forEach(raw => {
        const classified = classifyIngredient(raw);
        if (!classified) return;
        uniqueIngredients.add(classified.name);
        const cat: ShoppingCategory = classified.category;
        if (cat === 'vegetables') groupCounts.vegetables += 1;
        else if (cat === 'meat' || cat === 'eggDairy') groupCounts.protein += 1;
        else if (cat === 'staple') groupCounts.staple += 1;
        else if (cat === 'fruit') groupCounts.fruit += 1;
        else if (cat === 'soy') groupCounts.soy += 1;
      });
    });

    const total = rows.length;
    const evaluated = eaten + rejected;
    const likeRate = evaluated > 0 ? Math.round((eaten / evaluated) * 100) : null;
    const totalGroupHits = Object.values(groupCounts).reduce((sum, n) => sum + n, 0);

    const topLiked = Array.from(likedCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 6);
    const topDisliked = Array.from(dislikedCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 6);

    return {
      total,
      eaten,
      rejected,
      pending,
      likeRate,
      ingredientCount: uniqueIngredients.size,
      groupCounts,
      totalGroupHits,
      topLiked,
      topDisliked
    };
  }, [history]);

  const groupedHistory = useMemo(() => {
    const groups: Array<{ date: string; meals: MealHistory[]; eaten: number; rejected: number }> = [];
    const map = new Map<string, { date: string; meals: MealHistory[]; eaten: number; rejected: number }>();
    (history || []).forEach(meal => {
      let group = map.get(meal.date);
      if (!group) {
        group = { date: meal.date, meals: [], eaten: 0, rejected: 0 };
        map.set(meal.date, group);
        groups.push(group);
      }
      group.meals.push(meal);
      if (meal.status === 'eaten') group.eaten += 1;
      if (meal.status === 'rejected') group.rejected += 1;
    });
    return groups;
  }, [history]);

  useEffect(() => {
    if (!groupedHistory.length) return;
    setExpandedDates(prev => {
      if (prev.size > 0) return prev;
      return new Set(groupedHistory.slice(0, 2).map(group => group.date));
    });
  }, [groupedHistory]);

  const toggleDateGroup = (date: string) => {
    setExpandedDates(prev => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const visibleGroups = showAllDays ? groupedHistory : groupedHistory.slice(0, 5);
  const hiddenDaysCount = Math.max(0, groupedHistory.length - 5);

  const dietStructureItems: Array<{ key: DietGroupKey; label: string; color: string }> = [
    { key: 'vegetables', label: t('catVegetables'), color: '#34C759' },
    { key: 'protein', label: t('proteinGroup'), color: '#FF9500' },
    { key: 'staple', label: t('catStaple'), color: '#007AFF' },
    { key: 'fruit', label: t('catFruit'), color: '#FF2D55' },
    { key: 'soy', label: t('catSoy'), color: '#5856D6' }
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-5 px-2 pb-6">
      <div className="flex h-11 items-center justify-between gap-3 px-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-black">{t('repTitle')}</h2>
        <div className="bg-black/[0.06] p-1 rounded-full flex items-center space-x-1 shrink-0">
          <button
            type="button"
            onClick={() => setTimeframe('7d')}
            className={clsx(
              "h-8 px-3.5 text-xs font-semibold rounded-full transition-all",
              timeframe === '7d' ? "bg-white text-black shadow-sm" : "text-gray-500 hover:text-black"
            )}
          >
            {t('last7Days')}
          </button>
          <button
            type="button"
            onClick={() => setTimeframe('30d')}
            className={clsx(
              "h-8 px-3.5 text-xs font-semibold rounded-full transition-all",
              timeframe === '30d' ? "bg-white text-black shadow-sm" : "text-gray-500 hover:text-black"
            )}
          >
            {t('last30Days')}
          </button>
        </div>
      </div>

      {/* 模块 1：饮食概览 */}
      <div className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] mx-2 space-y-4">
        {isHistoryLoading ? (
          <div className="space-y-4 animate-pulse">
            <div className="grid grid-cols-3 gap-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="space-y-2 flex flex-col items-center">
                  <div className="h-8 w-12 rounded-xl bg-gray-200/80" />
                  <div className="h-3 w-10 rounded bg-gray-100" />
                </div>
              ))}
            </div>
            <div className="h-2.5 w-full rounded-full bg-gray-100" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-black tracking-tight tabular-nums">{insights.total}</p>
                <p className="text-[11px] font-semibold text-gray-400 mt-1">{t('totalMeals')}</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-black tracking-tight tabular-nums">
                  {insights.likeRate !== null ? `${insights.likeRate}%` : '—'}
                </p>
                <p className="text-[11px] font-semibold text-gray-400 mt-1">{t('likeRate')}</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-black tracking-tight tabular-nums">{insights.ingredientCount}</p>
                <p className="text-[11px] font-semibold text-gray-400 mt-1">{t('ingredientVariety')}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
                {insights.total > 0 && (
                  <>
                    {insights.eaten > 0 && (
                      <div style={{ width: `${(insights.eaten / insights.total) * 100}%` }} className="bg-[#34C759]" />
                    )}
                    {insights.pending > 0 && (
                      <div style={{ width: `${(insights.pending / insights.total) * 100}%` }} className="bg-[#D1D1D6]" />
                    )}
                    {insights.rejected > 0 && (
                      <div style={{ width: `${(insights.rejected / insights.total) * 100}%` }} className="bg-[#FF3B30]" />
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] font-medium text-gray-400 tabular-nums">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#34C759]" />
                  {t('eaten')} {insights.eaten}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#D1D1D6]" />
                  {t('pending')} {insights.pending}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#FF3B30]" />
                  {t('rejected')} {insights.rejected}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 模块 2：膳食结构覆盖 */}
      <div className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] mx-2 space-y-3.5">
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">{t('dietStructure')}</h3>
        {isHistoryLoading ? (
          <div className="space-y-2.5 animate-pulse">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-4 w-full rounded bg-gray-100" />
            ))}
          </div>
        ) : insights.totalGroupHits === 0 ? (
          <p className="py-3 text-center text-sm text-gray-400">{t('noRecentMeals')}</p>
        ) : (
          <div className="space-y-2.5">
            {dietStructureItems.map(item => {
              const count = insights.groupCounts[item.key];
              const pct = Math.round((count / insights.totalGroupHits) * 100);
              return (
                <div key={item.key} className="flex items-center gap-3">
                  <span className="w-14 shrink-0 text-xs font-semibold text-gray-600">{item.label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.05]">
                    <div
                      style={{ width: `${pct}%`, backgroundColor: item.color }}
                      className="h-full rounded-full transition-all duration-300"
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right text-xs font-bold text-gray-500 tabular-nums">{pct}%</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 模块 3：口味红黑榜 */}
      {!isHistoryLoading && (insights.topLiked.length > 0 || insights.topDisliked.length > 0) && (
        <div className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] mx-2 space-y-4">
          {insights.topLiked.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#34C759]">
                <ThumbsUp size={13} />
                <span>{t('topLikedDishes')}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {insights.topLiked.map(([name, count]) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/10 px-3 py-1 text-xs font-semibold text-[#1F8A3B]"
                  >
                    <span>{name}</span>
                    {count > 1 && <span className="text-[10px] opacity-75">×{count}</span>}
                  </span>
                ))}
              </div>
            </div>
          )}

          {insights.topDisliked.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FF3B30]">
                <ThumbsDown size={13} />
                <span>{t('topDislikedDishes')}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {insights.topDisliked.map(([name, count]) => {
                  const alreadyDisliked = dislikeSet.has(name.trim().toLowerCase());
                  return (
                    <div
                      key={name}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#FF3B30]/10 pl-3 pr-1.5 py-1 text-xs font-semibold text-[#FF3B30]"
                    >
                      <span>{name}</span>
                      {count > 1 && <span className="text-[10px] opacity-75">×{count}</span>}
                      <button
                        type="button"
                        onClick={() => void addDishToDislikes(name)}
                        disabled={alreadyDisliked}
                        className={clsx(
                          "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors",
                          alreadyDisliked
                            ? "bg-white/70 text-gray-500 cursor-default"
                            : "bg-white text-[#FF3B30] shadow-xs active:scale-95"
                        )}
                      >
                        {alreadyDisliked ? <Check size={10} /> : <Plus size={10} />}
                        <span>{alreadyDisliked ? t('addedToDislikes') : t('addToDislikes')}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 模块 4：AI 饮食建议（按周期缓存） */}
      <div className="bg-white rounded-[28px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden mx-2">
        <div className="p-5 border-b border-black/5 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 bg-[#007AFF]/10 rounded-full flex items-center justify-center">
              <FileText className="text-[#007AFF]" size={18} />
            </div>
            <h3 className="text-lg font-bold text-black tracking-tight">{t('aiAnalysis')}</h3>
          </div>
          <button
            onClick={handleGenerateReport}
            disabled={isGenerating || !history?.length}
            className="flex items-center space-x-2 bg-[#F2F2F7] text-[#007AFF] px-4 py-2 rounded-full text-xs font-semibold hover:bg-gray-200 transition-colors disabled:opacity-50 active:scale-95"
          >
            <RefreshCw size={15} className={clsx(isGenerating && "animate-spin")} />
            <span>{t('generate')}</span>
          </button>
        </div>

        <div className="p-5">
          {error && (
            <div className="bg-[#FF3B30]/10 text-[#FF3B30] p-4 rounded-[20px] flex items-start space-x-3 mb-4">
              <AlertCircle className="shrink-0 mt-0.5" size={20} />
              <p className="text-sm font-medium">{error}</p>
            </div>
          )}

          {isGenerating ? (
            <div className="flex flex-col items-center justify-center py-8 space-y-3">
              <div className="w-7 h-7 border-4 border-[#007AFF] border-t-transparent rounded-full animate-spin"></div>
              <p className="text-sm text-gray-500 font-medium">{t('analyzing')}</p>
            </div>
          ) : reportContent ? (
            <div className="prose prose-blue prose-sm max-w-none">
              <ReactMarkdown>{reportContent}</ReactMarkdown>
            </div>
          ) : (
            <div className="text-center py-5">
              <p className="text-sm text-gray-400">{t('clickGenerate')}</p>
            </div>
          )}
        </div>
      </div>

      {/* 模块 5：按天分组餐食足迹 */}
      <div className="bg-white rounded-[28px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden mx-2">
        <div className="p-5 border-b border-black/5 flex items-center gap-3">
          <div className="w-9 h-9 bg-[#FF9500]/10 rounded-full flex items-center justify-center">
            <Utensils className="text-[#FF9500]" size={18} />
          </div>
          <h3 className="text-lg font-bold text-black tracking-tight">{t('mealFootprint')}</h3>
        </div>
        {isHistoryLoading ? (
          <div className="p-5 space-y-3 animate-pulse">
            {[1, 2, 3].map(item => (
              <div key={item} className="h-10 rounded-xl bg-gray-100" />
            ))}
          </div>
        ) : !groupedHistory.length ? (
          <p className="px-5 py-8 text-center text-sm text-gray-400">{t('noRecentMeals')}</p>
        ) : (
          <>
            <div className="divide-y divide-black/[0.05] px-5">
              {visibleGroups.map(group => {
                const isExpanded = expandedDates.has(group.date);
                return (
                  <div key={group.date} className="py-3">
                    <button
                      type="button"
                      onClick={() => toggleDateGroup(group.date)}
                      aria-expanded={isExpanded}
                      className="flex w-full items-center justify-between gap-3 py-1 text-left active:opacity-70"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs font-bold tracking-wider text-black">{group.date}</span>
                        <span className="text-[11px] font-medium text-gray-400 tabular-nums">
                          {group.meals.length} {t('mealsCountUnit')}
                        </span>
                        {group.eaten > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#34C759] tabular-nums">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />
                            {group.eaten}
                          </span>
                        )}
                        {group.rejected > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF3B30] tabular-nums">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#FF3B30]" />
                            {group.rejected}
                          </span>
                        )}
                      </div>
                      <ChevronDown
                        size={16}
                        className={clsx(
                          "shrink-0 text-gray-400 transition-transform duration-200",
                          isExpanded && "rotate-180"
                        )}
                      />
                    </button>

                    {isExpanded && (
                      <div className="mt-2 space-y-1">
                        {group.meals.map(meal => (
                          <div key={meal.id} className="flex items-center justify-between gap-3 py-1.5">
                            <button
                              type="button"
                              onClick={() => setModalMeal(meal)}
                              className="min-w-0 flex-1 flex items-center gap-2 text-left"
                            >
                              <span className="shrink-0 rounded bg-[#F2F2F7] px-1.5 py-0.5 text-[10px] font-bold text-gray-500">
                                {t(meal.mealType)}
                              </span>
                              <span className="truncate text-sm font-semibold text-black">{meal.dishName}</span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void toggleStatus(meal, 'eaten')}
                                className={clsx(
                                  "rounded-full p-1.5 transition-colors active:scale-95",
                                  meal.status === 'eaten' ? "bg-[#34C759]/10 text-[#34C759]" : "bg-[#F2F2F7] text-gray-400"
                                )}
                                title={t('eaten')}
                              >
                                <Heart size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void toggleStatus(meal, 'rejected')}
                                className={clsx(
                                  "rounded-full p-1.5 transition-colors active:scale-95",
                                  meal.status === 'rejected' ? "bg-[#FF3B30]/10 text-[#FF3B30]" : "bg-[#F2F2F7] text-gray-400"
                                )}
                                title={t('rejected')}
                              >
                                <HeartOff size={15} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {hiddenDaysCount > 0 && (
              <div className="border-t border-black/[0.05] px-5 py-3">
                <button
                  type="button"
                  onClick={() => setShowAllDays(prev => !prev)}
                  className="w-full rounded-full bg-[#F2F2F7] py-2 text-xs font-semibold text-gray-600 hover:text-black active:scale-[0.99] transition-colors"
                >
                  {showAllDays ? t('collapseDays') : `${t('showMoreDays')} (${hiddenDaysCount})`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {modalMeal && (
        <Suspense fallback={null}>
          <TutorialModal
            isOpen={Boolean(modalMeal)}
            onClose={() => setModalMeal(null)}
            title={modalMeal.dishName}
            content={ensureRecipeTitle(modalMeal.dishName, modalMeal.tutorial || modalMeal.ingredients.map(item => `- ${item}`).join('\n'))}
            imageData={modalMeal.imageData}
            imageDataList={modalMeal.imageDataList}
            isLoading={false}
          />
        </Suspense>
      )}
    </div>
  );
}
