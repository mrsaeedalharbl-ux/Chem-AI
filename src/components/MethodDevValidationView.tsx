import React, { useMemo, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Download,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  AnalyticalMethodConfig,
  buildInitialDoeState,
  buildInitialMethods,
  DoeDesignType,
  DoeFactor,
  DoeRun,
  fitResponseSurfaceModel,
  generateDoeDesign,
  MethodTechnique,
} from '../engine/methodDevEngine';
import {
  evaluateMethodValidation,
  MethodValidationReport,
  ValidationAcceptanceCriteria,
  ValidationInputData,
} from '../engine/validationCenterEngine';
import { Language } from '../i18n/translations';

// ============================================================================
// MODULE 3: METHOD DEVELOPMENT & DESIGN OF EXPERIMENTS (DoE / RSM)
// ============================================================================

interface MethodDevelopmentViewProps {
  language: Language;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

interface AiDoeAdvice {
  modelInterpretation: string;
  whyRecommendedExperiments: string[];
  risksAndAssumptions: string;
}

export const MethodDevelopmentView: React.FC<MethodDevelopmentViewProps> = ({
  language,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [subTab, setSubTab] = useState<'doe' | 'methods'>('doe');

  // Methods state
  const [methods, setMethods] = useState<AnalyticalMethodConfig[]>(() => buildInitialMethods());
  const [selectedMethodId, setSelectedMethodId] = useState<string>('meth-hplc-c18-v1');
  const [compareMethodId, setCompareMethodId] = useState<string>('meth-uhplc-sub2-v1');

  // DoE / RSM state
  const initialDoe = useMemo(() => buildInitialDoeState(), []);
  const [factors, setFactors] = useState<DoeFactor[]>(initialDoe.factors);
  const [designType, setDesignType] = useState<DoeDesignType>('ccd-rotatable');
  const [runs, setRuns] = useState<DoeRun[]>(initialDoe.runs);
  const [responseKey, setResponseKey] = useState<'resolution' | 'runTimeMin' | 'tailingFactor'>('resolution');
  const [objective, setObjective] = useState<'maximize' | 'minimize' | 'target'>('maximize');
  const [targetVal, setTargetVal] = useState<number>(2.0);

  // AI DoE Advisor state
  const [aiAdvice, setAiAdvice] = useState<AiDoeAdvice | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const selectedMethod = methods.find((m) => m.id === selectedMethodId) ?? methods[0];
  const compareMethod = methods.find((m) => m.id === compareMethodId) ?? methods[1] ?? methods[0];

  const rsm = useMemo(
    () => fitResponseSurfaceModel(factors, runs, responseKey, objective, targetVal),
    [factors, runs, responseKey, objective, targetVal]
  );

  const handleRegenerateDesign = (nextType: DoeDesignType) => {
    setDesignType(nextType);
    const fresh = generateDoeDesign(factors, nextType, 3);
    setRuns(fresh);
    setAiAdvice(null);
    onNotify?.(
      'info',
      isAr ? 'تم إنشاء مصفوفة DoE جديدة' : 'Generated New DoE Matrix',
      `${fresh.length} experimental runs (${nextType === 'ccd-rotatable' ? 'Rotatable CCD' : '2^k Factorial'})`
    );
  };

  const handleLoadSyntheticDoe = () => {
    const syn = buildInitialDoeState();
    setFactors(syn.factors);
    setDesignType('ccd-rotatable');
    setRuns(syn.runs);
    onNotify?.('info', isAr ? 'تم تحميل بيانات DoE الاصطناعية' : 'Loaded Synthetic CCD Dataset');
  };

  const handleUpdateResponse = (
    runOrder: number,
    key: 'resolution' | 'runTimeMin' | 'tailingFactor',
    rawVal: string
  ) => {
    const num = rawVal.trim() === '' ? null : Number(rawVal);
    setRuns((prev) =>
      prev.map((r) =>
        r.runOrder === runOrder
          ? {
              ...r,
              responses: {
                ...r.responses,
                [key]: num !== null && Number.isFinite(num) ? num : null,
              },
            }
          : r
      )
    );
  };

  const handleAddMethodVersion = () => {
    const base = selectedMethod;
    const next: AnalyticalMethodConfig = {
      ...base,
      id: `meth-custom-${Date.now()}`,
      name: `${base.name.replace('[Synthetic] ', '')} (Candidate)`,
      version: `v${(methods.length + 1).toFixed(1)}`,
      updatedAt: new Date().toISOString(),
      isSynthetic: false,
      gradientSteps: base.gradientSteps.map((g) => ({ ...g })),
      observedMetrics: { ...base.observedMetrics },
    };
    setMethods((prev) => [next, ...prev]);
    setSelectedMethodId(next.id);
    onNotify?.('success', isAr ? 'تم إنشاء نسخة طريقة جديدة' : 'New Method Version Created', next.name);
  };

  const handleUpdateMethodField = (
    field: keyof AnalyticalMethodConfig,
    value: string | MethodTechnique
  ) => {
    setMethods((prev) =>
      prev.map((m) =>
        m.id === selectedMethod.id
          ? { ...m, [field]: value, updatedAt: new Date().toISOString() }
          : m
      )
    );
  };

  const handleAskAiDoe = async () => {
    if (!aiDataAuthorized) {
      setAiError(
        isAr
          ? 'يرجى تفعيل موافقة مشاركة البيانات مع الذكاء الاصطناعي أولاً.'
          : 'Please enable AI data-sharing authorization before requesting AI DoE advice.'
      );
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/ai/doe-advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          userAuthorizedDataShare: true,
          doeContext: {
            technique: selectedMethod.technique,
            designType,
            factors,
            responseKey,
            objective,
            r2: rsm.r2,
            adjR2: rsm.adjR2,
            rmse: rsm.rmse,
            terms: rsm.terms,
            coefficients: rsm.coefficients.map((c) => Number(c.toFixed(4))),
            optimum: rsm.optimum,
            suggestedNextExperiments: rsm.suggestedNextExperiments,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI DoE Advisor failed');
      setAiAdvice(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI DoE request failed');
    } finally {
      setAiLoading(false);
    }
  };

  // Contour color ramp (blue -> cyan -> emerald -> amber)
  const contourBounds = useMemo(() => {
    const vals = rsm.contourGrid.flat().map((c) => c.yPred);
    if (!vals.length) return { min: 0, max: 1 };
    return { min: Math.min(...vals), max: Math.max(...vals) };
  }, [rsm.contourGrid]);

  const getHeatColor = (val: number) => {
    const span = Math.max(contourBounds.max - contourBounds.min, 1e-6);
    const t = Math.max(0, Math.min(1, (val - contourBounds.min) / span));
    // Smooth scientific viridis-like indigo -> teal -> emerald -> gold
    if (t < 0.33) {
      const u = t / 0.33;
      return `rgb(${Math.round(30 + u * 10)}, ${Math.round(58 + u * 75)}, ${Math.round(138 + u * 25)})`;
    }
    if (t < 0.66) {
      const u = (t - 0.33) / 0.33;
      return `rgb(${Math.round(40 - u * 15)}, ${Math.round(133 + u * 40)}, ${Math.round(163 - u * 50)})`;
    }
    const u = (t - 0.66) / 0.34;
    return `rgb(${Math.round(25 + u * 205)}, ${Math.round(173 + u * 25)}, ${Math.round(113 - u * 75)})`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {isAr
              ? 'تطوير وتحسين الطرق التحليلية (Method Development & DoE/RSM)'
              : 'Method Development & Optimization (DoE / Response Surface)'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? 'تصميم التجارب (2^k وCCD)، نمذجة سطح الاستجابة التربيعي (RSM)، ومقارنة طرق HPLC وUHPLC وGC دون اتصال مباشر بالأجهزة.'
              : 'Offline analytical method configuration, 2^k Factorial & Rotatable CCD design generation, quadratic Response Surface Modeling (RSM), and confirmation run planning.'}
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('doe')}
            className={`px-3 py-1.5 rounded font-medium whitespace-nowrap ${
              subTab === 'doe'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'تصميم التجارب وسطح الاستجابة (DoE/RSM)' : 'DoE & Response Surface (RSM)'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('methods')}
            className={`px-3 py-1.5 rounded font-medium whitespace-nowrap ${
              subTab === 'methods'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {isAr ? 'تكوينات الطرق والمقارنة' : 'Method Configs & Comparison'}
          </button>
        </div>
      </div>

      {/* Offline Safety Boundary Banner */}
      <div className="px-4 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
        <Sliders className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
        <span>
          {isAr
            ? 'نطاق العمل: تخطيط ونمذجة إحصائية غير متصلة بالأجهزة فقط. جميع نقاط التشغيل المقترحة تتطلب تجارب تأكيد مخبرية فعلية.'
            : 'Offline Modeling Boundary: ChromAI performs statistical design & method planning only and never transmits commands to physical HPLC/GC instruments. All RSM optima require wet-lab confirmation runs.'}
        </span>
      </div>

      {subTab === 'doe' ? (
        <div className="space-y-6">
          {/* Factor & Design Configuration Bar */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {isAr ? 'إعداد عوامل DoE والهدف' : 'DoE Factor Space & Objective'}
                </h2>
                <button
                  type="button"
                  onClick={handleLoadSyntheticDoe}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-3 h-3" />
                  {isAr ? 'بيانات CCD تجريبية' : 'Load Synthetic CCD'}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                {factors.map((f, idx) => (
                  <div
                    key={f.id}
                    className="grid grid-cols-12 gap-2 items-center p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
                  >
                    <div className="col-span-5">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500">
                        Factor {idx + 1}
                      </label>
                      <input
                        type="text"
                        value={f.name}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                          )
                        }
                        className="w-full mt-0.5 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500">Unit</label>
                      <input
                        type="text"
                        value={f.unit}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, unit: e.target.value } : item))
                          )
                        }
                        className="w-full mt-0.5 px-2 py-1 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500">Low (-1)</label>
                      <input
                        type="number"
                        step="any"
                        value={f.low}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, low: Number(e.target.value) || 0 } : item
                            )
                          )
                        }
                        className="w-full mt-0.5 px-2 py-1 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      />
                    </div>
                    <div className="col-span-3">
                      <label className="text-[10px] uppercase tracking-wider text-slate-500">High (+1)</label>
                      <input
                        type="number"
                        step="any"
                        value={f.high}
                        onChange={(e) =>
                          setFactors((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, high: Number(e.target.value) || 0 } : item
                            )
                          )
                        }
                        className="w-full mt-0.5 px-2 py-1 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      />
                    </div>
                  </div>
                ))}

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'نوع التصميم التجريبي' : 'Experimental Design'}
                    </label>
                    <select
                      value={designType}
                      onChange={(e) => handleRegenerateDesign(e.target.value as DoeDesignType)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                    >
                      <option value="ccd-rotatable">Rotatable CCD (Quadratic RSM)</option>
                      <option value="full-factorial-2k">2^k Full Factorial + Center Points</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'متغير الاستجابة' : 'Response Metric'}
                    </label>
                    <select
                      value={responseKey}
                      onChange={(e) =>
                        setResponseKey(e.target.value as 'resolution' | 'runTimeMin' | 'tailingFactor')
                      }
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                    >
                      <option value="resolution">Critical-Pair Resolution (Rs)</option>
                      <option value="runTimeMin">Total Run Time (min)</option>
                      <option value="tailingFactor">Max USP Tailing Factor (Tf)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'هدف التحسين' : 'Optimization Objective'}
                    </label>
                    <select
                      value={objective}
                      onChange={(e) => setObjective(e.target.value as 'maximize' | 'minimize' | 'target')}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                    >
                      <option value="maximize">Maximize Response</option>
                      <option value="minimize">Minimize Response</option>
                      <option value="target">Match Target Value</option>
                    </select>
                  </div>
                  {objective === 'target' && (
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Target Value</label>
                      <input
                        type="number"
                        step="0.1"
                        value={targetVal}
                        onChange={(e) => setTargetVal(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* RSM Model Diagnostics */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  {isAr ? 'تشخيص نموذج سطح الاستجابة (OLS)' : 'RSM Model Diagnostics (OLS Fit)'}
                </div>
                {rsm.valid ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                      <div className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <div className="text-[10px] text-slate-500 font-sans">R²</div>
                        <div className="font-semibold text-blue-700 dark:text-blue-400">
                          {rsm.r2.toFixed(4)}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <div className="text-[10px] text-slate-500 font-sans">Adj R²</div>
                        <div className="font-semibold">{rsm.adjR2.toFixed(4)}</div>
                      </div>
                      <div className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <div className="text-[10px] text-slate-500 font-sans">RMSE</div>
                        <div className="font-semibold">{rsm.rmse.toFixed(4)}</div>
                      </div>
                    </div>

                    <div className="text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2.5 space-y-1">
                      {rsm.terms.map((term, i) => (
                        <div key={term} className="flex justify-between">
                          <span className="text-slate-600 dark:text-slate-400">{term}</span>
                          <span className="font-semibold tabular-nums">
                            {rsm.coefficients[i] >= 0 ? '+' : ''}
                            {rsm.coefficients[i].toFixed(4)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
                    {rsm.error}
                  </div>
                )}
              </div>
            </div>

            {/* 2D Response Surface Contour Plot */}
            <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {isAr ? 'خريطة سطح الاستجابة ثنائية الأبعاد (2D RSM Contour)' : '2D Response Surface Contour Map'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {factors[0]?.name} ({factors[0]?.unit}) vs. {factors[1]?.name} ({factors[1]?.unit}) →{' '}
                    <span className="font-mono">{responseKey}</span>
                  </p>
                </div>
                {rsm.valid && (
                  <div className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 tabular-nums">
                    Optimum: [{rsm.optimum.actual[0]} {factors[0]?.unit}, {rsm.optimum.actual[1]}{' '}
                    {factors[1]?.unit}] → ŷ = {rsm.optimum.predictedValue}
                  </div>
                )}
              </div>

              {rsm.valid ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-9">
                    <svg viewBox="0 0 420 340" className="w-full h-72 block">
                      {/* 15x15 Contour Cells */}
                      {rsm.contourGrid.map((row, iy) =>
                        row.map((cell, ix) => {
                          const cellW = 290 / 15;
                          const cellH = 250 / 15;
                          const px = 68 + ix * cellW;
                          const py = 22 + (14 - iy) * cellH;
                          return (
                            <rect
                              key={`${iy}-${ix}`}
                              x={px}
                              y={py}
                              width={cellW + 0.6}
                              height={cellH + 0.6}
                              fill={getHeatColor(cell.yPred)}
                            >
                              <title>
                                {`${factors[0]?.name}: ${cell.x1.toFixed(2)}, ${factors[1]?.name}: ${cell.x2.toFixed(2)} → ${cell.yPred.toFixed(3)}`}
                              </title>
                            </rect>
                          );
                        })
                      )}

                      {/* Design Space Box [-1, +1] */}
                      <rect
                        x={68 + ((0.2 / 2.4) * 290)}
                        y={22 + ((0.2 / 2.4) * 250)}
                        width={(2.0 / 2.4) * 290}
                        height={(2.0 / 2.4) * 250}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={1.2}
                        strokeDasharray="4 3"
                      />

                      {/* Experimental Run Points */}
                      {runs.map((r) => {
                        const cx = 68 + ((r.coded[0] + 1.2) / 2.4) * 290;
                        const cy = 22 + (1 - (r.coded[1] + 1.2) / 2.4) * 250;
                        if (cx < 62 || cx > 365 || cy < 16 || cy > 278) return null;
                        return (
                          <circle
                            key={r.runOrder}
                            cx={cx}
                            cy={cy}
                            r={4}
                            fill="#0f172a"
                            stroke="#ffffff"
                            strokeWidth={1.4}
                          >
                            <title>{`Run #${r.runOrder} (${r.pointType}): ${r.responses[responseKey] ?? 'N/A'}`}</title>
                          </circle>
                        );
                      })}

                      {/* Constrained Optimum Star Marker */}
                      {(() => {
                        const ox = 68 + ((rsm.optimum.coded[0] + 1.2) / 2.4) * 290;
                        const oy = 22 + (1 - (rsm.optimum.coded[1] + 1.2) / 2.4) * 250;
                        return (
                          <g>
                            <circle cx={ox} cy={oy} r={7} fill="#facc15" stroke="#0f172a" strokeWidth={1.8} />
                            <circle cx={ox} cy={oy} r={2.2} fill="#0f172a" />
                          </g>
                        );
                      })()}

                      {/* Axes Labels */}
                      <text x={213} y={308} textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[11px] font-medium">
                        {factors[0]?.name} ({factors[0]?.low} → {factors[0]?.high} {factors[0]?.unit})
                      </text>
                      <text
                        x={20}
                        y={147}
                        textAnchor="middle"
                        transform="rotate(-90 20 147)"
                        className="fill-slate-600 dark:fill-slate-300 text-[11px] font-medium"
                      >
                        {factors[1]?.name} ({factors[1]?.low} → {factors[1]?.high} {factors[1]?.unit})
                      </text>

                      {/* Min/Max Legend ticks */}
                      <text x={68} y={288} className="fill-slate-500 text-[10px] font-mono">
                        -1.2
                      </text>
                      <text x={213} y={288} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
                        0
                      </text>
                      <text x={358} y={288} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
                        +1.2
                      </text>
                    </svg>
                  </div>

                  {/* Color Scale + Suggested Confirmation Runs */}
                  <div className="md:col-span-3 space-y-3 text-xs">
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Predicted {responseKey}
                      </div>
                      <div className="h-2.5 w-full rounded bg-gradient-to-r from-[#1e3a8a] via-[#2885a3] via-[#19ad71] to-[#e6c626]" />
                      <div className="flex justify-between font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-400">
                        <span>{contourBounds.min.toFixed(2)}</span>
                        <span>{contourBounds.max.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-slate-900 border border-slate-400 inline-block" />
                        <span>Experimental DoE Run</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 border border-slate-900 inline-block" />
                        <span>Constrained Optimum</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-3 border-t border-dashed border-slate-500 inline-block" />
                        <span>Tested Box [-1, +1]</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded">
                  {isAr ? 'أدخل نتائج التجارب في الجدول أدناه لرسم سطح الاستجابة.' : 'Enter experimental responses in the DoE table below to render the contour map.'}
                </div>
              )}

              {/* Suggested Next Wet-Lab Verification Runs */}
              {rsm.valid && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                    {isAr ? 'التجارب التأكيدية المقترحة (MODR Verification)' : 'Suggested Confirmation & Robustness Runs (Wet-Lab Verification)'}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {rsm.suggestedNextExperiments.map((exp) => (
                      <div
                        key={exp.label}
                        className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 text-xs"
                      >
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{exp.label}</div>
                        <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                          {factors[0]?.name}: {exp.actual[0]} {factors[0]?.unit} · {factors[1]?.name}:{' '}
                          {exp.actual[1]} {factors[1]?.unit}
                        </div>
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          Expected {responseKey}: {exp.expectedResponse}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">{exp.rationale}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Editable DoE Run Matrix + AI DoE Advisor */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {isAr ? 'جدول تجارب DoE القابل للتحرير' : 'DoE Experimental Run Matrix (Editable Responses)'}
                </h2>
                <span className="text-xs font-mono text-slate-500">{runs.length} runs</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-start">Run</th>
                      <th className="px-3 py-2 text-start">Type</th>
                      <th className="px-3 py-2 text-end">
                        {factors[0]?.name} ({factors[0]?.unit})
                      </th>
                      <th className="px-3 py-2 text-end">
                        {factors[1]?.name} ({factors[1]?.unit})
                      </th>
                      <th className="px-3 py-2 text-end">Rs</th>
                      <th className="px-3 py-2 text-end">Run Time (min)</th>
                      <th className="px-3 py-2 text-end">Tailing (Tf)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {runs.map((r) => (
                      <tr key={r.runOrder} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-1.5 font-semibold">#{r.runOrder}</td>
                        <td className="px-3 py-1.5 font-sans text-slate-500 capitalize">{r.pointType}</td>
                        <td className="px-3 py-1.5 text-end">{r.actual[0]}</td>
                        <td className="px-3 py-1.5 text-end">{r.actual[1]}</td>
                        <td className="px-3 py-1.5 text-end">
                          <input
                            type="number"
                            step="0.05"
                            value={r.responses.resolution ?? ''}
                            onChange={(e) => handleUpdateResponse(r.runOrder, 'resolution', e.target.value)}
                            className="w-20 px-1.5 py-0.5 text-end bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-end">
                          <input
                            type="number"
                            step="0.1"
                            value={r.responses.runTimeMin ?? ''}
                            onChange={(e) => handleUpdateResponse(r.runOrder, 'runTimeMin', e.target.value)}
                            className="w-20 px-1.5 py-0.5 text-end bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-end">
                          <input
                            type="number"
                            step="0.02"
                            value={r.responses.tailingFactor ?? ''}
                            onChange={(e) => handleUpdateResponse(r.runOrder, 'tailingFactor', e.target.value)}
                            className="w-20 px-1.5 py-0.5 text-end bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* AI DoE Advisor Card */}
            <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'مستشار DoE الذكي' : 'AI DoE & RSM Advisor'}
                </h2>
              </div>

              <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiDataAuthorized}
                  onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                  className="mt-0.5 accent-blue-700"
                />
                <span>
                  {isAr
                    ? 'أوافق على إرسال ملخص نموذج DoE للذكاء الاصطناعي للتفسير.'
                    : 'Authorize sharing computed DoE/RSM summary with Gemini AI advisor.'}
                </span>
              </label>

              <button
                type="button"
                disabled={aiLoading || !rsm.valid}
                onClick={handleAskAiDoe}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
                {isAr ? 'تفسير نموذج RSM واقتراح التجارب' : 'Interpret RSM Model & Risks'}
              </button>

              {aiError && (
                <div className="p-2.5 rounded border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
                  {aiError}
                </div>
              )}

              {aiAdvice ? (
                <div className="space-y-3 text-xs border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">Model Interpretation</div>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                      {aiAdvice.modelInterpretation}
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">Why Recommended Runs</div>
                    <ul className="list-disc ps-4 mt-1 space-y-1 text-slate-600 dark:text-slate-300">
                      {aiAdvice.whyRecommendedExperiments.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-2.5 rounded bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200">
                    <div className="font-semibold">Risks & Assumptions</div>
                    <p className="mt-0.5">{aiAdvice.risksAndAssumptions}</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-relaxed">
                  {isAr
                    ? 'اطلب من المستشار الذكي شرح معاملات التفاعل والانحناء والمخاطر الإحصائية قبل تنفيذ تجارب التأكيد.'
                    : 'Request an AI statistical review of main effects, quadratic curvature, and extrapolation risks before running wet-lab verification injections.'}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* METHOD CONFIGS & SIDE-BY-SIDE COMPARISON */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                {isAr ? 'مكتبة الطرق التحليلية' : 'Analytical Methods'}
              </h2>
              <button
                type="button"
                onClick={handleAddMethodVersion}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
              >
                <Plus className="w-3.5 h-3.5" />
                {isAr ? 'نسخة جديدة' : 'Clone Version'}
              </button>
            </div>
            <div className="space-y-2">
              {methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMethodId(m.id)}
                  className={`w-full text-start p-3 rounded-md border transition-colors ${
                    m.id === selectedMethod.id
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {m.name}
                    </span>
                    <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 shrink-0">
                      {m.technique} · {m.version}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">{m.columnInfo}</div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
                    Rs {m.observedMetrics.criticalPairRs} · Tf {m.observedMetrics.maxTailingTf} ·{' '}
                    {m.observedMetrics.runTimeMin} min
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="xl:col-span-8 space-y-5">
            {/* Active Method Editor */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {selectedMethod.name} ({selectedMethod.version})
                </h2>
                <span className="text-xs font-mono text-slate-500">{selectedMethod.technique}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1">Column</label>
                  <input
                    type="text"
                    value={selectedMethod.columnInfo}
                    onChange={(e) => handleUpdateMethodField('columnInfo', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Mobile Phase / Carrier Gas</label>
                  <input
                    type="text"
                    value={selectedMethod.mobilePhaseOrCarrier}
                    onChange={(e) => handleUpdateMethodField('mobilePhaseOrCarrier', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Flow Rate</label>
                  <input
                    type="text"
                    value={selectedMethod.flowRate}
                    onChange={(e) => handleUpdateMethodField('flowRate', e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Temperature Program</label>
                  <input
                    type="text"
                    value={selectedMethod.temperatureProgram}
                    onChange={(e) => handleUpdateMethodField('temperatureProgram', e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Injection Volume</label>
                  <input
                    type="text"
                    value={selectedMethod.injectionVolume}
                    onChange={(e) => handleUpdateMethodField('injectionVolume', e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Detector Settings</label>
                  <input
                    type="text"
                    value={selectedMethod.detectorSettings}
                    onChange={(e) => handleUpdateMethodField('detectorSettings', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>

              {/* Gradient / Ramp Table */}
              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {selectedMethod.technique.startsWith('GC')
                    ? 'Oven Temperature Ramp Profile'
                    : 'Gradient Elution Program'}
                </div>
                <table className="w-full text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-800 rounded">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 text-start">Time (min)</th>
                      <th className="px-3 py-1.5 text-end">
                        {selectedMethod.technique.startsWith('GC') ? 'Temp (°C)' : '%B Organic'}
                      </th>
                      <th className="px-3 py-1.5 text-end">Flow (mL/min)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedMethod.gradientSteps.map((st, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5">{st.timeMin.toFixed(1)}</td>
                        <td className="px-3 py-1.5 text-end">{st.percentB}</td>
                        <td className="px-3 py-1.5 text-end">{st.flowRateMlMin ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Side-by-Side Comparison */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {isAr ? 'مقارنة أداء الطرق جنباً إلى جنب' : 'Side-by-Side Method Comparison'}
                </h3>
                <select
                  value={compareMethod.id}
                  onChange={(e) => setCompareMethodId(e.target.value)}
                  className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                >
                  {methods.map((m) => (
                    <option key={m.id} value={m.id}>
                      Compare vs: {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-1.5 text-start">Parameter</th>
                    <th className="py-1.5 text-start">{selectedMethod.version} (Active)</th>
                    <th className="py-1.5 text-start">{compareMethod.version} (Reference)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  <tr>
                    <td className="py-1.5 font-sans text-slate-500">Critical Pair Rs</td>
                    <td className="py-1.5">{selectedMethod.observedMetrics.criticalPairRs}</td>
                    <td className="py-1.5">{compareMethod.observedMetrics.criticalPairRs}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 font-sans text-slate-500">Max Tailing Factor (Tf)</td>
                    <td className="py-1.5">{selectedMethod.observedMetrics.maxTailingTf}</td>
                    <td className="py-1.5">{compareMethod.observedMetrics.maxTailingTf}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 font-sans text-slate-500">Total Run Time (min)</td>
                    <td className="py-1.5">{selectedMethod.observedMetrics.runTimeMin}</td>
                    <td className="py-1.5">{compareMethod.observedMetrics.runTimeMin}</td>
                  </tr>
                  <tr>
                    <td className="py-1.5 font-sans text-slate-500">Target Analyte RT (min)</td>
                    <td className="py-1.5">{selectedMethod.observedMetrics.targetRtMin}</td>
                    <td className="py-1.5">{compareMethod.observedMetrics.targetRtMin}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 4: METHOD VALIDATION CENTER (ICH Q2(R2) & ICH Q14)
// ============================================================================

interface MethodValidationViewProps {
  language: Language;
  validationData: ValidationInputData;
  criteria: ValidationAcceptanceCriteria;
  onChangeValidationData: (next: ValidationInputData) => void;
  onChangeCriteria: (next: ValidationAcceptanceCriteria) => void;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export const MethodValidationView: React.FC<MethodValidationViewProps> = ({
  language,
  validationData,
  criteria,
  onChangeValidationData,
  onChangeCriteria,
  onNotify,
}) => {
  const isAr = language === 'ar';

  const report: MethodValidationReport = useMemo(
    () => evaluateMethodValidation(validationData, criteria),
    [validationData, criteria]
  );

  const handleExportValidationCsv = () => {
    const header = [
      'Parameter',
      'ICH Section',
      'Calculated Value',
      'Configured Acceptance Criterion',
      'Calculated Status',
      'QA Review Status',
      'Details',
    ];
    const rows = report.parameters.map((p) => [
      `"${p.parameter}"`,
      `"${p.ichSection}"`,
      `"${p.calculatedValue}"`,
      `"${p.acceptanceCriterion}"`,
      p.meetsCalculatedCriterion ? 'Calculated Pass' : 'Deviation',
      `"${report.qaReviewStatus}"`,
      `"${p.details.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ChromAI_Validation_${validationData.methodVersion}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('success', isAr ? 'تم تصدير تقرير التحقق CSV' : 'Validation Summary Exported (CSV)');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {isAr
              ? 'مركز التحقق من صلاحية الطرق (ICH Q2(R2) & ICH Q14)'
              : 'Method Validation Center (ICH Q2(R2) & ICH Q14)'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? 'تقييم الانتقائية، الخطية، المدى، الدقة (الاسترداد)، التكرارية، الدقة البينية، حدود الكشف والكمية، المتانة، واللايقين الموسع بمعايير قبول قابلة للتخصيص.'
              : 'Evaluate selectivity, linearity, range, accuracy, repeatability, intermediate precision, LOD/LOQ, robustness, and GUM expanded uncertainty with laboratory-configurable acceptance criteria.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportValidationCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          {isAr ? 'تصدير ملخص التحقق CSV' : 'Export Validation CSV'}
        </button>
      </div>

      {/* Mandatory Scientific Separation Notice */}
      <div className="px-4 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>{report.disclaimer}</span>
      </div>

      {/* Summary KPI Strip — Explicitly Separating Calculated Status from QA Status */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">Calculated Evaluation</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold">
            {report.passedCount === report.totalCount ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                {report.passedCount} / {report.totalCount} Criteria Met
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                <ShieldAlert className="w-4 h-4" />
                {report.passedCount} / {report.totalCount} Criteria Met
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-1">{report.framework}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">Formal QA Review Status (Separate)</div>
          <select
            aria-label="Formal QA Review Status"
            value={validationData.qaReviewStatus}
            onChange={(e) =>
              onChangeValidationData({
                ...validationData,
                qaReviewStatus: e.target.value as ValidationInputData['qaReviewStatus'],
              })
            }
            className="mt-1.5 w-full px-2 py-1 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          >
            <option value="Draft (Unreviewed)">Draft (Unreviewed)</option>
            <option value="Calculated — Pending QA Review">Calculated — Pending QA Review</option>
            <option value="QA Reviewed (Internal)">QA Reviewed (Internal)</option>
          </select>
          <div className="text-[11px] text-slate-500 mt-1">Independent human QA sign-off</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">Linearity R² & LOD / LOQ</div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            R² = {report.linearityR2.toFixed(5)}
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
            LOD {report.lod?.toFixed(2) ?? '—'} / LOQ {report.loq?.toFixed(2) ?? '—'}{' '}
            {validationData.concentrationUnit}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500">Expanded Uncertainty (U95, k=2)</div>
          <div className="text-lg font-mono font-semibold tabular-nums mt-1">
            ±{report.expandedUncertaintyPercent.toFixed(2)}%
          </div>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
            Limit ≤ ±{criteria.maxExpandedUncertaintyPercent}%
          </div>
        </div>
      </div>

      {/* Main Split: Configurable Acceptance Criteria + Validation Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Configurable Lab Acceptance Criteria & Method Metadata */}
        <div className="xl:col-span-4 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'معايير القبول القابلة للتخصيص' : 'Lab-Configurable Acceptance Criteria'}
            </h2>
            <p className="text-[11px] text-slate-500">
              Adjust thresholds to match your SOP (e.g., Assay 98–102% vs. Trace Environmental 80–120%).
            </p>
            <div className="grid grid-cols-2 gap-2.5 font-mono">
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">
                  Max Blank (% LOQ)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={criteria.maxBlankInterferencePercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      maxBlankInterferencePercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Min Linearity R²</label>
                <input
                  type="number"
                  step="0.001"
                  max="1"
                  value={criteria.minLinearityR2}
                  onChange={(e) =>
                    onChangeCriteria({ ...criteria, minLinearityR2: Number(e.target.value) || 0.99 })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Recovery Min (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={criteria.accuracyRecoveryMinPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      accuracyRecoveryMinPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Recovery Max (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={criteria.accuracyRecoveryMaxPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      accuracyRecoveryMaxPercent: Number(e.target.value) || 100,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Repeatability %RSD</label>
                <input
                  type="number"
                  step="0.1"
                  value={criteria.maxRepeatabilityRsdPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      maxRepeatabilityRsdPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Interm. Prec. %RSD</label>
                <input
                  type="number"
                  step="0.1"
                  value={criteria.maxIntermediateRsdPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      maxIntermediateRsdPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Robustness |Δ|%</label>
                <input
                  type="number"
                  step="0.1"
                  value={criteria.maxRobustnessShiftPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      maxRobustnessShiftPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-sans text-[11px] text-slate-500 mb-0.5">Max U95 (k=2) %</label>
                <input
                  type="number"
                  step="0.5"
                  value={criteria.maxExpandedUncertaintyPercent}
                  onChange={(e) =>
                    onChangeCriteria({
                      ...criteria,
                      maxExpandedUncertaintyPercent: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Protocol Metadata & Repeatability Inputs
            </h3>
            <div className="space-y-2">
              <div>
                <label className="block text-slate-500 mb-0.5">Method Name</label>
                <input
                  type="text"
                  value={validationData.methodName}
                  onChange={(e) =>
                    onChangeValidationData({ ...validationData, methodName: e.target.value })
                  }
                  className="w-full px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-500 mb-0.5">Version</label>
                  <input
                    type="text"
                    value={validationData.methodVersion}
                    onChange={(e) =>
                      onChangeValidationData({ ...validationData, methodVersion: e.target.value })
                    }
                    className="w-full px-2 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-0.5">Blank Signal at RT</label>
                  <input
                    type="number"
                    step="any"
                    value={validationData.blankResponseAtRt}
                    onChange={(e) =>
                      onChangeValidationData({
                        ...validationData,
                        blankResponseAtRt: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-500 mb-0.5">
                  Repeatability Replicates (comma-separated, {validationData.concentrationUnit})
                </label>
                <input
                  type="text"
                  value={validationData.repeatabilityValues.join(', ')}
                  onChange={(e) => {
                    const nums = e.target.value
                      .split(',')
                      .map((s) => Number(s.trim()))
                      .filter((n) => Number.isFinite(n));
                    if (nums.length >= 2) {
                      onChangeValidationData({ ...validationData, repeatabilityValues: nums });
                    }
                  }}
                  className="w-full px-2 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-0.5">QA Reviewer Notes</label>
                <textarea
                  rows={2}
                  value={validationData.qaReviewerNotes}
                  onChange={(e) =>
                    onChangeValidationData({ ...validationData, qaReviewerNotes: e.target.value })
                  }
                  className="w-full px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: ICH Q2(R2) Parameter Evaluation Table */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                {isAr ? 'مصفوفة نتائج التحقق التحليلي' : 'ICH Q2(R2) / ICH Q14 Validation Evaluation Matrix'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {validationData.methodName} ({validationData.methodVersion}) · QA Status:{' '}
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {validationData.qaReviewStatus}
                </span>
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 text-start">Parameter & Ref</th>
                  <th className="px-4 py-2.5 text-start">Calculated Result</th>
                  <th className="px-4 py-2.5 text-start">Lab Criterion</th>
                  <th className="px-4 py-2.5 text-end">Calculated Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.parameters.map((p) => (
                  <tr key={p.id} className="align-top hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{p.parameter}</div>
                      <div className="text-[11px] font-mono text-slate-500">{p.ichSection}</div>
                      <div className="text-[11px] text-slate-500 mt-1">{p.details}</div>
                      {p.warning && (
                        <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                          Note: {p.warning}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {p.calculatedValue}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                      {p.acceptanceCriterion}
                    </td>
                    <td className="px-4 py-3 text-end whitespace-nowrap">
                      {p.meetsCalculatedCriterion ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Pass
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Deviation
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
