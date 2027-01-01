/**
 * @module workflowAgent
 * @description ChromAI Lab Workflow Agent — Deterministic Scientific Workflow Orchestrator.
 *
 * Coordinates existing ChromAI scientific engines through strictly typed, auditable tools
 * without duplicating numerical calculations or inventing unsupported capabilities.
 *
 * Architectural Guarantees:
 * - Single reliable orchestrator with 7 specialized internal capabilities:
 *   A. Data Inspector, B. Analytical Method Advisor, C. Analysis Executor,
 *   D. Scientific Reviewer, E. Compound Investigation Assistant,
 *   F. Quality Control Reviewer, G. Report Generator.
 * - All numerical results are delegated exclusively to ChromAI's verified deterministic engines
 *   (`parsers`, `peakEngine`, `quantitation`, `spectralEngine`, `chemometricsEngine`, `qcEngine`, `molecularEngine`).
 * - Read-only inspection runs automatically; execution, parameter overwrite, and report generation
 *   require explicit user approval (enforced programmatically; cannot be bypassed).
 * - Never confirms a compound identity from retention time or peak area alone.
 * - Never claims calibration suitability based solely on R².
 * - Never fabricates tool outputs, unvalidated confidence percentages, or fake references.
 */

import {
  CalibrationPoint,
  CalibrationResult,
  InstrumentProfile,
  Peak,
  ProcessedChromatogram,
  ProcessingParams,
  QcEvaluationResult,
  QcMeasurement,
  QuantitativeMethod,
  RawChromatogram,
  ReplicateStats,
  UnknownQuantResult,
  UnknownSampleEntry,
  WeightingScheme,
} from './types';
import { BUILT_IN_INSTRUMENTS, DEFAULT_PROCESSING_PARAMS, findDetector, findInstrument } from './instruments';
import { extractTraceFromTable, parseChromatogramText, validateRawArrays } from './parsers';
import { processChromatogram } from './peakEngine';
import { computeCalibration, computeReplicateStats, quantifyUnknowns } from './quantitation';
import {
  buildReferenceSpectralLibrary,
  matchSpectrumAgainstLibrary,
  parseSpectrumCsv,
  processSpectrum,
  ProcessedSpectrum,
  RawSpectrum,
  ReferenceSpectrumMatch,
  SpectralTechnique,
} from './spectralEngine';
import {
  ChemometricPreprocessing,
  ClusteringResult,
  computeKMeans,
  computePca,
  computePlsRegression,
  PcaResult,
  PlsResult,
} from './chemometricsEngine';
import { evaluateQcSeries } from './qcEngine';
import {
  enrichCompoundRecord,
  VERIFIED_REFERENCE_COMPOUNDS,
} from './molecularEngine';
import { MolecularCompoundRecord, PeakCompoundLink } from './molecularTypes';

function findVerifiedReferenceCompounds(rawQuery: string): MolecularCompoundRecord[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  return VERIFIED_REFERENCE_COMPOUNDS.filter((c) => {
    const fields = [
      c.name,
      c.iupacName,
      c.molecularFormula,
      c.casNumber,
      c.inchikey,
      c.canonicalSmiles,
      ...(c.synonyms ?? []),
    ]
      .filter(Boolean)
      .map((v) => String(v).toLowerCase());
    return fields.some((f) => f.includes(q) || q.includes(f));
  });
}

// ============================================================================
// TYPES & CONTRACTS
// ============================================================================

export type AgentCapabilityId =
  | 'data_inspector'
  | 'method_advisor'
  | 'analysis_executor'
  | 'scientific_reviewer'
  | 'compound_investigator'
  | 'qc_reviewer'
  | 'report_generator';

export type AgentToolName =
  | 'inspect_dataset'
  | 'recommend_analytical_method'
  | 'process_chromatogram'
  | 'run_calibration_quantitation'
  | 'analyze_spectrum'
  | 'run_chemometrics'
  | 'evaluate_qc_series'
  | 'investigate_compound'
  | 'review_scientific_results'
  | 'generate_scientific_report';

export type AgentPermissionTier = 'read_only' | 'requires_approval' | 'requires_explicit_confirmation';

export interface AgentToolDescriptor {
  name: AgentToolName;
  capability: AgentCapabilityId;
  permissionTier: AgentPermissionTier;
  engineSource: string;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
}

export type WorkflowStageId =
  | 'understand_request'
  | 'inspect_data'
  | 'recommend_method'
  | 'user_approval'
  | 'execute_workflow'
  | 'scientific_review'
  | 'present_results'
  | 'generate_report';

export type WorkflowStageStatus =
  | 'pending'
  | 'in_progress'
  | 'awaiting_approval'
  | 'completed'
  | 'warning'
  | 'failed'
  | 'skipped'
  | 'stopped';

export interface WorkflowTimelineStage {
  id: WorkflowStageId;
  stepNumber: number;
  titleEn: string;
  titleAr: string;
  status: WorkflowStageStatus;
  summaryEn: string;
  summaryAr: string;
  updatedAt: string;
}

export type EvidenceOriginType =
  | 'measured'
  | 'calculated'
  | 'external_database'
  | 'ai_interpretation'
  | 'hypothesis';

export type ScientificEvidenceLevel =
  | 'confirmed'
  | 'probable'
  | 'tentative'
  | 'unknown'
  | 'diagnostic_only';

export interface EvidenceLinkedConclusion {
  id: string;
  domain: 'chromatography' | 'quantitation' | 'spectroscopy' | 'chemometrics' | 'qc' | 'molecular' | 'data_quality';
  titleEn: string;
  titleAr: string;
  observedData: string;
  calculatedResult: string;
  calculationMethod: string;
  dataSource: string;
  originType: EvidenceOriginType;
  evidenceLevel: ScientificEvidenceLevel;
  limitations: string;
  recommendedVerification: string;
}

export interface DataQualitySummary {
  datasetName: string;
  dataType: 'chromatogram' | 'spectrum' | 'calibration' | 'qc' | 'chemometrics' | 'mixed';
  technique: string;
  sourceFormat: string;
  isSynthetic: boolean;
  pointCount: number;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  xRange: [number, number] | null;
  yRange: [number, number] | null;
  missingOrNonFiniteCount: number;
  duplicateTimestampCount: number;
  irregularSamplingDetected: boolean;
  saturationPlateauPoints: number;
  estimatedBaselineDriftPercent: number | null;
  estimatedNoiseRms: number | null;
  instrumentMetadata: Record<string, string>;
  integrityStatus: 'good' | 'caution' | 'poor';
  issuesEn: string[];
  issuesAr: string[];
}

export interface MethodRecommendation {
  primaryTechnique: string;
  workflowTitleEn: string;
  workflowTitleAr: string;
  rationaleEn: string;
  rationaleAr: string;
  assumptionsEn: string[];
  assumptionsAr: string[];
  missingInformationEn: string[];
  missingInformationAr: string[];
  unavailableCapabilitiesEn: string[];
  unavailableCapabilitiesAr: string[];
  proposedTools: {
    stepId: string;
    toolName: AgentToolName;
    capability: AgentCapabilityId;
    requiresApproval: boolean;
    reasonEn: string;
    reasonAr: string;
  }[];
  reversible: boolean;
  riskNoticeEn: string;
  riskNoticeAr: string;
}

export interface EditableWorkflowParameters {
  processingParams: ProcessingParams;
  quantMethod: QuantitativeMethod;
  quantWeighting: WeightingScheme;
  concentrationUnit: string;
  spectralTechnique: SpectralTechnique;
  qcTargetMean: number | null;
  qcTargetSd: number | null;
  chemometricsPreprocess: ChemometricPreprocessing;
  chemometricsComponents: number;
  compoundQuery: string;
  applyParamsToWorkspaceOnApprove: boolean;
}

export interface ToolExecutionRecord {
  stepId: string;
  toolName: AgentToolName;
  capability: AgentCapabilityId;
  status: 'completed' | 'failed' | 'skipped' | 'stopped';
  startedAt: string;
  durationMs: number;
  inputSummary: Record<string, unknown>;
  outputRef: string;
  summaryEn: string;
  summaryAr: string;
  warnings: string[];
  error?: string;
  recoveryHintEn?: string;
  recoveryHintAr?: string;
}

export interface CompoundCandidateInvestigation {
  query: string;
  matchedPeakId?: string;
  matchedPeakRt?: number;
  compound: MolecularCompoundRecord | null;
  evidenceLevel: 'confirmed' | 'probable' | 'tentative' | 'unknown';
  supportingEvidence: string[];
  missingEvidence: string[];
  scientificWarning: string;
}

export interface ScientificReviewVerdict {
  computationalSuccess: boolean;
  scientificallyValid: boolean;
  validityStatus: 'valid_with_notes' | 'requires_manual_review' | 'invalid_or_out_of_control';
  summaryEn: string;
  summaryAr: string;
  suspiciousIntegrationPeakIds: string[];
  calibrationSuitabilityIssues: string[];
  qcAlerts: string[];
  limitationsEn: string[];
  limitationsAr: string[];
  recommendedNextStepsEn: string[];
  recommendedNextStepsAr: string[];
  conclusions: EvidenceLinkedConclusion[];
}

export interface AgentContextInput {
  userRequest: string;
  language: 'en' | 'ar';
  activeChromatogram?: RawChromatogram | null;
  uploadedCsvText?: string | null;
  uploadedFileName?: string | null;
  processingParams?: ProcessingParams;
  instrument?: InstrumentProfile | null;
  calibrationPoints?: readonly CalibrationPoint[];
  quantMethod?: QuantitativeMethod;
  quantWeighting?: WeightingScheme;
  concentrationUnit?: string;
  unknowns?: readonly UnknownSampleEntry[];
  qcMeasurements?: readonly QcMeasurement[];
  qcTargetMean?: number | null;
  qcTargetSd?: number | null;
  rawSpectrum?: RawSpectrum | null;
  uploadedSpectrumCsvText?: string | null;
  spectralTechnique?: SpectralTechnique;
  chemometricsMatrix?: number[][];
  chemometricsY?: number[];
  peakLinks?: Record<string, PeakCompoundLink>;
  selectedPeakId?: string | null;
  compoundQuery?: string;
}

export interface WorkflowPlan {
  runId: string;
  createdAt: string;
  userRequest: string;
  language: 'en' | 'ar';
  detectedIntent: {
    techniques: string[];
    requestedTasks: AgentToolName[];
    wantsReport: boolean;
    wantsCompoundInvestigation: boolean;
    wantsWorkspaceMutation: boolean;
    unavailableRequests: string[];
  };
  dataQuality: DataQualitySummary;
  recommendation: MethodRecommendation;
  editableParams: EditableWorkflowParameters;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedAt?: string;
  rejectedReason?: string;
  reportApprovalStatus: 'pending' | 'approved' | 'rejected';
  timeline: WorkflowTimelineStage[];
  readOnlyTrace: ToolExecutionRecord[];
  /** Preserved raw dataset reference parsed during read-only inspection (never mutated) */
  inspectedChromatogram: RawChromatogram | null;
  inspectedSpectrum: RawSpectrum | null;
}

export interface WorkflowExecutionOutputs {
  chromatogram?: ProcessedChromatogram;
  calibration?: {
    result: CalibrationResult;
    unknowns: UnknownQuantResult[];
    replicateStats: ReplicateStats;
  };
  spectrum?: {
    processed: ProcessedSpectrum;
    libraryMatches: ReferenceSpectrumMatch[];
  };
  chemometrics?: {
    pca: PcaResult;
    pls?: PlsResult;
    kmeans: ClusteringResult;
  };
  qc?: QcEvaluationResult;
  compoundInvestigations?: CompoundCandidateInvestigation[];
}

export interface WorkflowRunResult {
  runId: string;
  completedAt: string;
  status: 'completed' | 'partial_failure' | 'stopped' | 'approval_required';
  approvalVerified: boolean;
  timeline: WorkflowTimelineStage[];
  toolTrace: ToolExecutionRecord[];
  outputs: WorkflowExecutionOutputs;
  review: ScientificReviewVerdict;
  executiveSummaryEn: string;
  executiveSummaryAr: string;
  error?: string;
  failedStepId?: string;
  recoveryInstructionsEn?: string;
  recoveryInstructionsAr?: string;
}

export interface AgentUserPreferences {
  defaultLanguage: 'en' | 'ar';
  autoIncludeQcReview: boolean;
  autoIncludeCompoundCheck: boolean;
  preferWeightedCalibration: WeightingScheme;
  allowAiNarrativeEnrichment: boolean;
  updatedAt: string;
}

export const DEFAULT_AGENT_PREFERENCES: AgentUserPreferences = {
  defaultLanguage: 'en',
  autoIncludeQcReview: true,
  autoIncludeCompoundCheck: false,
  preferWeightedCalibration: 'none',
  allowAiNarrativeEnrichment: false,
  updatedAt: new Date(0).toISOString(),
};

// ============================================================================
// REAL CHROMAI TOOL REGISTRY (STRICT 1:1 MAPPING TO EXISTING ENGINES)
// ============================================================================

export const AGENT_TOOL_REGISTRY: readonly AgentToolDescriptor[] = [
  {
    name: 'inspect_dataset',
    capability: 'data_inspector',
    permissionTier: 'read_only',
    engineSource: 'src/engine/parsers.ts (parseChromatogramText, extractTraceFromTable, validateRawArrays)',
    titleEn: 'Dataset Integrity & Signal Inspector',
    titleAr: 'فاحص سلامة البيانات والإشارة',
    descriptionEn: 'Checks columns, units, missing/non-finite entries, duplicate timestamps, sampling regularity, baseline drift, and instrument metadata without mutating data.',
    descriptionAr: 'يفحص الأعمدة والوحدات والقيم المفقودة أو غير المنتهية والازدواجية وانتظام العينات وانحراف خط الأساس دون تعديل البيانات.',
  },
  {
    name: 'recommend_analytical_method',
    capability: 'method_advisor',
    permissionTier: 'read_only',
    engineSource: 'src/engine/workflowAgent.ts (Analytical Method Advisor)',
    titleEn: 'Analytical Method & Workflow Advisor',
    titleAr: 'مستشار الطريقة التحليلية وسير العمل',
    descriptionEn: 'Selects appropriate ChromAI workflows, states assumptions and missing parameters, and flags unsupported techniques.',
    descriptionAr: 'يوصي بسير العمل التحليلي المناسب مع توضيح الافتراضات والمعلومات الناقصة والتقنيات غير المدعومة.',
  },
  {
    name: 'process_chromatogram',
    capability: 'analysis_executor',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/peakEngine.ts (processChromatogram) & src/engine/signalProcessing.ts',
    titleEn: 'Chromatogram Denoising, Baseline, Peak Detection & Integration',
    titleAr: 'تنعيم الإشارة وخط الأساس واكتشاف وتكامل القمم',
    descriptionEn: 'Executes Savitzky-Golay/moving-average smoothing, AsLS/polynomial/drift baseline correction, prominence+SNR peak detection, integration, USP plates, HETP, Tf, As, and Rs.',
    descriptionAr: 'ينفذ التنعيم وتصحيح خط الأساس واكتشاف القمم وتكاملها وحساب الأطباق النظرية وHETP والتذييل والتماثل ودقة الفصل.',
  },
  {
    name: 'run_calibration_quantitation',
    capability: 'analysis_executor',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/quantitation.ts (computeCalibration, quantifyUnknowns, computeReplicateStats)',
    titleEn: 'Quantitative Calibration, ICH Q2 LOD/LOQ & Uncertainty',
    titleAr: 'المعايرة الكمية وحدود الكشف والتقدير واللايقين',
    descriptionEn: 'Computes External, Internal Standard, or Standard Addition OLS/WLS regression, residuals, outliers, LOD/LOQ, spike recovery, and ±U95.',
    descriptionAr: 'يحسب الانحدار الخطي والموزون والبواقي والقيم الشاذة وحدود الكشف والتقدير والاسترداد واللايقين ±U95.',
  },
  {
    name: 'analyze_spectrum',
    capability: 'analysis_executor',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/spectralEngine.ts (parseSpectrumCsv, processSpectrum, matchSpectrumAgainstLibrary)',
    titleEn: 'FTIR / UV-Vis / Raman Spectral Analysis & Library Match',
    titleAr: 'تحليل أطياف FTIR وUV-Vis وRaman ومطابقة المكتبة',
    descriptionEn: 'Verifies axis orientation, applies baseline correction, detects spectral bands, and computes cosine & Pearson similarity against ChromAI reference library.',
    descriptionAr: 'يتحقق من اتجاه المحور ويصحح خط الأساس ويكتشف الحزم الطيفية ويحسب معاملات التشابه مع مكتبة الأطياف المرجعية.',
  },
  {
    name: 'run_chemometrics',
    capability: 'analysis_executor',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/chemometricsEngine.ts (computePca, computePlsRegression, computeKMeans)',
    titleEn: 'Multivariate Chemometrics (PCA / PLS / K-Means)',
    titleAr: 'الكيمياء القياسية متعددة المتغيرات (PCA / PLS / K-Means)',
    descriptionEn: 'Computes deterministic PCA variance/scores/loadings, optional PLS1 regression with cross-validation, and K-Means clustering silhouette.',
    descriptionAr: 'يحسب تحليل المكونات الرئيسية والانحدار الجزئي PLS1 والتجميع K-Means بشكل حتمي.',
  },
  {
    name: 'evaluate_qc_series',
    capability: 'qc_reviewer',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/qcEngine.ts (evaluateQcSeries)',
    titleEn: 'Shewhart / Levey-Jennings & Westgard Multi-Rule QC Review',
    titleAr: 'مراجعة ضبط الجودة (Levey-Jennings وقواعد Westgard)',
    descriptionEn: 'Evaluates ±1σ/±2σ/±3σ control limits and Westgard rules (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10-x) for analytical drift and out-of-control alerts.',
    descriptionAr: 'يقيّم حدود الضبط وقواعد Westgard الست لرصد الانحياز والانزياح وحالات الخروج عن السيطرة.',
  },
  {
    name: 'investigate_compound',
    capability: 'compound_investigator',
    permissionTier: 'requires_approval',
    engineSource: 'src/engine/molecularEngine.ts (enrichCompoundRecord, VERIFIED_REFERENCE_COMPOUNDS)',
    titleEn: 'Compound Investigation & Evidence-Tiered Structure Lookup',
    titleAr: 'استقصاء المركبات الكيميائية وفق مستويات الدليل العلمي',
    descriptionEn: 'Retrieves verified molecular metadata and enforces evidence levels (confirmed/probable/tentative/unknown). Never confirms identity from retention time alone.',
    descriptionAr: 'يسترجع البيانات الجزيئية الموثقة ويفرض مستويات الدليل العلمي دون تأكيد أي مركب من زمن الاحتجاز وحده.',
  },
  {
    name: 'review_scientific_results',
    capability: 'scientific_reviewer',
    permissionTier: 'read_only',
    engineSource: 'src/engine/workflowAgent.ts (Scientific Reviewer)',
    titleEn: 'Scientific Validity & Evidence-Linkage Reviewer',
    titleAr: 'المراجع العلمي وتدقيق الدليل والقيود',
    descriptionEn: 'Checks numerical consistency, integration boundaries, calibration residuals (beyond R²), QC flags, and separates computational success from scientific validity.',
    descriptionAr: 'يدقق الاتساق الحسابي وحدود التكامل وبواقي المعايرة وتنبيهات QC ويفصل بين النجاح الحسابي والصلاحية العلمية.',
  },
  {
    name: 'generate_scientific_report',
    capability: 'report_generator',
    permissionTier: 'requires_explicit_confirmation',
    engineSource: 'server/pdfReport.ts (generatePdfReport) & POST /api/workflow-agent/report',
    titleEn: 'Reproducible A4 Laboratory PDF Report Generator',
    titleAr: 'مولّد التقرير المخبري العلمي القابل للتكرار (PDF)',
    descriptionEn: 'Generates a reproducible A4 PDF report referencing dataset, software/algorithm version, and evidence trace only after explicit user report approval.',
    descriptionAr: 'يُنشئ تقريراً علمياً A4 PDF قابلاً للتكرار ومرتبطاً بجلسة التحليل فقط بعد موافقة المستخدم الصريحة.',
  },
] as const;

export function getToolDescriptor(name: string): AgentToolDescriptor | undefined {
  return AGENT_TOOL_REGISTRY.find((t) => t.name === name);
}

// ============================================================================
// TOOL ARGUMENT VALIDATION
// ============================================================================

export interface ToolValidationResult {
  valid: boolean;
  error?: string;
}

export function validateToolExecutionRequest(
  toolName: string,
  args: Record<string, unknown>
): ToolValidationResult {
  const desc = getToolDescriptor(toolName);
  if (!desc) {
    return {
      valid: false,
      error: `Tool '${toolName}' is not registered in ChromAI. The agent cannot invent or simulate unsupported tools.`,
    };
  }

  if (toolName === 'process_chromatogram') {
    const raw = args['raw'] as RawChromatogram | undefined;
    if (!raw || !Array.isArray(raw.times) || !Array.isArray(raw.signals)) {
      return { valid: false, error: 'process_chromatogram requires a valid RawChromatogram with numeric times and signals arrays.' };
    }
    if (raw.times.length < 5 || raw.signals.length < 5) {
      return { valid: false, error: 'Chromatogram must contain at least 5 data points for peak detection and baseline estimation.' };
    }
    const params = args['params'] as ProcessingParams | undefined;
    if (params && (params.snrThreshold < 0 || !Number.isFinite(params.snrThreshold))) {
      return { valid: false, error: 'snrThreshold must be a finite non-negative number.' };
    }
  }

  if (toolName === 'run_calibration_quantitation') {
    const pts = args['calibrationPoints'];
    if (!Array.isArray(pts) || pts.length < 2) {
      return { valid: false, error: 'Calibration requires at least 2 calibration points.' };
    }
    const method = args['method'];
    if (method && !['external-standard', 'internal-standard', 'standard-addition'].includes(String(method))) {
      return { valid: false, error: `Unsupported quantitative method '${String(method)}'.` };
    }
    const weighting = args['weighting'];
    if (weighting && !['none', '1/x', '1/x2'].includes(String(weighting))) {
      return { valid: false, error: `Unsupported weighting scheme '${String(weighting)}'.` };
    }
  }

  if (toolName === 'analyze_spectrum') {
    const spec = args['spectrum'] as RawSpectrum | undefined;
    if (!spec || !Array.isArray(spec.x) || !Array.isArray(spec.y) || spec.x.length < 5) {
      return { valid: false, error: 'analyze_spectrum requires a valid RawSpectrum with at least 5 x/y data points.' };
    }
  }

  if (toolName === 'evaluate_qc_series') {
    const meas = args['measurements'];
    if (!Array.isArray(meas)) {
      return { valid: false, error: 'evaluate_qc_series requires an array of QcMeasurement entries.' };
    }
    const sd = args['targetSd'];
    if (sd !== undefined && sd !== null && (typeof sd !== 'number' || !Number.isFinite(sd) || sd <= 0)) {
      return { valid: false, error: 'targetSd override must be a positive finite number.' };
    }
  }

  if (toolName === 'run_chemometrics') {
    const mat = args['matrix'];
    if (!Array.isArray(mat) || mat.length < 3) {
      return { valid: false, error: 'run_chemometrics requires a 2D numeric matrix with at least 3 samples.' };
    }
  }

  if (toolName === 'investigate_compound') {
    const q = args['query'];
    if (typeof q !== 'string' || q.trim().length === 0) {
      return { valid: false, error: 'investigate_compound requires a non-empty compound query, formula, SMILES, or peak reference.' };
    }
  }

  return { valid: true };
}

// ============================================================================
// STEP 1 — UNDERSTAND REQUEST & ROUTE TO REAL CAPABILITIES
// ============================================================================

const UNAVAILABLE_CAPABILITY_PATTERNS: { pattern: RegExp; labelEn: string; labelAr: string }[] = [
  {
    pattern: /\b(nmr|1h[\s-]*nmr|13c[\s-]*nmr|nuclear magnetic resonance)\b|الرنين المغناطيسي النووي/i,
    labelEn: 'NMR spectroscopy processing is not implemented in ChromAI.',
    labelAr: 'معالجة مطيافية الرنين المغناطيسي النووي (NMR) غير متوفرة حالياً في ChromAI.',
  },
  {
    pattern: /\b(xrd|x-ray diffraction|xrf)\b|حيود الأشعة السينية/i,
    labelEn: 'X-Ray Diffraction (XRD/XRF) analysis is not implemented in ChromAI.',
    labelAr: 'تحليل حيود الأشعة السينية (XRD/XRF) غير متوفر حالياً في ChromAI.',
  },
  {
    pattern: /(?:\b(?:nist\s*library|proprietary\s+binary|vendor\s+binary|control\s+instrument|inject\s+sample|start\s+autosampler)\b|(?:^|[\s(])\.(?:lcd|raw|d)\b|التحكم بالجهاز|حقن العينة)/i,
    labelEn: 'Direct instrument hardware control, proprietary vendor binary (.lcd/.D/.raw) decoding, and licensed NIST MS database lookup are unavailable; export CSV/TXT/XLSX/JCAMP-DX first.',
    labelAr: 'التحكم المباشر بالأجهزة وفك تشفير الملفات الثنائية الخاصة بالشركات (.lcd/.D) وقاعدة NIST المرخصة غير متوفرة؛ يرجى التصدير بصيغة CSV/TXT/XLSX/JCAMP-DX أولاً.',
  },
  {
    pattern: /\b(send\s+email|email\s+(?:report|results?|client)|automatically\s+email|whatsapp|slack|publish\s+publicly)\b|إرسال بريد|نشر عام/i,
    labelEn: 'Autonomous external email/messaging dispatch is disabled by laboratory safety policy.',
    labelAr: 'الإرسال الخارجي التلقائي عبر البريد أو الرسائل معطّل بموجب سياسة أمان المختبر.',
  },
];

export function analyzeUserRequest(input: AgentContextInput): WorkflowPlan['detectedIntent'] {
  const q = (input.userRequest || '').trim();
  const ql = q.toLowerCase();

  const unavailableRequests: string[] = [];
  for (const rule of UNAVAILABLE_CAPABILITY_PATTERNS) {
    if (rule.pattern.test(q)) {
      unavailableRequests.push(input.language === 'ar' ? rule.labelAr : rule.labelEn);
    }
  }

  const wantsChrom =
    /\b(chrom\w*|peaks?|hplc|uhplc|gc(?:-ms)?|ic\b|baseline|integrat\w*|retention|tailing|resolution|plates|hetp|snr)\b|كرومات|قمم|تكامل|خط الأساس|زمن الاحتجاز|فصل/i.test(q) ||
    Boolean(input.uploadedCsvText);
  const wantsQuant =
    /\b(calibrat\w*|quant\w*|conc\w*|lod|loq|recovery|regression|wls|ols|internal standard|standard addition|unknowns?|uncertainty)\b|معايرة|كمي|تركيز|حد الكشف|استرداد|لايقين/i.test(q);
  const wantsSpectral =
    /\b(ftir|ir\b|uv-vis|uv\b|raman|spectr\w*|wavenumber|wavelength|absorbance)\b|مطيافية|طيف|الأشعة تحت الحمراء|رامان/i.test(q) ||
    Boolean(input.rawSpectrum) ||
    Boolean(input.uploadedSpectrumCsvText);
  const wantsChemometrics =
    /\b(pca|pls(?:-da)?|chemometric\w*|multivariate|cluster\w*|kmeans|k-means)\b|كيمياء قياسية|مكونات رئيسية|تجميع/i.test(q) ||
    Boolean(input.chemometricsMatrix && input.chemometricsMatrix.length >= 3);
  const wantsQc =
    /\b(qc|quality control|westgard|levey|shewhart|control chart|drift|out-of-control)\b|ضبط الجودة|ويستغارد|خارج السيطرة/i.test(q);
  const wantsCompound =
    /\b(compounds?|molecules?|molecular|structures?|identif\w*|pubchem|smiles|formula|aspirin|caffeine|paracetamol|benzene|toluene|ibuprofen)\b|مركب|جزيئ|بنية|تعريف|تحديد المركب/i.test(q) ||
    Boolean(input.compoundQuery && input.compoundQuery.trim().length > 0);
  const wantsReport =
    /\b(reports?|pdf|documents?|certificate|export)\b|تقرير|تصدير|وثيقة/i.test(q);
  const wantsFullWorkflow =
    /\b(full|complete|end-to-end|comprehensive|all|audit|review)\b|شامل|كامل|مراجعة كاملة/i.test(q);
  const wantsWorkspaceMutation =
    /\b(overwrite|replace|delete|save|apply parameters|update saved)\b|استبدال|حذف|حفظ|تطبيق الإعدادات/i.test(q);

  const requestedTasks: AgentToolName[] = [];
  const techniques: string[] = [];

  if (wantsChrom || wantsFullWorkflow || (!wantsSpectral && !wantsChemometrics && !wantsQc && !wantsCompound && Boolean(input.activeChromatogram))) {
    if (input.activeChromatogram || input.uploadedCsvText) {
      requestedTasks.push('process_chromatogram');
      techniques.push(input.activeChromatogram?.technique ?? 'Chromatography');
    }
  }
  if (wantsQuant || (wantsFullWorkflow && (input.calibrationPoints?.length ?? 0) >= 2)) {
    requestedTasks.push('run_calibration_quantitation');
    techniques.push('Quantitative Calibration');
  }
  if (wantsSpectral) {
    requestedTasks.push('analyze_spectrum');
    techniques.push(input.spectralTechnique ?? input.rawSpectrum?.technique ?? 'Spectroscopy');
  }
  if (wantsChemometrics) {
    requestedTasks.push('run_chemometrics');
    techniques.push('Chemometrics');
  }
  if (wantsQc || (wantsFullWorkflow && (input.qcMeasurements?.length ?? 0) > 0)) {
    requestedTasks.push('evaluate_qc_series');
    techniques.push('Quality Control (Westgard)');
  }
  if (wantsCompound) {
    requestedTasks.push('investigate_compound');
    techniques.push('Molecular Intelligence');
  }

  // Fallback if user gave a general prompt with active chromatogram
  if (requestedTasks.length === 0 && input.activeChromatogram && unavailableRequests.length === 0) {
    requestedTasks.push('process_chromatogram');
    techniques.push(input.activeChromatogram.technique);
  }

  // Suppress unused variable warning while keeping lowercase helper ready
  void ql;

  return {
    techniques: Array.from(new Set(techniques)),
    requestedTasks: Array.from(new Set(requestedTasks)),
    wantsReport,
    wantsCompoundInvestigation: wantsCompound,
    wantsWorkspaceMutation,
    unavailableRequests,
  };
}

// ============================================================================
// STEP 2 — DATA INSPECTOR (READ-ONLY AUTOMATIC)
// ============================================================================

export function inspectLaboratoryData(input: AgentContextInput): {
  summary: DataQualitySummary;
  inspectedChromatogram: RawChromatogram | null;
  inspectedSpectrum: RawSpectrum | null;
  traceRecord: ToolExecutionRecord;
} {
  const t0 = performance.now();
  const startedAt = new Date().toISOString();
  const issuesEn: string[] = [];
  const issuesAr: string[] = [];
  const warnings: string[] = [];

  let inspectedChrom: RawChromatogram | null = input.activeChromatogram ?? null;
  let inspectedSpec: RawSpectrum | null = input.rawSpectrum ?? null;

  // If user uploaded raw CSV/TXT/JCAMP directly into the workflow agent
  if (input.uploadedCsvText && input.uploadedCsvText.trim().length > 0) {
    const fileName = input.uploadedFileName || 'uploaded_trace.csv';
    const preview = parseChromatogramText(input.uploadedCsvText, fileName);
    if (preview.detectedFormat === 'Unsupported Binary') {
      issuesEn.push(preview.warning || 'Uploaded file is a proprietary/binary format that requires conversion to CSV/TXT/JCAMP-DX.');
      issuesAr.push('الملف المرفوع بصيغة ثنائية غير مدعومة مباشرة؛ يرجى تحويله إلى CSV أو TXT أو JCAMP-DX أولاً.');
      warnings.push(preview.warning || 'Unsupported binary format');
    } else if (preview.rows.length === 0) {
      issuesEn.push(preview.warning || 'No numeric rows were detected in the uploaded file.');
      issuesAr.push('لم يتم رصد صفوف رقمية صالحة في الملف المرفوع.');
      warnings.push('Empty or non-numeric dataset');
    } else {
      const extracted = extractTraceFromTable(
        preview.rows,
        preview.suggestedTimeCol,
        preview.suggestedSignalCol,
        'average',
        preview.timeUnitGuess
      );
      inspectedChrom = {
        id: `agent-upload-${Date.now()}`,
        name: fileName.replace(/\.[^.]+$/, ''),
        sampleRole: 'sample',
        instrumentId: input.instrument?.id ?? BUILT_IN_INSTRUMENTS[0].id,
        detectorId: input.instrument?.detectors[0]?.id ?? BUILT_IN_INSTRUMENTS[0].detectors[0].id,
        technique: input.instrument?.technique ?? 'HPLC',
        timeUnit: preview.timeUnitGuess,
        signalUnit: preview.signalUnitGuess || 'mAU',
        times: extracted.times,
        signals: extracted.signals,
        sourceFormat: preview.detectedFormat,
        isSynthetic: false,
        isImageApproximate: false,
        columnLengthCm: input.instrument?.defaultColumnLengthCm ?? 3000,
        createdAt: startedAt,
        metadata: preview.metadata,
        validationReport: extracted.validation,
      };
    }
  }

  // If user uploaded spectral CSV
  if (input.uploadedSpectrumCsvText && input.uploadedSpectrumCsvText.trim().length > 0) {
    const tech = input.spectralTechnique ?? 'FTIR';
    const parsedSpec = parseSpectrumCsv(
      input.uploadedSpectrumCsvText,
      input.uploadedFileName || 'uploaded_spectrum.csv',
      tech
    );
    if (parsedSpec) {
      inspectedSpec = parsedSpec;
    } else {
      issuesEn.push('Uploaded spectral file could not be parsed into valid numeric X/Y pairs.');
      issuesAr.push('تعذر تحليل ملف الطيف المرفوع إلى أزواج رقمية صالحة.');
      warnings.push('Invalid spectral CSV');
    }
  }

  // Build DataQualitySummary from highest-priority inspected artifact
  let summary: DataQualitySummary;

  if (inspectedSpec && (!inspectedChrom || Boolean(input.uploadedSpectrumCsvText) || Boolean(input.rawSpectrum))) {
    const n = Math.min(inspectedSpec.x.length, inspectedSpec.y.length);
    let nonFinite = 0;
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 0; i < n; i++) {
      const xi = inspectedSpec.x[i];
      const yi = inspectedSpec.y[i];
      if (!Number.isFinite(xi) || !Number.isFinite(yi)) {
        nonFinite++;
      } else {
        if (xi < xMin) xMin = xi;
        if (xi > xMax) xMax = xi;
        if (yi < yMin) yMin = yi;
        if (yi > yMax) yMax = yi;
      }
    }
    if (nonFinite > 0) {
      issuesEn.push(`${nonFinite} non-finite (NaN/Infinity) spectral data points detected and will be quarantined.`);
      issuesAr.push(`تم رصد ${nonFinite} نقطة طيفية غير منتهية (NaN/Infinity) وسيتم عزلها تلقائياً.`);
    }
    if (inspectedSpec.technique === 'FTIR' && !inspectedSpec.invertX) {
      issuesEn.push('FTIR axis inversion flag (4000→400 cm⁻¹) is disabled; verify wavenumber orientation.');
      issuesAr.push('خيار عكس محور FTIR غير مفعل؛ يرجى التحقق من اتجاه العدد الموجي (4000 إلى 400 سم⁻¹).');
    }
    summary = {
      datasetName: inspectedSpec.name,
      dataType: 'spectrum',
      technique: inspectedSpec.technique,
      sourceFormat: inspectedSpec.sourceAttribution || 'Spectral Dataset',
      isSynthetic: inspectedSpec.isSynthetic,
      pointCount: n,
      xLabel: inspectedSpec.xLabel,
      xUnit: inspectedSpec.xUnit,
      yLabel: inspectedSpec.yLabel,
      yUnit: inspectedSpec.yUnit,
      xRange: Number.isFinite(xMin) ? [Number(xMin.toFixed(3)), Number(xMax.toFixed(3))] : null,
      yRange: Number.isFinite(yMin) ? [Number(yMin.toFixed(4)), Number(yMax.toFixed(4))] : null,
      missingOrNonFiniteCount: nonFinite,
      duplicateTimestampCount: 0,
      irregularSamplingDetected: false,
      saturationPlateauPoints: 0,
      estimatedBaselineDriftPercent: null,
      estimatedNoiseRms: null,
      instrumentMetadata: {
        technique: inspectedSpec.technique,
        axisOrientation: inspectedSpec.invertX ? 'Inverted (high→low)' : 'Ascending (low→high)',
      },
      integrityStatus: n < 10 ? 'poor' : nonFinite > 0 ? 'caution' : 'good',
      issuesEn,
      issuesAr,
    };
  } else if (inspectedChrom) {
    const validated = validateRawArrays(
      inspectedChrom.times,
      inspectedChrom.signals,
      inspectedChrom.timeUnit,
      'average'
    );
    const v = validated.validation;
    const inst = input.instrument ?? findInstrument(BUILT_IN_INSTRUMENTS, inspectedChrom.instrumentId);
    const det = findDetector(inst, inspectedChrom.detectorId);

    const nonFiniteTotal = v.nanCount + v.infinityCount + v.nonNumericCount;
    if (nonFiniteTotal > 0) {
      issuesEn.push(`${nonFiniteTotal} missing/non-finite readings detected and quarantined.`);
      issuesAr.push(`تم رصد وعزل ${nonFiniteTotal} قيمة مفقودة أو غير منتهية.`);
    }
    if (v.duplicateTimestampCount > 0) {
      issuesEn.push(`${v.duplicateTimestampCount} duplicate timestamps detected (resolved by averaging).`);
      issuesAr.push(`تم رصد ${v.duplicateTimestampCount} طوابع زمنية مكررة (تُعالج بالمتوسط).`);
    }
    if (v.irregularSamplingDetected) {
      issuesEn.push(`Irregular sampling intervals detected (CV = ${v.samplingCvPercent.toFixed(1)}%); time-aware integration will be used.`);
      issuesAr.push(`فواصل أخذ عينات غير منتظمة (معامل التباين ${v.samplingCvPercent.toFixed(1)}%)؛ سيُستخدم التكامل الزمني الدقيق.`);
    }
    if (v.saturationPlateauPoints > 0) {
      issuesEn.push(`Possible detector saturation plateau (${v.saturationPlateauPoints} clipped points near max signal).`);
      issuesAr.push(`احتمالية تشبع الكاشف (${v.saturationPlateauPoints} نقطة مسطحة عند الحد الأقصى).`);
    }
    if (inspectedChrom.isSynthetic) {
      issuesEn.push('Active dataset is clearly labeled synthetic test data (not a physical laboratory injection).');
      issuesAr.push('البيانات النشطة هي بيانات اصطناعية للاختبار وليست حقنة مخبرية حقيقية.');
    }
    if (inspectedChrom.isImageApproximate) {
      issuesEn.push('Signal was digitized from an image; quantitative area and RT are approximate only.');
      issuesAr.push('الإشارة مستخرجة من صورة؛ المساحات وأزمنة الاحتجاز تقريبية فقط.');
    }

    const nValid = validated.times.length;
    const xRange: [number, number] | null =
      nValid > 0 ? [Number(validated.times[0].toFixed(4)), Number(validated.times[nValid - 1].toFixed(4))] : null;
    const yRange: [number, number] | null =
      nValid > 0 ? [Number(v.minSignal.toFixed(4)), Number(v.maxSignal.toFixed(4))] : null;

    // Quick drift estimate from first 5% vs last 5% median
    let driftPct: number | null = null;
    if (nValid >= 20) {
      const k = Math.max(3, Math.floor(nValid * 0.05));
      const startAvg = validated.signals.slice(0, k).reduce((a, b) => a + b, 0) / k;
      const endAvg = validated.signals.slice(nValid - k).reduce((a, b) => a + b, 0) / k;
      const span = Math.max(v.maxSignal - v.minSignal, 1e-9);
      driftPct = Number(((Math.abs(endAvg - startAvg) / span) * 100).toFixed(2));
      if (driftPct > 5) {
        issuesEn.push(`Noticeable baseline drift (~${driftPct}% of signal span) detected; AsLS or drift-corrected baseline recommended.`);
        issuesAr.push(`انحراف ملحوظ في خط الأساس (~${driftPct}% من مدى الإشارة)؛ يُوصى بتصحيح AsLS أو إزالة الانحراف.`);
      }
    }

    const integrityStatus: DataQualitySummary['integrityStatus'] =
      nValid < 5 ? 'poor' : nonFiniteTotal > 0 || v.saturationPlateauPoints > 0 || (driftPct ?? 0) > 10 ? 'caution' : 'good';

    summary = {
      datasetName: inspectedChrom.name,
      dataType: 'chromatogram',
      technique: inspectedChrom.technique,
      sourceFormat: inspectedChrom.sourceFormat,
      isSynthetic: inspectedChrom.isSynthetic,
      pointCount: nValid,
      xLabel: 'Time',
      xUnit: inspectedChrom.timeUnit,
      yLabel: 'Signal',
      yUnit: inspectedChrom.signalUnit,
      xRange,
      yRange,
      missingOrNonFiniteCount: nonFiniteTotal,
      duplicateTimestampCount: v.duplicateTimestampCount,
      irregularSamplingDetected: v.irregularSamplingDetected,
      saturationPlateauPoints: v.saturationPlateauPoints,
      estimatedBaselineDriftPercent: driftPct,
      estimatedNoiseRms: null,
      instrumentMetadata: {
        instrument: `${inst.manufacturer} ${inst.model}`,
        detector: `${det.code} (${det.name})`,
        technique: inspectedChrom.technique,
        sampleRole: inspectedChrom.sampleRole,
        ...(inspectedChrom.metadata ?? {}),
      },
      integrityStatus,
      issuesEn,
      issuesAr,
    };
  } else {
    issuesEn.push('No chromatogram or spectrum dataset is loaded in the active context.');
    issuesAr.push('لا توجد بيانات كروماتوغرافية أو طيفية محمّلة في السياق النشط.');
    summary = {
      datasetName: 'None',
      dataType: 'mixed',
      technique: 'Unknown',
      sourceFormat: 'None',
      isSynthetic: false,
      pointCount: 0,
      xLabel: '-',
      xUnit: '-',
      yLabel: '-',
      yUnit: '-',
      xRange: null,
      yRange: null,
      missingOrNonFiniteCount: 0,
      duplicateTimestampCount: 0,
      irregularSamplingDetected: false,
      saturationPlateauPoints: 0,
      estimatedBaselineDriftPercent: null,
      estimatedNoiseRms: null,
      instrumentMetadata: {},
      integrityStatus: 'poor',
      issuesEn,
      issuesAr,
    };
  }

  const durationMs = Math.max(1, Math.round(performance.now() - t0));
  return {
    summary,
    inspectedChromatogram: inspectedChrom,
    inspectedSpectrum: inspectedSpec,
    traceRecord: {
      stepId: 'step-inspect',
      toolName: 'inspect_dataset',
      capability: 'data_inspector',
      status: summary.integrityStatus === 'poor' && summary.pointCount === 0 && warnings.length > 0 ? 'failed' : 'completed',
      startedAt,
      durationMs,
      inputSummary: {
        datasetName: summary.datasetName,
        dataType: summary.dataType,
        pointCount: summary.pointCount,
      },
      outputRef: 'plan.dataQuality',
      summaryEn: `Inspected ${summary.datasetName} (${summary.pointCount.toLocaleString()} valid pts, integrity: ${summary.integrityStatus}).`,
      summaryAr: `تم فحص ${summary.datasetName} (${summary.pointCount.toLocaleString()} نقطة صالحة، السلامة: ${summary.integrityStatus}).`,
      warnings,
    },
  };
}

// ============================================================================
// STEP 3 — ANALYTICAL METHOD ADVISOR & WORKFLOW PLANNER
// ============================================================================

export function createWorkflowPlan(input: AgentContextInput): WorkflowPlan {
  const now = new Date().toISOString();
  const runId = `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const intent = analyzeUserRequest(input);
  const { summary: dataQuality, inspectedChromatogram, inspectedSpectrum, traceRecord: inspectTrace } =
    inspectLaboratoryData(input);

  const tAdv = performance.now();
  const proposedTools: MethodRecommendation['proposedTools'] = [];
  const assumptionsEn: string[] = [];
  const assumptionsAr: string[] = [];
  const missingInformationEn: string[] = [];
  const missingInformationAr: string[] = [];

  const baseParams: ProcessingParams = {
    ...(input.processingParams ?? DEFAULT_PROCESSING_PARAMS),
  };
  // Recommend drift correction when significant baseline drift was detected during read-only inspection
  if ((dataQuality.estimatedBaselineDriftPercent ?? 0) > 5 && baseParams.baselineMethod === 'none') {
    baseParams.baselineMethod = 'als';
  }

  // Build proposed executable steps strictly from available ChromAI tools
  let stepCounter = 1;
  for (const task of intent.requestedTasks) {
    if (task === 'process_chromatogram') {
      if (inspectedChromatogram && inspectedChromatogram.times.length >= 5) {
        proposedTools.push({
          stepId: `exec-${stepCounter++}`,
          toolName: 'process_chromatogram',
          capability: 'analysis_executor',
          requiresApproval: true,
          reasonEn: `Run deterministic smoothing (${baseParams.smoothingMethod}), baseline correction (${baseParams.baselineMethod}), prominence/SNR peak detection, integration, and USP/EP efficiency metrics on ${inspectedChromatogram.name}.`,
          reasonAr: `تشغيل التنعيم (${baseParams.smoothingMethod}) وتصحيح خط الأساس (${baseParams.baselineMethod}) واكتشاف وتكامل القمم وحساب معاملات USP/EP للعينة ${inspectedChromatogram.name}.`,
        });
        assumptionsEn.push('Chromatographic peaks are approximately resolved enough for baseline-to-baseline or valley drop integration; heavily overlapping shoulders require manual chemist bound verification.');
        assumptionsAr.push('القمم الكروماتوغرافية مفصولة بدرجة تسمح بالتكامل التلقائي؛ التداخلات الشديدة تتطلب مراجعة يدوية لحدود التكامل.');
      } else {
        missingInformationEn.push('A valid chromatographic trace (minimum 5 numeric Time/Signal points) is required to run peak detection and integration.');
        missingInformationAr.push('يلزم توفير إشارة كروماتوغرافية صالحة (5 نقاط رقمية على الأقل) لتنفيذ اكتشاف وتكامل القمم.');
      }
    } else if (task === 'run_calibration_quantitation') {
      const activeCalPts = (input.calibrationPoints ?? []).filter((p) => p.enabled);
      if (activeCalPts.length >= 2) {
        const method = input.quantMethod ?? 'external-standard';
        const weighting = input.quantWeighting ?? 'none';
        proposedTools.push({
          stepId: `exec-${stepCounter++}`,
          toolName: 'run_calibration_quantitation',
          capability: 'analysis_executor',
          requiresApproval: true,
          reasonEn: `Fit ${method} calibration (${activeCalPts.length} active levels, weighting: ${weighting}), audit residuals/outliers, calculate ICH Q2(R1) LOD/LOQ, and quantify unknowns with ±U95.`,
          reasonAr: `حساب منحنى المعايرة (${method}، ${activeCalPts.length} مستويات، الوزن: ${weighting}) وتدقيق البواقي وحدود الكشف والتقدير وحساب تراكيز العينات المجهولة مع ±U95.`,
        });
        assumptionsEn.push('Detector response is linear within the calibrated concentration range; heteroscedasticity across wide ranges should be checked via residual plot and 1/x or 1/x² weighting.');
        assumptionsAr.push('استجابة الكاشف خطية ضمن نطاق المعايرة؛ يُنصح بفحص البواقي والنظر في الترجيح 1/x أو 1/x² للنطاقات الواسعة.');
        if (activeCalPts.length < 4) {
          missingInformationEn.push('Fewer than 4 calibration levels provided; ICH Q2(R1) LOD/LOQ requires >= 4 levels or an explicit blank standard deviation.');
          missingInformationAr.push('عدد مستويات المعايرة أقل من 4؛ حساب LOD/LOQ وفق ICH Q2(R1) يتطلب 4 مستويات على الأقل أو انحراف معياري للبلانك.');
        }
      } else {
        missingInformationEn.push('At least 2 enabled calibration standard points (concentration & response) are required for quantitative regression.');
        missingInformationAr.push('يلزم وجود نقطتي معايرة مفعّلتين على الأقل (التركيز والاستجابة) لحساب الانحدار الكمي.');
      }
    } else if (task === 'analyze_spectrum') {
      const hasSpec = Boolean(inspectedSpectrum && inspectedSpectrum.x.length >= 5);
      if (hasSpec) {
        proposedTools.push({
          stepId: `exec-${stepCounter++}`,
          toolName: 'analyze_spectrum',
          capability: 'analysis_executor',
          requiresApproval: true,
          reasonEn: `Process ${inspectedSpectrum!.technique} spectrum (${inspectedSpectrum!.name}), verify axis orientation, detect bands, and compare against ChromAI reference spectral library.`,
          reasonAr: `معالجة طيف ${inspectedSpectrum!.technique} (${inspectedSpectrum!.name}) والتحقق من المحور واكتشاف الحزم ومقارنتها بمكتبة الأطياف المرجعية.`,
        });
        assumptionsEn.push('Spectral library matching against built-in reference spectra is screening-level evidence and must be confirmed with authenticated reference standards measured on the same instrument.');
        assumptionsAr.push('مطابقة مكتبة الأطياف المرجعية تعد دليلاً استرشادياً ويجب تأكيدها بمعايير مرجعية مقاسة على نفس الجهاز.');
      } else {
        missingInformationEn.push('Upload or select an FTIR, UV-Vis, or Raman spectrum CSV/TXT to perform spectral analysis.');
        missingInformationAr.push('يرجى رفع أو اختيار طيف FTIR أو UV-Vis أو Raman بصيغة CSV/TXT لتنفيذ التحليل الطيفي.');
      }
    } else if (task === 'run_chemometrics') {
      if (input.chemometricsMatrix && input.chemometricsMatrix.length >= 3) {
        proposedTools.push({
          stepId: `exec-${stepCounter++}`,
          toolName: 'run_chemometrics',
          capability: 'analysis_executor',
          requiresApproval: true,
          reasonEn: `Execute PCA, K-Means clustering${input.chemometricsY?.length === input.chemometricsMatrix.length ? ', and PLS1 cross-validated regression' : ''} on ${input.chemometricsMatrix.length} samples.`,
          reasonAr: `تنفيذ تحليل المكونات الرئيسية PCA وتجميع K-Means${input.chemometricsY?.length === input.chemometricsMatrix.length ? ' وانحدار PLS1 مع التحقق المتقاطع' : ''} على ${input.chemometricsMatrix.length} عينة.`,
        });
      } else {
        missingInformationEn.push('Chemometrics requires a multivariate data matrix (>= 3 samples × >= 2 numeric features).');
        missingInformationAr.push('يتطلب التحليل الكيميائي القياسي مصفوفة متعددة المتغيرات (3 عينات × ميزتين رقميتين على الأقل).');
      }
    } else if (task === 'evaluate_qc_series') {
      if ((input.qcMeasurements?.length ?? 0) > 0) {
        proposedTools.push({
          stepId: `exec-${stepCounter++}`,
          toolName: 'evaluate_qc_series',
          capability: 'qc_reviewer',
          requiresApproval: true,
          reasonEn: `Evaluate ${input.qcMeasurements!.length} QC check-standard runs against Shewhart/Levey-Jennings limits and all 6 Westgard multi-rules.`,
          reasonAr: `تقييم ${input.qcMeasurements!.length} قراءة ضبط جودة وفق حدود Levey-Jennings وقواعد Westgard الست.`,
        });
      } else {
        missingInformationEn.push('No QC check-standard measurements are loaded; add QC runs to perform Westgard evaluation.');
        missingInformationAr.push('لا توجد قراءات ضبط جودة محمّلة؛ أضف قراءات QC لإجراء تقييم قواعد Westgard.');
      }
    } else if (task === 'investigate_compound') {
      proposedTools.push({
        stepId: `exec-${stepCounter++}`,
        toolName: 'investigate_compound',
        capability: 'compound_investigator',
        requiresApproval: true,
        reasonEn: 'Investigate candidate chemical compounds from ChromAI verified reference library and grade evidence strictly (never confirming from RT or peak area alone).',
        reasonAr: 'استقصاء المركبات الكيميائية المرشحة من المكتبة المرجعية الموثقة وتصنيف مستوى الدليل العلمي بدقة دون تأكيد من زمن الاحتجاز وحده.',
      });
      assumptionsEn.push('Chromatographic retention time and peak area alone are insufficient for confirmed compound identification; orthogonal MS/FTIR/Raman spectra or co-injected CRM standards are required.');
      assumptionsAr.push('زمن الاحتجاز ومساحة القمة وحدهما غير كافيين لتأكيد هوية المركب؛ يلزم دليل طيفي متعامد (MS/FTIR/Raman) أو معيار مرجعي معتمد.');
    }
  }

  // Always follow approved execution with read-only scientific review
  if (proposedTools.length > 0) {
    proposedTools.push({
      stepId: `exec-${stepCounter++}`,
      toolName: 'review_scientific_results',
      capability: 'scientific_reviewer',
      requiresApproval: false,
      reasonEn: 'Audit numerical consistency, suspicious integration bounds, calibration residuals, QC alerts, and link every conclusion to observable evidence.',
      reasonAr: 'تدقيق الاتساق العددي وحدود التكامل المشبوهة وبواقي المعايرة وتنبيهات QC وربط كل استنتاج بالدليل العلمي.',
    });
  }

  const primaryTechnique = intent.techniques[0] ?? dataQuality.technique ?? 'Analytical Chemistry';
  const workflowTitleEn =
    proposedTools.length > 0
      ? `Controlled ${primaryTechnique} Workflow (${proposedTools.length} steps)`
      : 'Inspection & Missing-Data Advisory';
  const workflowTitleAr =
    proposedTools.length > 0
      ? `سير عمل تحليلي مضبوط — ${primaryTechnique} (${proposedTools.length} خطوات)`
      : 'توصية فحص واستكمال البيانات الناقصة';

  const rationaleEn =
    proposedTools.length > 0
      ? `Selected ${proposedTools.map((t) => t.toolName).join(' → ')} based on your request and inspected dataset (${dataQuality.datasetName}, ${dataQuality.pointCount} points). All numerical metrics will be computed by ChromAI's deterministic engines after your approval.`
      : intent.unavailableRequests.length > 0
      ? `Requested capability is not currently implemented in ChromAI. No unsupported tools were fabricated.`
      : `Additional laboratory input data is needed before executing calculations.`;

  const rationaleAr =
    proposedTools.length > 0
      ? `تم اختيار الأدوات (${proposedTools.map((t) => t.toolName).join(' ← ')}) بناءً على طلبك وفحص البيانات (${dataQuality.datasetName}، ${dataQuality.pointCount} نقطة). ستُنفّذ جميع الحسابات بمحركات ChromAI الحتمية بعد موافقتك.`
      : intent.unavailableRequests.length > 0
      ? `التقنية المطلوبة غير متوفرة حالياً في ChromAI ولم يتم اختلاق أي أدوات غير موجودة.`
      : `تتطلب الخطوة التالية استكمال بعض البيانات المخبرية قبل تنفيذ الحسابات.`;

  const recommendation: MethodRecommendation = {
    primaryTechnique,
    workflowTitleEn,
    workflowTitleAr,
    rationaleEn,
    rationaleAr,
    assumptionsEn,
    assumptionsAr,
    missingInformationEn,
    missingInformationAr,
    unavailableCapabilitiesEn: intent.unavailableRequests,
    unavailableCapabilitiesAr: intent.unavailableRequests,
    proposedTools,
    reversible: !intent.wantsWorkspaceMutation,
    riskNoticeEn: intent.wantsWorkspaceMutation
      ? 'This workflow includes modifying active workspace parameters. Raw laboratory data is never overwritten without explicit confirmation.'
      : 'Read-only calculations will not overwrite or delete any saved laboratory records. Report generation requires separate final approval.',
    riskNoticeAr: intent.wantsWorkspaceMutation
      ? 'يتضمن سير العمل تعديل معلمات مساحة العمل النشطة. لن تُستبدل البيانات الخام أبداً دون تأكيد صريح.'
      : 'الحسابات التحليلية لن تستبدل أو تحذف أي سجلات محفوظة. إنشاء التقرير يتطلب موافقة نهائية مستقلة.',
  };

  const advisorTrace: ToolExecutionRecord = {
    stepId: 'step-recommend',
    toolName: 'recommend_analytical_method',
    capability: 'method_advisor',
    status: 'completed',
    startedAt: now,
    durationMs: Math.max(1, Math.round(performance.now() - tAdv)),
    inputSummary: {
      techniques: intent.techniques,
      requestedTasks: intent.requestedTasks,
      unavailableCount: intent.unavailableRequests.length,
    },
    outputRef: 'plan.recommendation',
    summaryEn: `Recommended ${proposedTools.length} workflow step(s); ${missingInformationEn.length} missing-info item(s); ${intent.unavailableRequests.length} unavailable capability notice(s).`,
    summaryAr: `تمت التوصية بـ ${proposedTools.length} خطوة عمل؛ ${missingInformationAr.length} معلومة ناقصة؛ ${intent.unavailableRequests.length} تنبيه قدرات غير متوفرة.`,
    warnings: [...intent.unavailableRequests, ...missingInformationEn],
  };

  const needsApproval = proposedTools.some((t) => t.requiresApproval);
  const timeline: WorkflowTimelineStage[] = [
    {
      id: 'understand_request',
      stepNumber: 1,
      titleEn: 'Understand Request',
      titleAr: 'فهم الطلب التحليلي',
      status: intent.unavailableRequests.length > 0 && proposedTools.length === 0 ? 'warning' : 'completed',
      summaryEn: intent.techniques.length > 0 ? `Detected: ${intent.techniques.join(', ')}` : 'Clarification / capability check',
      summaryAr: intent.techniques.length > 0 ? `تم تحديد: ${intent.techniques.join('، ')}` : 'فحص القدرات والمتطلبات',
      updatedAt: now,
    },
    {
      id: 'inspect_data',
      stepNumber: 2,
      titleEn: 'Data Inspection',
      titleAr: 'فحص جودة البيانات',
      status: dataQuality.integrityStatus === 'poor' ? 'warning' : 'completed',
      summaryEn: `${dataQuality.datasetName} · ${dataQuality.pointCount.toLocaleString()} pts (${dataQuality.integrityStatus})`,
      summaryAr: `${dataQuality.datasetName} · ${dataQuality.pointCount.toLocaleString()} نقطة (${dataQuality.integrityStatus})`,
      updatedAt: now,
    },
    {
      id: 'recommend_method',
      stepNumber: 3,
      titleEn: 'Method Selection',
      titleAr: 'توصية الطريقة التحليلية',
      status: proposedTools.length > 0 ? 'completed' : 'warning',
      summaryEn: workflowTitleEn,
      summaryAr: workflowTitleAr,
      updatedAt: now,
    },
    {
      id: 'user_approval',
      stepNumber: 4,
      titleEn: 'User Approval',
      titleAr: 'موافقة المستخدم',
      status: needsApproval ? 'awaiting_approval' : 'skipped',
      summaryEn: needsApproval ? 'Awaiting explicit approval before executing analysis tools' : 'No executable analysis steps queued',
      summaryAr: needsApproval ? 'بانتظار الموافقة الصريحة قبل تنفيذ أدوات التحليل' : 'لا توجد خطوات تنفيذية مجدولة',
      updatedAt: now,
    },
    {
      id: 'execute_workflow',
      stepNumber: 5,
      titleEn: 'Analysis Execution',
      titleAr: 'تنفيذ التحليل الحتمي',
      status: 'pending',
      summaryEn: 'Pending approval',
      summaryAr: 'بانتظار الموافقة',
      updatedAt: now,
    },
    {
      id: 'scientific_review',
      stepNumber: 6,
      titleEn: 'Scientific Review',
      titleAr: 'المراجعة العلمية والتدقيق',
      status: 'pending',
      summaryEn: 'Pending execution',
      summaryAr: 'بانتظار التنفيذ',
      updatedAt: now,
    },
    {
      id: 'present_results',
      stepNumber: 7,
      titleEn: 'Results & Evidence',
      titleAr: 'النتائج والأدلة العلمية',
      status: 'pending',
      summaryEn: 'Pending review',
      summaryAr: 'بانتظار المراجعة',
      updatedAt: now,
    },
    {
      id: 'generate_report',
      stepNumber: 8,
      titleEn: 'Report Generation',
      titleAr: 'إنشاء التقرير العلمي',
      status: 'pending',
      summaryEn: 'Requires explicit post-review approval',
      summaryAr: 'يتطلب موافقة صريحة بعد مراجعة النتائج',
      updatedAt: now,
    },
  ];

  // Extract default compound query from user prompt if relevant
  const compoundMatch = input.userRequest.match(
    /\b(aspirin|acetylsalicylic acid|caffeine|paracetamol|acetaminophen|ibuprofen|benzene|toluene|ethylbenzene|xylene|methanol|ethanol|acetone|glucose|sucrose|vanillin)\b/i
  );

  const editableParams: EditableWorkflowParameters = {
    processingParams: baseParams,
    quantMethod: input.quantMethod ?? 'external-standard',
    quantWeighting: input.quantWeighting ?? 'none',
    concentrationUnit: input.concentrationUnit ?? 'mg/L',
    spectralTechnique: input.spectralTechnique ?? inspectedSpectrum?.technique ?? 'FTIR',
    qcTargetMean: input.qcTargetMean ?? null,
    qcTargetSd: input.qcTargetSd ?? null,
    chemometricsPreprocess: 'autoscale',
    chemometricsComponents: 2,
    compoundQuery: input.compoundQuery?.trim() || compoundMatch?.[1] || '',
    applyParamsToWorkspaceOnApprove: false,
  };

  return {
    runId,
    createdAt: now,
    userRequest: input.userRequest,
    language: input.language,
    detectedIntent: intent,
    dataQuality,
    recommendation,
    editableParams,
    approvalStatus: 'pending',
    reportApprovalStatus: 'pending',
    timeline,
    readOnlyTrace: [inspectTrace, advisorTrace],
    inspectedChromatogram,
    inspectedSpectrum,
  };
}

// ============================================================================
// STEP 4 — EXPLICIT APPROVAL & REJECTION STATE TRANSITIONS
// ============================================================================

export function approveWorkflowPlan(
  plan: WorkflowPlan,
  updatedParams?: Partial<EditableWorkflowParameters>
): WorkflowPlan {
  const now = new Date().toISOString();
  return {
    ...plan,
    editableParams: updatedParams
      ? {
          ...plan.editableParams,
          ...updatedParams,
          processingParams: updatedParams.processingParams
            ? { ...plan.editableParams.processingParams, ...updatedParams.processingParams }
            : plan.editableParams.processingParams,
        }
      : plan.editableParams,
    approvalStatus: 'approved',
    approvedAt: now,
    timeline: plan.timeline.map((s) =>
      s.id === 'user_approval'
        ? {
            ...s,
            status: 'completed',
            summaryEn: 'Approved by analyst',
            summaryAr: 'تمت الموافقة بواسطة المحلل',
            updatedAt: now,
          }
        : s
    ),
  };
}

export function rejectWorkflowPlan(plan: WorkflowPlan, reason = 'Rejected by user'): WorkflowPlan {
  const now = new Date().toISOString();
  return {
    ...plan,
    approvalStatus: 'rejected',
    rejectedReason: reason,
    timeline: plan.timeline.map((s) =>
      s.id === 'user_approval'
        ? {
            ...s,
            status: 'stopped',
            summaryEn: `Rejected: ${reason}`,
            summaryAr: `مرفوض: ${reason}`,
            updatedAt: now,
          }
        : s.stepNumber > 4
        ? { ...s, status: 'skipped', updatedAt: now }
        : s
    ),
  };
}

// ============================================================================
// STEP 5 & 6 — DETERMINISTIC EXECUTION & SCIENTIFIC REVIEW
// ============================================================================

function inspectSuspiciousPeaks(peaks: readonly Peak[]): {
  suspiciousIds: string[];
  notes: string[];
} {
  const suspiciousIds: string[] = [];
  const notes: string[] = [];
  for (const pk of peaks) {
    const flags: string[] = [];
    if (pk.tailingFactor > 1.5) flags.push(`severe tailing (Tf=${pk.tailingFactor.toFixed(2)})`);
    else if (pk.tailingFactor < 0.85) flags.push(`fronting (Tf=${pk.tailingFactor.toFixed(2)})`);
    if (pk.isOverlapping) flags.push('co-elution / overlap');
    if (pk.snr < 10) flags.push(`low S/N (${pk.snr.toFixed(1)})`);
    if (pk.classification === 'saturated') flags.push('possible detector saturation');
    if (pk.classification === 'shoulder') flags.push('unresolved shoulder');
    if (flags.length > 0) {
      suspiciousIds.push(pk.id);
      notes.push(`${pk.id} (RT ${pk.retentionTime.toFixed(3)}): ${flags.join(', ')} — recommend manual integration bound inspection.`);
    }
  }
  return { suspiciousIds, notes };
}

function buildCompoundInvestigations(
  query: string,
  processedChrom: ProcessedChromatogram | undefined,
  processedSpec: ProcessedSpectrum | undefined,
  libraryMatches: readonly ReferenceSpectrumMatch[] | undefined,
  peakLinks: Record<string, PeakCompoundLink> | undefined,
  selectedPeakId: string | null | undefined
): CompoundCandidateInvestigation[] {
  const investigations: CompoundCandidateInvestigation[] = [];
  const targetPeak =
    processedChrom?.peaks.find((p) => p.id === selectedPeakId) ?? processedChrom?.peaks[0];

  // If peak already has a linked compound with orthogonal evidence
  if (targetPeak && peakLinks?.[targetPeak.id]) {
    const link = peakLinks[targetPeak.id];
    const evidenceSummaries = link.evidence.map((e) => e.summary || e.type);
    const hasOrthogonalEvidence =
      link.evidence.length >= 2 ||
      link.evidence.some((e) => /ms|ftir|raman|uv|standard|crm|spik/i.test(`${e.type} ${e.summary}`));
    const level: CompoundCandidateInvestigation['evidenceLevel'] =
      link.status === 'confirmed' && hasOrthogonalEvidence
        ? 'confirmed'
        : hasOrthogonalEvidence
        ? 'probable'
        : 'tentative';
    const linkedName = link.compound?.name || link.candidates[0]?.name || targetPeak.id;
    const resolvedCompound = link.compound
      ? enrichCompoundRecord(link.compound)
      : enrichCompoundRecord(
          findVerifiedReferenceCompounds(linkedName)[0] ?? VERIFIED_REFERENCE_COMPOUNDS[0]
        );
    investigations.push({
      query: linkedName,
      matchedPeakId: targetPeak.id,
      matchedPeakRt: targetPeak.retentionTime,
      compound: resolvedCompound,
      evidenceLevel: level,
      supportingEvidence:
        evidenceSummaries.length > 0
          ? evidenceSummaries
          : [`Linked to peak ${targetPeak.id} at RT ${targetPeak.retentionTime.toFixed(3)} min`],
      missingEvidence: hasOrthogonalEvidence
        ? []
        : ['Orthogonal spectroscopic confirmation (MS, FTIR, Raman, or PDA spectral match) and certified reference standard co-injection required.'],
      scientificWarning:
        level === 'confirmed'
          ? 'Identity supported by linked multi-modal evidence; verify CRM lot traceability in lab records.'
          : 'Retention time or peak area alone NEVER confirms compound identity. Treat as tentative until orthogonal spectral/standard confirmation is performed.',
    });
    return investigations;
  }

  // Search verified ChromAI reference compounds by query or top spectral match
  const effectiveQuery =
    query.trim() ||
    libraryMatches?.[0]?.name ||
    '';

  if (effectiveQuery) {
    const matches = findVerifiedReferenceCompounds(effectiveQuery).slice(0, 3);
    if (matches.length === 0) {
      investigations.push({
        query: effectiveQuery,
        matchedPeakId: targetPeak?.id,
        matchedPeakRt: targetPeak?.retentionTime,
        compound: null,
        evidenceLevel: 'unknown',
        supportingEvidence: [],
        missingEvidence: [
          `No verified reference record matched '${effectiveQuery}' in ChromAI's curated local library.`,
          'Query trusted external databases (PubChem) via Molecular Explorer and acquire MS/FTIR/CRM reference data.',
        ],
        scientificWarning: 'Compound identity is UNKNOWN. Do not assign an identity without experimental orthogonal evidence.',
      });
    } else {
      for (const comp of matches) {
        const enriched = enrichCompoundRecord(comp);
        const topSpecMatch = libraryMatches?.find((m) =>
          m.name.toLowerCase().includes(comp.name.toLowerCase())
        );
        const hasStrongSpectral = Boolean(processedSpec && topSpecMatch && topSpecMatch.cosineScore >= 0.92);
        const evidenceLevel: CompoundCandidateInvestigation['evidenceLevel'] = hasStrongSpectral
          ? 'probable'
          : 'tentative';
        const supporting: string[] = [
          `Verified reference library entry: ${enriched.name} (${enriched.molecularFormula}, MW ${enriched.molecularWeight.toFixed(2)} g/mol).`,
        ];
        if (topSpecMatch) {
          supporting.push(
            `Spectral library comparison (${processedSpec?.raw.technique}): cosine=${topSpecMatch.cosineScore.toFixed(4)}, Pearson r=${topSpecMatch.pearsonR.toFixed(4)}.`
          );
        }
        if (targetPeak) {
          supporting.push(
            `Observed chromatographic peak ${targetPeak.id} at RT=${targetPeak.retentionTime.toFixed(3)} ${processedChrom?.raw.timeUnit ?? 'min'} (non-confirmatory alone).`
          );
        }
        investigations.push({
          query: effectiveQuery,
          matchedPeakId: targetPeak?.id,
          matchedPeakRt: targetPeak?.retentionTime,
          compound: enriched,
          evidenceLevel,
          supportingEvidence: supporting,
          missingEvidence: [
            ...(hasStrongSpectral ? [] : ['Orthogonal spectroscopic match (MS/MS, FTIR, or Raman) is missing.']),
            'Co-injection with an authenticated Certified Reference Material (CRM) under identical chromatographic conditions is required for confirmed identification.',
          ],
          scientificWarning:
            'Candidate cannot be marked CONFIRMED from retention time, peak area, or single-library lookup alone.',
        });
      }
    }
  } else {
    investigations.push({
      query: targetPeak ? `Peak ${targetPeak.id} (RT ${targetPeak.retentionTime.toFixed(3)} min)` : 'Unspecified compound',
      matchedPeakId: targetPeak?.id,
      matchedPeakRt: targetPeak?.retentionTime,
      compound: null,
      evidenceLevel: 'unknown',
      supportingEvidence: targetPeak
        ? [`Observed peak ${targetPeak.id} at RT=${targetPeak.retentionTime.toFixed(3)} ${processedChrom?.raw.timeUnit ?? 'min'}, Area=${targetPeak.area.toFixed(3)}.`]
        : [],
      missingEvidence: [
        'Retention time and peak area alone cannot identify an unknown chemical compound.',
        'Provide orthogonal MS m/z fragmentation, FTIR/Raman/UV-Vis spectrum, or standard RT reference to investigate candidates.',
      ],
      scientificWarning:
        'Identity strictly classified as UNKNOWN: chromatographic RT and peak area alone are insufficient for compound identification.',
    });
  }

  return investigations;
}

export function reviewWorkflowOutputs(
  plan: WorkflowPlan,
  outputs: WorkflowExecutionOutputs,
  toolTrace: readonly ToolExecutionRecord[]
): ScientificReviewVerdict {
  const conclusions: EvidenceLinkedConclusion[] = [];
  const suspiciousIntegrationPeakIds: string[] = [];
  const calibrationSuitabilityIssues: string[] = [];
  const qcAlerts: string[] = [];
  const limitationsEn: string[] = [];
  const limitationsAr: string[] = [];
  const recommendedNextStepsEn: string[] = [];
  const recommendedNextStepsAr: string[] = [];

  const anyFailed = toolTrace.some((t) => t.status === 'failed');

  if (plan.dataQuality.isSynthetic) {
    limitationsEn.push('Dataset is labeled Synthetic Test Data — results verify analytical algorithms and workflow logic, not physical laboratory samples.');
    limitationsAr.push('البيانات المستخدمة اصطناعية للتجربة — النتائج تتحقق من الخوارزميات وسير العمل وليست نتائج مختبر فعلية.');
  }

  // 1. Chromatography scientific review
  if (outputs.chromatogram) {
    const c = outputs.chromatogram;
    const susp = inspectSuspiciousPeaks(c.peaks);
    suspiciousIntegrationPeakIds.push(...susp.suspiciousIds);

    const minRs = c.resolutions.length > 0 ? Math.min(...c.resolutions.map((r) => r.resolution)) : null;
    const maxTf = c.peaks.length > 0 ? Math.max(...c.peaks.map((p) => p.tailingFactor)) : null;

    conclusions.push({
      id: 'ev-chrom-summary',
      domain: 'chromatography',
      titleEn: `Chromatographic Peak Detection & Integration (${c.peaks.length} accepted peaks)`,
      titleAr: `اكتشاف وتكامل القمم الكروماتوغرافية (${c.peaks.length} قمة مقبولة)`,
      observedData: `${c.raw.times.length} signal points (${c.raw.timeUnit} vs ${c.raw.signalUnit}), RMS noise = ${c.noiseRms.toFixed(4)} ${c.raw.signalUnit}.`,
      calculatedResult:
        c.peaks.length > 0
          ? `Accepted peaks: ${c.peaks.length} (rejected noise maxima: ${c.totalRejectedCount}), Total Area = ${c.totalArea.toFixed(3)}, Min Rs = ${minRs !== null ? minRs.toFixed(2) : 'N/A'}, Max USP Tf = ${maxTf !== null ? maxTf.toFixed(2) : 'N/A'}.`
          : 'Zero peaks exceeded SNR and prominence criteria.',
      calculationMethod: `ChromAI PeakEngine (smoothing=${c.params.smoothingMethod}[w=${c.params.smoothingWindow}], baseline=${c.params.baselineMethod}, integration=${c.params.integrationMethod}, USP half-height N & Rs).`,
      dataSource: `${c.raw.name} (${c.raw.sourceFormat})`,
      originType: 'calculated',
      evidenceLevel: susp.suspiciousIds.length === 0 && c.peaks.length > 0 ? 'confirmed' : 'tentative',
      limitations:
        susp.notes.length > 0
          ? susp.notes.join(' ')
          : 'Automated peak bounds assume well-defined valleys; confirm baseline anchors visually before releasing regulated results.',
      recommendedVerification:
        susp.suspiciousIds.length > 0
          ? `Inspect and adjust manual integration bounds for flagged peak(s): ${susp.suspiciousIds.join(', ')}.`
          : 'Verify blank subtraction and replicate injection %RSD <= 2.0%.',
    });

    if (minRs !== null && minRs < 1.5) {
      limitationsEn.push(`Critical pair resolution Rs = ${minRs.toFixed(2)} is below baseline separation (Rs >= 1.5); perpendicular drop area bias may occur.`);
      limitationsAr.push(`دقة الفصل الأدنى Rs = ${minRs.toFixed(2)} أقل من حد الفصل التام (1.5)؛ قد يحدث تحيز في المساحة عند التقسيم العمودي.`);
      recommendedNextStepsEn.push('Inspect overlapping peak pair in Chromatogram Viewer and optimize mobile phase/temperature gradient to achieve Rs >= 1.5.');
      recommendedNextStepsAr.push('افحص القمم المتداخلة في عارض الكروماتوغرافيا وحسّن التدرج الحراري أو الطور المتحرك لتحقيق Rs >= 1.5.');
    }
    if (susp.suspiciousIds.length > 0) {
      recommendedNextStepsEn.push(`Manually verify integration boundaries for flagged peaks (${susp.suspiciousIds.join(', ')}).`);
      recommendedNextStepsAr.push(`راجع حدود التكامل يدوياً للقمم المميزة (${susp.suspiciousIds.join('، ')}).`);
    }
  }

  // 2. Quantitative calibration scientific review (NEVER rely solely on R²!)
  if (outputs.calibration) {
    const { result: cal, unknowns } = outputs.calibration;
    const outlierCount = (cal.outliers ?? []).length;
    const extrapolatedCount = unknowns.filter((u) => u.calculatedConcentration !== null && !u.withinCalibrationRange).length;
    const failedRecoveryCount = unknowns.filter((u) => u.recoveryPass === false).length;
    const maxRelResidPct =
      cal.residuals.length > 0
        ? Math.max(...cal.residuals.map((r) => Math.abs(r.percentError ?? 0)))
        : 0;

    if (cal.pointsUsed < 4) {
      calibrationSuitabilityIssues.push(`Only ${cal.pointsUsed} calibration levels used (minimum 5 recommended for ICH Q2 linearity & residual diagnostics).`);
    }
    if (cal.rSquared < 0.995) {
      calibrationSuitabilityIssues.push(`R² = ${cal.rSquared.toFixed(5)} is below typical 0.995 analytical threshold.`);
    }
    if (outlierCount > 0) {
      calibrationSuitabilityIssues.push(`${outlierCount} standardized residual outlier(s) detected (|z_resid| > 2.5) — R² alone cannot validate this curve.`);
    }
    if (maxRelResidPct > 15) {
      calibrationSuitabilityIssues.push(`Max relative back-calculated error is ${maxRelResidPct.toFixed(1)}% (> 15%), indicating potential curvature or need for 1/x / 1/x² weighting.`);
    }
    if (extrapolatedCount > 0) {
      calibrationSuitabilityIssues.push(`${extrapolatedCount} unknown sample(s) fell outside the calibrated concentration range (extrapolated).`);
    }
    if (failedRecoveryCount > 0) {
      calibrationSuitabilityIssues.push(`${failedRecoveryCount} spiked sample(s) failed recovery acceptance criteria.`);
    }

    const calScientificallySuitable = cal.pointsUsed >= 4 && cal.rSquared >= 0.995 && calibrationSuitabilityIssues.length === 0;

    conclusions.push({
      id: 'ev-quant-cal',
      domain: 'quantitation',
      titleEn: `Quantitative Calibration (${cal.method}, weighting: ${cal.weighting})`,
      titleAr: `المعايرة الكمية (${cal.method}، الترجيح: ${cal.weighting})`,
      observedData: `${cal.pointsUsed} active standard levels; ${unknowns.length} unknown sample(s) evaluated.`,
      calculatedResult: `y = ${cal.slope.toExponential(4)}x + ${cal.intercept.toFixed(4)} | R² = ${cal.rSquared.toFixed(6)} | Sy/x = ${cal.standardErrorY.toFixed(4)} | Max |%Err| = ${maxRelResidPct.toFixed(2)}% | LOD = ${cal.lod !== null ? cal.lod.toFixed(4) : 'N/A'} | LOQ = ${cal.loq !== null ? cal.loq.toFixed(4) : 'N/A'}.`,
      calculationMethod: `ChromAI Quantitation Engine (${cal.weighting === 'none' ? 'OLS' : `WLS ${cal.weighting}`}, ICH Q2(R1) LOD=3.3σ/S & LOQ=10σ/S, Student-t 95% inverse prediction ±U95).`,
      dataSource: 'Active Calibration Standards & Unknown Table',
      originType: 'calculated',
      evidenceLevel: calScientificallySuitable ? 'confirmed' : 'tentative',
      limitations:
        calibrationSuitabilityIssues.length > 0
          ? `Calibration suitability concerns (assessed beyond R²): ${calibrationSuitabilityIssues.join(' ')}`
          : 'Suitability verified using R², residual distribution, outlier test, and calibration range coverage — not R² alone. Confirm experimental LOQ precision/accuracy with spiked blanks.',
      recommendedVerification:
        calibrationSuitabilityIssues.length > 0
          ? 'Inspect residual plot, evaluate 1/x or 1/x² weighting, dilute extrapolated unknowns into range, and re-run check standard.'
          : 'Run an independent mid-range Continuing Calibration Verification (CCV) standard.',
    });
  }

  // 3. Spectral review
  if (outputs.spectrum) {
    const { processed: spec, libraryMatches } = outputs.spectrum;
    const top = libraryMatches[0];
    conclusions.push({
      id: 'ev-spectral',
      domain: 'spectroscopy',
      titleEn: `${spec.raw.technique} Spectral Processing & Reference Comparison`,
      titleAr: `معالجة طيف ${spec.raw.technique} والمقارنة المرجعية`,
      observedData: `${spec.raw.x.length} points (${spec.raw.xLabel} ${spec.raw.xUnit}, axis ${spec.raw.invertX ? 'inverted' : 'ascending'}), RMS noise = ${spec.noiseRms.toFixed(5)}.`,
      calculatedResult: `${spec.peaks.length} characteristic band(s) detected.${top ? ` Top library match: ${top.name} (cosine=${top.cosineScore.toFixed(4)}, Pearson r=${top.pearsonR.toFixed(4)}).` : ''}`,
      calculationMethod: 'ChromAI SpectralEngine (Savitzky-Golay + AsLS baseline + normalized cosine & Pearson correlation).',
      dataSource: `${spec.raw.name} vs ChromAI Reference Spectral Library`,
      originType: 'calculated',
      evidenceLevel: top && top.cosineScore >= 0.92 ? 'probable' : 'tentative',
      limitations: 'Library similarity depends on sample matrix, resolution, and baseline subtraction; reference library contains curated representative compounds only.',
      recommendedVerification: 'Compare against an authenticated reference standard spectrum recorded on the same spectrometer and resolution.',
    });
  }

  // 4. Quality Control review
  if (outputs.qc) {
    const qc = outputs.qc;
    const rejects = qc.violations.filter((v) => v.severity === 'reject');
    const warns = qc.violations.filter((v) => v.severity === 'warning');
    for (const v of qc.violations) {
      qcAlerts.push(`${v.rule} (${v.severity.toUpperCase()}): ${v.messageEn}`);
    }
    conclusions.push({
      id: 'ev-qc',
      domain: 'qc',
      titleEn: `Quality Control Status: ${qc.overallStatus.toUpperCase()}`,
      titleAr: `حالة ضبط الجودة: ${qc.overallStatus}`,
      observedData: `${qc.points.length} QC check-standard runs (Target Mean=${qc.targetMean.toFixed(3)}, Target SD=${qc.targetSd.toFixed(3)}).`,
      calculatedResult: `Measured Mean=${qc.measuredMean.toFixed(3)}, SD=${qc.measuredSd.toFixed(3)}, %CV=${qc.cvPercent !== null ? qc.cvPercent.toFixed(2) + '%' : 'N/A'}, Control Limits ±3σ=[${qc.lcl3.toFixed(2)}, ${qc.ucl3.toFixed(2)}], Rejections=${rejects.length}, Warnings=${warns.length}.`,
      calculationMethod: 'ChromAI QcEngine (Shewhart / Levey-Jennings control limits & Westgard 1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10-x multi-rules).',
      dataSource: 'Workspace QC Series',
      originType: 'calculated',
      evidenceLevel: rejects.length === 0 ? 'confirmed' : 'diagnostic_only',
      limitations:
        rejects.length > 0
          ? 'OUT-OF-CONTROL QC rejections detected — analytical batch results must NOT be released until corrective action and re-verification succeed.'
          : 'Control limits are statistically sound only when target mean/SD reflect validated historical QC control charting.',
      recommendedVerification:
        rejects.length > 0
          ? 'Halt batch release, inspect calibration standard & instrument drift, run fresh check standards, and document CAPA.'
          : 'Continue routine bracketing QC checks.',
    });

    if (rejects.length > 0) {
      recommendedNextStepsEn.push('Investigate Westgard out-of-control QC violation before releasing quantitative sample results.');
      recommendedNextStepsAr.push('تحقق من مخالفة قواعد Westgard للخروج عن السيطرة قبل اعتماد وإصدار النتائج الكمية.');
    }
  }

  // 5. Chemometrics review
  if (outputs.chemometrics) {
    const { pca, pls, kmeans } = outputs.chemometrics;
    conclusions.push({
      id: 'ev-chemometrics',
      domain: 'chemometrics',
      titleEn: 'Multivariate Chemometrics (PCA / Clustering)',
      titleAr: 'التحليل الكيميائي القياسي (PCA والتجميع)',
      observedData: `${pca.scores.length} samples projected onto ${pca.explainedVarianceRatio.length} principal components.`,
      calculatedResult: `PC1–PC${pca.explainedVarianceRatio.length} cumulative variance = ${((pca.cumulativeVarianceRatio[pca.cumulativeVarianceRatio.length - 1] ?? 0) * 100).toFixed(1)}%; K-Means silhouette = ${kmeans.silhouetteScore.toFixed(3)}${pls && pls.valid ? `; PLS1 R²=${pls.r2Cal.toFixed(4)}, Q²=${pls.r2Cv.toFixed(4)}` : ''}.`,
      calculationMethod: 'ChromAI ChemometricsEngine (NIPALS PCA, PLS1 LOO cross-validation, deterministic K-Means).',
      dataSource: 'Active Multivariate Matrix',
      originType: 'calculated',
      evidenceLevel: pca.valid ? 'probable' : 'unknown',
      limitations: 'Multivariate models require external validation sets to rule out overfitting on small sample sizes.',
      recommendedVerification: 'Inspect Hotelling T² outliers and validate with an independent holdout batch.',
    });
  }

  // 6. Compound investigation review
  if (outputs.compoundInvestigations && outputs.compoundInvestigations.length > 0) {
    for (const inv of outputs.compoundInvestigations) {
      conclusions.push({
        id: `ev-comp-${inv.compound?.cid ?? 'unknown'}`,
        domain: 'molecular',
        titleEn: inv.compound
          ? `Compound Candidate: ${inv.compound.name} [${inv.evidenceLevel.toUpperCase()}]`
          : `Compound Investigation: Unknown Identity`,
        titleAr: inv.compound
          ? `المركب المرشح: ${inv.compound.name} [${inv.evidenceLevel}]`
          : 'استقصاء المركب: هوية غير مؤكدة',
        observedData: inv.supportingEvidence.join(' ') || 'No orthogonal spectral evidence attached.',
        calculatedResult: inv.compound
          ? `${inv.compound.molecularFormula} · MW ${inv.compound.molecularWeight.toFixed(2)} g/mol · CAS ${inv.compound.casNumber || 'N/A'}`
          : 'No verified compound match confirmed.',
        calculationMethod: 'ChromAI MolecularEngine (evidence-tiered lookup; RT/area alone restricted to tentative/unknown).',
        dataSource: inv.compound ? `ChromAI Verified Reference DB (${inv.compound.providerName})` : 'No matching confirmed reference',
        originType: inv.compound ? 'external_database' : 'hypothesis',
        evidenceLevel: inv.evidenceLevel,
        limitations: inv.scientificWarning,
        recommendedVerification: inv.missingEvidence.join(' ') || 'Confirm via authenticated CRM co-injection.',
      });
    }
  }

  const computationalSuccess = !anyFailed && toolTrace.length > 0;
  const hasSevereValidityIssue =
    anyFailed ||
    (outputs.qc?.overallStatus === 'out-of-control') ||
    (outputs.calibration !== undefined && outputs.calibration.result.pointsUsed < 2);
  const needsManualReview =
    suspiciousIntegrationPeakIds.length > 0 ||
    calibrationSuitabilityIssues.length > 0 ||
    qcAlerts.length > 0 ||
    plan.dataQuality.integrityStatus !== 'good';

  const validityStatus: ScientificReviewVerdict['validityStatus'] = hasSevereValidityIssue
    ? 'invalid_or_out_of_control'
    : needsManualReview
    ? 'requires_manual_review'
    : 'valid_with_notes';

  const scientificallyValid = !hasSevereValidityIssue && !needsManualReview;

  const summaryEn =
    validityStatus === 'invalid_or_out_of_control'
      ? `Computational run ${computationalSuccess ? 'completed' : 'encountered an error'}, but scientific validity checks flagged critical issues (${qcAlerts.length > 0 ? 'QC out-of-control' : 'execution/data issue'}). Do NOT release results without corrective action.`
      : validityStatus === 'requires_manual_review'
      ? `Calculations succeeded deterministically; scientific review flagged ${suspiciousIntegrationPeakIds.length} peak integration check(s), ${calibrationSuitabilityIssues.length} calibration diagnostic(s), and ${qcAlerts.length} QC alert(s) for analyst review.`
      : `All approved ChromAI deterministic tools completed cleanly and passed numerical, calibration, and QC consistency checks.`;

  const summaryAr =
    validityStatus === 'invalid_or_out_of_control'
      ? `اكتمل التنفيذ الحسابي ولكن المراجعة العلمية رصدت مشكلات حرجة (مثل خروج QC عن السيطرة أو نقص جوهري). لا تعتمد النتائج قبل اتخاذ إجراء تصحيحي.`
      : validityStatus === 'requires_manual_review'
      ? `نجحت الحسابات الحتمية، ورصدت المراجعة العلمية ${suspiciousIntegrationPeakIds.length} قمة تتطلب فحص حدود التكامل و${calibrationSuitabilityIssues.length} ملاحظة معايرة و${qcAlerts.length} تنبيه ضبط جودة لمراجعة المحلل.`
      : `اكتملت جميع أدوات ChromAI الحتمية المعتمدة بنجاح واجتازت فحوصات الاتساق العلمي وضبط الجودة.`;

  return {
    computationalSuccess,
    scientificallyValid,
    validityStatus,
    summaryEn,
    summaryAr,
    suspiciousIntegrationPeakIds,
    calibrationSuitabilityIssues,
    qcAlerts,
    limitationsEn,
    limitationsAr,
    recommendedNextStepsEn,
    recommendedNextStepsAr,
    conclusions,
  };
}

/**
 * Execute an APPROVED workflow plan using ONLY ChromAI's real deterministic scientific engines.
 * Programmatically blocks execution if `plan.approvalStatus !== 'approved'` (cannot be bypassed).
 */
export function executeApprovedWorkflow(
  plan: WorkflowPlan,
  input: AgentContextInput,
  options?: {
    stopAfterStepId?: string;
    simulateFailureOnTool?: AgentToolName; // for deterministic error-recovery testing only
    retryStepId?: string;
    previousResult?: WorkflowRunResult | null;
  }
): WorkflowRunResult {
  const now = new Date().toISOString();

  // HARD SAFETY INVARIANT: Never execute approval-gated tools without explicit approval
  const hasApprovalGatedSteps = plan.recommendation.proposedTools.some((t) => t.requiresApproval);
  if (hasApprovalGatedSteps && plan.approvalStatus !== 'approved') {
    return {
      runId: plan.runId,
      completedAt: now,
      status: 'approval_required',
      approvalVerified: false,
      timeline: plan.timeline,
      toolTrace: [...plan.readOnlyTrace],
      outputs: {},
      review: {
        computationalSuccess: false,
        scientificallyValid: false,
        validityStatus: 'invalid_or_out_of_control',
        summaryEn: 'Execution blocked: explicit user approval is required before running analytical tools.',
        summaryAr: 'تم حظر التنفيذ: يلزم الحصول على موافقة المستخدم الصريحة قبل تشغيل أدوات التحليل.',
        suspiciousIntegrationPeakIds: [],
        calibrationSuitabilityIssues: [],
        qcAlerts: [],
        limitationsEn: ['Approval gate enforced by ChromAI Lab Workflow Agent safety policy.'],
        limitationsAr: ['بوابة الموافقة مفروضة تلقائياً بواسطة سياسة أمان وكيل سير العمل المخبري.'],
        recommendedNextStepsEn: ['Review the proposed method and parameters, then click Approve & Execute.'],
        recommendedNextStepsAr: ['راجع الطريقة المقترحة والمعلمات ثم اضغط الموافقة والتنفيذ.'],
        conclusions: [],
      },
      executiveSummaryEn: 'Workflow execution paused: user approval is required.',
      executiveSummaryAr: 'تم إيقاف التنفيذ مؤقتاً: يلزم موافقة المستخدم الصريحة.',
      error: 'APPROVAL_REQUIRED: Workflow plan has not been approved by the user.',
    };
  }

  // Preserve completed results when retrying a failed step
  const toolTrace: ToolExecutionRecord[] = options?.previousResult
    ? options.previousResult.toolTrace.filter((r) => r.status === 'completed')
    : [...plan.readOnlyTrace];
  const outputs: WorkflowExecutionOutputs = options?.previousResult
    ? { ...options.previousResult.outputs }
    : {};

  let failedStepId: string | undefined;
  let failureError: string | undefined;
  let recoveryHintEn: string | undefined;
  let recoveryHintAr: string | undefined;
  let stopped = false;

  const p = plan.editableParams;

  for (const step of plan.recommendation.proposedTools) {
    if (step.toolName === 'review_scientific_results') continue;
    if (options?.retryStepId && toolTrace.some((t) => t.stepId === step.stepId && t.status === 'completed')) {
      continue;
    }

    const t0 = performance.now();
    const startedAt = new Date().toISOString();

    try {
      if (options?.simulateFailureOnTool && options.simulateFailureOnTool === step.toolName) {
        throw new Error(`Injected tool execution failure in ${step.toolName} for fault-recovery verification.`);
      }

      if (step.toolName === 'process_chromatogram') {
        const raw = plan.inspectedChromatogram ?? input.activeChromatogram;
        const val = validateToolExecutionRequest('process_chromatogram', {
          raw,
          params: p.processingParams,
        });
        if (!val.valid) throw new Error(val.error);

        const processed = processChromatogram(raw!, p.processingParams);
        outputs.chromatogram = processed;
        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            dataset: raw!.name,
            smoothing: `${p.processingParams.smoothingMethod}(w=${p.processingParams.smoothingWindow})`,
            baseline: p.processingParams.baselineMethod,
            snrThreshold: p.processingParams.snrThreshold,
          },
          outputRef: 'outputs.chromatogram',
          summaryEn: `Detected ${processed.peaks.length} accepted peak(s), Total Area=${processed.totalArea.toFixed(3)}, Noise RMS=${processed.noiseRms.toFixed(4)}.`,
          summaryAr: `تم اكتشاف ${processed.peaks.length} قمة مقبولة، المساحة الكلية=${processed.totalArea.toFixed(3)}، الضوضاء RMS=${processed.noiseRms.toFixed(4)}.`,
          warnings: processed.warnings.map((w) => w.messageEn),
        });
      } else if (step.toolName === 'run_calibration_quantitation') {
        const calPts = input.calibrationPoints ?? [];
        const val = validateToolExecutionRequest('run_calibration_quantitation', {
          calibrationPoints: calPts,
          method: p.quantMethod,
          weighting: p.quantWeighting,
        });
        if (!val.valid) throw new Error(val.error);

        const calRes = computeCalibration(calPts, p.quantMethod, p.quantWeighting);
        const unkRes = quantifyUnknowns(calRes, calPts, input.unknowns ?? []);
        const validConcVals = unkRes
          .map((u) => u.calculatedConcentration)
          .filter((v): v is number => v !== null && Number.isFinite(v));
        const repStats = computeReplicateStats(validConcVals);
        outputs.calibration = { result: calRes, unknowns: unkRes, replicateStats: repStats };

        const calWarnings: string[] = [];
        const calOutliers = calRes.outliers ?? [];
        if (calOutliers.length > 0) calWarnings.push(`${calOutliers.length} calibration residual outlier(s) detected.`);
        if (!calRes.lodLoqValid && calRes.lodLoqReason) calWarnings.push(calRes.lodLoqReason);

        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            method: p.quantMethod,
            weighting: p.quantWeighting,
            points: calPts.length,
            unknowns: (input.unknowns ?? []).length,
          },
          outputRef: 'outputs.calibration',
          summaryEn: `Calibration fit (${calRes.pointsUsed} pts): slope=${calRes.slope.toExponential(3)}, R²=${calRes.rSquared.toFixed(5)}, LOD=${calRes.lod !== null ? calRes.lod.toFixed(4) : 'N/A'}, LOQ=${calRes.loq !== null ? calRes.loq.toFixed(4) : 'N/A'}.`,
          summaryAr: `المعايرة (${calRes.pointsUsed} نقاط): الميل=${calRes.slope.toExponential(3)}، R²=${calRes.rSquared.toFixed(5)}، LOD=${calRes.lod !== null ? calRes.lod.toFixed(4) : 'N/A'}.`,
          warnings: calWarnings,
        });
      } else if (step.toolName === 'analyze_spectrum') {
        const spec = plan.inspectedSpectrum ?? input.rawSpectrum;
        const val = validateToolExecutionRequest('analyze_spectrum', { spectrum: spec });
        if (!val.valid) throw new Error(val.error);

        const procSpec = processSpectrum(spec!);
        const refLib = buildReferenceSpectralLibrary();
        const matches = matchSpectrumAgainstLibrary(procSpec, refLib);
        outputs.spectrum = { processed: procSpec, libraryMatches: matches };

        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            spectrum: spec!.name,
            technique: spec!.technique,
            points: spec!.x.length,
            invertX: Boolean(spec!.invertX),
          },
          outputRef: 'outputs.spectrum',
          summaryEn: `Processed ${spec!.technique} spectrum (${procSpec.peaks.length} bands). Top library match: ${matches[0] ? `${matches[0].name} (cosine=${matches[0].cosineScore.toFixed(4)})` : 'none'}.`,
          summaryAr: `تمت معالجة طيف ${spec!.technique} (${procSpec.peaks.length} حزمة). أقرب مطابقة مرجعية: ${matches[0] ? `${matches[0].name} (cosine=${matches[0].cosineScore.toFixed(4)})` : 'لا يوجد'}.`,
          warnings: [],
        });
      } else if (step.toolName === 'run_chemometrics') {
        const matrix = input.chemometricsMatrix ?? [];
        const val = validateToolExecutionRequest('run_chemometrics', { matrix });
        if (!val.valid) throw new Error(val.error);

        const pca = computePca(matrix, p.chemometricsPreprocess, p.chemometricsComponents);
        if (!pca.valid) throw new Error(pca.warnings[0] || 'PCA failed due to invalid input matrix.');
        const pls =
          input.chemometricsY && input.chemometricsY.length === matrix.length
            ? computePlsRegression(matrix, input.chemometricsY, p.chemometricsPreprocess, p.chemometricsComponents)
            : undefined;
        const kmeans = computeKMeans(pca.scores, Math.min(3, Math.max(2, Math.floor(matrix.length / 2))));
        outputs.chemometrics = { pca, pls, kmeans };

        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            samples: matrix.length,
            features: matrix[0]?.length ?? 0,
            preprocess: p.chemometricsPreprocess,
          },
          outputRef: 'outputs.chemometrics',
          summaryEn: `PCA explained ${((pca.cumulativeVarianceRatio[pca.cumulativeVarianceRatio.length - 1] ?? 0) * 100).toFixed(1)}% variance; K-Means silhouette=${kmeans.silhouetteScore.toFixed(3)}.`,
          summaryAr: `فسّر تحليل PCA نسبة ${((pca.cumulativeVarianceRatio[pca.cumulativeVarianceRatio.length - 1] ?? 0) * 100).toFixed(1)}% من التباين؛ معامل التجميع=${kmeans.silhouetteScore.toFixed(3)}.`,
          warnings: [...pca.warnings, ...(pls?.warnings ?? [])],
        });
      } else if (step.toolName === 'evaluate_qc_series') {
        const meas = input.qcMeasurements ?? [];
        const val = validateToolExecutionRequest('evaluate_qc_series', {
          measurements: meas,
          targetSd: p.qcTargetSd,
        });
        if (!val.valid) throw new Error(val.error);

        const qcEval = evaluateQcSeries(meas, p.qcTargetMean, p.qcTargetSd);
        outputs.qc = qcEval;

        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            runCount: meas.length,
            targetMean: p.qcTargetMean ?? 'auto',
            targetSd: p.qcTargetSd ?? 'auto',
          },
          outputRef: 'outputs.qc',
          summaryEn: `QC overall status: ${qcEval.overallStatus.toUpperCase()} (${qcEval.violations.length} Westgard rule flag(s)).`,
          summaryAr: `حالة ضبط الجودة: ${qcEval.overallStatus} (${qcEval.violations.length} تنبيه قواعد Westgard).`,
          warnings: qcEval.violations.map((v) => `${v.rule}: ${v.messageEn}`),
        });
      } else if (step.toolName === 'investigate_compound') {
        const investigations = buildCompoundInvestigations(
          p.compoundQuery,
          outputs.chromatogram,
          outputs.spectrum?.processed,
          outputs.spectrum?.libraryMatches,
          input.peakLinks,
          input.selectedPeakId
        );
        outputs.compoundInvestigations = investigations;

        toolTrace.push({
          stepId: step.stepId,
          toolName: step.toolName,
          capability: step.capability,
          status: 'completed',
          startedAt,
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          inputSummary: {
            query: p.compoundQuery || input.selectedPeakId || 'active-peak',
            hasSpectralEvidence: Boolean(outputs.spectrum),
          },
          outputRef: 'outputs.compoundInvestigations',
          summaryEn: `Evaluated ${investigations.length} candidate(s); highest evidence tier: ${investigations[0]?.evidenceLevel.toUpperCase() ?? 'UNKNOWN'}.`,
          summaryAr: `تم تقييم ${investigations.length} مرشح؛ أعلى مستوى دليل: ${investigations[0]?.evidenceLevel ?? 'unknown'}.`,
          warnings: investigations.map((i) => i.scientificWarning),
        });
      } else {
        throw new Error(`Tool '${step.toolName}' is not executable in ChromAI.`);
      }

      if (options?.stopAfterStepId && step.stepId === options.stopAfterStepId) {
        stopped = true;
        break;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failedStepId = step.stepId;
      failureError = msg;
      recoveryHintEn = `Step '${step.toolName}' failed. All previously completed outputs have been preserved. Adjust parameters or input data and click Retry Failed Step.`;
      recoveryHintAr = `فشلت الخطوة '${step.toolName}'. تم الاحتفاظ بجميع النتائج المكتملة السابقة. عدّل المعلمات أو البيانات واضغط إعادة محاولة الخطوة الفاشلة.`;
      toolTrace.push({
        stepId: step.stepId,
        toolName: step.toolName,
        capability: step.capability,
        status: 'failed',
        startedAt,
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
        inputSummary: { stepId: step.stepId },
        outputRef: 'none',
        summaryEn: `Failed: ${msg}`,
        summaryAr: `فشل التنفيذ: ${msg}`,
        warnings: [],
        error: msg,
        recoveryHintEn,
        recoveryHintAr,
      });
      break;
    }
  }

  // Step 6: Scientific Review (runs even on partial execution so completed outputs are audited!)
  const tRev = performance.now();
  const review = reviewWorkflowOutputs(plan, outputs, toolTrace);
  toolTrace.push({
    stepId: 'step-review',
    toolName: 'review_scientific_results',
    capability: 'scientific_reviewer',
    status: 'completed',
    startedAt: new Date().toISOString(),
    durationMs: Math.max(1, Math.round(performance.now() - tRev)),
    inputSummary: { auditedOutputs: Object.keys(outputs) },
    outputRef: 'result.review',
    summaryEn: review.summaryEn,
    summaryAr: review.summaryAr,
    warnings: [...review.calibrationSuitabilityIssues, ...review.qcAlerts],
  });

  const finalStatus: WorkflowRunResult['status'] = failedStepId
    ? 'partial_failure'
    : stopped
    ? 'stopped'
    : 'completed';

  const completedAt = new Date().toISOString();
  const timeline: WorkflowTimelineStage[] = plan.timeline.map((s) => {
    if (s.id === 'execute_workflow') {
      return {
        ...s,
        status: failedStepId ? 'failed' : stopped ? 'stopped' : 'completed',
        summaryEn: failedStepId
          ? `Failed at ${failedStepId}; earlier results preserved`
          : stopped
          ? 'Stopped by user; completed steps preserved'
          : `${toolTrace.filter((t) => t.status === 'completed').length} operations completed deterministically`,
        summaryAr: failedStepId
          ? `فشل عند ${failedStepId} مع حفظ النتائج المكتملة`
          : stopped
          ? 'أوقف بواسطة المستخدم مع حفظ الخطوات المكتملة'
          : `اكتملت ${toolTrace.filter((t) => t.status === 'completed').length} عملية بشكل حتمي`,
        updatedAt: completedAt,
      };
    }
    if (s.id === 'scientific_review') {
      return {
        ...s,
        status: review.validityStatus === 'invalid_or_out_of_control' ? 'warning' : 'completed',
        summaryEn: review.validityStatus.replace(/_/g, ' '),
        summaryAr: review.scientificallyValid ? 'صالح علمياً مع ملاحظات' : 'يتطلب مراجعة المحلل',
        updatedAt: completedAt,
      };
    }
    if (s.id === 'present_results') {
      return {
        ...s,
        status: 'completed',
        summaryEn: `${review.conclusions.length} evidence-linked conclusion(s) ready`,
        summaryAr: `${review.conclusions.length} استنتاج مرتبط بالأدلة جاهز`,
        updatedAt: completedAt,
      };
    }
    if (s.id === 'generate_report') {
      return {
        ...s,
        status: 'awaiting_approval',
        summaryEn: 'Awaiting explicit approval to generate PDF report',
        summaryAr: 'بانتظار الموافقة الصريحة لإنشاء تقرير PDF',
        updatedAt: completedAt,
      };
    }
    return s;
  });

  const executiveSummaryEn = [
    `ChromAI Lab Workflow Agent (${plan.runId}) ${finalStatus === 'completed' ? 'completed' : finalStatus.replace('_', ' ')} for "${plan.dataQuality.datasetName}".`,
    outputs.chromatogram
      ? `Chromatography: ${outputs.chromatogram.peaks.length} accepted peak(s), Total Area = ${outputs.chromatogram.totalArea.toFixed(3)}.`
      : null,
    outputs.calibration
      ? `Quantitation (${outputs.calibration.result.method}): R² = ${outputs.calibration.result.rSquared.toFixed(5)}, LOD = ${outputs.calibration.result.lod?.toFixed(4) ?? 'N/A'}, LOQ = ${outputs.calibration.result.loq?.toFixed(4) ?? 'N/A'}.`
      : null,
    outputs.spectrum
      ? `Spectroscopy (${outputs.spectrum.processed.raw.technique}): ${outputs.spectrum.processed.peaks.length} band(s) detected.`
      : null,
    outputs.qc
      ? `Quality Control: ${outputs.qc.overallStatus.toUpperCase()} (${outputs.qc.violations.length} alert(s)).`
      : null,
    `Scientific Review: ${review.summaryEn}`,
  ]
    .filter(Boolean)
    .join(' ');

  const executiveSummaryAr = [
    `وكيل سير العمل المخبري (${plan.runId}) — العينة "${plan.dataQuality.datasetName}".`,
    outputs.chromatogram
      ? `الكروماتوغرافيا: ${outputs.chromatogram.peaks.length} قمة مقبولة، المساحة الكلية = ${outputs.chromatogram.totalArea.toFixed(3)}.`
      : null,
    outputs.calibration
      ? `التحليل الكمي: R² = ${outputs.calibration.result.rSquared.toFixed(5)}، حد الكشف LOD = ${outputs.calibration.result.lod?.toFixed(4) ?? 'غير متاح'}.`
      : null,
    outputs.qc ? `ضبط الجودة: ${outputs.qc.overallStatus} (${outputs.qc.violations.length} تنبيه).` : null,
    `المراجعة العلمية: ${review.summaryAr}`,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    runId: plan.runId,
    completedAt,
    status: finalStatus,
    approvalVerified: true,
    timeline,
    toolTrace,
    outputs,
    review,
    executiveSummaryEn,
    executiveSummaryAr,
    error: failureError,
    failedStepId,
    recoveryInstructionsEn: recoveryHintEn,
    recoveryInstructionsAr: recoveryHintAr,
  };
}
