import React, { useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertCircle,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  GraduationCap,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
  Target,
} from 'lucide-react';
import {
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
  QcEvaluationResult,
  ReplicateStats,
  UnknownQuantResult,
  UnknownSampleEntry,
} from '../engine/types';
import { MethodValidationReport } from '../engine/validationCenterEngine';
import { findDetector, findInstrument } from '../engine/instruments';
import { Language } from '../i18n/translations';
import { AiAnalystTutorView } from './AiAnalystTutorView';

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  measuredValuesUsed?: string[];
  calculationStepsAudited?: string[];
  possibleCauses?: string[];
  verificationExperiments?: string[];
  confidenceAndUncertainty?: string;
  citedPeakIds?: string[];
  suggestedFollowUps?: string[];
}

interface AiLabCopilotViewProps {
  language: Language;
  processed: ProcessedChromatogram;
  instruments: InstrumentProfile[];
  calibration: CalibrationResult | null;
  unknowns: UnknownSampleEntry[];
  unknownResults: UnknownQuantResult[];
  replicateStats: ReplicateStats;
  qcEvaluation: QcEvaluationResult;
  validationReport: MethodValidationReport;
  selectedPeakId: string | null;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  onInspectPeak: (peakId: string) => void;
  onSaveAiSummary?: (summary: string) => void;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
}

export const AiLabCopilotView: React.FC<AiLabCopilotViewProps> = ({
  language,
  processed,
  instruments,
  calibration,
  unknowns,
  unknownResults,
  replicateStats,
  qcEvaluation,
  validationReport,
  selectedPeakId,
  initialPrompt,
  onClearInitialPrompt,
  onInspectPeak,
  onSaveAiSummary,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
}) => {
  const isAr = language === 'ar';
  const [mode, setMode] = useState<'copilot' | 'tutor'>('copilot');
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [input, setInput] = useState(initialPrompt ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyResponse = (msg: CopilotMessage) => {
    const sections = [
      msg.text,
      msg.measuredValuesUsed?.length
        ? `\nMeasured Values Inspected:\n- ${msg.measuredValuesUsed.join('\n- ')}`
        : '',
      msg.possibleCauses?.length
        ? `\nPossible Analytical Causes:\n- ${msg.possibleCauses.join('\n- ')}`
        : '',
      msg.verificationExperiments?.length
        ? `\nSuggested Verification Experiments:\n- ${msg.verificationExperiments.join('\n- ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(sections).then(() => {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 2000);
    });
  };

  React.useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      setMode('copilot');
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  const inst = findInstrument(instruments, processed.raw.instrumentId);
  const det = findDetector(inst, processed.raw.detectorId);

  const buildFullLabContext = () => ({
    activeChromatogram: {
      name: processed.raw.name,
      role: processed.raw.sampleRole,
      isSyntheticTestData: processed.raw.isSynthetic,
      instrument: `${inst.manufacturer} ${inst.model} (${inst.technique})`,
      detector: `${det.code} (${det.name})`,
      pointCount: processed.raw.times.length,
      noiseRms: Number(processed.noiseRms.toFixed(4)),
      noiseAnalysis: processed.noiseAnalysis
        ? {
            method: processed.noiseAnalysis.methodUsed,
            rawNoiseMad: Number(processed.noiseAnalysis.rawNoiseMad.toFixed(4)),
            diffNoiseMad: Number(processed.noiseAnalysis.diffNoiseMad.toFixed(4)),
            windowedBaselineNoise: Number(processed.noiseAnalysis.windowedBaselineNoise.toFixed(4)),
            peakFreeRegionPercent: Number((processed.noiseAnalysis.peakFreeRegionFraction * 100).toFixed(1)),
            peaksDominateSignal: processed.noiseAnalysis.peaksDominateSignal,
          }
        : null,
      dataValidation: processed.validation
        ? {
            duplicateTimestampCount: processed.validation.duplicateTimestampCount,
            duplicateStrategy: processed.validation.duplicateStrategy,
            nanOrInfCount: processed.validation.nanCount + processed.validation.infinityCount,
            irregularSamplingDetected: processed.validation.irregularSamplingDetected,
            samplingCvPercent: Number(processed.validation.samplingCvPercent.toFixed(1)),
            saturationPlateauPoints: processed.validation.saturationPlateauPoints,
          }
        : null,
      processingParameters: {
        profile: processed.params.profileId ?? 'custom',
        smoothing: `${processed.params.smoothingMethod} (w=${processed.params.smoothingWindow})`,
        baseline: processed.params.baselineMethod,
        snrThreshold: processed.params.snrThreshold,
        minProminencePercent: processed.params.minPeakProminencePercent,
        minPeakWidth: processed.params.minPeakWidth,
        minPeakDistance: processed.params.minPeakDistance ?? 0,
        integrationMethod: processed.params.integrationMethod,
      },
      smoothingDistortionWarning: processed.smoothingDistortionWarning ?? null,
      baselineDriftPercent: Number(processed.baselineDriftPercent.toFixed(2)),
      candidateSummary: {
        rawMaximaScanned: processed.totalRawMaximaCount ?? 0,
        acceptedPeaks: processed.peaks.length,
        uncertainCandidates: processed.totalUncertainCount ?? 0,
        rejectedCandidates: processed.totalRejectedCount ?? 0,
        sampleRejectedReasons: (processed.rejectedCandidates ?? []).slice(0, 6).map((c) => ({
          rt: Number(c.retentionTime.toFixed(3)),
          classification: c.classification,
          snr: Number(c.snr.toFixed(1)),
          reason: c.reasons[0] ?? 'Below detection thresholds',
        })),
      },
      peaksCount: processed.peaks.length,
      peaks: processed.peaks.slice(0, 14).map((p) => ({
        id: p.id,
        classification: p.classification ?? 'confirmed',
        rt: Number(p.retentionTime.toFixed(3)),
        area: Number(p.area.toFixed(2)),
        areaPercent: Number(p.areaPercent.toFixed(2)),
        prominence: Number((p.prominence ?? p.height).toFixed(2)),
        tf: Number(p.tailingFactor.toFixed(2)),
        snr: Number(p.snr.toFixed(1)),
        platesN: Math.round(p.theoreticalPlates),
        flags: p.flags,
      })),
      resolutions: processed.resolutions.slice(0, 10).map((r) => ({
        pair: `${r.peakAId}-${r.peakBId}`,
        rs: Number(r.resolution.toFixed(2)),
      })),
      warnings: processed.warnings.map((w) => w.titleEn),
    },
    quantitativeCalibration: calibration
      ? {
          method: calibration.method,
          weighting: calibration.weighting,
          slope: calibration.slope,
          intercept: calibration.intercept,
          rSquared: calibration.rSquared,
          lod: calibration.lod,
          loq: calibration.loq,
          lodLoqSource: calibration.lodLoqSource,
          outlierLabels: calibration.outliers?.map((o) => o.label) ?? [],
          unknownSamples: unknowns.map((u, i) => ({
            name: u.name,
            response: u.response,
            dilutionFactor: u.dilutionFactor,
            knownSpikeConcentration: u.knownSpikeConcentration ?? null,
            calculatedConcentration: unknownResults[i]?.calculatedConcentration ?? null,
            uncertainty95: unknownResults[i]?.uncertainty95 ?? null,
            recoveryPercent: unknownResults[i]?.recoveryPercent ?? null,
            withinRange: unknownResults[i]?.withinCalibrationRange ?? null,
          })),
          replicateStats,
        }
      : null,
    qualityControl: {
      overallStatus: qcEvaluation.overallStatus,
      runs: qcEvaluation.points.length,
      targetMean: qcEvaluation.targetMean,
      targetSd: qcEvaluation.targetSd,
      measuredMean: Number(qcEvaluation.measuredMean.toFixed(3)),
      cvPercent: qcEvaluation.cvPercent !== null ? Number(qcEvaluation.cvPercent.toFixed(2)) : null,
      activeViolations: qcEvaluation.violations.map((v) => `${v.runLabel} (${v.rule}, z=${v.zScore.toFixed(2)})`),
    },
    methodValidation: {
      methodName: validationReport.methodName,
      framework: validationReport.framework,
      passedCriteria: `${validationReport.passedCount}/${validationReport.totalCount}`,
      qaReviewStatus: validationReport.qaReviewStatus,
      expandedUncertaintyPercent: Number(validationReport.expandedUncertaintyPercent.toFixed(2)),
    },
  });

  const sendQuestion = async (override?: string) => {
    const q = (override ?? input).trim();
    if (!q || loading) return;
    if (!aiDataAuthorized) {
      setError(
        isAr
          ? 'يرجى تفعيل موافقة إرسال ملخص البيانات المحسوبة إلى خدمة الذكاء الاصطناعي أولاً.'
          : 'Please enable the laboratory data-sharing authorization checkbox above before sending active workspace records to Gemini AI.'
      );
      return;
    }

    setError(null);
    setLoading(true);
    const userMsg: CopilotMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    setMessages((prev) => [...prev, userMsg]);
    if (!override) setInput('');

    try {
      const resp = await apiFetch('/api/ai/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          labContext: buildFullLabContext(),
          history: messages.map((m) => ({ role: m.role, text: m.text })),
          language,
          userAuthorizedDataShare: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI Laboratory Copilot request failed.');

      const assistantMsg: CopilotMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.summaryAnswer || '',
        measuredValuesUsed: data.measuredValuesUsed,
        calculationStepsAudited: data.calculationStepsAudited,
        possibleCauses: data.possibleCauses,
        verificationExperiments: data.verificationExperiments,
        confidenceAndUncertainty: data.confidenceAndUncertainty,
        citedPeakIds: data.citedPeakIds,
        suggestedFollowUps: data.suggestedFollowUps,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (data.summaryAnswer) onSaveAiSummary?.(data.summaryAnswer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Copilot error.');
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = isAr
    ? [
        'اشرح لماذا تم رفض المرشحين الضوضائيين وما إذا كانت إعدادات التنعيم وخط الأساس مناسبة دون تشويه القمم.',
        'فسّر سلوك القمم المتداخلة والتذييل (Tf) واقترح تجارب تحقق عملية.',
        'لماذا قد تكون نسبة الاسترجاع (Recovery %) منخفضة؟ افحص القيم الفعلية ومعامل التخفيف.',
        'قيّم منحنى المعايرة وبواقي الانحدار وحدود LOD/LOQ والارتياب ±U95.',
        'اشرح تنبيهات ضبط الجودة (Westgard) وملخص التحقق من الطريقة.',
      ]
    : [
        'Explain why the rejected candidates were filtered as noise and suggest baseline/smoothing parameter tuning if needed.',
        'Investigate overlapping peaks (Rs), tailing (Tf), and baseline drift in the active chromatogram.',
        'Inspect sample recovery %, spike concentration, and dilution factor — why might recovery deviate?',
        'Interpret calibration linearity, residuals, ±U95 uncertainty, and ICH Q2(R2) validation status.',
        'Explain the active QC Westgard out-of-control flags and suggest verification experiments.',
      ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {isAr ? 'مرتبط ببيانات التحليل النشطة · تمييز صريح بين المقاس والمقترح' : 'Context-Aware Workspace Copilot · Grounded in Deterministic Lab Calculations'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-0.5 flex items-center gap-2">
            <Brain className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'المساعد المخبري الذكي (AI Lab Copilot)' : 'AI Laboratory Copilot'}
          </h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('copilot')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              mode === 'copilot'
                ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            {isAr ? 'المساعد المخبري الشامل' : 'Lab Copilot'}
          </button>
          <button
            type="button"
            onClick={() => setMode('tutor')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              mode === 'tutor'
                ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            {isAr ? 'المحلل والمدرس الكلاسيكي' : 'Chromatography Tutor & Quiz'}
          </button>
        </div>
      </div>

      {mode === 'tutor' ? (
        <AiAnalystTutorView
          language={language}
          processed={processed}
          instruments={instruments}
          calibration={calibration}
          selectedPeakId={selectedPeakId}
          onInspectPeak={onInspectPeak}
          onSaveAiSummary={onSaveAiSummary}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Attached Deterministic Context & Privacy Consent */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'تفويض مشاركة البيانات مع الذكاء الاصطناعي' : 'AI Data Authorization'}
                </h2>
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiDataAuthorized}
                  onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>
                  {isAr
                    ? 'أوافق على إرسال ملخص النتائج المحسوبة للتحليل النشط (بدون مفاتيح سرية) إلى خادم Gemini AI لتفسيرها علمياً.'
                    : 'I authorize sending the active computed analytical summary to the server-side Gemini AI service for scientific interpretation.'}
                </span>
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'مخرجات الذكاء الاصطناعي استشارية فقط ولا تستبدل الحسابات الحتمية أو مراجعة الكيميائي.'
                  : 'AI outputs are clearly labeled as suggestions and require chemist review.'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 text-xs">
              <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <FlaskConical className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                {isAr ? 'البيانات المرفقة بالسياق النشط' : 'Attached Workspace Data Context'}
              </h2>
              <div className="space-y-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex justify-between gap-2">
                  <span>Chromatogram:</span>
                  <span className="truncate max-w-[165px] font-semibold">{processed.raw.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>Peaks (Acc/Unc/Rej):</span>
                  <span>
                    {processed.peaks.length} / {processed.totalUncertainCount ?? 0} /{' '}
                    {processed.totalRejectedCount ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Noise RMS / Drift:</span>
                  <span>
                    {processed.noiseRms.toFixed(3)} · {processed.baselineDriftPercent.toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Calibration R²:</span>
                  <span>{calibration ? calibration.rSquared.toFixed(5) : 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span>Unknown Replicates:</span>
                  <span>n={replicateStats.count} · RSD {replicateStats.rsdPercent?.toFixed(2) ?? '—'}%</span>
                </div>
                <div className="flex justify-between">
                  <span>QC Status:</span>
                  <span className={qcEvaluation.overallStatus === 'out-of-control' ? 'text-rose-600 font-semibold' : ''}>
                    {qcEvaluation.overallStatus} ({qcEvaluation.violations.length} flags)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Method Validation:</span>
                  <span>{validationReport.passedCount}/{validationReport.totalCount} criteria</span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isAr ? 'استفسارات علمية سريعة' : 'Context-Grounded Diagnostic Prompts'}
              </div>
              {quickPrompts.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendQuestion(p)}
                  disabled={loading}
                  className="w-full text-start p-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Structured Copilot Conversation */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col min-h-[540px]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {isAr ? 'جلسة التحليل والتفسير التفاعلي' : 'Evidence-Grounded Analytical Dialogue'}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                  {isAr ? 'مقاس مقابل مقترح AI' : 'Measured Data vs. AI Suggestions'}
                </span>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-700 rounded"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {isAr ? 'مسح' : 'Clear'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[560px]">
              {messages.length === 0 && (
                <div className="py-12 text-center max-w-md mx-auto space-y-2">
                  <Brain className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto opacity-80" />
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {isAr ? 'اسأل المساعد المخبري عن أي نتيجة حالية' : 'Ask the AI Laboratory Copilot about your active data'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'يفحص المساعد القمم المحسوبة، منحنى المعايرة، معامل التخفيف، نسب الاسترجاع، وتنبيهات Westgard قبل الإجابة ويعرض القيم المقاسة وخطوات التدقيق.'
                      : 'The Copilot inspects your exact measured peak metrics, calibration residuals, spike recovery, dilution factors, and QC Westgard alerts—showing measured values, calculation audits, hypotheses, and suggested verification experiments.'}
                  </p>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                  {m.role === 'user' ? (
                    <div className="max-w-[85%] px-3.5 py-2.5 rounded-lg bg-blue-700 text-white text-xs leading-relaxed">
                      {m.text}
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-blue-700 dark:text-blue-400">
                        <span>AI-GENERATED INTERPRETATION (REQUIRES CHEMIST REVIEW)</span>
                        <div className="flex items-center gap-1.5">
                          {m.citedPeakIds && m.citedPeakIds.length > 0 && (
                            <div className="flex items-center gap-1">
                              {m.citedPeakIds.map((pid) => (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => onInspectPeak(pid)}
                                  className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 hover:underline inline-flex items-center gap-0.5"
                                >
                                  <Target className="w-2.5 h-2.5" />
                                  {pid}
                                </button>
                              ))}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyResponse(m)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            {copiedId === m.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                {isAr ? 'تم النسخ' : 'Copied'}
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                {isAr ? 'نسخ' : 'Copy'}
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{m.text}</p>

                      {m.measuredValuesUsed && m.measuredValuesUsed.length > 0 && (
                        <div>
                          <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            Measured / Calculated Values Inspected
                          </div>
                          <ul className="list-disc ps-5 space-y-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {m.measuredValuesUsed.map((v, i) => <li key={i}>{v}</li>)}
                          </ul>
                        </div>
                      )}

                      {m.calculationStepsAudited && m.calculationStepsAudited.length > 0 && (
                        <div>
                          <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Calculation Audit</div>
                          <ul className="list-disc ps-5 space-y-0.5 text-slate-600 dark:text-slate-300">
                            {m.calculationStepsAudited.map((v, i) => <li key={i}>{v}</li>)}
                          </ul>
                        </div>
                      )}

                      {m.possibleCauses && m.possibleCauses.length > 0 && (
                        <div>
                          <div className="font-semibold text-amber-800 dark:text-amber-300 mb-1">
                            Possible Analytical Causes (Hypotheses)
                          </div>
                          <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                            {m.possibleCauses.map((v, i) => <li key={i}>{v}</li>)}
                          </ul>
                        </div>
                      )}

                      {m.verificationExperiments && m.verificationExperiments.length > 0 && (
                        <div>
                          <div className="font-semibold text-emerald-800 dark:text-emerald-300 mb-1 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Suggested Verification Experiments
                          </div>
                          <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                            {m.verificationExperiments.map((v, i) => <li key={i}>{v}</li>)}
                          </ul>
                        </div>
                      )}

                      {m.confidenceAndUncertainty && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                          <strong>Confidence & Uncertainty:</strong> {m.confidenceAndUncertainty}
                        </div>
                      )}

                      {m.suggestedFollowUps && m.suggestedFollowUps.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {m.suggestedFollowUps.map((f, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => sendQuestion(f)}
                              className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-slate-600 dark:text-slate-300"
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                  {isAr ? 'جاري تدقيق البيانات وتوليد التفسير العلمي...' : 'Auditing active lab metrics and generating grounded interpretation...'}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion();
              }}
              className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isAr
                    ? 'مثال: لماذا نسبة الاسترجاع منخفضة أو ما سبب تذييل القمة P4؟'
                    : 'Ask e.g. "Why is the recovery percentage deviating?" or "Investigate peak P4 tailing..."'
                }
                className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {isAr ? 'إرسال' : 'Ask Copilot'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
