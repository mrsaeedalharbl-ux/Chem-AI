export type TechniqueCode = 'GC' | 'HPLC' | 'IC' | 'CE' | string;

export type SampleRole = 'blank' | 'standard' | 'sample' | 'qc';

export type SmoothingMethod =
  | 'none'
  | 'moving-average'
  | 'savitzky-golay'
  | 'median'
  | 'gaussian';

export type BaselineMethod =
  | 'none'
  | 'als'
  | 'polynomial'
  | 'linear-drift'
  | 'adaptive-local';

export type NoiseEstimationMethod =
  | 'auto-robust'
  | 'mad-diff'
  | 'peak-free-mad'
  | 'windowed-mad';

export type DuplicateTimestampStrategy = 'average' | 'keep-first' | 'keep-last' | 'median';

export type ProcessingProfileId = 'sensitive' | 'balanced' | 'strict' | 'custom';

export type ThresholdMode = 'relative' | 'absolute' | 'hybrid';

export type PeakClassification =
  | 'confirmed'
  | 'low-snr'
  | 'noise'
  | 'shoulder'
  | 'overlapping'
  | 'saturated'
  | 'uncertain';

export type NormalizationMethod = 'none' | 'minmax' | 'zscore' | 'area';

export type IntegrationMethod =
  | 'automatic'
  | 'baseline-to-baseline'
  | 'valley-to-valley'
  | 'tangential-skimming'
  | 'manual';

export interface DetectorProfile {
  id: string;
  name: string;
  nameAr: string;
  code: string;
  defaultUnit: string;
  description: string;
  descriptionAr: string;
}

export interface InstrumentProfile {
  id: string;
  manufacturer: string;
  model: string;
  technique: TechniqueCode;
  techniqueLabel: string;
  techniqueLabelAr: string;
  defaultColumnLengthCm: number;
  defaultTimeUnit: 'min' | 's';
  detectors: DetectorProfile[];
  supportedImportFormats: string[];
  isCustom?: boolean;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  details: string;
  parameters?: Record<string, string | number | boolean>;
}

export interface DataValidationIssue {
  code:
    | 'NAN_VALUES'
    | 'INFINITY_VALUES'
    | 'DUPLICATE_TIMESTAMPS'
    | 'NON_MONOTONIC_TIME'
    | 'IRREGULAR_SAMPLING'
    | 'NEGATIVE_SIGNALS'
    | 'DETECTOR_SATURATION_RAW'
    | 'SPARSE_DATA';
  severity: 'info' | 'warning' | 'critical';
  messageEn: string;
  messageAr: string;
  count?: number;
}

export interface DataValidationReport {
  originalRowCount: number;
  validPointCount: number;
  nanCount: number;
  infinityCount: number;
  nonNumericCount: number;
  duplicateTimestampCount: number;
  duplicateStrategy: DuplicateTimestampStrategy;
  isMonotonicOriginal: boolean;
  wasSortedByTime: boolean;
  irregularSamplingDetected: boolean;
  medianDt: number;
  minDt: number;
  maxDt: number;
  samplingRateHzEstimate: number;
  samplingCvPercent: number;
  negativeSignalCount: number;
  minSignal: number;
  maxSignal: number;
  saturationPlateauPoints: number;
  originalRowIndices?: number[];
  issues: DataValidationIssue[];
}

export interface NoiseAnalysisReport {
  methodUsed: NoiseEstimationMethod;
  noiseRms: number;
  rawNoiseMad: number;
  diffNoiseMad: number;
  windowedBaselineNoise: number;
  peakFreeRegionFraction: number;
  peakFreeWindowCount: number;
  totalWindowCount: number;
  peaksDominateSignal: boolean;
  estimatedBaselineDriftPercent: number;
  notes: string;
}

export interface RawChromatogram {
  id: string;
  name: string;
  sampleRole: SampleRole;
  instrumentId: string;
  detectorId: string;
  technique: TechniqueCode;
  timeUnit: 'min' | 's';
  signalUnit: string;
  times: readonly number[];
  signals: readonly number[];
  sourceFormat: string;
  isSynthetic: boolean;
  isImageApproximate: boolean;
  syntheticNote?: string;
  createdAt: string;
  columnLengthCm: number;
  voidTime?: number;
  metadata?: Record<string, string>;
  validationReport?: DataValidationReport;
  originalRowIndices?: readonly number[];
}

export interface ProcessingParams {
  profileId?: ProcessingProfileId;
  noiseMethod?: NoiseEstimationMethod;
  smoothingMethod: SmoothingMethod;
  smoothingWindow: number;
  sgPolynomialOrder: 2 | 3;
  smoothingStrength?: number;
  baselineMethod: BaselineMethod;
  alsLambda: number;
  alsP: number;
  polyDegree: number;
  adaptiveBaselineWindow?: number;
  driftCorrection: boolean;
  normalization: NormalizationMethod;
  thresholdMode?: ThresholdMode;
  snrThreshold: number;
  minPeakHeightPercent: number;
  minPeakHeightAbs?: number;
  minPeakProminencePercent: number;
  minPeakProminenceAbs?: number;
  minPeakWidth: number;
  maxPeakWidth?: number | null;
  minPeakDistance?: number;
  useDerivativeDetection?: boolean;
  classificationSensitivity?: 'sensitive' | 'balanced' | 'strict';
  integrationMethod: IntegrationMethod;
  restoredCandidateIds?: string[];
  rejectedPeakIds?: string[];
}

export interface ManualPeakOverride {
  peakId: string;
  startTime: number;
  endTime: number;
  integrationMode?: IntegrationMethod;
  label?: string;
}

export type PeakFlag =
  | 'tailing'
  | 'fronting'
  | 'overlap'
  | 'low_snr'
  | 'saturated'
  | 'manual'
  | 'skimmed'
  | 'shoulder'
  | 'uncertain'
  | 'restored'
  | 'broad_peak'
  | 'narrow_peak'
  | 'estimated_overlap';

export interface Peak {
  id: string;
  index: number;
  label: string;
  retentionTime: number;
  area: number;
  areaPercent: number;
  height: number;
  baselineHeight?: number;
  prominence?: number;
  startTime: number;
  endTime: number;
  startIndex: number;
  endIndex: number;
  apexIndex: number;
  width: number;
  widthHalfHeight: number;
  widthBaseTangent: number;
  symmetryFactor: number;
  tailingFactor: number;
  isTailing: boolean;
  isFronting: boolean;
  snr: number;
  theoreticalPlates: number;
  hetpMm: number;
  integrationModeUsed: IntegrationMethod;
  baselineStartY: number;
  baselineEndY: number;
  isOverlapping: boolean;
  overlapGroup: number | null;
  isManual: boolean;
  isSaturated: boolean;
  classification?: PeakClassification;
  confidenceScore?: number;
  candidateId?: string;
  deconvolutionEstimated?: boolean;
  flags: PeakFlag[];
}

export interface PeakCandidate {
  id: string;
  apexIndex: number;
  retentionTime: number;
  startIndex: number;
  endIndex: number;
  startTime: number;
  endTime: number;
  height: number;
  baselineHeight: number;
  area: number;
  width: number;
  fwhm: number;
  prominence: number;
  snr: number;
  classification: PeakClassification;
  status: 'accepted' | 'rejected' | 'uncertain';
  reasons: string[];
  qualityFlags: PeakFlag[];
  confidenceScore: number;
  acceptedPeakId?: string | null;
  restoredByUser?: boolean;
}

export interface ProcessingRunAudit {
  id: string;
  version: number;
  originalFileId: string;
  sampleName: string;
  timestamp: string;
  userId: string;
  profileId: ProcessingProfileId;
  algorithms: {
    noise: NoiseEstimationMethod;
    smoothing: SmoothingMethod;
    baseline: BaselineMethod;
    integration: IntegrationMethod;
  };
  params: ProcessingParams;
  candidateCount: number;
  acceptedCount: number;
  rejectedCount: number;
  uncertainCount: number;
  manualEditsCount: number;
  finalIntegrationMethod: IntegrationMethod;
  processingTimeMs: number;
}

export type ResolutionStatus =
  | 'baseline-resolved'
  | 'acceptable'
  | 'partial-overlap'
  | 'severe-overlap';

export interface PeakPairResolution {
  peakAId: string;
  peakBId: string;
  rtA: number;
  rtB: number;
  resolution: number;
  selectivityAlpha: number | null;
  overlapRatio: number;
  status: ResolutionStatus;
}

export interface ScientificWarning {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  code: string;
  titleEn: string;
  titleAr: string;
  messageEn: string;
  messageAr: string;
  relatedPeakIds?: string[];
}

export interface ProcessedChromatogram {
  raw: RawChromatogram;
  params: ProcessingParams;
  smoothed: number[];
  baseline: number[];
  corrected: number[];
  noiseRms: number;
  noiseAnalysis?: NoiseAnalysisReport;
  validation?: DataValidationReport;
  baselineDriftSlope: number;
  baselineDriftPercent: number;
  baselineDriftDetected: boolean;
  peaks: Peak[];
  candidates?: PeakCandidate[];
  rejectedCandidates?: PeakCandidate[];
  uncertainCandidates?: PeakCandidate[];
  totalRawMaximaCount?: number;
  totalRejectedCount?: number;
  totalUncertainCount?: number;
  resolutions: PeakPairResolution[];
  totalArea: number;
  areaDenominatorNote?: string;
  smoothingDistortionWarning?: string | null;
  processingTimeMs?: number;
  warnings: ScientificWarning[];
}

export type QuantitativeMethod = 'external-standard' | 'internal-standard' | 'standard-addition';
export type WeightingScheme = 'none' | '1/x' | '1/x2';

export interface CalibrationPoint {
  id: string;
  label: string;
  concentration: number;
  response: number;
  internalStdResponse?: number;
  enabled: boolean;
}

export interface CalibrationOutlier {
  id: string;
  label?: string;
  concentration: number;
  standardizedResidual: number;
  reason: string;
}

export interface CalibrationResult {
  method: QuantitativeMethod;
  weighting: WeightingScheme;
  slope: number;
  intercept: number;
  rSquared: number;
  correlationR: number;
  standardErrorY: number;
  standardErrorSlope: number;
  standardErrorIntercept: number;
  equation: string;
  pointsUsed: number;
  meanX?: number;
  meanY?: number;
  sxx?: number;
  residuals: {
    id: string;
    concentration: number;
    observedY: number;
    predictedY: number;
    residual: number;
    standardizedResidual?: number;
    percentError: number | null;
    isOutlier?: boolean;
  }[];
  outliers?: CalibrationOutlier[];
  qcLinearityPass?: boolean;
  lod: number | null;
  loq: number | null;
  lodLoqMethodology: string;
  lodLoqSource?: 'blank-measured' | 'regression-estimated' | 'unavailable';
  lodLoqValid: boolean;
  lodLoqReason: string;
  standardAdditionConcentration: number | null;
}

export interface UnknownSampleEntry {
  id: string;
  name: string;
  response: number;
  internalStdResponse?: number;
  dilutionFactor: number;
  knownSpikeConcentration?: number;
}

export interface UnknownQuantResult {
  id: string;
  name: string;
  calculatedConcentration: number | null;
  uncertainty95?: number | null;
  recoveryPercent: number | null;
  recoveryPass?: boolean | null;
  withinCalibrationRange: boolean;
  warning?: string;
}

export interface ReplicateStats {
  count: number;
  mean: number;
  standardDeviation: number;
  rsdPercent: number | null;
}

export interface ValidationTestResult {
  id: string;
  category: string;
  nameEn: string;
  nameAr: string;
  passed: boolean;
  expectedSummary: string;
  measuredSummary: string;
  relativeErrorPercent: number;
  details: string;
}

export interface SavedAnalysisRecord {
  id: string;
  name: string;
  raw: RawChromatogram;
  params: ProcessingParams;
  manualOverrides: ManualPeakOverride[];
  auditLog: AuditEntry[];
  aiSummary?: string;
  savedAt: string;
}

export interface GeneratedReportRecord {
  reportId: string;
  title: string;
  sampleName: string;
  instrumentLabel: string;
  language: 'en' | 'ar';
  generatedAt: string;
  peakCount: number;
  fileSizeBytes: number;
}

export type QcWestgardRuleCode = '1-2s' | '1-3s' | '2-2s' | 'R-4s' | '4-1s' | '10-x';

export interface QcMeasurement {
  id: string;
  runLabel: string;
  timestamp: string;
  parameterName: string;
  value: number;
  unit: string;
  analyst?: string;
  isSynthetic?: boolean;
  notes?: string;
}

export interface QcRuleViolation {
  measurementId: string;
  runLabel: string;
  rule: QcWestgardRuleCode;
  severity: 'warning' | 'reject';
  zScore: number;
  messageEn: string;
  messageAr: string;
}

export interface QcEvaluatedPoint extends QcMeasurement {
  zScore: number;
  status: 'in-control' | 'warning' | 'out-of-control';
  triggeredRules: QcWestgardRuleCode[];
}

export interface QcEvaluationResult {
  targetMean: number;
  targetSd: number;
  measuredMean: number;
  measuredSd: number;
  cvPercent: number | null;
  ucl3: number;
  ucl2: number;
  ucl1: number;
  lcl1: number;
  lcl2: number;
  lcl3: number;
  points: QcEvaluatedPoint[];
  violations: QcRuleViolation[];
  overallStatus: 'in-control' | 'warning' | 'out-of-control';
}
