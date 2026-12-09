import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type MealHistory } from '../db';
import { generateReport } from '../services/ai';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { FileText, RefreshCw, Heart, HeartOff, AlertCircle, Utensils } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { clsx } from 'clsx';
import { useLanguage } from '../contexts/LanguageContext';
import { getLocalDateDaysAgo, getLocalDateString } from '../utils/date';
import { notifyMealDataChanged } from '../services/sync';
import TutorialModal from '../components/TutorialModal';
import { ensureRecipeTitle } from '../recipeDisplay';

export default function Reports() {
  const { language, t } = useLanguage();
  const [timeframe, setTimeframe] = useState<'daily' | 'weekly'>('weekly');
  const [reportContent, setReportContent] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalMeal, setModalMeal] = useState<MealHistory | null>(null);

  const history = useLiveQuery(async () => {
    const startDate = timeframe === 'weekly' ? getLocalDateDaysAgo(6) : getLocalDateString();
    const rows = await db.mealHistory.where('date').aboveOrEqual(startDate).toArray();
    return rows.sort((a, b) => b.date.localeCompare(a.date) || (b.id || 0) - (a.id || 0));
  }, [timeframe]);
  const isHistoryLoading = history === undefined;

  const handleGenerateReport = async () => {
    if (!history || history.length === 0) {
      setError(t('notEnoughHistory'));
      return;
    }

    setIsGenerating(true);
    setError(null);
    try {
      const content = await generateReport(timeframe, history, language);
      setReportContent(content);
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

  const stats = useMemo(() => (
    history?.reduce(
      (acc, curr) => {
        if (curr.status === 'eaten') acc.eaten++;
        if (curr.status === 'rejected') acc.rejected++;
        if (curr.status === 'partial') acc.partial++;
        return acc;
      },
      { eaten: 0, rejected: 0, partial: 0 }
    ) || { eaten: 0, rejected: 0, partial: 0 }
  ), [history]);

  const chartData = useMemo(() => {
    const items = [
      { name: t('eaten'), value: stats.eaten, color: '#34C759' },
      ...(stats.partial > 0 ? [{ name: t('partial'), value: stats.partial, color: '#007AFF' }] : []),
      { name: t('rejected'), value: stats.rejected, color: '#FF3B30' }
    ];
    return items;
  }, [stats, t]);

  return (
    <div className="max-w-2xl mx-auto space-y-5 px-2 pb-6">
      <div className="flex items-center justify-between px-2">
        <h2 className="text-3xl font-bold tracking-tight text-black">{t('repTitle')}</h2>
        <div className="bg-gray-200/70 p-1 rounded-full flex space-x-1">
          <button
            onClick={() => setTimeframe('daily')}
            className={clsx(
              "px-4 py-1.5 text-xs font-semibold rounded-full transition-all",
              timeframe === 'daily' ? "bg-white text-black shadow-sm" : "text-gray-500 hover:text-gray-700"
            )}
          >
            {t('daily')}
          </button>
          <button
            onClick={() => setTimeframe('weekly')}
            className={clsx(
              "px-4 py-1.5 text-xs font-semibold rounded-full transition-all",
              timeframe === 'weekly' ? "bg-white text-black shadow-sm" : "text-gray-500 hover:text-gray-700"
            )}
          >
            {t('weekly')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mx-2">
        <div className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex flex-col items-center justify-center text-center">
          <Heart className="text-[#34C759] mb-2" size={28} />
          {isHistoryLoading ? (
            <div className="h-9 w-12 rounded-xl bg-gray-200/80 animate-pulse" />
          ) : (
            <p className="text-3xl font-bold text-black tracking-tight tabular-nums">{stats.eaten}</p>
          )}
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mt-1">{t('mealsEaten')}</p>
        </div>
        <div className="bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] flex flex-col items-center justify-center text-center">
          <HeartOff className="text-[#FF3B30] mb-2" size={28} />
          {isHistoryLoading ? (
            <div className="h-9 w-12 rounded-xl bg-gray-200/80 animate-pulse" />
          ) : (
            <p className="text-3xl font-bold text-black tracking-tight tabular-nums">{stats.rejected}</p>
          )}
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mt-1">{t('mealsRejected')}</p>
        </div>
      </div>

      <div className="chart-card bg-white rounded-[28px] p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] h-64 flex flex-col mx-2">
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 shrink-0">{t('acceptanceRate')}</h3>
        <div className="flex-1 min-h-0">
          {isHistoryLoading ? (
            <div className="h-full w-full rounded-2xl bg-gray-100 animate-pulse" />
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={chartData} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E5EA" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#8E8E93', fontSize: 12 }} />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8E8E93', fontSize: 12 }} />
              <Tooltip
                cursor={{ fill: '#F2F2F7' }}
                contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 8px 30px rgb(0 0 0 / 0.12)' }}
              />
              <Bar dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={56}>
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          )}
        </div>
      </div>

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
            <div className="flex flex-col items-center justify-center py-10 space-y-3">
              <div className="w-7 h-7 border-4 border-[#007AFF] border-t-transparent rounded-full animate-spin"></div>
              <p className="text-sm text-gray-500 font-medium">{t('analyzing')}</p>
            </div>
          ) : reportContent ? (
            <div className="prose prose-blue prose-sm max-w-none">
              <ReactMarkdown>{reportContent}</ReactMarkdown>
            </div>
          ) : (
            <div className="text-center py-6">
              <p className="text-sm text-gray-400">{t('clickGenerate')}</p>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-[28px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden mx-2">
        <div className="p-5 border-b border-black/5 flex items-center gap-3">
          <div className="w-9 h-9 bg-[#FF9500]/10 rounded-full flex items-center justify-center">
            <Utensils className="text-[#FF9500]" size={18} />
          </div>
          <h3 className="text-lg font-bold text-black tracking-tight">{t('recentMeals')}</h3>
        </div>
        {isHistoryLoading ? (
          <div className="p-5 space-y-3 animate-pulse">
            {[1, 2, 3].map(item => (
              <div key={item} className="h-10 rounded-xl bg-gray-100" />
            ))}
          </div>
        ) : !history.length ? (
          <p className="px-5 py-8 text-center text-sm text-gray-400">{t('noRecentMeals')}</p>
        ) : (
          <div className="divide-y divide-black/[0.04] px-5">
            {history.slice(0, 30).map(meal => (
              <div key={meal.id} className="flex items-center justify-between gap-3 py-3.5">
                <button
                  type="button"
                  onClick={() => setModalMeal(meal)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-black">{meal.dishName}</p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {meal.date} · {t(meal.mealType)}
                  </p>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleStatus(meal, 'eaten')}
                    className={clsx(
                      "rounded-full p-2 transition-colors active:scale-95",
                      meal.status === 'eaten' ? "bg-[#34C759]/10 text-[#34C759]" : "bg-[#F2F2F7] text-gray-400"
                    )}
                    title={t('eaten')}
                  >
                    <Heart size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleStatus(meal, 'rejected')}
                    className={clsx(
                      "rounded-full p-2 transition-colors active:scale-95",
                      meal.status === 'rejected' ? "bg-[#FF3B30]/10 text-[#FF3B30]" : "bg-[#F2F2F7] text-gray-400"
                    )}
                    title={t('rejected')}
                  >
                    <HeartOff size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <TutorialModal
        isOpen={Boolean(modalMeal)}
        onClose={() => setModalMeal(null)}
        title={modalMeal?.dishName || ''}
        content={modalMeal ? ensureRecipeTitle(modalMeal.dishName, modalMeal.tutorial || modalMeal.ingredients.map(item => `- ${item}`).join('\n')) : ''}
        imageData={modalMeal?.imageData}
        imageDataList={modalMeal?.imageDataList}
        isLoading={false}
      />
    </div>
  );
}
