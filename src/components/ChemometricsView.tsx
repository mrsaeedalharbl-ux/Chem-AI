import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Layers,
  ScatterChart,
  Upload,
} from 'lucide-react';
import {
  buildSyntheticChemometricsDataset,
  ChemometricPreprocessing,
  computeKMeans,
  computePca,
  computePlsda,
  computePlsRegression,
  MultivariateDataset,
} from '../engine/chemometricsEngine';
import { Language } from '../i18n/translations';

interface ChemometricsViewProps {
  language: Language;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const CLASS_COLORS = ['#1d4ed8', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777'];

export const ChemometricsView: React.FC<ChemometricsViewProps> = ({ language, onNotify }) => {
  const isAr = language === 'ar';
  const [dataset, setDataset] = useState<MultivariateDataset>(() => buildSyntheticChemometricsDataset());
  const [preprocessing, setPreprocessing] = useState<ChemometricPreprocessing>('autoscale');
  const [activeTab, setActiveTab] = useState<'pca' | 'pls' | 'classify'>('pca');
  const [plsComponents, setPlsComponents] = useState<number>(2);
  const [kClusters, setKClusters] = useState<number>(3);
  const [hoveredSample, setHoveredSample] = useState<number | null>(null);

  const uniqueClasses = useMemo(() => Array.from(new Set(dataset.classes)), [dataset.classes]);
  const [targetClass, setTargetClass] = useState<string>(() => uniqueClasses[0] ?? 'Lot-A (Nominal)');

  const effectiveTargetClass = uniqueClasses.includes(targetClass) ? targetClass : uniqueClasses[0] ?? '';

  const pca = useMemo(() => computePca(dataset.X, preprocessing, 3), [dataset.X, preprocessing]);
  const pls = useMemo(
    () => computePlsRegression(dataset.X, dataset.y, preprocessing, plsComponents, 0.25),
    [dataset.X, dataset.y, preprocessing, plsComponents]
  );
  const plsda = useMemo(
    () => computePlsda(dataset.X, dataset.classes, effectiveTargetClass, preprocessing, Math.min(2, plsComponents)),
    [dataset.X, dataset.classes, effectiveTargetClass, preprocessing, plsComponents]
  );
  const kmeans = useMemo(
    () => computeKMeans(pca.valid ? pca.scores.map((s) => s.slice(0, 2)) : dataset.X, kClusters),
    [pca, dataset.X, kClusters]
  );

  // Side-by-side preprocessing comparison (LOOCV Q² & PC1+PC2 explained variance)
  const preprocessingComparison = useMemo(() => {
    const methods: ChemometricPreprocessing[] = ['raw', 'mean-center', 'autoscale', 'snv', 'first-derivative'];
    return methods.map((m) => {
      const p = computePca(dataset.X, m, 2);
      const pl = computePlsRegression(dataset.X, dataset.y, m, Math.min(2, dataset.variableNames.length), 0.25);
      return {
        method: m,
        pc12Var: p.valid ? (p.cumulativeVarianceRatio[1] ?? p.cumulativeVarianceRatio[0] ?? 0) * 100 : 0,
        outliers: p.outlierIndices.length,
        q2: pl.valid ? pl.r2Cv : 0,
        rmsecv: pl.valid ? pl.rmsecv : 0,
      };
    });
  }, [dataset]);

  const handleUploadCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));
      if (lines.length < 7) {
        throw new Error('CSV must include a header row and at least 6 sample rows.');
      }
      const headers = lines[0].split(',').map((h) => h.trim());
      if (headers.length < 5) {
        throw new Error('Expected columns: Sample, Class, Y, Var1, Var2, ...');
      }
      const variableNames = headers.slice(3);
      const sampleLabels: string[] = [];
      const classes: string[] = [];
      const y: number[] = [];
      const X: number[][] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.trim());
        if (cols.length < headers.length) continue;
        const yVal = Number(cols[2]);
        const rowVals = cols.slice(3, headers.length).map(Number);
        if (!Number.isFinite(yVal) || rowVals.some((v) => !Number.isFinite(v))) continue;
        sampleLabels.push(cols[0] || `S${i}`);
        classes.push(cols[1] || 'Group-1');
        y.push(yVal);
        X.push(rowVals);
      }
      if (X.length < 6) throw new Error('Fewer than 6 valid numeric sample rows parsed.');
      setDataset({
        id: `csv-${Date.now()}`,
        name: file.name,
        isSynthetic: false,
        description: `Uploaded multivariate CSV matrix (${X.length} samples × ${variableNames.length} variables).`,
        variableNames,
        sampleLabels,
        classes,
        X,
        y,
        yUnit: headers[2] || 'Y',
      });
      onNotify?.('success', isAr ? 'تم استيراد المصفوفة المتعددة' : 'Multivariate Matrix Loaded', file.name);
    } catch (err) {
      onNotify?.('error', isAr ? 'فشل قراءة ملف CSV' : 'CSV Import Error', err instanceof Error ? err.message : undefined);
    }
    e.target.value = '';
  };

  // PCA Score Plot scaling
  const pcaBounds = useMemo(() => {
    if (!pca.valid || !pca.scores.length) return { xMin: -3, xMax: 3, yMin: -3, yMax: 3 };
    const xs = pca.scores.map((s) => s[0] ?? 0);
    const ys = pca.scores.map((s) => s[1] ?? 0);
    const padX = Math.max((Math.max(...xs) - Math.min(...xs)) * 0.18, 0.5);
    const padY = Math.max((Math.max(...ys) - Math.min(...ys)) * 0.18, 0.5);
    return {
      xMin: Math.min(...xs) - padX,
      xMax: Math.max(...xs) + padX,
      yMin: Math.min(...ys) - padY,
      yMax: Math.max(...ys) + padY,
    };
  }, [pca]);

  const classColor = (cls: string) => {
    const idx = uniqueClasses.indexOf(cls);
    return CLASS_COLORS[Math.max(0, idx) % CLASS_COLORS.length];
  };

  const allWarnings = [...new Set([...pca.warnings, ...pls.warnings])];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {isAr
              ? 'الكيمياء القياسية وتحليل البيانات المتعددة (Chemometrics: PCA, PLS, Clustering)'
              : 'Chemometrics & Multivariate Data Science (PCA, PLS1, PLS-DA, K-Means)'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? 'تحليل المكونات الرئيسية PCA مع كشف القيم الشاذة (Hotelling T² وQ-Residual)، وانحدار PLS1 مع التحقق المتقاطع LOOCV وتقييم المعالجة المسبقة.'
              : 'Principal Component Analysis with Hotelling T² & Q-residual outlier detection, NIPALS PLS1 regression with LOOCV & holdout validation, PLS-DA classification, and K-Means clustering.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {isAr ? 'رفع مصفوفة CSV' : 'Upload Matrix CSV'}
            <input type="file" accept=".csv,.txt" onChange={handleUploadCsv} className="hidden" />
          </label>
          {!dataset.isSynthetic && (
            <button
              type="button"
              onClick={() => setDataset(buildSyntheticChemometricsDataset())}
              className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Reset Synthetic Dataset
            </button>
          )}
        </div>
      </div>

      {/* Controls Bar: Preprocessing + Module Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {isAr ? 'المعالجة المسبقة:' : 'Preprocessing:'}
          </span>
          <select
            aria-label="Chemometric preprocessing method"
            value={preprocessing}
            onChange={(e) => setPreprocessing(e.target.value as ChemometricPreprocessing)}
            className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium"
          >
            <option value="autoscale">Autoscaling (Mean-Center + Unit Variance)</option>
            <option value="mean-center">Mean-Centering Only</option>
            <option value="snv">SNV (Standard Normal Variate)</option>
            <option value="first-derivative">First Derivative + Mean-Center</option>
            <option value="raw">Raw (Unscaled)</option>
          </select>
          <span className="text-[11px] font-mono text-slate-500">
            {dataset.name} ({dataset.X.length}×{dataset.variableNames.length})
          </span>
        </div>

        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('pca')}
            className={`px-3 py-1 rounded font-medium ${
              activeTab === 'pca'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            PCA & Outliers
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pls')}
            className={`px-3 py-1 rounded font-medium ${
              activeTab === 'pls'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            PLS1 Regression (LOOCV)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('classify')}
            className={`px-3 py-1 rounded font-medium ${
              activeTab === 'classify'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            PLS-DA & K-Means
          </button>
        </div>
      </div>

      {/* Data Sufficiency / Overfitting Warnings */}
      {allWarnings.length > 0 && (
        <div className="px-4 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          {allWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'pca' && pca.valid && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="text-xs text-slate-500">PC1 Explained Variance</div>
              <div className="text-xl font-mono font-semibold tabular-nums mt-1 text-blue-700 dark:text-blue-400">
                {((pca.explainedVarianceRatio[0] ?? 0) * 100).toFixed(1)}%
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="text-xs text-slate-500">PC1 + PC2 Cumulative</div>
              <div className="text-xl font-mono font-semibold tabular-nums mt-1">
                {((pca.cumulativeVarianceRatio[1] ?? pca.cumulativeVarianceRatio[0] ?? 0) * 100).toFixed(1)}%
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="text-xs text-slate-500">Detected Outliers (T² / Q)</div>
              <div
                className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                  pca.outlierIndices.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700'
                }`}
              >
                {pca.outlierIndices.length} / {pca.nSamples}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                {pca.outlierIndices.length
                  ? pca.outlierIndices.map((i) => dataset.sampleLabels[i]).join(', ')
                  : 'None above 95% limits'}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="text-xs text-slate-500">95% Limits (T² / Q-SPE)</div>
              <div className="text-base font-mono font-semibold tabular-nums mt-1.5">
                T²≤{pca.t2Limit95.toFixed(2)} · Q≤{pca.qLimit95.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* PCA Score Plot SVG */}
            <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                  <ScatterChart className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  PCA Score Plot (PC1 vs PC2)
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  {uniqueClasses.map((cls) => (
                    <span key={cls} className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{ backgroundColor: classColor(cls) }}
                      />
                      {cls}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                    <span className="w-2.5 h-2.5 rounded-full border-2 border-dashed border-rose-600 inline-block" />
                    Outlier
                  </span>
                </div>
              </div>

              <svg viewBox="0 0 600 330" className="w-full h-72 block">
                {(() => {
                  const m = { t: 18, r: 24, b: 38, l: 54 };
                  const pw = 600 - m.l - m.r;
                  const ph = 330 - m.t - m.b;
                  const sx = (x: number) =>
                    m.l + ((x - pcaBounds.xMin) / Math.max(pcaBounds.xMax - pcaBounds.xMin, 1e-6)) * pw;
                  const sy = (y: number) =>
                    m.t + (1 - (y - pcaBounds.yMin) / Math.max(pcaBounds.yMax - pcaBounds.yMin, 1e-6)) * ph;

                  return (
                    <>
                      <rect
                        x={m.l}
                        y={m.t}
                        width={pw}
                        height={ph}
                        fill="none"
                        className="stroke-slate-300 dark:stroke-slate-700"
                      />
                      {/* Zero reference axes */}
                      {pcaBounds.xMin < 0 && pcaBounds.xMax > 0 && (
                        <line
                          x1={sx(0)}
                          x2={sx(0)}
                          y1={m.t}
                          y2={m.t + ph}
                          className="stroke-slate-300 dark:stroke-slate-700"
                          strokeDasharray="4 3"
                        />
                      )}
                      {pcaBounds.yMin < 0 && pcaBounds.yMax > 0 && (
                        <line
                          x1={m.l}
                          x2={m.l + pw}
                          y1={sy(0)}
                          y2={sy(0)}
                          className="stroke-slate-300 dark:stroke-slate-700"
                          strokeDasharray="4 3"
                        />
                      )}

                      {pca.scores.map((sc, i) => {
                        const cx = sx(sc[0] ?? 0);
                        const cy = sy(sc[1] ?? 0);
                        const isOutlier = pca.outlierIndices.includes(i);
                        return (
                          <g
                            key={dataset.sampleLabels[i]}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredSample(i)}
                            onMouseLeave={() => setHoveredSample(null)}
                          >
                            {isOutlier && (
                              <circle
                                cx={cx}
                                cy={cy}
                                r={10}
                                fill="none"
                                stroke="#dc2626"
                                strokeWidth={1.6}
                                strokeDasharray="3 2"
                              />
                            )}
                            <circle
                              cx={cx}
                              cy={cy}
                              r={hoveredSample === i ? 6.5 : 5}
                              fill={classColor(dataset.classes[i])}
                              stroke="#ffffff"
                              strokeWidth={1.4}
                            />
                            <text
                              x={cx + 7}
                              y={cy - 5}
                              className={`text-[9.5px] font-mono ${
                                isOutlier
                                  ? 'fill-rose-600 dark:fill-rose-400 font-semibold'
                                  : 'fill-slate-600 dark:fill-slate-400'
                              }`}
                            >
                              {dataset.sampleLabels[i]}
                            </text>
                          </g>
                        );
                      })}

                      <text x={m.l + pw / 2} y={320} textAnchor="middle" className="fill-slate-500 text-[11px]">
                        PC1 ({((pca.explainedVarianceRatio[0] ?? 0) * 100).toFixed(1)}%)
                      </text>
                      <text
                        x={16}
                        y={m.t + ph / 2}
                        textAnchor="middle"
                        transform={`rotate(-90 16 ${m.t + ph / 2})`}
                        className="fill-slate-500 text-[11px]"
                      >
                        PC2 ({((pca.explainedVarianceRatio[1] ?? 0) * 100).toFixed(1)}%)
                      </text>
                    </>
                  );
                })()}
              </svg>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono text-slate-600 dark:text-slate-400">
                {hoveredSample !== null ? (
                  <span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {dataset.sampleLabels[hoveredSample]}
                    </strong>{' '}
                    ({dataset.classes[hoveredSample]}) · T² = {pca.hotellingT2[hoveredSample].toFixed(2)} ·
                    Q = {pca.qResiduals[hoveredSample].toFixed(2)} · Y = {dataset.y[hoveredSample]}{' '}
                    {dataset.yUnit}
                  </span>
                ) : (
                  <span>Hover over any sample point to inspect PC1/PC2 scores, Hotelling T², and Q-residual.</span>
                )}
              </div>
            </div>

            {/* PC1 & PC2 Loadings Bar Chart */}
            <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                PCA Variable Loadings (PC1 & PC2)
              </h2>
              <div className="space-y-2.5 text-xs">
                {dataset.variableNames.map((vName, j) => {
                  const l1 = pca.loadings[j]?.[0] ?? 0;
                  const l2 = pca.loadings[j]?.[1] ?? 0;
                  return (
                    <div key={vName} className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="text-slate-700 dark:text-slate-300 truncate">{vName}</span>
                        <span className="text-slate-500 tabular-nums">
                          PC1 {l1 >= 0 ? '+' : ''}
                          {l1.toFixed(2)} | PC2 {l2 >= 0 ? '+' : ''}
                          {l2.toFixed(2)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                          <div
                            className="h-full bg-blue-600"
                            style={{ width: `${Math.min(100, Math.abs(l1) * 140)}%` }}
                          />
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                          <div
                            className="h-full bg-emerald-600"
                            style={{ width: `${Math.min(100, Math.abs(l2) * 140)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Preprocessing Comparison Benchmark Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
              Preprocessing Strategy Comparison (PCA Variance & 2-LV PLS LOOCV)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2 text-start font-sans">Method</th>
                    <th className="px-4 py-2 text-end">PC1+PC2 Variance</th>
                    <th className="px-4 py-2 text-end">Flagged Outliers</th>
                    <th className="px-4 py-2 text-end">PLS Q² (LOOCV)</th>
                    <th className="px-4 py-2 text-end">RMSECV ({dataset.yUnit})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preprocessingComparison.map((row) => (
                    <tr
                      key={row.method}
                      className={row.method === preprocessing ? 'bg-blue-50/50 dark:bg-blue-950/30 font-semibold' : ''}
                    >
                      <td className="px-4 py-2 font-sans capitalize">{row.method}</td>
                      <td className="px-4 py-2 text-end">{row.pc12Var.toFixed(1)}%</td>
                      <td className="px-4 py-2 text-end">{row.outliers}</td>
                      <td className="px-4 py-2 text-end">{row.q2.toFixed(4)}</td>
                      <td className="px-4 py-2 text-end">{row.rmsecv.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'pls' && pls.valid && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 flex-1 font-mono tabular-nums text-xs">
              <div>
                <div className="font-sans text-slate-500">R² Calibration</div>
                <div className="text-lg font-semibold">{pls.r2Cal.toFixed(4)}</div>
              </div>
              <div>
                <div className="font-sans text-slate-500">Q² (LOOCV)</div>
                <div className="text-lg font-semibold text-blue-700 dark:text-blue-400">
                  {pls.r2Cv.toFixed(4)}
                </div>
              </div>
              <div>
                <div className="font-sans text-slate-500">RMSEC</div>
                <div className="text-lg font-semibold">{pls.rmsec.toFixed(3)}</div>
              </div>
              <div>
                <div className="font-sans text-slate-500">RMSECV</div>
                <div className="text-lg font-semibold">{pls.rmsecv.toFixed(3)}</div>
              </div>
              <div>
                <div className="font-sans text-slate-500">RMSEP (Holdout)</div>
                <div className="text-lg font-semibold">{pls.rmsep !== null ? pls.rmsep.toFixed(3) : '—'}</div>
              </div>
            </div>
            <div className="text-xs flex items-center gap-2">
              <label htmlFor="pls-lv" className="text-slate-500">
                Latent Variables:
              </label>
              <input
                id="pls-lv"
                type="number"
                min={1}
                max={Math.min(5, dataset.variableNames.length)}
                value={plsComponents}
                onChange={(e) => setPlsComponents(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                className="w-14 px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Observed vs LOOCV Predicted Scatter */}
            <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 mb-2">
                PLS1 Observed vs. Cross-Validated (LOOCV) Predicted ({dataset.yUnit})
              </h2>
              <svg viewBox="0 0 580 310" className="w-full h-72 block">
                {(() => {
                  const vals = [...pls.yObserved, ...pls.yPredictedCv];
                  const lo = Math.min(...vals) * 0.9;
                  const hi = Math.max(...vals) * 1.08;
                  const m = { t: 16, r: 24, b: 36, l: 52 };
                  const pw = 580 - m.l - m.r;
                  const ph = 310 - m.t - m.b;
                  const sx = (v: number) => m.l + ((v - lo) / Math.max(hi - lo, 1e-6)) * pw;
                  const sy = (v: number) => m.t + (1 - (v - lo) / Math.max(hi - lo, 1e-6)) * ph;

                  return (
                    <>
                      <rect
                        x={m.l}
                        y={m.t}
                        width={pw}
                        height={ph}
                        fill="none"
                        className="stroke-slate-300 dark:stroke-slate-700"
                      />
                      {/* Ideal 1:1 Line */}
                      <line
                        x1={sx(lo)}
                        y1={sy(lo)}
                        x2={sx(hi)}
                        y2={sy(hi)}
                        stroke="#94a3b8"
                        strokeDasharray="5 4"
                      />
                      {pls.yObserved.map((obs, i) => (
                        <g key={i}>
                          <circle
                            cx={sx(obs)}
                            cy={sy(pls.yPredictedCv[i])}
                            r={5}
                            fill={pls.testIndices.includes(i) ? '#d97706' : '#1d4ed8'}
                            stroke="#ffffff"
                            strokeWidth={1.3}
                          >
                            <title>
                              {`${dataset.sampleLabels[i]}: Obs=${obs}, LOOCV Pred=${pls.yPredictedCv[i].toFixed(2)}`}
                            </title>
                          </circle>
                        </g>
                      ))}
                      <text x={m.l + pw / 2} y={300} textAnchor="middle" className="fill-slate-500 text-[11px]">
                        Observed {dataset.yUnit}
                      </text>
                      <text
                        x={16}
                        y={m.t + ph / 2}
                        textAnchor="middle"
                        transform={`rotate(-90 16 ${m.t + ph / 2})`}
                        className="fill-slate-500 text-[11px]"
                      >
                        LOOCV Predicted ({dataset.yUnit})
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            {/* VIP Scores */}
            <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Variable Importance in Projection (VIP &gt; 1.0 = Influential)
              </h2>
              <div className="space-y-2.5 text-xs">
                {dataset.variableNames.map((name, j) => {
                  const vip = pls.vipScores[j] ?? 0;
                  return (
                    <div key={name} className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="text-slate-700 dark:text-slate-300">{name}</span>
                        <span
                          className={
                            vip >= 1.0
                              ? 'font-semibold text-blue-700 dark:text-blue-400'
                              : 'text-slate-500'
                          }
                        >
                          VIP {vip.toFixed(2)}
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                        <div
                          className={`h-full ${vip >= 1.0 ? 'bg-blue-600' : 'bg-slate-400'}`}
                          style={{ width: `${Math.min(100, (vip / 2.0) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'classify' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* PLS-DA Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                PLS-DA Supervised Classification (LOOCV)
              </h2>
              <select
                value={effectiveTargetClass}
                onChange={(e) => setTargetClass(e.target.value)}
                className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              >
                {uniqueClasses.map((c) => (
                  <option key={c} value={c}>
                    Target: {c}
                  </option>
                ))}
              </select>
            </div>

            {plsda.valid && (
              <div className="grid grid-cols-3 gap-3 font-mono tabular-nums text-xs">
                <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="font-sans text-slate-500">Accuracy</div>
                  <div className="text-lg font-semibold text-blue-700 dark:text-blue-400">
                    {plsda.accuracyPercent.toFixed(1)}%
                  </div>
                </div>
                <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="font-sans text-slate-500">Sensitivity</div>
                  <div className="text-lg font-semibold">{plsda.sensitivityPercent.toFixed(1)}%</div>
                </div>
                <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="font-sans text-slate-500">Specificity</div>
                  <div className="text-lg font-semibold">{plsda.specificityPercent.toFixed(1)}%</div>
                </div>
              </div>
            )}
            <p className="text-[11px] text-slate-500">
              Evaluated with Leave-One-Out Cross-Validation on binary dummy response (threshold = 0.50). Validate on independent external batches before QC deployment.
            </p>
          </div>

          {/* K-Means Clustering Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Unsupervised K-Means Clustering (PC1–PC2 Space)
              </h2>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">k =</span>
                <select
                  value={kClusters}
                  onChange={(e) => setKClusters(Number(e.target.value))}
                  className="px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  {[2, 3, 4, 5].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500">Mean Silhouette Score (-1 to +1)</span>
              <span className="font-mono text-base font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                {kmeans.silhouetteScore.toFixed(3)}
              </span>
            </div>

            <div className="max-h-52 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded">
              <table className="w-full text-xs font-mono">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <tr>
                    <th className="px-3 py-1.5 text-start">Sample</th>
                    <th className="px-3 py-1.5 text-start font-sans">Known Lot</th>
                    <th className="px-3 py-1.5 text-end">Cluster</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dataset.sampleLabels.map((lbl, i) => (
                    <tr key={lbl}>
                      <td className="px-3 py-1">{lbl}</td>
                      <td className="px-3 py-1 font-sans text-slate-500">{dataset.classes[i]}</td>
                      <td className="px-3 py-1 text-end font-semibold">C{kmeans.assignments[i] + 1}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
