import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Download,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface LabBiViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface BiSummaryResponse {
  kpis: {
    totalSamples: number;
    completedSamples: number;
    pendingSamples: number;
    overdueSamples: number;
    avgTurnaroundHours: number | null;
    reanalysisRatePct: number;
    qcPassRatePct: number | null;
    instrumentUtilizationPct: number | null;
    instrumentDowntimePct: number | null;
    storageUsedMb: number;
    storageLimitMb: number;
    aiCallsThisMonth: number;
    aiLimitPerMonth: number;
  };
  monthlyActivity: Array<{ month: string; analyses: number; orders: number }>;
  periodComparison: { currentMonthTotal: number; previousMonthTotal: number };
  costAnalysis: {
    configured: boolean;
    currency: string;
    perTechniqueCost: Record<string, number>;
    estimatedTotalCost: number | null;
    notice: string;
  };
  workspaces: Array<{ id: string; name: string }>;
}

const DEMO_BI: BiSummaryResponse = {
  kpis: {
    totalSamples: 148,
    completedSamples: 132,
    pendingSamples: 16,
    overdueSamples: 2,
    avgTurnaroundHours: 14.6,
    reanalysisRatePct: 2.7,
    qcPassRatePct: 97.4,
    instrumentUtilizationPct: 84.0,
    instrumentDowntimePct: 6.0,
    storageUsedMb: 184.5,
    storageLimitMb: 2048,
    aiCallsThisMonth: 126,
    aiLimitPerMonth: 500,
  },
  monthlyActivity: [
    { month: '2026-07', analyses: 18, orders: 6 },
    { month: '2026-08', analyses: 22, orders: 9 },
    { month: '2026-09', analyses: 25, orders: 11 },
    { month: '2026-10', analyses: 29, orders: 12 },
    { month: '2026-11', analyses: 31, orders: 14 },
    { month: '2026-12', analyses: 36, orders: 17 },
  ],
  periodComparison: { currentMonthTotal: 53, previousMonthTotal: 45 },
  costAnalysis: {
    configured: false,
    currency: 'USD',
    perTechniqueCost: {},
    estimatedTotalCost: null,
    notice:
      'Optional cost-per-analysis uses ONLY unit rates explicitly configured by your Laboratory Administrator; ChromAI never invents lab pricing.',
  },
  workspaces: [{ id: 'demo-ws', name: '[Synthetic] Main QC Lab' }],
};

export const LabBiView: React.FC<LabBiViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [data, setData] = useState<BiSummaryResponse | null>(isDemoMode ? DEMO_BI : null);
  const [denied, setDenied] = useState(false);
  const [deniedMsg, setDeniedMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [techniqueFilter, setTechniqueFilter] = useState('');

  // Customizable widget visibility
  const [showOps, setShowOps] = useState(true);
  const [showQuality, setShowQuality] = useState(true);
  const [showTrend, setShowTrend] = useState(true);
  const [showCost, setShowCost] = useState(true);

  // Optional cost config inputs (manager-entered only)
  const [costCurrency, setCostCurrency] = useState('USD');
  const [hplcCost, setHplcCost] = useState('');
  const [gcCost, setGcCost] = useState('');
  const [ftirCost, setFtirCost] = useState('');

  const loadBi = useCallback(async () => {
    if (isDemoMode) {
      setData(DEMO_BI);
      return;
    }
    setLoading(true);
    setDenied(false);
    try {
      const qs = new URLSearchParams();
      if (workspaceFilter) qs.set('workspaceId', workspaceFilter);
      if (techniqueFilter) qs.set('technique', techniqueFilter);
      const res = await apiFetch(`/api/bi/summary${qs.toString() ? `?${qs.toString()}` : ''}`);
      if (res.status === 403) {
        const d = await res.json();
        setDenied(true);
        setDeniedMsg(d.error || 'Access restricted.');
        setData(null);
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as BiSummaryResponse;
        setData(d);
        setCostCurrency(d.costAnalysis.currency || 'USD');
        if (d.costAnalysis.perTechniqueCost['HPLC'] !== undefined) {
          setHplcCost(String(d.costAnalysis.perTechniqueCost['HPLC']));
        }
        if (d.costAnalysis.perTechniqueCost['GC'] !== undefined) {
          setGcCost(String(d.costAnalysis.perTechniqueCost['GC']));
        }
        if (d.costAnalysis.perTechniqueCost['FTIR'] !== undefined) {
          setFtirCost(String(d.costAnalysis.perTechniqueCost['FTIR']));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, workspaceFilter, techniqueFilter]);

  useEffect(() => {
    void loadBi();
  }, [loadBi]);

  const handleSaveCostConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const perTechniqueCost: Record<string, number> = {};
    if (hplcCost !== '') perTechniqueCost['HPLC'] = Number(hplcCost);
    if (gcCost !== '') perTechniqueCost['GC'] = Number(gcCost);
    if (ftirCost !== '') perTechniqueCost['FTIR'] = Number(ftirCost);

    const res = await apiFetch('/api/bi/cost-config', {
      method: 'PUT',
      body: JSON.stringify({ currency: costCurrency, perTechniqueCost }),
    });
    const out = await res.json();
    if (!res.ok) {
      onNotify('error', out.error || 'Could not save cost config');
      return;
    }
    onNotify('success', isAr ? 'تم حفظ تكلفة التحليل الاختيارية' : 'Optional analysis unit costs saved');
    await loadBi();
  };

  const exportJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chromai-bi-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    if (!data) return;
    const lines = [
      'Metric,Value',
      `Total Samples,${data.kpis.totalSamples}`,
      `Completed Samples,${data.kpis.completedSamples}`,
      `Pending Samples,${data.kpis.pendingSamples}`,
      `Overdue Samples,${data.kpis.overdueSamples}`,
      `Average Turnaround (hrs),${data.kpis.avgTurnaroundHours ?? 'N/A'}`,
      `Reanalysis Rate (%),${data.kpis.reanalysisRatePct}`,
      `QC Pass Rate (%),${data.kpis.qcPassRatePct ?? 'N/A'}`,
      `Instrument Utilization (%),${data.kpis.instrumentUtilizationPct ?? 'N/A'}`,
      `Instrument Downtime (%),${data.kpis.instrumentDowntimePct ?? 'N/A'}`,
      `Storage Used (MB),${data.kpis.storageUsedMb}`,
      `AI Calls This Month,${data.kpis.aiCallsThisMonth}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chromai-bi-kpis-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (denied) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs space-y-2">
        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-50">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          {isAr ? 'تحليلات أعمال المختبر غير متاحة لدورك أو خطتك' : 'Laboratory BI Access Restricted'}
        </div>
        <p className="text-slate-600 dark:text-slate-400">{deniedMsg}</p>
      </div>
    );
  }

  const maxBar = Math.max(
    1,
    ...(data?.monthlyActivity.map((m) => m.analyses + m.orders) ?? [1])
  );
  const delta =
    data && data.periodComparison.previousMonthTotal > 0
      ? Math.round(
          ((data.periodComparison.currentMonthTotal - data.periodComparison.previousMonthTotal) /
            data.periodComparison.previousMonthTotal) *
            100
        )
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'تحليلات أعمال المختبر (Laboratory BI)' : 'Laboratory Business Intelligence'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isDemoMode
              ? isAr
                ? 'مؤشرات اصطناعية توضيحية في وضع العرض الآمن (Synthetic Preview).'
                : 'Synthetic operational KPI preview in Safe Demo Mode.'
              : isAr
                ? 'مؤشرات تشغيلية حية محسوبة من سجلات مؤسستك في PostgreSQL مع فلاتر وتصدير CSV/JSON.'
                : 'Role-scoped operational metrics computed live from your organization records in PostgreSQL.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
          {!isDemoMode && (
            <button
              type="button"
              onClick={() => void loadBi()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {isAr ? 'تحديث' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {/* Filters & Customizable Widget Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={workspaceFilter}
            onChange={(e) => setWorkspaceFilter(e.target.value)}
            className="px-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          >
            <option value="">{isAr ? 'جميع المختبرات' : 'All Lab Workspaces'}</option>
            {(data?.workspaces ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <select
            value={techniqueFilter}
            onChange={(e) => setTechniqueFilter(e.target.value)}
            className="px-2.5 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          >
            <option value="">{isAr ? 'جميع التقنيات' : 'All Techniques'}</option>
            {['HPLC', 'UHPLC', 'GC', 'GC-MS', 'IC', 'FTIR', 'UV-Vis', 'Raman'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {[
            { label: 'Operations', val: showOps, set: setShowOps },
            { label: 'Quality & Instruments', val: showQuality, set: setShowQuality },
            { label: 'Monthly Trend', val: showTrend, set: setShowTrend },
            { label: 'Optional Costing', val: showCost, set: setShowCost },
          ].map((w) => (
            <label key={w.label} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={w.val}
                onChange={(e) => w.set(e.target.checked)}
                className="rounded"
              />
              <span>{w.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Operations KPIs */}
      {data && showOps && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: isAr ? 'إجمالي العينات' : 'Total Samples', value: String(data.kpis.totalSamples) },
            { label: isAr ? 'المكتملة' : 'Completed', value: String(data.kpis.completedSamples) },
            { label: isAr ? 'قيد الانتظار' : 'Pending', value: String(data.kpis.pendingSamples) },
            { label: isAr ? 'المتأخرة' : 'Overdue', value: String(data.kpis.overdueSamples) },
            {
              label: isAr ? 'متوسط زمن الإنجاز' : 'Avg Turnaround',
              value: data.kpis.avgTurnaroundHours !== null ? `${data.kpis.avgTurnaroundHours} h` : '—',
            },
            {
              label: isAr ? 'معدل إعادة التحليل' : 'Reanalysis Rate',
              value: `${data.kpis.reanalysisRatePct}%`,
            },
          ].map((k) => (
            <div
              key={k.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{k.label}</div>
              <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                {k.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quality, Instruments & Quotas */}
      {data && showQuality && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            {
              label: isAr ? 'نسبة نجاح QC' : 'QC Pass Rate',
              value: data.kpis.qcPassRatePct !== null ? `${data.kpis.qcPassRatePct}%` : 'N/A',
            },
            {
              label: isAr ? 'تشغيل الأجهزة' : 'Instrument Utilization',
              value:
                data.kpis.instrumentUtilizationPct !== null
                  ? `${data.kpis.instrumentUtilizationPct}%`
                  : 'N/A',
            },
            {
              label: isAr ? 'توقف الأجهزة' : 'Instrument Downtime',
              value:
                data.kpis.instrumentDowntimePct !== null
                  ? `${data.kpis.instrumentDowntimePct}%`
                  : 'N/A',
            },
            {
              label: isAr ? 'التخزين المستخدم' : 'Storage Used',
              value: `${data.kpis.storageUsedMb} / ${data.kpis.storageLimitMb} MB`,
            },
            {
              label: isAr ? 'استخدام AI الشهري' : 'AI Usage (Month)',
              value: `${data.kpis.aiCallsThisMonth} / ${data.kpis.aiLimitPerMonth}`,
            },
          ].map((k) => (
            <div
              key={k.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{k.label}</div>
              <div className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                {k.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Monthly Activity Trend & Period Comparison */}
      {data && showTrend && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
              {isAr ? 'النشاط الشهري ومقارنة الفترات (آخر 6 أشهر)' : 'Monthly Activity & Period Comparison (6 Months)'}
            </h3>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
              This Month: {data.periodComparison.currentMonthTotal} · Prev Month:{' '}
              {data.periodComparison.previousMonthTotal}
              {delta !== null ? ` (${delta >= 0 ? '+' : ''}${delta}%)` : ''}
            </div>
          </div>

          <div className="grid grid-cols-6 gap-3 items-end h-40 pt-4">
            {data.monthlyActivity.map((m) => {
              const total = m.analyses + m.orders;
              const hPct = Math.max(4, Math.round((total / maxBar) * 100));
              return (
                <div key={m.month} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {total}
                  </div>
                  <div className="w-full max-w-[44px] bg-slate-100 dark:bg-slate-800 rounded-t h-24 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-blue-700 dark:bg-blue-500 rounded-t transition-all"
                      style={{ height: `${hPct}%` }}
                      title={`${m.month}: ${m.analyses} analyses, ${m.orders} orders`}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">{m.month.slice(2)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Manager-Entered Cost-Per-Analysis Module */}
      {data && showCost && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
              {isAr ? 'حاسبة تكلفة التحليل الاختيارية (بإدخال مدير المختبر فقط)' : 'Optional Cost-Per-Analysis Calculator'}
            </h3>
            <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-50">
              {data.costAnalysis.configured && data.costAnalysis.estimatedTotalCost !== null
                ? `${data.costAnalysis.currency} ${data.costAnalysis.estimatedTotalCost.toFixed(2)}`
                : isAr
                  ? 'غير مضبوطة (لم تُدخل تكاليف)'
                  : 'Not Configured (No unit costs entered)'}
            </div>
          </div>
          <p className="text-slate-500 dark:text-slate-400">{data.costAnalysis.notice}</p>

          {!isDemoMode && authUser?.permissions.canManageOrganization && (
            <form onSubmit={handleSaveCostConfig} className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2">
              <input
                type="text"
                value={costCurrency}
                onChange={(e) => setCostCurrency(e.target.value)}
                placeholder="USD"
                className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                value={hplcCost}
                onChange={(e) => setHplcCost(e.target.value)}
                placeholder="HPLC unit cost"
                className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                value={gcCost}
                onChange={(e) => setGcCost(e.target.value)}
                placeholder="GC unit cost"
                className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                value={ftirCost}
                onChange={(e) => setFtirCost(e.target.value)}
                placeholder="FTIR unit cost"
                className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <button
                type="submit"
                className="px-3 py-1.5 font-semibold text-white bg-slate-900 dark:bg-blue-700 rounded"
              >
                {isAr ? 'حفظ التكاليف' : 'Save Unit Costs'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
