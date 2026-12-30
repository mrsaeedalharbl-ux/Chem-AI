import React, { useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { evaluateQcSeries } from '../engine/qcEngine';
import { ProcessedChromatogram, QcMeasurement } from '../engine/types';
import { Language } from '../i18n/translations';
import { exportSvgElementAsPng, exportSvgElementAsSvg } from '../utils/chartExport';
import { InfoTooltip } from './InfoTooltip';

interface AiQcInvestigation {
  whatChanged: string;
  whenItChanged: string;
  contributingRuns: string[];
  possibleCauses: string[];
  analystVerificationChecklist: string[];
  reviewDisclaimer: string;
}

interface QualityControlViewProps {
  language: Language;
  measurements: QcMeasurement[];
  onChangeMeasurements: (next: QcMeasurement[]) => void;
  activeProcessed: ProcessedChromatogram;
  aiDataAuthorized?: boolean;
  onToggleAiDataAuthorized?: (next: boolean) => void;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export const QualityControlView: React.FC<QualityControlViewProps> = ({
  language,
  measurements,
  onChangeMeasurements,
  activeProcessed,
  aiDataAuthorized = false,
  onToggleAiDataAuthorized,
  onNotify,
}) => {
  const [chartType, setChartType] = useState<'levey-jennings' | 'shewhart'>('levey-jennings');
  const [useFixedTargets, setUseFixedTargets] = useState<boolean>(true);
  const [targetMeanInput, setTargetMeanInput] = useState<string>('100.0');
  const [targetSdInput, setTargetSdInput] = useState<string>('2.0');

  const [newLabel, setNewLabel] = useState<string>('');
  const [newValue, setNewValue] = useState<string>('');
  const [newNotes, setNewNotes] = useState<string>('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [aiQcResult, setAiQcResult] = useState<AiQcInvestigation | null>(null);
  const [aiQcLoading, setAiQcLoading] = useState(false);
  const [aiQcError, setAiQcError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const targetMeanOverride =
    useFixedTargets && targetMeanInput.trim() ? Number(targetMeanInput) : null;
  const targetSdOverride =
    useFixedTargets && targetSdInput.trim() ? Number(targetSdInput) : null;

  const qcResult = useMemo(
    () => evaluateQcSeries(measurements, targetMeanOverride, targetSdOverride),
    [measurements, targetMeanOverride, targetSdOverride]
  );

  // Linear drift trend across recent runs (units per run)
  const driftSlopePerRun = useMemo(() => {
    const pts = qcResult.points;
    if (pts.length < 3) return 0;
    const n = pts.length;
    const mx = (n - 1) / 2;
    const my = pts.reduce((s, p) => s + p.value, 0) / n;
    let num = 0;
    let den = 0;
    pts.forEach((p, idx) => {
      num += (idx - mx) * (p.value - my);
      den += (idx - mx) ** 2;
    });
    return den > 0 ? num / den : 0;
  }, [qcResult.points]);

  const handleRunAiQcInvestigation = async () => {
    if (!aiDataAuthorized) {
      setAiQcError(
        language === 'ar'
          ? 'يرجى تفعيل موافقة مشاركة بيانات ضبط الجودة مع الذكاء الاصطناعي أولاً.'
          : 'Please authorize sharing QC run statistics with Gemini AI before requesting investigation.'
      );
      return;
    }
    setAiQcLoading(true);
    setAiQcError(null);
    try {
      const res = await apiFetch('/api/ai/qc-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          userAuthorizedDataShare: true,
          qcContext: {
            overallStatus: qcResult.overallStatus,
            targetMean: qcResult.targetMean,
            targetSd: qcResult.targetSd,
            measuredMean: qcResult.measuredMean,
            measuredSd: qcResult.measuredSd,
            cvPercent: qcResult.cvPercent,
            driftSlopePerRun: Number(driftSlopePerRun.toFixed(4)),
            violations: qcResult.violations,
            recentPoints: qcResult.points.map((p) => ({
              runLabel: p.runLabel,
              value: p.value,
              zScore: Number(p.zScore.toFixed(2)),
              status: p.status,
              triggeredRules: p.triggeredRules,
              notes: p.notes,
            })),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI QC Assistant failed');
      setAiQcResult(data);
    } catch (err) {
      setAiQcError(err instanceof Error ? err.message : 'AI QC investigation failed');
    } finally {
      setAiQcLoading(false);
    }
  };

  const handleAddPoint = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(newValue);
    if (!Number.isFinite(val)) return;
    const nextIdx = measurements.length + 1;
    const item: QcMeasurement = {
      id: `qc-${Date.now()}`,
      runLabel: newLabel.trim() || `QC-${String(nextIdx).padStart(2, '0')}`,
      timestamp: new Date().toISOString(),
      parameterName: measurements[0]?.parameterName || 'Check Standard Recovery',
      value: val,
      unit: measurements[0]?.unit || '%',
      analyst: 'Analytical Chemist',
      isSynthetic: false,
      notes: newNotes.trim() || undefined,
    };
    onChangeMeasurements([...measurements, item]);
    setNewLabel('');
    setNewValue('');
    setNewNotes('');
    onNotify?.(
      'success',
      language === 'ar' ? 'تمت إضافة قراءة ضبط الجودة' : 'QC Run Logged',
      `${item.runLabel}: ${item.value} ${item.unit}`
    );
  };

  const handleLogFromActiveRun = () => {
    const primary = activeProcessed.peaks[0];
    if (!primary) return;
    const val = Number(primary.area.toFixed(3));
    const item: QcMeasurement = {
      id: `qc-run-${Date.now()}`,
      runLabel: `RUN-${measurements.length + 1}`,
      timestamp: new Date().toISOString(),
      parameterName: `${activeProcessed.raw.name} (${primary.id} Area)`,
      value: val,
      unit: 'Area',
      analyst: 'Active Workbench',
      isSynthetic: activeProcessed.raw.isSynthetic,
      notes: `Logged from ${primary.id} at RT ${primary.retentionTime.toFixed(3)} ${activeProcessed.raw.timeUnit}`,
    };
    onChangeMeasurements([...measurements, item]);
    setUseFixedTargets(false);
    onNotify?.(
      'info',
      language === 'ar' ? 'تم تسجيل مساحة القمة النشطة في QC' : 'Logged Active Peak Area to QC',
      `${primary.id} Area = ${val}`
    );
  };

  const handleExportChart = async (fmt: 'png' | 'svg') => {
    const isDark = document.documentElement.classList.contains('dark');
    const name = `ChromAI_${chartType === 'levey-jennings' ? 'Levey_Jennings' : 'Shewhart'}_QC`;
    const ok =
      fmt === 'png'
        ? await exportSvgElementAsPng(svgRef.current, `${name}.png`, isDark, 2)
        : exportSvgElementAsSvg(svgRef.current, `${name}.svg`, isDark);
    onNotify?.(ok ? 'success' : 'error', ok ? `Exported ${name}.${fmt}` : 'Export failed');
  };

  // Chart Geometry
  const W = 980;
  const H = 340;
  const m = { top: 24, right: 64, bottom: 42, left: 66 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;

  const isLJ = chartType === 'levey-jennings';
  const yMin = isLJ
    ? Math.min(-4, ...qcResult.points.map((p) => p.zScore - 0.5))
    : Math.min(qcResult.lcl3 - qcResult.targetSd * 0.6, ...qcResult.points.map((p) => p.value - qcResult.targetSd * 0.4));
  const yMax = isLJ
    ? Math.max(4, ...qcResult.points.map((p) => p.zScore + 0.5))
    : Math.max(qcResult.ucl3 + qcResult.targetSd * 0.6, ...qcResult.points.map((p) => p.value + qcResult.targetSd * 0.4));

  const sx = (idx: number) =>
    qcResult.points.length <= 1
      ? m.left + pw / 2
      : m.left + (idx / (qcResult.points.length - 1)) * pw;
  const sy = (val: number) =>
    m.top + (1 - (val - yMin) / Math.max(yMax - yMin, 1e-9)) * ph;

  const getPlotY = (p: (typeof qcResult.points)[number]) => (isLJ ? p.zScore : p.value);

  const bands = isLJ
    ? [
        { val: 3, label: '+3σ (UCL)', color: '#dc2626', dash: '4 3' },
        { val: 2, label: '+2σ (Warn)', color: '#d97706', dash: '4 3' },
        { val: 1, label: '+1σ', color: '#94a3b8', dash: '2 3' },
        { val: 0, label: 'Mean', color: '#1d4ed8', dash: '' },
        { val: -1, label: '-1σ', color: '#94a3b8', dash: '2 3' },
        { val: -2, label: '-2σ (Warn)', color: '#d97706', dash: '4 3' },
        { val: -3, label: '-3σ (LCL)', color: '#dc2626', dash: '4 3' },
      ]
    : [
        { val: qcResult.ucl3, label: 'UCL (+3σ)', color: '#dc2626', dash: '4 3' },
        { val: qcResult.ucl2, label: 'UWL (+2σ)', color: '#d97706', dash: '4 3' },
        { val: qcResult.targetMean, label: 'CL (Mean)', color: '#1d4ed8', dash: '' },
        { val: qcResult.lcl2, label: 'LWL (-2σ)', color: '#d97706', dash: '4 3' },
        { val: qcResult.lcl3, label: 'LCL (-3σ)', color: '#dc2626', dash: '4 3' },
      ];

  const polylinePts = qcResult.points
    .map((p, idx) => `${sx(idx).toFixed(1)},${sy(getPlotY(p)).toFixed(1)}`)
    .join(' ');

  const hoveredPoint = hoveredIdx !== null ? qcResult.points[hoveredIdx] ?? null : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar'
              ? 'مساحة ضبط الجودة المخبرية (Shewhart & Levey-Jennings QC)'
              : 'Laboratory Quality Control Workspace (Shewhart & Levey-Jennings)'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {language === 'ar'
              ? 'مخططات ضبط الجودة الإحصائية وتقييم قواعد Westgard المتعددة (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10-x) لرصد حالات الخروج عن السيطرة.'
              : 'Statistical control charting with real-time Westgard multi-rule evaluation (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10-x) and out-of-control alerts.'}
          </p>
        </div>

        {/* Chart Switcher */}
        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 text-xs">
          <button
            type="button"
            onClick={() => setChartType('levey-jennings')}
            className={`px-3 py-1.5 rounded font-medium transition-colors whitespace-nowrap ${
              chartType === 'levey-jennings'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {language === 'ar' ? 'مخطط Levey-Jennings (σ)' : 'Levey-Jennings (±σ)'}
          </button>
          <button
            type="button"
            onClick={() => setChartType('shewhart')}
            className={`px-3 py-1.5 rounded font-medium transition-colors whitespace-nowrap ${
              chartType === 'shewhart'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {language === 'ar' ? 'مخطط Shewhart (UCL/LCL)' : 'Shewhart Control Chart'}
          </button>
        </div>
      </div>

      {/* QC KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 flex items-center">
            {language === 'ar' ? 'حالة ضبط الجودة العامة' : 'Overall QC Status'}
            <InfoTooltip text="Evaluated across all active QC runs using Westgard multi-rules: 1-3s, 2-2s, R-4s, 4-1s, and 10-x trigger Out-of-Control; 1-2s triggers Warning." />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-base font-semibold">
            {qcResult.overallStatus === 'out-of-control' ? (
              <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                <ShieldAlert className="w-4 h-4" />
                {language === 'ar' ? 'خارج السيطرة (Out-of-Control)' : 'Out of Control'}
              </span>
            ) : qcResult.overallStatus === 'warning' ? (
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                {language === 'ar' ? 'تحذير (±2σ Warning)' : 'Warning (±2σ)'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                {language === 'ar' ? 'ضمن السيطرة' : 'In Control'}
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            {qcResult.violations.length} {language === 'ar' ? 'مخالفات مرصودة' : 'rule flags'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {language === 'ar' ? 'المتوسط المستهدف / المقاس' : 'Target / Measured Mean'}
          </div>
          <div className="text-xl font-mono font-semibold tabular-nums mt-1">
            {qcResult.targetMean.toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-500">
              (obs {qcResult.measuredMean.toFixed(2)})
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
            n = {qcResult.points.length} {language === 'ar' ? 'قراءة' : 'runs'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {language === 'ar' ? 'الانحراف المعياري و%CV' : 'Control SD & %CV'}
          </div>
          <div className="text-xl font-mono font-semibold tabular-nums mt-1">
            σ = {qcResult.targetSd.toFixed(3)}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
            obs SD = {qcResult.measuredSd.toFixed(3)} · %CV ={' '}
            {qcResult.cvPercent !== null ? `${qcResult.cvPercent.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {language === 'ar' ? 'حدود الضبط (±3σ)' : 'Control Limits (±3σ)'}
          </div>
          <div className="text-base font-mono font-semibold tabular-nums mt-1.5">
            [{qcResult.lcl3.toFixed(2)}, {qcResult.ucl3.toFixed(2)}]
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
            ±2σ: [{qcResult.lcl2.toFixed(2)}, {qcResult.ucl2.toFixed(2)}]
          </div>
        </div>
      </div>

      {/* Control Chart Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {chartType === 'levey-jennings'
              ? language === 'ar'
                ? 'مخطط Levey-Jennings — الانحراف المعياري (Z-Score)'
                : 'Levey-Jennings Control Chart (Standard Deviation Z-Score)'
              : language === 'ar'
              ? 'مخطط Shewhart — حدود الضبط العلوية والسفلية'
              : 'Shewhart Individuals Control Chart (UCL / CL / LCL)'}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={useFixedTargets}
                onChange={(e) => setUseFixedTargets(e.target.checked)}
                className="accent-blue-700"
              />
              <span>{language === 'ar' ? 'استخدام هدف محدد' : 'Fixed Target'}</span>
            </label>
            {useFixedTargets && (
              <>
                <input
                  type="number"
                  step="any"
                  aria-label="Target Mean"
                  value={targetMeanInput}
                  onChange={(e) => setTargetMeanInput(e.target.value)}
                  className="w-20 px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  placeholder="Mean"
                />
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  aria-label="Target SD"
                  value={targetSdInput}
                  onChange={(e) => setTargetSdInput(e.target.value)}
                  className="w-16 px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  placeholder="SD"
                />
              </>
            )}
            <button
              type="button"
              onClick={() => handleExportChart('png')}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100"
            >
              <ImageIcon className="w-3 h-3" /> PNG
            </button>
            <button
              type="button"
              onClick={() => handleExportChart('svg')}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100"
            >
              <Download className="w-3 h-3" /> SVG
            </button>
          </div>
        </div>

        <div className="relative p-3">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-80 block">
            {/* Shaded ±2σ Warning Zone */}
            <rect
              x={m.left}
              y={sy(isLJ ? 2 : qcResult.ucl2)}
              width={pw}
              height={Math.max(0, sy(isLJ ? -2 : qcResult.lcl2) - sy(isLJ ? 2 : qcResult.ucl2))}
              className="fill-emerald-500/5"
            />

            {/* Reference Control Lines */}
            {bands.map((b) => {
              const py = sy(b.val);
              return (
                <g key={b.label}>
                  <line
                    x1={m.left}
                    x2={m.left + pw}
                    y1={py}
                    y2={py}
                    stroke={b.color}
                    strokeWidth={b.label.includes('Mean') || b.label.includes('CL') ? 1.5 : 1}
                    strokeDasharray={b.dash || undefined}
                  />
                  <text
                    x={m.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    {isLJ ? `${b.val > 0 ? '+' : ''}${b.val}σ` : b.val.toFixed(1)}
                  </text>
                  <text
                    x={m.left + pw + 6}
                    y={py + 3.5}
                    textAnchor="start"
                    fill={b.color}
                    className="text-[9.5px] font-mono font-medium"
                  >
                    {b.label}
                  </text>
                </g>
              );
            })}

            {/* Axes Frame */}
            <rect
              x={m.left}
              y={m.top}
              width={pw}
              height={ph}
              fill="none"
              className="stroke-slate-300 dark:stroke-slate-700"
            />

            {/* Connecting Trend Line */}
            {qcResult.points.length > 1 && (
              <polyline
                points={polylinePts}
                fill="none"
                className="stroke-slate-700 dark:stroke-slate-300"
                strokeWidth={1.6}
              />
            )}

            {/* Data Points */}
            {qcResult.points.map((pt, idx) => {
              const cx = sx(idx);
              const cy = sy(getPlotY(pt));
              const fill =
                pt.status === 'out-of-control'
                  ? '#dc2626'
                  : pt.status === 'warning'
                  ? '#d97706'
                  : '#1d4ed8';

              return (
                <g
                  key={pt.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hoveredIdx === idx ? 6.5 : 4.8}
                    fill={fill}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                  <text
                    x={cx}
                    y={m.top + ph + 16}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9.5px] font-mono"
                  >
                    {pt.runLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Hover Inspection Bar */}
          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
            {hoveredPoint ? (
              <span>
                <strong className="text-slate-900 dark:text-slate-100">{hoveredPoint.runLabel}</strong> ·{' '}
                Value = {hoveredPoint.value.toFixed(3)} {hoveredPoint.unit} · z ={' '}
                {hoveredPoint.zScore.toFixed(2)}σ · Status: {hoveredPoint.status.toUpperCase()}
                {hoveredPoint.triggeredRules.length > 0
                  ? ` [${hoveredPoint.triggeredRules.join(', ')}]`
                  : ''}
              </span>
            ) : (
              <span>
                {language === 'ar'
                  ? 'مرر المؤشر فوق أي نقطة فحص لعرض قيمة Z-Score وقواعد Westgard.'
                  : 'Hover over any QC control point to inspect its exact value, Z-score, and Westgard rule evaluation.'}
              </span>
            )}
            {measurements.some((mItem) => mItem.isSynthetic) && (
              <span className="text-amber-700 dark:text-amber-400 font-sans">
                {language === 'ar' ? 'يحتوي على بيانات QC اصطناعية للعرض' : 'Includes [Synthetic] demonstration QC runs'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Westgard Alerts & Add QC Measurement Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Westgard Out-of-Control Alerts */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'تنبيهات Westgard وحالات الخروج عن السيطرة' : 'Westgard QC Alerts & Out-of-Control Log'}
            </h2>
            <span className="text-xs font-mono text-slate-500">
              {qcResult.violations.length} alerts
            </span>
          </div>
          {qcResult.violations.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>
                {language === 'ar'
                  ? 'لا توجد مخالفات لقواعد Westgard — النظام ضمن السيطرة الإحصائية.'
                  : 'No Westgard rule violations detected — system is in statistical control.'}
              </span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {qcResult.violations.map((v, i) => (
                <div
                  key={`${v.measurementId}-${v.rule}-${i}`}
                  className={`px-4 py-3 text-xs flex items-start gap-2.5 ${
                    v.severity === 'reject'
                      ? 'bg-rose-50/50 dark:bg-rose-950/20 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50/50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {v.severity === 'reject' ? (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-mono font-semibold">
                      Rule {v.rule} · {v.severity === 'reject' ? 'REJECT / OUT-OF-CONTROL' : 'WARNING'}
                    </div>
                    <p className="mt-0.5">{language === 'ar' ? v.messageAr : v.messageEn}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add QC Run Form */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'تسجيل قراءة ضبط جودة جديدة' : 'Record New QC Control Run'}
            </h2>
            <button
              type="button"
              onClick={handleLogFromActiveRun}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40"
            >
              <Activity className="w-3 h-3" />
              {language === 'ar' ? 'من القمة النشطة' : 'Log Active Peak'}
            </button>
          </div>

          <form onSubmit={handleAddPoint} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="qc-label" className="block text-slate-500 mb-1">
                  {language === 'ar' ? 'رمز التشغيل' : 'Run Label'}
                </label>
                <input
                  id="qc-label"
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder={`QC-${String(measurements.length + 1).padStart(2, '0')}`}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label htmlFor="qc-val" className="block text-slate-500 mb-1">
                  {language === 'ar' ? 'القيمة المقاسة' : 'Measured Value'}
                </label>
                <input
                  id="qc-val"
                  type="number"
                  step="any"
                  required
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="e.g. 100.4"
                  className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
            <div>
              <label htmlFor="qc-notes" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'ملاحظات' : 'Analyst Notes'}
              </label>
              <input
                id="qc-notes"
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder={language === 'ar' ? 'معيار تحقق يومي...' : 'Daily system suitability check...'}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              {language === 'ar' ? 'إضافة إلى مخطط ضبط الجودة' : 'Add QC Measurement'}
            </button>
          </form>

          {/* Compact QC Series Table */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 max-h-44 overflow-y-auto">
            <table className="w-full text-[11px] font-mono tabular-nums">
              <thead className="text-slate-500">
                <tr>
                  <th className="text-start pb-1">Run</th>
                  <th className="text-end pb-1">Value</th>
                  <th className="text-end pb-1">z</th>
                  <th className="text-end pb-1">Rules</th>
                  <th className="pb-1" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {qcResult.points.map((pt) => (
                  <tr key={pt.id}>
                    <td className="py-1 text-slate-800 dark:text-slate-200">{pt.runLabel}</td>
                    <td className="py-1 text-end">{pt.value.toFixed(2)}</td>
                    <td
                      className={`py-1 text-end ${
                        pt.status === 'out-of-control'
                          ? 'text-rose-600 font-semibold'
                          : pt.status === 'warning'
                          ? 'text-amber-600 font-semibold'
                          : 'text-slate-500'
                      }`}
                    >
                      {pt.zScore >= 0 ? '+' : ''}
                      {pt.zScore.toFixed(2)}
                    </td>
                    <td className="py-1 text-end text-slate-500">
                      {pt.triggeredRules.join(', ') || 'OK'}
                    </td>
                    <td className="py-1 text-end">
                      <button
                        type="button"
                        aria-label={`Remove ${pt.runLabel}`}
                        onClick={() => onChangeMeasurements(measurements.filter((x) => x.id !== pt.id))}
                        className="p-0.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* MODULE 5: AI QUALITY CONTROL ASSISTANT & DRIFT INTELLIGENCE */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {language === 'ar'
                ? 'مساعد ضبط الجودة الذكي (تحقيق الانحراف وقواعد Westgard)'
                : 'AI Quality Control Intelligence Assistant'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {language === 'ar'
                ? 'يحلل ما الذي تغيّر، متى تغيّر، وأي التشغيلات ساهمت — دون الموافقة أو الرفض التلقائي لنتائج المختبر.'
                : 'Explains what changed, when drift/shifts started, contributing runs, plausible causes, and analyst verification checks. Never auto-approves or rejects results.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums">
              Linear Drift: {driftSlopePerRun >= 0 ? '+' : ''}
              {driftSlopePerRun.toFixed(3)} / run
            </span>
            {onToggleAiDataAuthorized && (
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiDataAuthorized}
                  onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                  className="accent-blue-700"
                />
                <span>{language === 'ar' ? 'تفويض مشاركة QC' : 'Authorize QC AI'}</span>
              </label>
            )}
            <button
              type="button"
              disabled={aiQcLoading}
              onClick={handleRunAiQcInvestigation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              {aiQcLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
              {language === 'ar' ? 'تحليل اتجاه QC بالذكاء الاصطناعي' : 'Investigate QC Trends with AI'}
            </button>
          </div>
        </div>

        {aiQcError && (
          <div className="p-3 rounded border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
            {aiQcError}
          </div>
        )}

        {aiQcResult ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-3">
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">What Changed</div>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{aiQcResult.whatChanged}</p>
              </div>
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">When & Contributing Runs</div>
                <p className="text-slate-600 dark:text-slate-300 mt-1">{aiQcResult.whenItChanged}</p>
                <div className="mt-1.5 font-mono text-[11px] text-blue-700 dark:text-blue-400">
                  {aiQcResult.contributingRuns.join(' · ')}
                </div>
              </div>
            </div>
            <div className="space-y-3">
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">Plausible Analytical Causes</div>
                <ul className="list-disc ps-4 mt-1 space-y-1 text-slate-600 dark:text-slate-300">
                  {aiQcResult.possibleCauses.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">Analyst Verification Checklist</div>
                <ul className="list-disc ps-4 mt-1 space-y-1 text-slate-600 dark:text-slate-300">
                  {aiQcResult.analystVerificationChecklist.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="md:col-span-2 p-2.5 rounded border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/20 text-[11px] text-amber-900 dark:text-amber-200">
              {aiQcResult.reviewDisclaimer}
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            {language === 'ar'
              ? 'اضغط على "تحليل اتجاه QC بالذكاء الاصطناعي" للحصول على تفسير منهجي لقواعد Westgard وقائمة تحقق للتحقيق المخبري.'
              : 'Click "Investigate QC Trends with AI" to generate a structured shift/drift explanation and analyst verification checklist grounded in your active QC points.'}
          </div>
        )}
      </div>
    </div>
  );
};
