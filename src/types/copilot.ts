export interface CopilotStructuredData {
  summaryAnswer: string;
  measuredValuesUsed: string[];
  calculationStepsAudited: string[];
  possibleCauses: string[];
  verificationExperiments: string[];
  confidenceAndUncertainty: string;
  citedPeakIds: string[];
  suggestedFollowUps: string[];
}

export interface SpectralContextSnapshot {
  spectrumId: string;
  name: string;
  technique: string;
  xUnit: string;
  yUnit: string;
  peakCount: number;
  majorPeaks: Array<{ position: number; intensity: number; assignment?: string }>;
  topLibraryMatch?: { name: string; score: number } | null;
}

export interface PinnedLabContext {
  contextVersion: number;
  capturedAt: string;
  sourceSection: string;
  chromatogram: {
    id: string;
    name: string;
    instrument: string;
    detector: string;
    timeUnit: string;
    signalUnit: string;
    peakCount: number;
    baselineNoise: number;
    maxSignal: number;
    integrationParams?: {
      smoothingWindow?: number;
      baselineMethod?: string;
      minPeakHeight?: number;
      minPeakWidth?: number;
      signalToNoiseThreshold?: number;
    };
    peaks: Array<{
      id: string;
      name: string;
      rt: number;
      area: number;
      areaPercent: number;
      height: number;
      asymmetry: number;
      platesN: number;
      resolutionRs: number | null;
      snr: number;
    }>;
  } | null;
  calibration: {
    analyteName: string;
    unit: string;
    regressionModel: string;
    rSquared: number;
    slope: number;
    intercept: number;
    lod: number;
    loq: number;
    standardCount: number;
    qcAlertCount: number;
  } | null;
  unknowns: Array<{
    sampleName: string;
    measuredArea: number;
    dilutionFactor: number;
    calculatedConc: number | null;
    withinCalibrationRange: boolean;
  }>;
  qc: {
    status: string;
    alertCount: number;
    summary: string;
    metricsSummary?: string;
  } | null;
  validationSummary: {
    methodName?: string;
    passedChecks?: number;
    totalChecks?: number;
    status?: string;
  } | null;
  spectral: SpectralContextSnapshot | null;
  molecular: {
    activeCompound: {
      name: string;
      formula: string;
      molecularWeight: number;
      smiles: string;
      inchikey: string;
      pubchemCid: number | null;
      logP: number | null;
      tpsa: number | null;
      hbd: number;
      hba: number;
      matchConfidence: string;
      isEstimated: boolean;
      sourceDatabase: string;
      functionalGroups: string[];
    } | null;
    peakLinks: Array<{
      peakId: string;
      peakName: string;
      retentionTime: number;
      compoundName: string;
      formula: string;
      molecularWeight: number;
      matchConfidence: string;
    }>;
  };
  linkedReports: Array<{
    id: string;
    title: string;
    createdAt?: string;
  }>;
  recentOperations: string[];
}

export interface CopilotMessageRecord {
  id: string;
  conversationId: string;
  clientMessageId?: string | null;
  seq: number;
  role: 'user' | 'assistant';
  text: string;
  structured?: CopilotStructuredData | null;
  contextSnapshotRef?: string | null;
  timestamp: string;
  deliveryState?: 'saved' | 'saving' | 'failed';
}

export interface CopilotConversationSummary {
  id: string;
  title: string;
  status: 'active' | 'archived';
  language: string;
  pinnedContext: PinnedLabContext;
  messageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface CopilotConversationDetail extends CopilotConversationSummary {
  messages: CopilotMessageRecord[];
}

export type CopilotSaveState = 'idle' | 'saving' | 'saved' | 'error';
