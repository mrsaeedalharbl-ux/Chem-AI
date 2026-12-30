import React, { useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Send,
  Target,
} from 'lucide-react';
import {
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
} from '../engine/types';
import { findDetector, findInstrument } from '../engine/instruments';
import { Language } from '../i18n/translations';

interface AnalystMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citedPeakIds?: string[];
  confirmedObservations?: string[];
  hypothesesAndTroubleshooting?: string[];
  confidenceAndLimitations?: string;
  suggestedFollowUps?: string[];
}

interface TutorLesson {
  mode: string;
  title: string;
  summary?: string;
  sections?: {
    heading: string;
    content: string;
    keyTakeaway: string;
    citedPeakIds?: string[];
  }[];
  practicePrompt?: string;
  questions?: {
    id: string;
    question: string;
    relatedPeakId?: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }[];
}

interface AiAnalystTutorViewProps {
  language: Language;
  processed: ProcessedChromatogram;
  instruments: InstrumentProfile[];
  calibration: CalibrationResult | null;
  selectedPeakId: string | null;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  onInspectPeak: (peakId: string) => void;
  onSaveAiSummary?: (summary: string) => void;
}

export const AiAnalystTutorView: React.FC<AiAnalystTutorViewProps> = ({
  language,
  processed,
  instruments,
  calibration,
  selectedPeakId,
  initialPrompt,
  onClearInitialPrompt,
  onInspectPeak,
  onSaveAiSummary,
}) => {
  const [subTab, setSubTab] = useState<'analyst' | 'tutor'>('analyst');

  // Analyst Chat State
  const [messages, setMessages] = useState<AnalystMessage[]>([]);
  const [input, setInput] = useState(initialPrompt ?? '');
  const [loadingAnalyst, setLoadingAnalyst] = useState(false);
  const [analystError, setAnalystError] = useState<string | null>(null);

  // Tutor State
  const [tutorLevel, setTutorLevel] = useState<'beginner' | 'intermediate' | 'advanced'>(
    'intermediate'
  );
  const [loadingTutor, setLoadingTutor] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [lesson, setLesson] = useState<TutorLesson | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  React.useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      setSubTab('analyst');
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  const buildAnalysisContext = () => {
    const inst = findInstrument(instruments, processed.raw.instrumentId);
    const det = findDetector(inst, processed.raw.detectorId);
    return {
      sampleName: processed.raw.name,
      sampleRole: processed.raw.sampleRole,
      isSyntheticTestData: processed.raw.isSynthetic,
      isImageDigitizedApproximate: processed.raw.isImageApproximate,
      instrument: `${inst.manufacturer} ${inst.model}`,
      technique: inst.technique,
      detector: `${det.code} (${det.name})`,
      timeUnit: processed.raw.timeUnit,
      signalUnit: processed.raw.signalUnit,
      columnLengthCm: processed.raw.columnLengthCm,
      selectedPeakId,
      processingParams: processed.params,
      signalDiagnostics: {
        noiseRms: Number(processed.noiseRms.toFixed(4)),
        baselineDriftSlope: Number(processed.baselineDriftSlope.toFixed(4)),
        baselineDriftPercent: Number(processed.baselineDriftPercent.toFixed(2)),
        baselineDriftDetected: processed.baselineDriftDetected,
        totalIntegratedArea: Number(processed.totalArea.toFixed(3)),
      },
      peaks: processed.peaks.map((p) => ({
        id: p.id,
        label: p.label,
        rt: Number(p.retentionTime.toFixed(3)),
        area: Number(p.area.toFixed(3)),
        areaPercent: Number(p.areaPercent.toFixed(2)),
        height: Number(p.height.toFixed(2)),
        startTime: Number(p.startTime.toFixed(3)),
        endTime: Number(p.endTime.toFixed(3)),
        widthHalfHeight: Number(p.widthHalfHeight.toFixed(3)),
        symmetryAs: Number(p.symmetryFactor.toFixed(2)),
        tailingFactorTf: Number(p.tailingFactor.toFixed(2)),
        isTailing: p.isTailing,
        isFronting: p.isFronting,
        snr: Number(p.snr.toFixed(1)),
        theoreticalPlatesN: Math.round(p.theoreticalPlates),
        hetpMm: Number(p.hetpMm.toFixed(4)),
        integrationMode: p.integrationModeUsed,
        isOverlapping: p.isOverlapping,
        isSaturated: p.isSaturated,
        flags: p.flags,
      })),
      resolutions: processed.resolutions.map((r) => ({
        pair: `${r.peakAId}-${r.peakBId}`,
        resolutionRs: Number(r.resolution.toFixed(2)),
        selectivityAlpha: r.selectivityAlpha !== null ? Number(r.selectivityAlpha.toFixed(3)) : null,
        overlapPercent: Number((r.overlapRatio * 100).toFixed(1)),
        status: r.status,
      })),
      warnings: processed.warnings.map((w) => ({
        code: w.code,
        severity: w.severity,
        message: w.messageEn,
      })),
      activeCalibration:
        calibration && calibration.pointsUsed >= 2
          ? {
              method: calibration.method,
              weighting: calibration.weighting,
              equation: calibration.equation,
              rSquared: Number(calibration.rSquared.toFixed(5)),
              lod: calibration.lod,
              loq: calibration.loq,
              lodLoqMethodology: calibration.lodLoqMethodology,
            }
          : null,
    };
  };

  const askAnalyst = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loadingAnalyst) return;
    setAnalystError(null);
    const userMsg: AnalystMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoadingAnalyst(true);

    try {
      const resp = await apiFetch('/api/ai/analyst', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          analysisContext: buildAnalysisContext(),
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          language,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'AI Analyst returned an error.');
      }

      const aiMsg: AnalystMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.answer || '',
        citedPeakIds: Array.isArray(data.citedPeakIds) ? data.citedPeakIds : [],
        confirmedObservations: Array.isArray(data.confirmedObservations)
          ? data.confirmedObservations
          : [],
        hypothesesAndTroubleshooting: Array.isArray(data.hypothesesAndTroubleshooting)
          ? data.hypothesesAndTroubleshooting
          : [],
        confidenceAndLimitations: data.confidenceAndLimitations || '',
        suggestedFollowUps: Array.isArray(data.suggestedFollowUps) ? data.suggestedFollowUps : [],
      };
      setMessages((prev) => [...prev, aiMsg]);
      if (aiMsg.text) {
        onSaveAiSummary?.(aiMsg.text);
      }
    } catch (err) {
      setAnalystError(err instanceof Error ? err.message : 'Failed to reach AI Analyst.');
    } finally {
      setLoadingAnalyst(false);
    }
  };

  const runTutorMode = async (mode: string) => {
    if (loadingTutor) return;
    setTutorError(null);
    setLoadingTutor(true);
    setQuizAnswers({});
    try {
      const resp = await apiFetch('/api/ai/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          level: tutorLevel,
          language,
          analysisContext: buildAnalysisContext(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'AI Tutor request failed.');
      }
      setLesson(data);
    } catch (err) {
      setTutorError(err instanceof Error ? err.message : 'Failed to reach AI Tutor.');
    } finally {
      setLoadingTutor(false);
    }
  };

  const quickQuestions =
    language === 'ar'
      ? [
          'فسّر هذا الكروماتوجرام بالكامل وحدد القمم المهمة والمشكلات المحتملة.',
          'هل يوجد تداخل بين القمم (Peak Overlapping)؟ وهل الفصل مقبول؟',
          'ما أسباب التذييل (Peak Tailing) أو التقدّم في القمم وخطوات استكشاف الأخطاء؟',
          'لماذا يوجد انحراف في خط الأساس (Baseline Drift) وكيف نعالجه؟',
          'هل توجد علامات على تشبع الكاشف أو قمم تحتاج إعادة تحليل؟',
          'هل يمكن حساب تركيز المركبات بناءً على البيانات المتاحة حالياً؟',
        ]
      : [
          'Interpret the full chromatogram, highlighting key peaks and anomalies.',
          'Is there Peak Overlapping, and is the separation resolution acceptable?',
          'Why do specific peaks show Tailing or Fronting? Suggest troubleshooting steps.',
          'Why is there Baseline Drift in this run?',
          'Are there signs of detector saturation or peaks requiring re-analysis?',
          'Can compound concentrations be calculated from the currently available data?',
        ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar'
              ? 'المحلل الكيميائي الذكي والوضع التعليمي'
              : 'AI Analytical Chemistry Specialist & Lab Tutor'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {language === 'ar'
              ? 'متصل مباشرة بنتائج محرك الحسابات العلمي — لا يخترع أسماء مركبات من زمن الاحتجاز وحده ويربط كل استنتاج بالبيانات.'
              : 'Directly grounded in computed signal & peak metrics — never invents compound identities from RT alone and cites supporting figures.'}
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setSubTab('analyst')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'analyst'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            {language === 'ar' ? 'المحلل الذكي (AI Analyst)' : 'AI Analyst'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tutor')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'tutor'
                ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            {language === 'ar' ? 'المدرس التعليمي (AI Tutor)' : 'AI Tutor Mode'}
          </button>
        </div>
      </div>

      {/* Active Grounded Data Context Ribbon */}
      <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 text-xs flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{processed.raw.name}</span>
        <span>·</span>
        <span className="font-mono tabular-nums">{processed.peaks.length} peaks</span>
        <span>·</span>
        <span className="font-mono tabular-nums">Drift {processed.baselineDriftPercent.toFixed(1)}%</span>
        <span>·</span>
        <span className="font-mono tabular-nums">RMS {processed.noiseRms.toFixed(3)}</span>
        {selectedPeakId && (
          <>
            <span>·</span>
            <span className="font-mono text-blue-700 dark:text-blue-400 font-semibold">
              {language === 'ar' ? `القمة المحددة: ${selectedPeakId}` : `Focused Peak: ${selectedPeakId}`}
            </span>
          </>
        )}
      </div>

      {subTab === 'analyst' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Quick Analytical Prompts Sidebar */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {language === 'ar' ? 'استفسارات تحليلية سريعة' : 'Analytical Investigation Prompts'}
              </h2>
              <div className="space-y-1.5">
                {quickQuestions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => askAnalyst(q)}
                    disabled={loadingAnalyst}
                    className="w-full text-start px-3 py-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200 dark:border-slate-800 rounded-md transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {language === 'ar' ? 'ضوابط الموثوقية العلمية للمساعد' : 'Analytical Chemistry Guardrails'}
              </div>
              <p>
                {language === 'ar'
                  ? '• جميع المساحات والدقة ومعاملات التذييل محسوبة بالمحرك العلمي قبل وصولها للنموذج.'
                  : '• All peak areas, Rs, N, HETP, and Tf are computed deterministically by the signal engine.'}
              </p>
              <p>
                {language === 'ar'
                  ? '• لا يتم تسمية مركبات اعتماداً على زمن الاحتجاز RT وحده.'
                  : '• Compound identity is never guessed from Retention Time alone.'}
              </p>
              <p>
                {language === 'ar'
                  ? '• يتم التمييز صراحةً بين الملاحظات المؤكدة والاحتمالات التشخيصية.'
                  : '• Confirmed observations are strictly separated from troubleshooting hypotheses.'}
              </p>
            </div>
          </div>

          {/* Interactive Analytical Conversation Panel */}
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col min-h-[520px]">
            <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[560px]">
              {messages.length === 0 && (
                <div className="py-16 text-center space-y-2">
                  <Brain className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {language === 'ar'
                      ? 'جاهز لتفسير الكروماتوجرام النشط'
                      : 'Ready to Interpret Active Chromatogram'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {language === 'ar'
                      ? 'اختر سؤالاً من القائمة الجانبية أو اطرح سؤالك حول أي قمة (مثل P3 أو P5) أو جودة الفصل أو انحراف خط الأساس.'
                      : 'Select a quick prompt or ask a question about any peak (e.g., P3, P5), separation quality, tailing, or baseline drift.'}
                  </p>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === 'user'
                      ? 'ms-auto max-w-[85%] bg-blue-700 text-white rounded-lg px-4 py-2.5 text-sm'
                      : 'me-auto w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-sm'
                  }
                >
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                  {msg.role === 'assistant' && msg.citedPeakIds && msg.citedPeakIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-slate-500">
                        {language === 'ar' ? 'القمم المشار إليها:' : 'Referenced Peaks:'}
                      </span>
                      {msg.citedPeakIds.map((pid) => (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => onInspectPeak(pid)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded"
                        >
                          <Target className="w-3 h-3" />
                          {language === 'ar' ? `عرض ${pid} على الرسم` : `Highlight ${pid}`}
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.role === 'assistant' &&
                    msg.confirmedObservations &&
                    msg.confirmedObservations.length > 0 && (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 text-xs space-y-1">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {language === 'ar' ? 'الملاحظات المؤكدة من البيانات' : 'Confirmed Data Observations'}
                        </div>
                        <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                          {msg.confirmedObservations.map((obs, i) => (
                            <li key={i}>{obs}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {msg.role === 'assistant' &&
                    msg.hypothesesAndTroubleshooting &&
                    msg.hypothesesAndTroubleshooting.length > 0 && (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 text-xs space-y-1">
                        <div className="font-semibold text-amber-700 dark:text-amber-400">
                          {language === 'ar'
                            ? 'الاحتمالات وخطوات استكشاف الأخطاء (Troubleshooting)'
                            : 'Diagnostic Hypotheses & Troubleshooting'}
                        </div>
                        <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                          {msg.hypothesesAndTroubleshooting.map((hyp, i) => (
                            <li key={i}>{hyp}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {msg.role === 'assistant' && msg.confidenceAndLimitations && (
                    <div className="border-t border-slate-200 dark:border-slate-800 pt-2 text-xs text-slate-500 dark:text-slate-400">
                      <strong>{language === 'ar' ? 'الثقة والقيود:' : 'Confidence & Limitations:'}</strong>{' '}
                      {msg.confidenceAndLimitations}
                    </div>
                  )}

                  {msg.role === 'assistant' && msg.suggestedFollowUps && msg.suggestedFollowUps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {msg.suggestedFollowUps.map((f, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => askAnalyst(f)}
                          className="text-xs px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 rounded text-slate-700 dark:text-slate-300"
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {loadingAnalyst && (
                <div className="flex items-center gap-2 text-xs text-slate-500 p-3">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                  <span>
                    {language === 'ar'
                      ? 'جارٍ تحليل نتائج المحرك الكروماتوغرافي وإعداد التفسير العلمي...'
                      : 'Analyzing computed chromatographic metrics...'}
                  </span>
                </div>
              )}

              {analystError && (
                <div className="p-3 text-xs bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{analystError}</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askAnalyst(input);
              }}
              className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language === 'ar'
                    ? 'اطرح سؤالاً حول أي قمة أو انحراف أو تداخل...'
                    : 'Ask about any peak (e.g. P3), tailing, overlap, or baseline drift...'
                }
                aria-label="Ask AI Analytical Chemistry Specialist"
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <button
                type="submit"
                disabled={loadingAnalyst || !input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                {language === 'ar' ? 'إرسال' : 'Send'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Educational AI Tutor Mode */
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {language === 'ar'
                  ? 'اختر مستوى الشرح وموضوع الدرس التفاعلي'
                  : 'Select Difficulty Level & Interactive Learning Module'}
              </div>
              <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-xs">
                {(
                  [
                    { id: 'beginner', en: 'Beginner', ar: 'مبتدئ' },
                    { id: 'intermediate', en: 'Intermediate', ar: 'متوسط' },
                    { id: 'advanced', en: 'Advanced', ar: 'متقدم' },
                  ] as const
                ).map((lvl) => (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setTutorLevel(lvl.id)}
                    className={`px-3 py-1 rounded font-medium ${
                      tutorLevel === lvl.id
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {language === 'ar' ? lvl.ar : lvl.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {[
                { id: 'explain-chromatogram', en: 'Explain this Chromatogram', ar: 'اشرح هذا الكروماتوجرام' },
                { id: 'explain-peaks', en: 'Explain Each Peak', ar: 'اشرح كل قمة' },
                { id: 'teach-integration', en: 'Teach Me Peak Integration', ar: 'علّمني تكامل القمم' },
                { id: 'explain-separation', en: 'Explain Chromatographic Separation', ar: 'اشرح الفصل الكروماتوغرافي' },
                { id: 'quiz', en: 'Test My Knowledge (Quiz)', ar: 'اختبر معلوماتي (اختبار تفاعلي)' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={loadingTutor}
                  onClick={() => runTutorMode(m.id)}
                  className="px-3 py-2.5 text-xs font-medium text-start bg-slate-50 dark:bg-slate-950 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200 dark:border-slate-700 hover:border-blue-500 rounded-md transition-colors"
                >
                  {language === 'ar' ? m.ar : m.en}
                </button>
              ))}
            </div>
          </div>

          {loadingTutor && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 flex items-center justify-center gap-3 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
              <span>
                {language === 'ar'
                  ? 'جارٍ إعداد المحتوى التعليمي المبني على نتائج الكروماتوجرام الفعلي...'
                  : 'Generating interactive analytical chemistry lesson from your active chromatogram...'}
              </span>
            </div>
          )}

          {tutorError && (
            <div className="p-3.5 text-xs bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-lg">
              {tutorError}
            </div>
          )}

          {!loadingTutor && lesson && lesson.mode !== 'quiz' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                  {lesson.title}
                </h2>
                {lesson.summary && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {lesson.summary}
                  </p>
                )}
              </div>

              <div className="space-y-4">
                {lesson.sections?.map((sec, idx) => (
                  <div
                    key={idx}
                    className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {idx + 1}. {sec.heading}
                    </h3>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {sec.content}
                    </p>
                    <div className="text-xs bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 rounded p-2.5 text-blue-900 dark:text-blue-200">
                      <strong>{language === 'ar' ? 'الخلاصة العلمية:' : 'Key Takeaway:'}</strong>{' '}
                      {sec.keyTakeaway}
                    </div>
                    {sec.citedPeakIds && sec.citedPeakIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {sec.citedPeakIds.map((pid) => (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onInspectPeak(pid)}
                            className="px-2 py-0.5 text-xs font-mono border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-400 rounded"
                          >
                            {pid}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loadingTutor && lesson && lesson.mode === 'quiz' && lesson.questions && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  {lesson.title}
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {
                    lesson.questions.filter(
                      (q) => quizAnswers[q.id] === q.correctIndex
                    ).length
                  }{' '}
                  / {lesson.questions.length}{' '}
                  {language === 'ar' ? 'إجابات صحيحة' : 'correct'}
                </span>
              </div>

              <div className="space-y-5">
                {lesson.questions.map((q, qIdx) => {
                  const chosen = quizAnswers[q.id];
                  const answered = chosen !== undefined;
                  return (
                    <div key={q.id} className="space-y-2.5 border-b border-slate-100 dark:border-slate-800 pb-4 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {qIdx + 1}. {q.question}
                        </div>
                        {q.relatedPeakId && (
                          <button
                            type="button"
                            onClick={() => onInspectPeak(q.relatedPeakId!)}
                            className="text-xs font-mono text-blue-700 dark:text-blue-400 hover:underline shrink-0"
                          >
                            {q.relatedPeakId}
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          const isCorrect = optIdx === q.correctIndex;
                          let style =
                            'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 hover:border-blue-400';
                          if (answered) {
                            if (isCorrect) {
                              style =
                                'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                            } else if (isSelected && !isCorrect) {
                              style =
                                'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200';
                            }
                          }
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                              }
                              className={`px-3 py-2 text-xs text-start rounded-md border transition-colors ${style}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {answered && (
                        <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{q.explanation}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
