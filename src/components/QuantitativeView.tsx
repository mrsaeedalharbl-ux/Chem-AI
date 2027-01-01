import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { computeCalibration, computeReplicateStats, quantifyUnknowns } from '../engine/quantitation';
import {
  CalibrationPoint,
  CalibrationResult,
  ProcessedChromatogram,
  QuantitativeMethod,
  UnknownQuantResult,
  UnknownSampleEntry,
  WeightingScheme,
} from '../engine/types';
import { Language } from '../i18n/translations';
import { exportSvgElementAsPng, exportSvgElementAsSvg } from '../utils/chartExport';
import { InfoTooltip } from './InfoTooltip';
import { CalibrationCurveIcon } from './ui/ScientificIcons';

interface QuantitativeViewProps {
  language: Language;
  activeProcessed: ProcessedChromatogram;
  calibrationPoints: CalibrationPoint[];
  onChangeCalibrationPoints: (pts: CalibrationPoint[]) => void;
  method: QuantitativeMethod;
  onChangeMethod: (m: QuantitativeMethod) => void;
  weighting: WeightingScheme;
  onChangeWeighting: (w: WeightingScheme) => void;
  unknowns: UnknownSampleEntry[];
  onChangeUnknowns: (u: UnknownSampleEntry[]) => void;
  concentrationUnit: string;
  onChangeConcentrationUnit: (unit: string) => void;
  onCalibrationComputed?: (cal: CalibrationResult, unk: UnknownQuantResult[]) => void;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export const QuantitativeView: React.FC<QuantitativeViewProps> = ({
  language,
  activeProcessed,
  calibrationPoints,
  onChangeCalibrationPoints,
  method,
  onChangeMethod,
  weighting,
  onChangeWeighting,
  unknowns,
  onChangeUnknowns,
  concentrationUnit,
  onChangeConcentrationUnit,
  onNotify,
}) => {
  const [blankStdInput, setBlankStdInput] = useState<string>('');
  const [selectedPeakForImport, setSelectedPeakForImport] = useState<string>(
    activeProcessed.peaks[0]?.id ?? ''
  );

  const calSvgRef = useRef<SVGSVGElement | null>(null);
  const resSvgRef = useRef<SVGSVGElement | null>(null);

  const blankStdNum = blankStdInput.trim() ? Number(blankStdInput) : null;
  const calibration = useMemo(
    () => computeCalibration(calibrationPoints, method, weighting, blankStdNum),
    [calibrationPoints, method, weighting, blankStdNum]
  );

  const unknownResults = useMemo(
    () => quantifyUnknowns(calibration, calibrationPoints, unknowns),
    [calibration, calibrationPoints, unknowns]
  );

  const replicateStats = useMemo(() => {
    const validConcs = unknownResults
      .map((u) => u.calculatedConcentration)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return computeReplicateStats(validConcs);
  }, [unknownResults]);

  const addCalibrationRow = () => {
    const lastConc =
      calibrationPoints.length > 0
        ? calibrationPoints[calibrationPoints.length - 1].concentration
        : 0;
    onChangeCalibrationPoints([
      ...calibrationPoints,
      {
        id: `cal-${Date.now()}`,
        label: `Std ${calibrationPoints.length + 1}`,
        concentration: lastConc + 25,
        response: 0,
        internalStdResponse: 50,
        enabled: true,
      },
    ]);
  };

  const addUnknownFromActivePeak = () => {
    const pk =
      activeProcessed.peaks.find((p) => p.id === selectedPeakForImport) ??
      activeProcessed.peaks[0];
    onChangeUnknowns([
      ...unknowns,
      {
        id: `unk-${Date.now()}`,
        name: pk
          ? `${activeProcessed.raw.name.slice(0, 22)} (${pk.id})`
          : `Unknown ${unknowns.length + 1}`,
        response: pk ? Number(pk.area.toFixed(4)) : 0,
        internalStdResponse: 50,
        dilutionFactor: 1,
      },
    ]);
  };

  const calSvg = useMemo(() => {
    const W = 520;
    const H = 260;
    const m = { top: 20, right: 20, bottom: 38, left: 58 };
    const pw = W - m.left - m.right;
    const ph = H - m.top - m.bottom;

    const pts = calibration.residuals;
    if (pts.length < 2) return null;

    const xs = pts.map((p) => p.concentration);
    const ys = pts.flatMap((p) => [p.observedY, p.predictedY]);
    let xMin = Math.min(0, ...xs);
    if (method === 'standard-addition' && calibration.standardAdditionConcentration) {
      xMin = Math.min(xMin, -calibration.standardAdditionConcentration * 1.15);
    }
    const xMax = Math.max(...xs) * 1.08;
    const yMin = Math.min(0, ...ys);
    const yMax = Math.max(...ys) * 1.12;

    const sx = (x: number) => m.left + ((x - xMin) / Math.max(xMax - xMin, 1e-9)) * pw;
    const sy = (y: number) => m.top + (1 - (y - yMin) / Math.max(yMax - yMin, 1e-9)) * ph;

    const lineX1 =
      method === 'standard-addition' && calibration.standardAdditionConcentration
        ? -calibration.standardAdditionConcentration
        : Math.min(...xs);
    const lineX2 = Math.max(...xs);

    const maxAbsRes = Math.max(...pts.map((p) => Math.abs(p.residual)), 1e-6) * 1.25;

    return {
      W,
      H,
      m,
      pw,
      ph,
      xMin,
      xMax,
      yMin,
      yMax,
      sx,
      sy,
      line: {
        x1: sx(lineX1),
        y1: sy(calibration.slope * lineX1 + calibration.intercept),
        x2: sx(lineX2),
        y2: sy(calibration.slope * lineX2 + calibration.intercept),
      },
      maxAbsRes,
    };
  }, [calibration, method]);

  const handleExportChart = async (ref: React.RefObject<SVGSVGElement | null>, baseName: string, fmt: 'png' | 'svg') => {
    const isDark = document.documentElement.classList.contains('dark');
    const ok =
      fmt === 'png'
        ? await exportSvgElementAsPng(ref.current, `${baseName}.png`, isDark, 2)
        : exportSvgElementAsSvg(ref.current, `${baseName}.svg`, isDark);
    onNotify?.(
      ok ? 'success' : 'error',
      ok ? `Exported ${baseName}.${fmt}` : `Failed to export ${fmt.toUpperCase()}`
    );
  };

  const outliers = calibration.outliers ?? [];
  const rsdPass = replicateStats.rsdPercent === null ? null : replicateStats.rsdPercent <= 5;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#dce4ee] dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0B1526] text-sky-400 dark:bg-sky-950/70 dark:text-sky-300 border border-[#1D3252] dark:border-sky-900/60 flex items-center justify-center shrink-0 mt-0.5">
            <CalibrationCurveIcon className="w-4.5 h-4.5" />
          </div>
          <div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              ICH Q2(R1) · Weighted Regression (1/x, 1/x²) · ±U95 Uncertainty
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-0.5">
              {language === 'ar'
                ? 'التحليل الكمي ومنحنيات المعايرة'
                : 'Quantitative Analysis & Calibration Curves'}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              {language === 'ar'
                ? 'المعيار الخارجي والداخلي والإضافة القياسية، الانحدار الموزون، كشف القيم الشاذة، الارتياب التحليلي (±U95)، ومؤشرات ضبط الجودة.'
                : 'External/Internal Standard, Standard Addition, Linear & Weighted Regression, Outlier Detection, Analytical Uncertainty (±U95), and ICH Q2(R1) LOD/LOQ.'}
            </p>
          </div>
        </div>

        {/* Method & Weighting Controls */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <label htmlFor="quant-method" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'طريقة المعايرة' : 'Calibration Method'}
            </label>
            <select
              id="quant-method"
              value={method}
              onChange={(e) => onChangeMethod(e.target.value as QuantitativeMethod)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="external-standard">
                {language === 'ar' ? 'المعيار الخارجي (External Standard)' : 'External Standard'}
              </option>
              <option value="internal-standard">
                {language === 'ar' ? 'المعيار الداخلي (Internal Standard)' : 'Internal Standard'}
              </option>
              <option value="standard-addition">
                {language === 'ar' ? 'الإضافة القياسية (Standard Addition)' : 'Standard Addition'}
              </option>
            </select>
          </div>
          <div>
            <label htmlFor="quant-weight" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'ترجيح الانحدار' : 'Weighting'}
              <InfoTooltip
                text={
                  language === 'ar'
                    ? 'يقلل الترجيح (1/x أو 1/x²) تأثير التباين العالي عند التراكيز المرتفعة ويحسن الدقة عند التراكيز المنخفضة.'
                    : 'Weighted regression (1/x or 1/x²) compensates for heteroscedastic detector variance across wide concentration ranges, improving low-level accuracy.'
                }
              />
            </label>
            <select
              id="quant-weight"
              value={weighting}
              onChange={(e) => onChangeWeighting(e.target.value as WeightingScheme)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="none">{language === 'ar' ? 'خطي غير موزون (OLS)' : 'Unweighted (OLS)'}</option>
              <option value="1/x">Weighted 1/x</option>
              <option value="1/x2">Weighted 1/x²</option>
            </select>
          </div>
          <div>
            <label htmlFor="quant-unit" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'وحدة التركيز' : 'Unit'}
            </label>
            <input
              id="quant-unit"
              type="text"
              value={concentrationUnit}
              onChange={(e) => onChangeConcentrationUnit(e.target.value)}
              className="w-24 px-2.5 py-1.5 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
        </div>
      </div>

      {/* Regression Key Metrics + QC Status Indicators */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs text-slate-500 flex items-center">
            {language === 'ar' ? 'الميل (Slope)' : 'Slope (m)'}
            <InfoTooltip text="Calibration sensitivity: change in detector response per unit analyte concentration (m ± SE_m)." />
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            {calibration.slope.toFixed(4)}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            ± {calibration.standardErrorSlope.toFixed(4)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs text-slate-500 flex items-center">
            {language === 'ar' ? 'المقطع (Intercept)' : 'Intercept (b)'}
            <InfoTooltip text="Zero-concentration response offset (b ± SE_b). Significant non-zero intercept may indicate blank interference or matrix bias." />
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            {calibration.intercept.toFixed(4)}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            ± {calibration.standardErrorIntercept.toFixed(4)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs text-slate-500 flex items-center">
            R² ({language === 'ar' ? 'الخطية' : 'Linearity'})
            <InfoTooltip text="Coefficient of determination. Routine analytical QC typically expects R² ≥ 0.995 alongside random, structure-free residuals." />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span
              className={`text-lg font-mono font-semibold tabular-nums ${
                calibration.rSquared >= 0.995
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : calibration.rSquared >= 0.98
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {calibration.rSquared.toFixed(5)}
            </span>
            <span className="text-[11px] font-medium">
              {calibration.qcLinearityPass ? (
                <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3 h-3" /> QC Pass
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3 h-3" /> Review
                </span>
              )}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Sy/x = {calibration.standardErrorY.toFixed(4)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs text-slate-500 flex items-center">
            LOD ({concentrationUnit})
            <InfoTooltip text="ICH Q2(R1) Limit of Detection = 3.3·σ / S. Regression-derived estimates must be experimentally verified with low-level spiked blanks." />
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            {calibration.lod !== null ? calibration.lod.toFixed(3) : '—'}
          </div>
          <div className="text-[11px] text-slate-500 truncate" title={calibration.lodLoqReason}>
            {calibration.lodLoqSource === 'blank-measured'
              ? language === 'ar'
                ? 'مقاس من الفراغ (تجريبي)'
                : 'Measured (Blank SD)'
              : calibration.lodLoqSource === 'regression-estimated'
              ? language === 'ar'
                ? 'تقدير انحداري (غير متحقق)'
                : 'Estimated (Regression)'
              : language === 'ar'
              ? 'بيانات غير كافية'
              : 'Insufficient data'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs text-slate-500 flex items-center">
            LOQ ({concentrationUnit})
            <InfoTooltip text="ICH Q2(R1) Limit of Quantitation = 10·σ / S. Lowest concentration quantifiable with acceptable precision and accuracy." />
          </div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            {calibration.loq !== null ? calibration.loq.toFixed(3) : '—'}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            {method === 'standard-addition' && calibration.standardAdditionConcentration !== null
              ? `C₀ = ${calibration.standardAdditionConcentration.toFixed(3)}`
              : `n = ${calibration.pointsUsed} · ${outliers.length} outliers`}
          </div>
        </div>
      </div>

      {/* Outlier Alert Banner if Detected */}
      {outliers.length > 0 && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              {language === 'ar'
                ? `تم رصد ${outliers.length} نقطة معيارية شاذة إحصائياً (Outlier Alert)`
                : `${outliers.length} Potential Calibration Outlier(s) Detected`}
            </div>
            {outliers.map((o) => (
              <div key={o.id} className="font-mono text-[11px]">
                {o.label || o.id} (Conc = {o.concentration} {concentrationUnit}): {o.reason}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Calibration Curve & Residuals Charts */}
      {calSvg && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ar' ? 'منحنى المعايرة وخط الانحدار' : 'Calibration Curve & Regression Line'}
                </h2>
                <span className="text-xs font-mono text-blue-700 dark:text-blue-400">
                  {calibration.equation}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleExportChart(calSvgRef, 'ChromAI_Calibration_Curve', 'png')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ImageIcon className="w-3 h-3" /> PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleExportChart(calSvgRef, 'ChromAI_Calibration_Curve', 'svg')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3 h-3" /> SVG
                </button>
              </div>
            </div>
            <svg ref={calSvgRef} viewBox={`0 0 ${calSvg.W} ${calSvg.H}`} className="w-full h-64">
              {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                const xVal = calSvg.xMin + frac * (calSvg.xMax - calSvg.xMin);
                const yVal = calSvg.yMin + frac * (calSvg.yMax - calSvg.yMin);
                const px = calSvg.sx(xVal);
                const py = calSvg.sy(yVal);
                return (
                  <g key={idx}>
                    <line
                      x1={px}
                      x2={px}
                      y1={calSvg.m.top}
                      y2={calSvg.m.top + calSvg.ph}
                      className="stroke-slate-100 dark:stroke-slate-800"
                    />
                    <text
                      x={px}
                      y={calSvg.m.top + calSvg.ph + 14}
                      textAnchor="middle"
                      className="fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      {xVal.toFixed(1)}
                    </text>
                    <line
                      x1={calSvg.m.left}
                      x2={calSvg.m.left + calSvg.pw}
                      y1={py}
                      y2={py}
                      className="stroke-slate-100 dark:stroke-slate-800"
                    />
                    <text
                      x={calSvg.m.left - 6}
                      y={py + 3}
                      textAnchor="end"
                      className="fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      {yVal.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <rect
                x={calSvg.m.left}
                y={calSvg.m.top}
                width={calSvg.pw}
                height={calSvg.ph}
                fill="none"
                className="stroke-slate-300 dark:stroke-slate-700"
              />
              <line
                x1={calSvg.line.x1}
                y1={calSvg.line.y1}
                x2={calSvg.line.x2}
                y2={calSvg.line.y2}
                className="stroke-blue-700 dark:stroke-blue-400"
                strokeWidth={2}
              />
              {calibration.residuals.map((pt) => (
                <circle
                  key={pt.id}
                  cx={calSvg.sx(pt.concentration)}
                  cy={calSvg.sy(pt.observedY)}
                  r={pt.isOutlier ? 5.5 : 4.5}
                  className={
                    pt.isOutlier
                      ? 'fill-rose-600 stroke-white dark:stroke-slate-900'
                      : 'fill-emerald-600 stroke-white dark:stroke-slate-900'
                  }
                  strokeWidth={1.5}
                />
              ))}
              <text
                x={calSvg.m.left + calSvg.pw / 2}
                y={calSvg.H - 4}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                {language === 'ar' ? `التركيز (${concentrationUnit})` : `Concentration (${concentrationUnit})`}
              </text>
              <text
                x={14}
                y={calSvg.m.top + calSvg.ph / 2}
                textAnchor="middle"
                transform={`rotate(-90 14 ${calSvg.m.top + calSvg.ph / 2})`}
                className="fill-slate-500 text-[11px]"
              >
                {method === 'internal-standard' ? 'Area Ratio (A / A_IS)' : 'Peak Area / Response'}
              </text>
            </svg>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ar' ? 'مخطط البواقي (Residuals Plot)' : 'Residuals Plot (Observed − Predicted)'}
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  Sy/x = {calibration.standardErrorY.toFixed(4)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleExportChart(resSvgRef, 'ChromAI_Residuals_Plot', 'png')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ImageIcon className="w-3 h-3" /> PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleExportChart(resSvgRef, 'ChromAI_Residuals_Plot', 'svg')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3 h-3" /> SVG
                </button>
              </div>
            </div>
            <svg ref={resSvgRef} viewBox={`0 0 ${calSvg.W} ${calSvg.H}`} className="w-full h-64">
              {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                const xVal = calSvg.xMin + frac * (calSvg.xMax - calSvg.xMin);
                const px = calSvg.sx(xVal);
                return (
                  <g key={`rx-${idx}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={calSvg.m.top}
                      y2={calSvg.m.top + calSvg.ph}
                      className="stroke-slate-100 dark:stroke-slate-800"
                    />
                    <text
                      x={px}
                      y={calSvg.m.top + calSvg.ph + 14}
                      textAnchor="middle"
                      className="fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      {xVal.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              {[1, 0, -1].map((sign) => {
                const val = sign * calSvg.maxAbsRes;
                const py = calSvg.m.top + calSvg.ph / 2 - sign * (calSvg.ph * 0.42);
                return (
                  <g key={`ry-${sign}`}>
                    <text
                      x={calSvg.m.left - 6}
                      y={py + 3}
                      textAnchor="end"
                      className="fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      {val.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              <rect
                x={calSvg.m.left}
                y={calSvg.m.top}
                width={calSvg.pw}
                height={calSvg.ph}
                fill="none"
                className="stroke-slate-300 dark:stroke-slate-700"
              />
              <line
                x1={calSvg.m.left}
                x2={calSvg.m.left + calSvg.pw}
                y1={calSvg.m.top + calSvg.ph / 2}
                y2={calSvg.m.top + calSvg.ph / 2}
                className="stroke-slate-400"
                strokeDasharray="4 3"
              />
              {calibration.residuals.map((pt) => {
                const cx = calSvg.sx(pt.concentration);
                const cy =
                  calSvg.m.top +
                  calSvg.ph / 2 -
                  (pt.residual / calSvg.maxAbsRes) * (calSvg.ph * 0.42);
                return (
                  <g key={pt.id}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={calSvg.m.top + calSvg.ph / 2}
                      y2={cy}
                      className={pt.isOutlier ? 'stroke-rose-600' : 'stroke-amber-500/70'}
                      strokeWidth={1.5}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pt.isOutlier ? 5 : 4}
                      className={pt.isOutlier ? 'fill-rose-600' : 'fill-amber-600'}
                    />
                  </g>
                );
              })}
              <text
                x={calSvg.m.left + calSvg.pw / 2}
                y={calSvg.H - 4}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                {language === 'ar' ? `التركيز (${concentrationUnit})` : `Concentration (${concentrationUnit})`}
              </text>
            </svg>
          </div>
        </div>
      )}

      {/* LOD/LOQ Methodology Disclosure & Estimated vs. Experimentally Verified Distinction */}
      <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <span>
              {language === 'ar'
                ? 'منهجية حساب LOD وLOQ (ICH Q2(R1)) — التمييز بين التقدير والتحقق التجريبي'
                : 'ICH Q2(R1) LOD & LOQ Disclosure — Estimated vs. Experimentally Measured'}
            </span>
          </div>
          <p className="text-slate-600 dark:text-slate-400">
            {calibration.lodLoqMethodology} — {calibration.lodLoqReason}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="blank-sigma" className="text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {language === 'ar' ? 'انحراف الفراغ التجريبي σ_blank:' : 'Experimental Blank SD (σ_blank):'}
          </label>
          <input
            id="blank-sigma"
            type="number"
            step="0.01"
            min="0"
            value={blankStdInput}
            onChange={(e) => setBlankStdInput(e.target.value)}
            placeholder="e.g. 0.12"
            className="w-28 px-2.5 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          />
        </div>
      </div>

      {/* Standards & Unknowns Editable Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Calibration Standards Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'المعايير القياسية (Calibration Standards)' : 'Calibration Standards'}
            </h2>
            <button
              type="button"
              onClick={addCalibrationRow}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded"
            >
              <Plus className="w-3.5 h-3.5" />
              {language === 'ar' ? 'إضافة معيار' : 'Add Standard'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 text-start">Use</th>
                  <th className="px-2.5 py-2 text-start">{language === 'ar' ? 'المستوى' : 'Level'}</th>
                  <th className="px-2.5 py-2 text-end">Conc ({concentrationUnit})</th>
                  <th className="px-2.5 py-2 text-end">{language === 'ar' ? 'المساحة' : 'Area'}</th>
                  {method === 'internal-standard' && <th className="px-2.5 py-2 text-end">IS Area</th>}
                  <th className="px-2.5 py-2 text-end">{language === 'ar' ? 'البواقي' : 'Residual'}</th>
                  <th className="px-2.5 py-2 text-end">z-Res</th>
                  <th className="px-2.5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {calibrationPoints.map((pt, idx) => {
                  const res = calibration.residuals.find((r) => r.id === pt.id);
                  return (
                    <tr
                      key={pt.id}
                      className={res?.isOutlier ? 'bg-rose-50/60 dark:bg-rose-950/20' : ''}
                    >
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Enable ${pt.label}`}
                          checked={pt.enabled}
                          onChange={(e) => {
                            const next = [...calibrationPoints];
                            next[idx] = { ...pt, enabled: e.target.checked };
                            onChangeCalibrationPoints(next);
                          }}
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="text"
                          value={pt.label}
                          onChange={(e) => {
                            const next = [...calibrationPoints];
                            next[idx] = { ...pt, label: e.target.value };
                            onChangeCalibrationPoints(next);
                          }}
                          className="w-24 px-1.5 py-1 bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-end">
                        <input
                          type="number"
                          step="any"
                          value={pt.concentration}
                          onChange={(e) => {
                            const next = [...calibrationPoints];
                            next[idx] = { ...pt, concentration: Number(e.target.value) };
                            onChangeCalibrationPoints(next);
                          }}
                          className="w-20 px-1.5 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-end">
                        <input
                          type="number"
                          step="any"
                          value={pt.response}
                          onChange={(e) => {
                            const next = [...calibrationPoints];
                            next[idx] = { ...pt, response: Number(e.target.value) };
                            onChangeCalibrationPoints(next);
                          }}
                          className="w-24 px-1.5 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      {method === 'internal-standard' && (
                        <td className="px-2.5 py-1.5 text-end">
                          <input
                            type="number"
                            step="any"
                            value={pt.internalStdResponse ?? 50}
                            onChange={(e) => {
                              const next = [...calibrationPoints];
                              next[idx] = { ...pt, internalStdResponse: Number(e.target.value) };
                              onChangeCalibrationPoints(next);
                            }}
                            className="w-20 px-1.5 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </td>
                      )}
                      <td className="px-2.5 py-1.5 text-end font-mono tabular-nums text-slate-500">
                        {res ? res.residual.toFixed(3) : '—'}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-end font-mono tabular-nums ${
                          res?.isOutlier ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {res && typeof res.standardizedResidual === 'number'
                          ? `${res.standardizedResidual.toFixed(2)}${res.isOutlier ? ' !' : ''}`
                          : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        <button
                          type="button"
                          aria-label={`Remove ${pt.label}`}
                          onClick={() =>
                            onChangeCalibrationPoints(calibrationPoints.filter((c) => c.id !== pt.id))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Unknown Samples, Analytical Uncertainty (±U95) & Replicate Precision Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'العينات المجهولة، الارتياب ±U95 والاسترجاع %' : 'Unknown Samples, Uncertainty (±U95) & Recovery %'}
            </h2>
            <div className="flex items-center gap-2">
              {activeProcessed.peaks.length > 0 && (
                <select
                  aria-label="Select peak from active run"
                  value={selectedPeakForImport}
                  onChange={(e) => setSelectedPeakForImport(e.target.value)}
                  className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  {activeProcessed.peaks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} (RT {p.retentionTime.toFixed(2)}, Area {p.area.toFixed(1)})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={addUnknownFromActivePeak}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {language === 'ar' ? 'إضافة من القمة' : 'Add from Peak'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2 py-2 text-start">{language === 'ar' ? 'العينة' : 'Sample'}</th>
                  <th className="px-2 py-2 text-end">{language === 'ar' ? 'المساحة' : 'Area'}</th>
                  <th className="px-2 py-2 text-end">DF</th>
                  <th className="px-2 py-2 text-end">{language === 'ar' ? 'المعلوم' : 'Spike'}</th>
                  <th className="px-2 py-2 text-end">{language === 'ar' ? 'التركيز' : 'Conc'}</th>
                  <th className="px-2 py-2 text-end">
                    ±U95
                    <InfoTooltip text="95% confidence analytical uncertainty from inverse regression (Student-t × S_x0 × Dilution Factor)." />
                  </th>
                  <th className="px-2 py-2 text-end">Rec %</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {unknowns.map((u, idx) => {
                  const res = unknownResults.find((r) => r.id === u.id);
                  return (
                    <tr key={u.id}>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={u.name}
                          onChange={(e) => {
                            const next = [...unknowns];
                            next[idx] = { ...u, name: e.target.value };
                            onChangeUnknowns(next);
                          }}
                          className="w-28 px-1.5 py-1 bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                        {res?.warning && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{res.warning}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        <input
                          type="number"
                          step="any"
                          value={u.response}
                          onChange={(e) => {
                            const next = [...unknowns];
                            next[idx] = { ...u, response: Number(e.target.value) };
                            onChangeUnknowns(next);
                          }}
                          className="w-18 px-1.5 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={u.dilutionFactor}
                          onChange={(e) => {
                            const next = [...unknowns];
                            next[idx] = { ...u, dilutionFactor: Number(e.target.value) };
                            onChangeUnknowns(next);
                          }}
                          className="w-12 px-1 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        <input
                          type="number"
                          step="any"
                          value={u.knownSpikeConcentration ?? ''}
                          placeholder="—"
                          onChange={(e) => {
                            const next = [...unknowns];
                            next[idx] = {
                              ...u,
                              knownSpikeConcentration: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            };
                            onChangeUnknowns(next);
                          }}
                          className="w-16 px-1 py-1 text-end font-mono tabular-nums bg-transparent border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-end font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                        {res?.calculatedConcentration !== null && res?.calculatedConcentration !== undefined
                          ? res.calculatedConcentration.toFixed(3)
                          : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-end font-mono tabular-nums text-slate-500">
                        {res?.uncertainty95 !== null && res?.uncertainty95 !== undefined
                          ? `±${res.uncertainty95.toFixed(3)}`
                          : '—'}
                      </td>
                      <td
                        className={`px-2 py-1.5 text-end font-mono tabular-nums ${
                          res?.recoveryPass === false
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : res?.recoveryPass === true
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : ''
                        }`}
                      >
                        {res?.recoveryPercent !== null && res?.recoveryPercent !== undefined
                          ? `${res.recoveryPercent.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-end">
                        <button
                          type="button"
                          aria-label={`Delete ${u.name}`}
                          onClick={() => onChangeUnknowns(unknowns.filter((x) => x.id !== u.id))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Replicate Precision Footer (Mean, SD, RSD%, QC indicator) */}
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
            <span>
              {language === 'ar' ? 'المتوسط:' : 'Mean:'}{' '}
              <strong>
                {replicateStats.count > 0 ? `${replicateStats.mean.toFixed(3)} ${concentrationUnit}` : '—'}
              </strong>
            </span>
            <span>
              SD: <strong>{replicateStats.count > 1 ? replicateStats.standardDeviation.toFixed(4) : '—'}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              %RSD:{' '}
              <strong
                className={
                  rsdPass === false
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }
              >
                {replicateStats.rsdPercent !== null ? `${replicateStats.rsdPercent.toFixed(2)}%` : '—'}
              </strong>
              {rsdPass !== null && (
                <span className={rsdPass ? 'text-emerald-700 dark:text-emerald-400 font-sans' : 'text-amber-600 dark:text-amber-400 font-sans'}>
                  {rsdPass ? '(QC Pass ≤5%)' : '(QC Alert >5%)'}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
