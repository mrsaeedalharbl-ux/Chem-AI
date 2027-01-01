import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileText,
  FlaskConical,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  AuditEntry,
  CalibrationPoint,
  CalibrationResult,
  GeneratedReportRecord,
  InstrumentProfile,
  ProcessedChromatogram,
  ProcessingParams,
  QcMeasurement,
  QuantitativeMethod,
  RawChromatogram,
  UnknownSampleEntry,
  WeightingScheme,
} from '../engine/types';
import { findDetector, findInstrument } from '../engine/instruments';
import { PeakCompoundLink } from '../engine/molecularTypes';
import { buildReferenceSpectralLibrary, RawSpectrum, SpectralTechnique } from '../engine/spectralEngine';
import {
  AGENT_TOOL_REGISTRY,
  AgentContextInput,
  AgentUserPreferences,
  approveWorkflowPlan,
  createWorkflowPlan,
  DEFAULT_AGENT_PREFERENCES,
  EditableWorkflowParameters,
  executeApprovedWorkflow,
  rejectWorkflowPlan,
  WorkflowPlan,
  WorkflowRunResult,
  WorkflowStageStatus,
} from '../engine/workflowAgent';
import { Language } from '../i18n/translations';
import { ToastVariant } from './ToastContainer';

interface LabWorkflowAgentViewProps {
  language: Language;
  isDemoMode: boolean;
  activeRaw: RawChromatogram;
  activeProcessed: ProcessedChromatogram;
  processingParams: ProcessingParams;
  instruments: InstrumentProfile[];
  calibrationPoints: CalibrationPoint[];
  quantMethod: QuantitativeMethod;
  quantWeighting: WeightingScheme;
  concentrationUnit: string;
  unknowns: UnknownSampleEntry[];
  qcMeasurements: QcMeasurement[];
  peakLinks: Record<string, PeakCompoundLink>;
  selectedPeakId: string | null;
  auditLog: AuditEntry[];
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  onApplyProcessingParams: (next: ProcessingParams) => void;
  onInspectPeak: (peakId: string) => void;
  onNavigateToReports: () => void;
  onAppendAudit: (action: string, details: string) => void;
  onReportGenerated?: (rec: GeneratedReportRecord) => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface AiInterpretationPayload {
  narrativeInterpretation: string;
  keyScientificFindings: string[];
  criticalLimitationsAndRisks: string[];
  recommendedExperimentalVerifications: string[];
}

interface RecentWorkflowSummary {
  runId: string;
  createdAt: string;
  datasetName: string;
  userRequest: string;
  status: string;
  validityStatus: string;
  toolsExecuted: string[];
  summaryEn: string;
  summaryAr: string;
}

const SUGGESTED_TASKS: {
  id: string;
  labelEn: string;
  labelAr: string;
  promptEn: string;
  promptAr: string;
  attachDemoSpectrum?: SpectralTechnique;
}[] = [
  {
    id: 'full-audit',
    labelEn: 'Full Chromatography + Calibration + QC Audit',
    labelAr: 'تدقيق شامل: كروماتوغرافيا + معايرة + ضبط جودة',
    promptEn:
      'Run a complete chromatographic peak detection, baseline correction, quantitative calibration with ICH Q2 LOD/LOQ, and Westgard QC review on the active session.',
    promptAr:
      'نفّذ تحليلاً شاملاً يشمل اكتشاف القمم وتصحيح خط الأساس والمعايرة الكمية مع حدود الكشف والتقدير ومراجعة ضبط الجودة وفق قواعد Westgard للجلسة النشطة.',
  },
  {
    id: 'peak-integration-check',
    labelEn: 'Chromatogram Peak & Tailing Inspection',
    labelAr: 'فحص القمم والتذييل وحدود التكامل',
    promptEn:
      'Inspect the active chromatogram signal quality, detect and integrate all peaks, calculate USP plates, HETP, resolution, and flag suspicious tailing or overlapping integration bounds.',
    promptAr:
      'افحص جودة إشارة الكروماتوغرام النشط واكتشف القمم وكاملها واحسب الأطباق النظرية وHETP ودقة الفصل وميّز أي تذييل أو تداخل يحتاج مراجعة يدوية.',
  },
  {
    id: 'ftir-spectral',
    labelEn: 'FTIR Reference Spectrum & Band Analysis',
    labelAr: 'تحليل طيف FTIR ومطابقة المكتبة المرجعية',
    promptEn:
      'Analyze the FTIR reference spectrum, verify wavenumber axis orientation (4000 to 400 cm-1), detect absorption bands, and match against the ChromAI spectral reference library.',
    promptAr:
      'حلّل طيف FTIR المرجعي وتحقق من اتجاه محور العدد الموجي واكتشف حزم الامتصاص وقارنها بمكتبة الأطياف المرجعية.',
    attachDemoSpectrum: 'FTIR',
  },
  {
    id: 'compound-evidence',
    labelEn: 'Compound Investigation (Evidence-Tiered)',
    labelAr: 'استقصاء المركبات وفق مستويات الدليل العلمي',
    promptEn:
      'Investigate candidate compound identity for the selected peak (aspirin / active peak) and grade evidence strictly without confirming from retention time alone.',
    promptAr:
      'استقصِ المركب المرشح للقمة المحددة (aspirin) وصنّف مستوى الدليل العلمي بدقة دون تأكيد الهوية من زمن الاحتجاز وحده.',
  },
  {
    id: 'capability-boundary',
    labelEn: 'Check Unsupported Technique Honesty (NMR)',
    labelAr: 'اختبار شفافية القدرات غير المدعومة (NMR)',
    promptEn:
      'Deconvolve a 1H NMR spectrum and decode a proprietary vendor .lcd raw binary file.',
    promptAr: 'حلّل طيف الرنين المغناطيسي النووي 1H NMR وفك تشفير ملف .lcd الثنائي.',
  },
];

function statusLabel(status: WorkflowStageStatus, isAr: boolean): string {
  switch (status) {
    case 'completed':
      return isAr ? 'مكتمل' : 'Completed';
    case 'in_progress':
      return isAr ? 'قيد التنفيذ' : 'Running';
    case 'awaiting_approval':
      return isAr ? 'بانتظار الموافقة' : 'Awaiting Approval';
    case 'warning':
      return isAr ? 'ملاحظة علمية' : 'Review Notice';
    case 'failed':
      return isAr ? 'فشل' : 'Failed';
    case 'stopped':
      return isAr ? 'متوقف' : 'Stopped';
    case 'skipped':
      return isAr ? 'متخطّى' : 'Skipped';
    default:
      return isAr ? 'معلّق' : 'Pending';
  }
}

function statusToneClass(status: WorkflowStageStatus): string {
  switch (status) {
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'awaiting_approval':
    case 'warning':
      return 'text-amber-700 dark:text-amber-400';
    case 'failed':
      return 'text-rose-700 dark:text-rose-400';
    case 'in_progress':
      return 'text-sky-700 dark:text-sky-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

/**
 * Compact precision SVG visualization for the Evidence Panel (Chromatogram or Spectrum).
 */
const EvidenceSignalPreview: React.FC<{
  chromatogram?: ProcessedChromatogram;
  spectrum?: { x: number[]; y: number[]; corrected: number[]; invertX?: boolean; xUnit: string; yUnit: string };
}> = ({ chromatogram, spectrum }) => {
  const width = 620;
  const height = 180;
  const pad = { top: 24, right: 18, bottom: 26, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  if (chromatogram && chromatogram.raw.times.length > 2) {
    const times = chromatogram.raw.times;
    const ys = chromatogram.corrected;
    const base = chromatogram.baseline;
    const n = times.length;
    const step = Math.max(1, Math.floor(n / 260));
    const minX = times[0];
    const maxX = times[n - 1] || 1;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i += step) {
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
    const spanX = Math.max(maxX - minX, 1e-9);
    const spanY = Math.max(maxY - minY, 1e-9);
    const sx = (x: number) => pad.left + ((x - minX) / spanX) * plotW;
    const sy = (y: number) => pad.top + plotH - ((y - minY) / spanY) * plotH;

    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      pts.push(`${sx(times[i]).toFixed(1)},${sy(ys[i]).toFixed(1)}`);
    }

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
        role="img"
        aria-label="Chromatogram evidence trace"
      >
        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeWidth={1} />
        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeWidth={1} />
        {base.length === n && (
          <line x1={pad.left} y1={sy(0)} x2={pad.left + plotW} y2={sy(0)} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={1} />
        )}
        <polyline fill="none" stroke="#0284c7" strokeWidth={1.6} points={pts.join(' ')} />
        {chromatogram.peaks.slice(0, 12).map((pk) => {
          const px = sx(pk.retentionTime);
          const py = sy(pk.height);
          return (
            <g key={pk.id}>
              <circle cx={px} cy={py} r={3} fill={pk.tailingFactor > 1.5 || pk.isOverlapping ? '#d97706' : '#059669'} />
              <text x={px} y={Math.max(11, py - 6)} textAnchor="middle" className="fill-slate-600 dark:fill-slate-300 text-[9px] font-mono">
                {pk.id} ({pk.retentionTime.toFixed(2)})
              </text>
            </g>
          );
        })}
        <text x={pad.left + plotW / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
          Time ({chromatogram.raw.timeUnit})
        </text>
        <text x={12} y={pad.top + plotH / 2} textAnchor="middle" transform={`rotate(-90 12 ${pad.top + plotH / 2})`} className="fill-slate-500 text-[10px] font-mono">
          {chromatogram.raw.signalUnit}
        </text>
      </svg>
    );
  }

  if (spectrum && spectrum.x.length > 2) {
    const n = spectrum.x.length;
    const step = Math.max(1, Math.floor(n / 260));
    const minX = Math.min(...spectrum.x);
    const maxX = Math.max(...spectrum.x);
    const minY = Math.min(...spectrum.corrected);
    const maxY = Math.max(...spectrum.corrected);
    const spanX = Math.max(maxX - minX, 1e-9);
    const spanY = Math.max(maxY - minY, 1e-9);
    const sx = (x: number) =>
      spectrum.invertX
        ? pad.left + ((maxX - x) / spanX) * plotW
        : pad.left + ((x - minX) / spanX) * plotW;
    const sy = (y: number) => pad.top + plotH - ((y - minY) / spanY) * plotH;

    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      pts.push(`${sx(spectrum.x[i]).toFixed(1)},${sy(spectrum.corrected[i]).toFixed(1)}`);
    }

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
        role="img"
        aria-label="Spectral evidence trace"
      >
        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeWidth={1} />
        <polyline fill="none" stroke="#0891b2" strokeWidth={1.6} points={pts.join(' ')} />
        <text x={pad.left + plotW / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
          {spectrum.xUnit} {spectrum.invertX ? '(4000 → 400)' : ''}
        </text>
      </svg>
    );
  }

  return null;
};

export const LabWorkflowAgentView: React.FC<LabWorkflowAgentViewProps> = ({
  language,
  isDemoMode,
  activeRaw,
  activeProcessed,
  processingParams,
  instruments,
  calibrationPoints,
  quantMethod,
  quantWeighting,
  concentrationUnit,
  unknowns,
  qcMeasurements,
  peakLinks,
  selectedPeakId,
  auditLog,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  onApplyProcessingParams,
  onInspectPeak,
  onNavigateToReports,
  onAppendAudit,
  onReportGenerated,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [requestText, setRequestText] = useState<string>(SUGGESTED_TASKS[0].promptEn);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedCsvText, setUploadedCsvText] = useState<string | null>(null);
  const [attachedSpectrum, setAttachedSpectrum] = useState<RawSpectrum | null>(null);

  const [plan, setPlan] = useState<WorkflowPlan | null>(null);
  const [runResult, setRunResult] = useState<WorkflowRunResult | null>(null);
  const [editingParams, setEditingParams] = useState<boolean>(false);
  const [draftParams, setDraftParams] = useState<EditableWorkflowParameters | null>(null);

  const [planning, setPlanning] = useState<boolean>(false);
  const [executing, setExecuting] = useState<boolean>(false);
  const [exportingReport, setExportingReport] = useState<boolean>(false);
  const [interpreting, setInterpreting] = useState<boolean>(false);
  const [aiInterpretation, setAiInterpretation] = useState<AiInterpretationPayload | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [reportGeneratedId, setReportGeneratedId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [evidenceTab, setEvidenceTab] = useState<'conclusions' | 'data' | 'tools' | 'memory'>('conclusions');
  const [preferences, setPreferences] = useState<AgentUserPreferences>(DEFAULT_AGENT_PREFERENCES);
  const [recentRuns, setRecentRuns] = useState<RecentWorkflowSummary[]>([]);
  const [memoryLoading, setMemoryLoading] = useState<boolean>(false);

  const activeInstrument = useMemo(
    () => findInstrument(instruments, activeRaw.instrumentId),
    [instruments, activeRaw.instrumentId]
  );
  const activeDetector = useMemo(
    () => findDetector(activeInstrument, activeRaw.detectorId),
    [activeInstrument, activeRaw.detectorId]
  );

  // Sync default prompt language when user switches EN <-> AR on untouched initial state
  useEffect(() => {
    if (!plan) {
      if (isAr && requestText === SUGGESTED_TASKS[0].promptEn) {
        setRequestText(SUGGESTED_TASKS[0].promptAr);
      } else if (!isAr && requestText === SUGGESTED_TASKS[0].promptAr) {
        setRequestText(SUGGESTED_TASKS[0].promptEn);
      }
    }
  }, [isAr, plan, requestText]);

  // Load user-scoped agent preferences & recent runs from PostgreSQL when authenticated
  useEffect(() => {
    if (isDemoMode) return;
    let cancelled = false;
    setMemoryLoading(true);
    apiFetch('/api/workflow-agent/memory')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.preferences) setPreferences(data.preferences);
        if (Array.isArray(data.recentRuns)) setRecentRuns(data.recentRuns);
      })
      .catch(() => {
        // non-blocking memory load
      })
      .finally(() => {
        if (!cancelled) setMemoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode]);

  const buildContextInput = (overrideRequest?: string, overrideSpectrum?: RawSpectrum | null): AgentContextInput => ({
    userRequest: (overrideRequest ?? requestText).trim(),
    language,
    activeChromatogram: activeRaw,
    uploadedCsvText,
    uploadedFileName,
    processingParams,
    instrument: activeInstrument,
    calibrationPoints,
    quantMethod,
    quantWeighting: preferences.preferWeightedCalibration !== 'none' ? preferences.preferWeightedCalibration : quantWeighting,
    concentrationUnit,
    unknowns,
    qcMeasurements,
    rawSpectrum: overrideSpectrum !== undefined ? overrideSpectrum : attachedSpectrum,
    spectralTechnique: (overrideSpectrum ?? attachedSpectrum)?.technique ?? 'FTIR',
    peakLinks,
    selectedPeakId,
  });

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setErrorBanner(isAr ? 'حجم الملف يتجاوز الحد المسموح (10 ميجابايت).' : 'Uploaded file exceeds the 10 MB workflow limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setUploadedFileName(file.name);
      setUploadedCsvText(content);
      setErrorBanner(null);
      onNotify(
        'info',
        isAr ? 'تم إرفاق الملف بالوكيل' : 'Dataset Attached to Agent',
        `${file.name} (${(file.size / 1024).toFixed(1)} KB)`
      );
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // STEP 1–3: Start Workflow (Read-Only Data Inspection & Method Recommendation)
  const handleStartWorkflow = async (overrideRequest?: string, overrideSpectrum?: RawSpectrum | null) => {
    const prompt = (overrideRequest ?? requestText).trim();
    if (!prompt) {
      setErrorBanner(isAr ? 'يرجى كتابة طلب تحليلي قبل بدء سير العمل.' : 'Enter an analytical request before starting a workflow.');
      return;
    }
    setPlanning(true);
    setErrorBanner(null);
    setRunResult(null);
    setAiInterpretation(null);
    setAiError(null);
    setReportGeneratedId(null);
    setEditingParams(false);

    const ctx = buildContextInput(prompt, overrideSpectrum);
    try {
      let createdPlan: WorkflowPlan;
      if (!isDemoMode) {
        const res = await apiFetch('/api/workflow-agent/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ctx),
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Workflow planning failed (HTTP ${res.status})`);
        }
        const data = await res.json();
        createdPlan = data.plan as WorkflowPlan;
      } else {
        createdPlan = createWorkflowPlan(ctx);
      }

      setPlan(createdPlan);
      setDraftParams(createdPlan.editableParams);
      onAppendAudit(
        'Workflow Agent Plan Created',
        `Run ${createdPlan.runId}: inspected ${createdPlan.dataQuality.datasetName}; proposed ${createdPlan.recommendation.proposedTools.length} tool step(s).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create workflow plan.';
      setErrorBanner(msg);
      onNotify('error', isAr ? 'فشل تخطيط سير العمل' : 'Workflow Planning Failed', msg);
    } finally {
      setPlanning(false);
    }
  };

  // STEP 4–7: Approve & Execute Deterministic Tools
  const handleApproveAndExecute = async () => {
    if (!plan) return;
    setExecuting(true);
    setErrorBanner(null);
    setEditingParams(false);

    const activeEditable = draftParams ?? plan.editableParams;
    try {
      let nextPlan: WorkflowPlan;
      let nextResult: WorkflowRunResult;

      if (!isDemoMode) {
        const res = await apiFetch('/api/workflow-agent/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plan,
            approved: true,
            updatedParams: activeEditable,
            applyToSavedAnalysis: activeEditable.applyParamsToWorkspaceOnApprove,
            contextInput: {
              activeChromatogram: plan.inspectedChromatogram ?? activeRaw,
              calibrationPoints,
              unknowns,
              qcMeasurements,
              rawSpectrum: plan.inspectedSpectrum ?? attachedSpectrum,
              peakLinks,
              selectedPeakId,
            },
          }),
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Workflow execution failed (HTTP ${res.status})`);
        }
        const data = await res.json();
        nextPlan = data.plan as WorkflowPlan;
        nextResult = data.result as WorkflowRunResult;
      } else {
        nextPlan = approveWorkflowPlan(plan, activeEditable);
        nextResult = executeApprovedWorkflow(nextPlan, buildContextInput());
      }

      setPlan(nextPlan);
      setRunResult(nextResult);

      if (activeEditable.applyParamsToWorkspaceOnApprove) {
        onApplyProcessingParams(activeEditable.processingParams);
      }

      const summaryEntry: RecentWorkflowSummary = {
        runId: nextResult.runId,
        createdAt: nextResult.completedAt,
        datasetName: nextPlan.dataQuality.datasetName,
        userRequest: nextPlan.userRequest.slice(0, 180),
        status: nextResult.status,
        validityStatus: nextResult.review.validityStatus,
        toolsExecuted: nextResult.toolTrace.filter((t) => t.status === 'completed').map((t) => t.toolName),
        summaryEn: nextResult.executiveSummaryEn.slice(0, 400),
        summaryAr: nextResult.executiveSummaryAr.slice(0, 400),
      };
      setRecentRuns((prev) => [summaryEntry, ...prev.filter((r) => r.runId !== summaryEntry.runId)].slice(0, 20));

      onAppendAudit(
        'Workflow Agent Executed',
        `Run ${nextResult.runId}: status=${nextResult.status}, validity=${nextResult.review.validityStatus}.`
      );
      onNotify(
        nextResult.status === 'completed' ? 'success' : 'warning',
        isAr ? 'اكتمل تنفيذ سير العمل التحليلي' : 'Analytical Workflow Executed',
        isAr ? nextResult.review.summaryAr : nextResult.review.summaryEn
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Workflow execution failed.';
      setErrorBanner(msg);
      onNotify('error', isAr ? 'خطأ أثناء تنفيذ الوكيل' : 'Workflow Execution Error', msg);
    } finally {
      setExecuting(false);
    }
  };

  const handleRejectPlan = async () => {
    if (!plan) return;
    const reason = isAr ? 'رفض المحلل خطة سير العمل المقترحة' : 'Analyst rejected proposed workflow plan';
    if (!isDemoMode) {
      await apiFetch('/api/workflow-agent/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, rejected: true, rejectionReason: reason }),
      }).catch(() => {});
    }
    setPlan(rejectWorkflowPlan(plan, reason));
    setRunResult(null);
    onAppendAudit('Workflow Agent Plan Rejected', `Run ${plan.runId}: ${reason}`);
    onNotify('info', isAr ? 'تم رفض خطة سير العمل' : 'Workflow Plan Rejected');
  };

  const handleStopWorkflow = () => {
    if (!plan) return;
    const now = new Date().toISOString();
    setPlan({
      ...plan,
      timeline: plan.timeline.map((s) =>
        s.status === 'in_progress' || s.status === 'awaiting_approval'
          ? { ...s, status: 'stopped', summaryEn: 'Stopped by user', summaryAr: 'أوقفه المستخدم', updatedAt: now }
          : s
      ),
    });
    setExecuting(false);
    setPlanning(false);
    onAppendAudit('Workflow Agent Stopped', `Run ${plan.runId}: stopped manually by user.`);
    onNotify('info', isAr ? 'تم إيقاف سير العمل' : 'Workflow Stopped');
  };

  const handleRetryFailed = async () => {
    if (!plan || !runResult?.failedStepId) return;
    setExecuting(true);
    setErrorBanner(null);
    try {
      const retried = executeApprovedWorkflow(plan, buildContextInput(), {
        retryStepId: runResult.failedStepId,
        previousResult: runResult,
      });
      setRunResult(retried);
      onAppendAudit('Workflow Agent Retry', `Run ${plan.runId}: retried ${runResult.failedStepId} -> ${retried.status}`);
    } finally {
      setExecuting(false);
    }
  };

  // Optional Consent-Gated Gemini Scientific Interpretation
  const handleRunAiInterpretation = async () => {
    if (!plan || !runResult) return;
    if (!aiDataAuthorized) {
      setAiError(
        isAr
          ? 'يلزم تفعيل تفويض الذكاء الاصطناعي أولاً لإرسال ملخص الأدلة المحسوبة إلى Gemini.'
          : 'Enable AI data authorization before sending the computed evidence bundle to Gemini.'
      );
      return;
    }
    setInterpreting(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/workflow-agent/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: runResult.runId,
          userRequest: plan.userRequest,
          language,
          dataQuality: plan.dataQuality,
          reviewSummary: runResult.review.summaryEn,
          conclusions: runResult.review.conclusions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `AI interpretation unavailable (HTTP ${res.status})`);
      }
      setAiInterpretation(data.interpretation as AiInterpretationPayload);
      onAppendAudit('Workflow Agent AI Interpretation', `Run ${runResult.runId}: generated consent-gated narrative.`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI interpretation failed.');
    } finally {
      setInterpreting(false);
    }
  };

  // STEP 8: Explicitly Approved A4 PDF Report Generation
  const handleApproveAndExportReport = async () => {
    if (!plan || !runResult) return;
    setExportingReport(true);
    setErrorBanner(null);

    const targetProcessed = runResult.outputs.chromatogram ?? activeProcessed;
    const targetCalibration: CalibrationResult | null = runResult.outputs.calibration?.result ?? null;
    const targetUnknowns = runResult.outputs.calibration?.unknowns ?? [];

    const reportPayload = {
      reportTitle: isAr
        ? `تقرير وكيل سير العمل المخبري — ${plan.dataQuality.datasetName}`
        : `ChromAI Lab Workflow Agent Report — ${plan.dataQuality.datasetName}`,
      analystName: isAr ? 'محلل المختبر (وكيل سير العمل)' : 'Laboratory Analyst (Workflow Agent)',
      laboratoryName: 'ChromAI Analytical Laboratory',
      language,
      qcNotes:
        runResult.review.qcAlerts.length > 0
          ? runResult.review.qcAlerts.join(' | ')
          : 'No Westgard QC rejections flagged during workflow.',
      aiInterpretation: aiInterpretation
        ? `${aiInterpretation.narrativeInterpretation}\n\nVerification Steps:\n- ${aiInterpretation.recommendedExperimentalVerifications.join('\n- ')}`
        : isAr
        ? runResult.executiveSummaryAr
        : runResult.executiveSummaryEn,
      conclusion: isAr ? runResult.review.summaryAr : runResult.review.summaryEn,
      limitationsNote: [
        `Workflow Run ID: ${runResult.runId}`,
        `Tools Executed: ${runResult.toolTrace.map((t) => `${t.toolName}(${t.status})`).join(', ')}`,
        ...(isAr ? runResult.review.limitationsAr : runResult.review.limitationsEn),
      ].join(' | '),
      processed: targetProcessed,
      instrument: activeInstrument,
      detectorName: activeDetector.name,
      calibration: targetCalibration,
      unknownResults: targetUnknowns,
      auditLog: auditLog.slice(-15),
    };

    try {
      if (isDemoMode) {
        // In demo mode, navigate cleanly to Reports view or notify user to sign in for private PDF vault
        setPlan({
          ...plan,
          reportApprovalStatus: 'approved',
          timeline: runResult.timeline.map((s) =>
            s.id === 'generate_report'
              ? {
                  ...s,
                  status: 'completed',
                  summaryEn: 'Approved — open Reports workspace to print/export in Demo Mode',
                  summaryAr: 'تمت الموافقة — افتح قسم التقارير للطباعة أو التصدير في وضع العرض',
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        });
        onNotify(
          'info',
          isAr ? 'تمت الموافقة على التقرير' : 'Report Approved (Demo Mode)',
          isAr ? 'سجّل الدخول لحفظ PDF في الخزنة الخاصة، أو افتح قسم التقارير.' : 'Sign in to archive PDFs in private storage, or use the Reports view.'
        );
        onNavigateToReports();
        return;
      }

      const res = await apiFetch('/api/workflow-agent/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: runResult.runId,
          reportApproved: true,
          reportPayload,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `PDF export failed (HTTP ${res.status})`);
      }

      const reportId = res.headers.get('X-ChromAI-Report-Id') || `RPT-${Date.now()}`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ChromAI_Workflow_${runResult.runId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setReportGeneratedId(reportId);
      setPlan({ ...plan, reportApprovalStatus: 'approved' });
      setRunResult({
        ...runResult,
        timeline: runResult.timeline.map((s) =>
          s.id === 'generate_report'
            ? {
                ...s,
                status: 'completed',
                summaryEn: `Approved & exported (${reportId})`,
                summaryAr: `تم الاعتماد والتصدير (${reportId})`,
                updatedAt: new Date().toISOString(),
              }
            : s
        ),
      });
      onReportGenerated?.({
        reportId,
        generatedAt: new Date().toISOString(),
        title: reportPayload.reportTitle,
        sampleName: targetProcessed.raw.name,
        instrumentLabel: `${activeInstrument.manufacturer} ${activeInstrument.model}`,
        language,
        peakCount: targetProcessed.peaks.length,
        fileSizeBytes: blob.size,
      });
      onAppendAudit('Workflow Agent Report Exported', `Run ${runResult.runId} -> PDF ${reportId} (${blob.size} bytes)`);
      onNotify(
        'success',
        isAr ? 'تم إنشاء وتنزيل تقرير PDF العلمي' : 'Approved PDF Report Exported',
        `${reportId} (${(blob.size / 1024).toFixed(1)} KB)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF report export failed.';
      setErrorBanner(msg);
      onNotify('error', isAr ? 'فشل تصدير التقرير' : 'Report Export Failed', msg);
    } finally {
      setExportingReport(false);
    }
  };

  const handleSavePreferences = async (next: AgentUserPreferences) => {
    setPreferences(next);
    if (isDemoMode) {
      onNotify('success', isAr ? 'تم تحديث تفضيلات الوكيل (جلسة العرض)' : 'Agent Preferences Updated (Demo Session)');
      return;
    }
    try {
      const res = await apiFetch('/api/workflow-agent/memory', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: next }),
      });
      if (!res.ok) throw new Error('Failed to persist preferences');
      onNotify('success', isAr ? 'تم حفظ تفضيلات الوكيل' : 'Agent Preferences Saved');
    } catch {
      onNotify('error', isAr ? 'تعذر حفظ التفضيلات' : 'Could Not Save Preferences');
    }
  };

  const handleClearMemory = async () => {
    if (!isDemoMode) {
      await apiFetch('/api/workflow-agent/memory', { method: 'DELETE' }).catch(() => {});
    }
    setPreferences({ ...DEFAULT_AGENT_PREFERENCES, updatedAt: new Date().toISOString() });
    setRecentRuns([]);
    onAppendAudit('Workflow Agent Memory Cleared', 'Cleared saved agent preferences and recent run summaries.');
    onNotify('info', isAr ? 'تم مسح ذاكرة وتفضيلات الوكيل' : 'Agent Memory & Preferences Cleared');
  };

  const activeTimeline = runResult?.timeline ?? plan?.timeline ?? [];
  const completedStageCount = activeTimeline.filter((s) => s.status === 'completed').length;
  const progressPct = activeTimeline.length > 0 ? Math.round((completedStageCount / activeTimeline.length) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Header & Active Session Context Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-mono text-sky-700 dark:text-sky-400">
              <Bot className="w-4 h-4 shrink-0" />
              <span>{isAr ? 'وكيل تنسيق سير العمل المخبري الحتمي' : 'AI Laboratory Workflow Orchestrator'}</span>
              <span aria-hidden="true">·</span>
              <span>{AGENT_TOOL_REGISTRY.length} {isAr ? 'أدوات علمية مسجّلة' : 'registered ChromAI tools'}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {isAr ? 'وكيل سير العمل المخبري — ChromAI Lab Workflow Agent' : 'ChromAI Lab Workflow Agent'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'ينسّق وحدات ChromAI العلمية الحقيقية لنقلك من البيانات الخام إلى نتائج مدققة ومرتبطة بالأدلة عبر فحص تلقائي، توصية علمية، موافقة صريحة، تنفيذ حتمي، مراجعة علمية، وتقرير قابل للتكرار.'
                : 'Coordinates real ChromAI scientific engines from raw data to reviewed, evidence-linked results through read-only inspection, method guidance, explicit approval, deterministic execution, scientific review, and reproducible reporting.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {isAr ? 'إرفاق ملف CSV/TXT/JDX' : 'Attach CSV / TXT / JDX'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,.jdx,.dx,.jcamp"
              className="hidden"
              onChange={handleFileUpload}
              aria-label={isAr ? 'رفع ملف بيانات للوكيل' : 'Upload dataset file to workflow agent'}
            />
            {plan && (
              <button
                type="button"
                onClick={() => {
                  setPlan(null);
                  setRunResult(null);
                  setAiInterpretation(null);
                  setErrorBanner(null);
                  setReportGeneratedId(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isAr ? 'جلسة جديدة' : 'Reset Session'}
              </button>
            )}
          </div>
        </div>

        {/* Clean Unboxed Active Context Metadata Strip */}
        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {isAr ? 'السياق النشط:' : 'Active Context:'}
          </span>
          <span className="font-mono">{uploadedFileName ? `${uploadedFileName} (uploaded)` : activeRaw.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{activeInstrument.manufacturer} {activeInstrument.model} ({activeDetector.code})</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {isAr ? 'المعايرة:' : 'Calibration:'} {calibrationPoints.filter((p) => p.enabled).length} {isAr ? 'مستويات' : 'levels'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            QC: {qcMeasurements.length} {isAr ? 'قراءات' : 'runs'}
          </span>
          {attachedSpectrum && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-sky-700 dark:text-sky-400">
                {isAr ? 'طيف مرفق:' : 'Spectrum:'} {attachedSpectrum.name} ({attachedSpectrum.technique})
              </span>
            </>
          )}
          {uploadedFileName && (
            <button
              type="button"
              onClick={() => {
                setUploadedFileName(null);
                setUploadedCsvText(null);
              }}
              className="text-rose-600 dark:text-rose-400 hover:underline ms-1"
            >
              {isAr ? 'إزالة الملف المرفق' : 'Clear upload'}
            </button>
          )}
        </div>

        {/* A. Agent Workspace Input + Suggested Tasks */}
        <div className="mt-4 space-y-3">
          <label htmlFor="workflow-agent-request" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {isAr ? 'طلب سير العمل التحليلي (لغة طبيعية)' : 'Analytical Workflow Request'}
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              id="workflow-agent-request"
              rows={2}
              value={requestText}
              onChange={(e) => setRequestText(e.target.value)}
              placeholder={
                isAr
                  ? 'مثال: افحص الكروماتوغرام النشط واكتشف القمم واحسب منحنى المعايرة وحدود الكشف ومراجعة ضبط الجودة...'
                  : 'Example: Inspect the active chromatogram, integrate peaks, fit calibration with LOD/LOQ, and check Westgard QC...'
              }
              className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            <button
              type="button"
              disabled={planning || executing}
              onClick={() => void handleStartWorkflow()}
              className="sm:self-stretch inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {planning
                ? isAr
                  ? 'جارٍ الفحص والتخطيط...'
                  : 'Inspecting & Planning...'
                : isAr
                ? 'بدء سير العمل'
                : 'Start Workflow'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'مهام مقترحة:' : 'Suggested tasks:'}
            </span>
            {SUGGESTED_TASKS.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => {
                  const nextPrompt = isAr ? task.promptAr : task.promptEn;
                  setRequestText(nextPrompt);
                  let nextSpec: RawSpectrum | null = null;
                  if (task.attachDemoSpectrum) {
                    const lib = buildReferenceSpectralLibrary();
                    nextSpec = lib.find((s) => s.technique === task.attachDemoSpectrum) ?? null;
                  }
                  setAttachedSpectrum(nextSpec);
                  void handleStartWorkflow(nextPrompt, nextSpec);
                }}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 transition-colors whitespace-nowrap"
              >
                {isAr ? task.labelAr : task.labelEn}
              </button>
            ))}
          </div>
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
          >
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
        )}
      </div>

      {/* Main Split Console: B. Workflow Timeline (Left) + C/D/E Live Results, Actions & Evidence (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* B. Workflow Timeline */}
        <aside className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isAr ? 'الخط الزمني لسير العمل (8 مراحل)' : 'Workflow Timeline (8 Stages)'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {progressPct}%
            </span>
          </div>

          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-600 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {activeTimeline.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed py-4">
              {isAr
                ? 'ابدأ سير العمل لفحص البيانات تلقائياً (قراءة فقط)، وتلقّي توصية بالطريقة التحليلية قبل طلب موافقتك على التنفيذ.'
                : 'Start a workflow to automatically inspect data (read-only) and review a tailored analytical plan before approving execution.'}
            </p>
          ) : (
            <ol className="space-y-3" aria-label="Workflow timeline stages">
              {activeTimeline.map((stage) => (
                <li
                  key={stage.id}
                  className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {stage.stepNumber}. {isAr ? stage.titleAr : stage.titleEn}
                    </span>
                    <span className={`text-[11px] font-mono font-medium whitespace-nowrap ${statusToneClass(stage.status)}`}>
                      {statusLabel(stage.status, isAr)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                    {isAr ? stage.summaryAr : stage.summaryEn}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </aside>

        {/* Main Right Column: E. Action Panel + C. Live Results + D. Evidence Panel */}
        <div className="xl:col-span-8 space-y-5">
          {/* E. Approval & Action Panel (Visible once a plan exists) */}
          {plan && (
            <section
              aria-label={isAr ? 'لوحة الإجراءات والموافقة' : 'Workflow Approval and Action Panel'}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {isAr ? plan.recommendation.workflowTitleAr : plan.recommendation.workflowTitleEn}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {plan.runId} · {plan.recommendation.primaryTechnique} · {isAr ? 'حالة الموافقة:' : 'Approval:'}{' '}
                    {plan.approvalStatus}
                  </p>
                </div>

                {/* Primary & Secondary Control Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {plan.approvalStatus === 'pending' && plan.recommendation.proposedTools.length > 0 && (
                    <>
                      <button
                        type="button"
                        disabled={executing}
                        onClick={() => void handleApproveAndExecute()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
                      >
                        {executing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {isAr ? 'الموافقة والتنفيذ' : 'Approve & Execute'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingParams((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        {isAr ? 'تعديل المعلمات' : 'Edit Parameters'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectPlan()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {isAr ? 'رفض' : 'Reject'}
                      </button>
                    </>
                  )}

                  {executing && (
                    <button
                      type="button"
                      onClick={handleStopWorkflow}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5" />
                      {isAr ? 'إيقاف' : 'Stop'}
                    </button>
                  )}

                  {runResult?.failedStepId && (
                    <button
                      type="button"
                      disabled={executing}
                      onClick={() => void handleRetryFailed()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isAr ? 'إعادة محاولة الخطوة الفاشلة' : 'Retry Failed Step'}
                    </button>
                  )}

                  {runResult && (
                    <button
                      type="button"
                      disabled={exportingReport}
                      onClick={() => void handleApproveAndExportReport()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
                    >
                      {exportingReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      {isAr ? 'اعتماد وتصدير تقرير PDF' : 'Approve & Export Report'}
                    </button>
                  )}
                </div>
              </div>

              {/* Method Rationale, Unavailable Capabilities, Missing Info & Risk Notice */}
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {isAr ? plan.recommendation.rationaleAr : plan.recommendation.rationaleEn}
              </p>

              {plan.recommendation.unavailableCapabilitiesEn.length > 0 && (
                <div className="p-3.5 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'قدرات غير متوفرة في ChromAI' : 'Unavailable Scientific Capabilities'}</span>
                  </div>
                  <ul className="list-disc ps-5 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                    {(isAr ? plan.recommendation.unavailableCapabilitiesAr : plan.recommendation.unavailableCapabilitiesEn).map(
                      (msg, i) => (
                        <li key={i}>{msg}</li>
                      )
                    )}
                  </ul>
                </div>
              )}

              {plan.recommendation.missingInformationEn.length > 0 && (
                <div className="p-3.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'معلومات أساسية مطلوبة أو ملاحظات' : 'Missing Essential Information / Advisory'}</span>
                  </div>
                  <ul className="list-disc ps-5 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                    {(isAr ? plan.recommendation.missingInformationAr : plan.recommendation.missingInformationEn).map(
                      (msg, i) => (
                        <li key={i}>{msg}</li>
                      )
                    )}
                  </ul>
                </div>
              )}

              {/* Proposed Tool Plan Table */}
              {plan.recommendation.proposedTools.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  <table className="w-full min-w-[540px] text-xs text-start">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 font-medium">{isAr ? 'الأداة المسجلة' : 'Registered Tool'}</th>
                        <th className="py-2 px-3 font-medium">{isAr ? 'السبب العلمي' : 'Scientific Purpose'}</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">{isAr ? 'بوابة الأمان' : 'Gate'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {plan.recommendation.proposedTools.map((step) => (
                        <tr key={step.stepId} className="text-slate-700 dark:text-slate-300">
                          <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-900 dark:text-slate-100">
                            {step.toolName}
                          </td>
                          <td className="py-2 px-3">{isAr ? step.reasonAr : step.reasonEn}</td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-500">
                            {step.requiresApproval
                              ? isAr
                                ? 'يتطلب موافقة'
                                : 'Approval Required'
                              : isAr
                              ? 'تدقيق تلقائي'
                              : 'Auto Review'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? plan.recommendation.riskNoticeAr : plan.recommendation.riskNoticeEn}
              </p>

              {/* Inline Parameter Editor (when Edit Parameters is toggled) */}
              {editingParams && draftParams && (
                <div className="p-4 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-3">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isAr ? 'تعديل معلمات التنفيذ قبل الموافقة' : 'Edit Execution Parameters Before Approval'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'خوارزمية التنعيم' : 'Smoothing Method'}
                      </span>
                      <select
                        value={draftParams.processingParams.smoothingMethod}
                        onChange={(e) =>
                          setDraftParams({
                            ...draftParams,
                            processingParams: {
                              ...draftParams.processingParams,
                              smoothingMethod: e.target.value as ProcessingParams['smoothingMethod'],
                            },
                          })
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                      >
                        <option value="savitzky-golay">Savitzky-Golay</option>
                        <option value="moving-average">Moving Average</option>
                        <option value="gaussian">Gaussian</option>
                        <option value="none">None (Raw)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'تصحيح خط الأساس' : 'Baseline Method'}
                      </span>
                      <select
                        value={draftParams.processingParams.baselineMethod}
                        onChange={(e) =>
                          setDraftParams({
                            ...draftParams,
                            processingParams: {
                              ...draftParams.processingParams,
                              baselineMethod: e.target.value as ProcessingParams['baselineMethod'],
                            },
                          })
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                      >
                        <option value="als">AsLS (Asymmetric Least Squares)</option>
                        <option value="adaptive-local">Adaptive Local</option>
                        <option value="polynomial">Polynomial</option>
                        <option value="linear-drift">Linear Drift</option>
                        <option value="none">None</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'الحد الأدنى لـ S/N' : 'Min S/N Threshold'}
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        value={draftParams.processingParams.snrThreshold}
                        onChange={(e) =>
                          setDraftParams({
                            ...draftParams,
                            processingParams: {
                              ...draftParams.processingParams,
                              snrThreshold: Math.max(1, Number(e.target.value) || 3),
                            },
                          })
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'ترجيح المعايرة' : 'Calibration Weighting'}
                      </span>
                      <select
                        value={draftParams.quantWeighting}
                        onChange={(e) =>
                          setDraftParams({
                            ...draftParams,
                            quantWeighting: e.target.value as WeightingScheme,
                          })
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                      >
                        <option value="none">OLS (Unweighted)</option>
                        <option value="1/x">WLS (1/x)</option>
                        <option value="1/x2">WLS (1/x²)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'استعلام المركب (اختياري)' : 'Compound Query (optional)'}
                      </span>
                      <input
                        type="text"
                        value={draftParams.compoundQuery}
                        onChange={(e) => setDraftParams({ ...draftParams, compoundQuery: e.target.value })}
                        placeholder="e.g. aspirin, caffeine"
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                      />
                    </label>

                    <label className="flex items-center gap-2 pt-5 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftParams.applyParamsToWorkspaceOnApprove}
                        onChange={(e) =>
                          setDraftParams({
                            ...draftParams,
                            applyParamsToWorkspaceOnApprove: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                      />
                      <span>
                        {isAr ? 'تطبيق المعلمات على مساحة العمل' : 'Apply params to active workspace'}
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* C. Live Results Panel */}
          {runResult && (
            <section
              aria-label={isAr ? 'لوحة النتائج العلمية الحية' : 'Live Scientific Results Panel'}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
            >
              {/* Computational Success vs. Scientific Validity Header */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {isAr ? 'الحالة الحسابية' : 'COMPUTATIONAL STATUS'}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {runResult.review.computationalSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>
                      {runResult.review.computationalSuccess
                        ? isAr
                          ? 'نجحت الحسابات الحتمية'
                          : 'Deterministic Calculations Succeeded'
                        : isAr
                        ? 'فشل جزئي في التنفيذ'
                        : 'Partial Execution Failure'}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {isAr ? 'تقييم الصلاحية العلمية' : 'SCIENTIFIC VALIDITY REVIEW'}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {runResult.review.validityStatus === 'valid_with_notes' ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : runResult.review.validityStatus === 'requires_manual_review' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>
                      {runResult.review.validityStatus === 'valid_with_notes'
                        ? isAr
                          ? 'صالح علمياً مع ملاحظات التحقق'
                          : 'Scientifically Valid (with standard checks)'
                        : runResult.review.validityStatus === 'requires_manual_review'
                        ? isAr
                          ? 'يتطلب مراجعة يدوية من المحلل'
                          : 'Requires Analyst Manual Review'
                        : isAr
                        ? 'غير صالح للإصدار / خارج السيطرة'
                        : 'Out of Control / Hold Batch Release'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isAr ? 'الملخص التنفيذي العلمي' : 'Scientific Executive Summary'}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {isAr ? runResult.executiveSummaryAr : runResult.executiveSummaryEn}
                </p>
                {reportGeneratedId && (
                  <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    {isAr ? 'تم تصدير التقرير المعتمد:' : 'Approved PDF Report Archived:'} {reportGeneratedId}
                  </p>
                )}
              </div>

              {/* Chromatogram Peaks Table (if executed) */}
              {runResult.outputs.chromatogram && runResult.outputs.chromatogram.peaks.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {isAr ? 'نتائج القمم الكروماتوغرافية المحسوبة (محرك PeakEngine)' : 'Deterministic Chromatographic Peak Results (PeakEngine)'}
                    </h4>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {runResult.outputs.chromatogram.peaks.length} {isAr ? 'قمم' : 'peaks'} · Noise RMS{' '}
                      {runResult.outputs.chromatogram.noiseRms.toFixed(4)}
                    </span>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                    <table className="w-full min-w-[600px] text-xs font-mono tabular-nums text-start">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-2.5">Peak</th>
                          <th className="py-2 px-2.5">RT ({runResult.outputs.chromatogram.raw.timeUnit})</th>
                          <th className="py-2 px-2.5">Area</th>
                          <th className="py-2 px-2.5">Area %</th>
                          <th className="py-2 px-2.5">FWHM</th>
                          <th className="py-2 px-2.5">USP N</th>
                          <th className="py-2 px-2.5">Tf / As</th>
                          <th className="py-2 px-2.5">S/N</th>
                          <th className="py-2 px-2.5">{isAr ? 'فحص' : 'Inspect'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {runResult.outputs.chromatogram.peaks.slice(0, 12).map((pk) => {
                          const flagged = runResult.review.suspiciousIntegrationPeakIds.includes(pk.id);
                          return (
                            <tr key={pk.id} className="text-slate-800 dark:text-slate-200">
                              <td className="py-1.5 px-2.5 font-semibold">
                                {pk.id} {flagged ? '⚠' : ''}
                              </td>
                              <td className="py-1.5 px-2.5">{pk.retentionTime.toFixed(3)}</td>
                              <td className="py-1.5 px-2.5">{pk.area.toFixed(3)}</td>
                              <td className="py-1.5 px-2.5">{pk.areaPercent.toFixed(2)}%</td>
                              <td className="py-1.5 px-2.5">{pk.widthHalfHeight.toFixed(3)}</td>
                              <td className="py-1.5 px-2.5">{Math.round(pk.theoreticalPlates).toLocaleString()}</td>
                              <td className="py-1.5 px-2.5">
                                {pk.tailingFactor.toFixed(2)} / {pk.symmetryFactor.toFixed(2)}
                              </td>
                              <td className="py-1.5 px-2.5">{pk.snr.toFixed(1)}</td>
                              <td className="py-1.5 px-2.5 font-sans">
                                <button
                                  type="button"
                                  onClick={() => onInspectPeak(pk.id)}
                                  className="text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                                >
                                  {isAr ? 'عرض' : 'View'}
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Calibration Metrics Strip (if executed) */}
              {runResult.outputs.calibration && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {isAr ? 'ملخص المعايرة الكمية (محرك Quantitation)' : 'Quantitative Calibration Summary (Quantitation Engine)'}
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-[11px] text-slate-500">R² ({runResult.outputs.calibration.result.weighting})</div>
                      <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {runResult.outputs.calibration.result.rSquared.toFixed(6)}
                      </div>
                    </div>
                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-[11px] text-slate-500">Sy/x</div>
                      <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {runResult.outputs.calibration.result.standardErrorY.toFixed(4)}
                      </div>
                    </div>
                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-[11px] text-slate-500">ICH Q2 LOD</div>
                      <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {runResult.outputs.calibration.result.lod !== null
                          ? `${runResult.outputs.calibration.result.lod.toFixed(4)} ${concentrationUnit}`
                          : 'N/A'}
                      </div>
                    </div>
                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <div className="text-[11px] text-slate-500">ICH Q2 LOQ</div>
                      <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {runResult.outputs.calibration.result.loq !== null
                          ? `${runResult.outputs.calibration.result.loq.toFixed(4)} ${concentrationUnit}`
                          : 'N/A'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Compound Investigation Results (Strict Evidence Tiering) */}
              {runResult.outputs.compoundInvestigations && runResult.outputs.compoundInvestigations.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {isAr ? 'استقصاء المركبات الكيميائية ومستويات الدليل' : 'Compound Investigation (Evidence-Tiered)'}
                  </h4>
                  <div className="space-y-2.5">
                    {runResult.outputs.compoundInvestigations.map((inv, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {inv.compound ? `${inv.compound.name} (${inv.compound.molecularFormula})` : inv.query}
                          </span>
                          <span className="font-mono font-semibold uppercase text-amber-700 dark:text-amber-400">
                            {isAr ? 'مستوى الدليل:' : 'Evidence Level:'} {inv.evidenceLevel}
                          </span>
                        </div>
                        {inv.compound && (
                          <div className="font-mono text-slate-600 dark:text-slate-400">
                            MW: {inv.compound.molecularWeight.toFixed(2)} g/mol · CAS: {inv.compound.casNumber || 'N/A'} · Source:{' '}
                            {inv.compound.providerName}
                          </div>
                        )}
                        <p className="text-amber-800 dark:text-amber-300">{inv.scientificWarning}</p>
                        {inv.missingEvidence.length > 0 && (
                          <p className="text-slate-600 dark:text-slate-400">
                            <span className="font-medium">{isAr ? 'التحقق المطلوب:' : 'Required Verification:'}</span>{' '}
                            {inv.missingEvidence.join(' ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tool Execution Trace Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {isAr ? 'سجل تنفيذ الأدوات (قابل للتدقيق)' : 'Auditable Tool Execution Ledger'}
                </h4>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  <table className="w-full min-w-[540px] text-xs text-start">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-2.5">Tool</th>
                        <th className="py-2 px-2.5">{isAr ? 'الحالة' : 'Status'}</th>
                        <th className="py-2 px-2.5 font-mono">ms</th>
                        <th className="py-2 px-2.5">{isAr ? 'الملخص والنتيجة' : 'Output Summary'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {runResult.toolTrace.map((rec) => (
                        <tr key={`${rec.stepId}-${rec.startedAt}`} className="text-slate-700 dark:text-slate-300">
                          <td className="py-2 px-2.5 font-mono whitespace-nowrap text-slate-900 dark:text-slate-100">
                            {rec.toolName}
                          </td>
                          <td className={`py-2 px-2.5 font-mono whitespace-nowrap ${statusToneClass(rec.status)}`}>
                            {rec.status}
                          </td>
                          <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap">{rec.durationMs}</td>
                          <td className="py-2 px-2.5">{isAr ? rec.summaryAr : rec.summaryEn}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Optional Consent-Gated Gemini Scientific Interpretation */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                      {isAr ? 'تفسير علمي مساعد بالذكاء الاصطناعي (اختياري ومقيّد بالأدلة)' : 'Optional AI Scientific Interpretation (Evidence-Grounded)'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'يرسل ملخص الأدلة المحسوبة بعد إخفاء البيانات الشخصية إلى Gemini للتفسير اللغوي فقط؛ لا يُعدل أي رقم محسوب.'
                        : 'Sends PII-redacted computed evidence to Gemini for narrative synthesis only; never alters deterministic calculations.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={aiDataAuthorized}
                        onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                        className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                      />
                      <span>{isAr ? 'تفويض مشاركة ملخص الأدلة' : 'Authorize AI summary'}</span>
                    </label>
                    <button
                      type="button"
                      disabled={interpreting || !aiDataAuthorized || isDemoMode}
                      onClick={() => void handleRunAiInterpretation()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-sky-600 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 disabled:opacity-40 transition-colors whitespace-nowrap"
                    >
                      {interpreting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {isAr ? 'توليد التفسير العلمي' : 'Generate AI Interpretation'}
                    </button>
                  </div>
                </div>

                {aiError && <p className="text-xs text-rose-600 dark:text-rose-400">{aiError}</p>}

                {aiInterpretation && (
                  <div className="p-4 rounded-md border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/30 space-y-2 text-xs">
                    <div className="font-mono text-[11px] text-sky-700 dark:text-sky-400">
                      {isAr ? 'تصنيف المصدر: تفسير ذكاء اصطناعي (ليس قياساً مخبرياً)' : 'ORIGIN: AI INTERPRETATION (GROUNDED IN COMPUTED RESULTS — NOT A MEASUREMENT)'}
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {aiInterpretation.narrativeInterpretation}
                    </p>
                    {aiInterpretation.recommendedExperimentalVerifications.length > 0 && (
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                          {isAr ? 'خطوات التحقق التجريبي المقترحة:' : 'Recommended Experimental Verifications:'}
                        </div>
                        <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                          {aiInterpretation.recommendedExperimentalVerifications.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* D. Evidence, Tools & Memory Inspector Panel */}
          <section
            aria-label={isAr ? 'لوحة الأدلة العلمية والأدوات والذاكرة' : 'Scientific Evidence, Tools and Memory Panel'}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-md w-fit">
              {(
                [
                  ['conclusions', isAr ? 'الأدلة والاستنتاجات' : 'Evidence & Conclusions', ClipboardCheck],
                  ['data', isAr ? 'البيانات والرسوم' : 'Data & Charts', FlaskConical],
                  ['tools', isAr ? 'الأدوات المسجلة' : 'Tool Inventory', Database],
                  ['memory', isAr ? 'الذاكرة والتفضيلات' : 'Memory & Preferences', FileText],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEvidenceTab(key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    evidenceTab === key
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Tab 1: Evidence-Linked Conclusions */}
            {evidenceTab === 'conclusions' && (
              <div className="space-y-3">
                {!runResult || runResult.review.conclusions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                    {isAr
                      ? 'بعد موافقتك وتنفيذ سير العمل، سيظهر هنا كل استنتاج علمي مرتبطاً بالبيانات المقاسة والنتيجة المحسوبة والطريقة والمصدر والقيود وخطوات التحقق.'
                      : 'After you approve and execute a workflow, every scientific conclusion will appear here linked to its observed data, calculated result, calculation method, data source, evidence level, limitations, and verification steps.'}
                  </p>
                ) : (
                  runResult.review.conclusions.map((c) => (
                    <div
                      key={c.id}
                      className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {isAr ? c.titleAr : c.titleEn}
                        </h4>
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {c.originType.replace('_', ' ')} · {c.evidenceLevel.replace('_', ' ')}
                        </div>
                      </div>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'البيانات المرصودة' : 'Observed Data'}</dt>
                          <dd className="text-slate-800 dark:text-slate-200 font-mono">{c.observedData}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'النتيجة المحسوبة' : 'Calculated Result'}</dt>
                          <dd className="text-slate-900 dark:text-slate-100 font-mono">{c.calculatedResult}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'طريقة الحساب' : 'Calculation Method'}</dt>
                          <dd className="text-slate-700 dark:text-slate-300">{c.calculationMethod}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'مصدر البيانات' : 'Data Source'}</dt>
                          <dd className="text-slate-700 dark:text-slate-300">{c.dataSource}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'القيود العلمية' : 'Limitations'}</dt>
                          <dd className="text-amber-800 dark:text-amber-300">{c.limitations}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">{isAr ? 'التحقق الموصى به' : 'Recommended Verification'}</dt>
                          <dd className="text-sky-800 dark:text-sky-300">{c.recommendedVerification}</dd>
                        </div>
                      </dl>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 2: Data Inspection Summary & Signal Chart */}
            {evidenceTab === 'data' && (
              <div className="space-y-4">
                {plan ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                        <div className="text-slate-500">{isAr ? 'النقاط الصالحة' : 'Valid Points'}</div>
                        <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {plan.dataQuality.pointCount.toLocaleString()}
                        </div>
                      </div>
                      <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                        <div className="text-slate-500">{isAr ? 'سلامة الملف' : 'Integrity'}</div>
                        <div className="text-base font-mono font-semibold uppercase text-slate-900 dark:text-slate-100">
                          {plan.dataQuality.integrityStatus}
                        </div>
                      </div>
                      <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                        <div className="text-slate-500">{isAr ? 'قيم مفقودة / NaN' : 'Missing / NaN'}</div>
                        <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {plan.dataQuality.missingOrNonFiniteCount}
                        </div>
                      </div>
                      <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                        <div className="text-slate-500">{isAr ? 'انحراف خط الأساس' : 'Est. Drift'}</div>
                        <div className="text-base font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {plan.dataQuality.estimatedBaselineDriftPercent !== null
                            ? `${plan.dataQuality.estimatedBaselineDriftPercent}%`
                            : 'N/A'}
                        </div>
                      </div>
                    </div>

                    <EvidenceSignalPreview
                      chromatogram={runResult?.outputs.chromatogram ?? activeProcessed}
                      spectrum={
                        runResult?.outputs.spectrum
                          ? {
                              x: runResult.outputs.spectrum.processed.raw.x,
                              y: runResult.outputs.spectrum.processed.raw.y,
                              corrected: runResult.outputs.spectrum.processed.corrected,
                              invertX: runResult.outputs.spectrum.processed.raw.invertX,
                              xUnit: runResult.outputs.spectrum.processed.raw.xUnit,
                              yUnit: runResult.outputs.spectrum.processed.raw.yUnit,
                            }
                          : undefined
                      }
                    />

                    {plan.dataQuality.issuesEn.length > 0 && (
                      <ul className="list-disc ps-5 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                        {(isAr ? plan.dataQuality.issuesAr : plan.dataQuality.issuesEn).map((iss, i) => (
                          <li key={i}>{iss}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                    {isAr ? 'ابدأ سير العمل لعرض ملخص فحص البيانات والرسم البياني الداعم.' : 'Start a workflow to inspect data quality and view supporting charts.'}
                  </p>
                )}
              </div>
            )}

            {/* Tab 3: Registered ChromAI Tool Inventory */}
            {evidenceTab === 'tools' && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full min-w-[540px] text-xs text-start">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3">{isAr ? 'الأداة' : 'Tool'}</th>
                      <th className="py-2 px-3">{isAr ? 'المحرك الفعلي في ChromAI' : 'ChromAI Engine Source'}</th>
                      <th className="py-2 px-3">{isAr ? 'الصلاحية' : 'Permission Tier'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {AGENT_TOOL_REGISTRY.map((tool) => (
                      <tr key={tool.name} className="text-slate-700 dark:text-slate-300">
                        <td className="py-2 px-3 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {tool.name}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">{tool.engineSource}</td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-500">{tool.permissionTier}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tab 4: User-Scoped Agent Memory & Preferences */}
            {evidenceTab === 'memory' && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      {isAr ? 'تفضيلات وكيل سير العمل وسجل الجلسات (معزول لكل مستخدم)' : 'Workspace-Isolated Agent Preferences & Recent Runs'}
                    </h4>
                    <p className="text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'مقيّدة بمساحة عملك المصرح بها فقط ويمكن فحصها أو مسحها في أي وقت.'
                        : 'Strictly scoped to your authorized workspace; inspect or clear at any time.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleClearMemory()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isAr ? 'مسح الذاكرة المحفوظة' : 'Clear Saved Memory'}
                  </button>
                </div>

                {memoryLoading ? (
                  <p className="text-slate-500">{isAr ? 'جارٍ التحميل...' : 'Loading workspace memory...'}</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={preferences.autoIncludeQcReview}
                        onChange={(e) =>
                          void handleSavePreferences({ ...preferences, autoIncludeQcReview: e.target.checked })
                        }
                        className="rounded border-slate-300 text-sky-700"
                      />
                      <span>{isAr ? 'تضمين مراجعة ضبط الجودة تلقائياً' : 'Include QC review in full workflows'}</span>
                    </label>

                    <label className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        {isAr ? 'ترجيح المعايرة المفضّل' : 'Preferred Calibration Weighting'}
                      </span>
                      <select
                        value={preferences.preferWeightedCalibration}
                        onChange={(e) =>
                          void handleSavePreferences({
                            ...preferences,
                            preferWeightedCalibration: e.target.value as WeightingScheme,
                          })
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-slate-900 dark:text-slate-100"
                      >
                        <option value="none">OLS (Unweighted)</option>
                        <option value="1/x">WLS (1/x)</option>
                        <option value="1/x2">WLS (1/x²)</option>
                      </select>
                    </label>
                  </div>
                )}

                {recentRuns.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {isAr ? 'التشغيلات الأخيرة للوكيل' : 'Recent Workflow Runs'}
                    </div>
                    <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                      {recentRuns.slice(0, 6).map((r) => (
                        <li key={r.runId} className="p-3 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
                            <span>{r.runId} · {r.datasetName}</span>
                            <span>{r.status} · {r.validityStatus}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{isAr ? r.summaryAr : r.summaryEn}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
