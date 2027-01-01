import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Brain,
  Check,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  Layers,
  RotateCcw,
  Search,
  Sliders,
  Undo2,
  X,
} from 'lucide-react';
import { ChromatogramIcon, PeakIntegrationIcon } from './ui/ScientificIcons';
import {
  buildProfileParams,
  processChromatogram,
  PROCESSING_PROFILES,
} from '../engine/peakEngine';
import { compareBaselineModels } from '../engine/signalProcessing';
import { DEFAULT_PROCESSING_PARAMS } from '../engine/instruments';
import {
  BaselineMethod,
  IntegrationMethod,
  ManualPeakOverride,
  NoiseEstimationMethod,
  NormalizationMethod,
  Peak,
  PeakCandidate,
  PeakClassification,
  ProcessedChromatogram,
  ProcessingParams,
  ProcessingProfileId,
  ProcessingRunAudit,
  SmoothingMethod,
  ThresholdMode,
} from '../engine/types';
import { Language, TRANSLATIONS } from '../i18n/translations';
import { buildXlsxUint8Array } from '../utils/safeXlsx';
import { ChromatogramChart } from './ChromatogramChart';
import { InfoTooltip } from './InfoTooltip';
import { PeakCompoundPanel } from './molecular/PeakCompoundPanel';
import { MolecularCompoundRecord, PeakCompoundLink } from '../engine/molecularTypes';

interface ChromatogramWorkspaceViewProps {
  mode: 'viewer' | 'peaks' | 'integration';
  language: Language;
  processed: ProcessedChromatogram;
  params: ProcessingParams;
  manualOverrides: ManualPeakOverride[];
  selectedPeakId: string | null;
  onSelectPeak: (peakId: string | null) => void;
  onChangeParams: (next: ProcessingParams, reason: string) => void;
  onUpdateManualOverride: (override: ManualPeakOverride) => void;
  onResetManualOverride: (peakId: string) => void;
  onAskAiAboutPeak: (peakId: string) => void;
  peakLinks?: Record<string, PeakCompoundLink>;
  onSavePeakLink?: (link: PeakCompoundLink) => void;
  onClearPeakLink?: (datasetId: string, peakId: string) => void;
  onOpenInMolecularStudio?: (compound: MolecularCompoundRecord, peakId: string) => void;
  onNotify?: (variant: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

type SortKey = 'rt' | 'area' | 'areaPct' | 'height' | 'prominence' | 'width' | 'fwhm' | 'snr';

const CLASSIFICATION_STYLES: Record<PeakClassification, string> = {
  confirmed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  overlapping: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  'low-snr': 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  shoulder: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  saturated: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  uncertain: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
  noise: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ChromatogramWorkspaceView: React.FC<ChromatogramWorkspaceViewProps> = ({
  mode,
  language,
  processed,
  params,
  manualOverrides,
  selectedPeakId,
  onSelectPeak,
  onChangeParams,
  onUpdateManualOverride,
  onResetManualOverride,
  onAskAiAboutPeak,
  peakLinks,
  onSavePeakLink,
  onClearPeakLink,
  onOpenInMolecularStudio,
  onNotify,
}) => {
  const t = TRANSLATIONS[language];
  const isAr = language === 'ar';
  const selectedPeak =
    processed.peaks.find((p) => p.id === selectedPeakId) ?? processed.peaks[0] ?? null;

  const [manualStart, setManualStart] = useState<string>('');
  const [manualEnd, setManualEnd] = useState<string>('');
  const [peakLabelInput, setPeakLabelInput] = useState<string>('');

  // Preview-Before-Apply staging workflow with debounced computation for large files
  const [previewMode, setPreviewMode] = useState<boolean>(true);
  const [draftParams, setDraftParams] = useState<ProcessingParams | null>(null);
  const [debouncedDraftParams, setDebouncedDraftParams] = useState<ProcessingParams | null>(null);
  const [draftReason, setDraftReason] = useState<string>('');

  // Baseline comparison drawer
  const [showBaselineCompare, setShowBaselineCompare] = useState<boolean>(false);

  // Table view, classification filter, search, sorting
  const [tableScope, setTableScope] = useState<'accepted' | 'all-candidates'>('accepted');
  const [classFilter, setClassFilter] = useState<'all' | PeakClassification>('all');
  const [peakSearch, setPeakSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('rt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [highlightedCandidate, setHighlightedCandidate] = useState<PeakCandidate | null>(null);

  // Processing Run Audit & Reproducibility History (versioned per chromatogram)
  const [auditHistory, setAuditHistory] = useState<ProcessingRunAudit[]>([]);
  const [showAuditHistory, setShowAuditHistory] = useState<boolean>(false);

  useEffect(() => {
    setDraftParams(null);
    setDebouncedDraftParams(null);
    setDraftReason('');
    setHighlightedCandidate(null);
    setShowBaselineCompare(false);
    // Record initial baseline run entry for reproducibility
    setAuditHistory([
      {
        id: `run-v1-${Date.now()}`,
        version: 1,
        originalFileId: processed.raw.id,
        sampleName: processed.raw.name,
        timestamp: new Date().toISOString(),
        userId: 'active-analyst',
        profileId: params.profileId ?? 'balanced',
        algorithms: {
          noise: params.noiseMethod ?? 'auto-robust',
          smoothing: params.smoothingMethod,
          baseline: params.baselineMethod,
          integration: params.integrationMethod,
        },
        params: { ...params },
        candidateCount:
          processed.peaks.length +
          (processed.totalRejectedCount ?? 0) +
          (processed.totalUncertainCount ?? 0),
        acceptedCount: processed.peaks.length,
        rejectedCount: processed.totalRejectedCount ?? 0,
        uncertainCount: processed.totalUncertainCount ?? 0,
        manualEditsCount: manualOverrides.length,
        finalIntegrationMethod: params.integrationMethod,
        processingTimeMs: processed.processingTimeMs ?? 0,
      },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed.raw.id]);

  // Debounce draft parameter preview computation on large files (> 4,000 points)
  useEffect(() => {
    if (!draftParams) {
      setDebouncedDraftParams(null);
      return;
    }
    const delay = processed.raw.times.length > 4000 ? 120 : 15;
    const timer = window.setTimeout(() => {
      setDebouncedDraftParams(draftParams);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [draftParams, processed.raw.times.length]);

  const effectiveParams = draftParams ?? params;

  const previewProcessed = useMemo(() => {
    if (!debouncedDraftParams) return null;
    return processChromatogram(processed.raw, debouncedDraftParams, manualOverrides);
  }, [debouncedDraftParams, processed.raw, manualOverrides]);

  const baselineComparisons = useMemo(() => {
    if (!showBaselineCompare) return [];
    const target = previewProcessed ?? processed;
    return compareBaselineModels(
      processed.raw.times,
      target.smoothed,
      effectiveParams.alsLambda,
      effectiveParams.alsP,
      effectiveParams.polyDegree,
      effectiveParams.adaptiveBaselineWindow ?? 0.14
    );
  }, [
    showBaselineCompare,
    previewProcessed,
    processed,
    effectiveParams.alsLambda,
    effectiveParams.alsP,
    effectiveParams.polyDegree,
    effectiveParams.adaptiveBaselineWindow,
  ]);

  const commitParamsWithAudit = (next: ProcessingParams, reason: string) => {
    const computed = processChromatogram(processed.raw, next, manualOverrides);
    onChangeParams(next, reason);
    setAuditHistory((prev) => {
      const nextVersion = (prev[0]?.version ?? 0) + 1;
      const entry: ProcessingRunAudit = {
        id: `run-v${nextVersion}-${Date.now()}`,
        version: nextVersion,
        originalFileId: processed.raw.id,
        sampleName: processed.raw.name,
        timestamp: new Date().toISOString(),
        userId: 'active-analyst',
        profileId: next.profileId ?? 'custom',
        algorithms: {
          noise: next.noiseMethod ?? 'auto-robust',
          smoothing: next.smoothingMethod,
          baseline: next.baselineMethod,
          integration: next.integrationMethod,
        },
        params: { ...next },
        candidateCount:
          computed.peaks.length +
          (computed.totalRejectedCount ?? 0) +
          (computed.totalUncertainCount ?? 0),
        acceptedCount: computed.peaks.length,
        rejectedCount: computed.totalRejectedCount ?? 0,
        uncertainCount: computed.totalUncertainCount ?? 0,
        manualEditsCount: manualOverrides.length,
        finalIntegrationMethod: next.integrationMethod,
        processingTimeMs: computed.processingTimeMs ?? 0,
      };
      return [entry, ...prev.slice(0, 24)];
    });
  };

  const updateDspParam = (next: ProcessingParams, reason: string, markCustom = true) => {
    const updated: ProcessingParams = markCustom ? { ...next, profileId: 'custom' } : next;
    if (previewMode && mode === 'peaks') {
      setDraftParams(updated);
      setDraftReason(reason);
    } else {
      commitParamsWithAudit(updated, reason);
    }
  };

  const handleSelectProfile = (profileId: Exclude<ProcessingProfileId, 'custom'>) => {
    const next = buildProfileParams(profileId, effectiveParams, processed.raw.timeUnit);
    updateDspParam(next, `Applied starting profile: ${PROCESSING_PROFILES[profileId].nameEn}`, false);
  };

  const handleResetProcessing = () => {
    const scale = processed.raw.timeUnit === 's' ? 60 : 1;
    const resetParams: ProcessingParams = {
      ...DEFAULT_PROCESSING_PARAMS,
      minPeakWidth: DEFAULT_PROCESSING_PARAMS.minPeakWidth * scale,
      minPeakDistance: (DEFAULT_PROCESSING_PARAMS.minPeakDistance ?? 0.05) * scale,
      restoredCandidateIds: [],
      rejectedPeakIds: [],
    };
    setDraftParams(null);
    setDebouncedDraftParams(null);
    setDraftReason('');
    commitParamsWithAudit(resetParams, 'Reset processing parameters to Balanced defaults');
    onNotify?.(
      'info',
      isAr ? 'تمت إعادة ضبط المعالجة' : 'Processing Reset',
      isAr ? 'البيانات الخام محفوظة دون تغيير.' : 'Restored Balanced defaults; raw signal untouched.'
    );
  };

  const handleApplyDraft = () => {
    if (!draftParams) return;
    commitParamsWithAudit(
      draftParams,
      draftReason || 'Applied previewed signal processing parameters'
    );
    setDraftParams(null);
    setDebouncedDraftParams(null);
    setDraftReason('');
    onNotify?.(
      'success',
      isAr ? 'تم تطبيق إعدادات المعالجة' : 'Processing Changes Applied',
      isAr ? 'تم الحفاظ على البيانات الخام دون تعديل وتسجيل النسخة في سجل التدقيق.' : 'Original raw signal preserved unmodified and run logged.'
    );
  };

  const handleRestoreCandidate = (candidate: PeakCandidate) => {
    const currentRestored = new Set(params.restoredCandidateIds ?? []);
    const currentRejected = new Set(params.rejectedPeakIds ?? []);
    currentRestored.add(candidate.id);
    currentRejected.delete(candidate.id);
    commitParamsWithAudit(
      {
        ...params,
        restoredCandidateIds: Array.from(currentRestored),
        rejectedPeakIds: Array.from(currentRejected),
      },
      `Analyst restored candidate at RT=${candidate.retentionTime.toFixed(3)} ${processed.raw.timeUnit}`
    );
    onNotify?.(
      'success',
      isAr ? 'تمت استعادة المرشح كقمة مقبولة' : 'Candidate Restored',
      `RT = ${candidate.retentionTime.toFixed(3)} ${processed.raw.timeUnit}`
    );
  };

  const handleRejectPeak = (peak: Peak) => {
    if (!peak.candidateId) return;
    const currentRestored = new Set(params.restoredCandidateIds ?? []);
    const currentRejected = new Set(params.rejectedPeakIds ?? []);
    currentRestored.delete(peak.candidateId);
    currentRejected.add(peak.candidateId);
    commitParamsWithAudit(
      {
        ...params,
        restoredCandidateIds: Array.from(currentRestored),
        rejectedPeakIds: Array.from(currentRejected),
      },
      `Analyst rejected peak ${peak.id} at RT=${peak.retentionTime.toFixed(3)} ${processed.raw.timeUnit}`
    );
    onNotify?.(
      'info',
      isAr ? 'تم استبعاد القمة من الجدول المقبول' : 'Peak Rejected by Analyst',
      `${peak.id} (RT = ${peak.retentionTime.toFixed(3)} ${processed.raw.timeUnit})`
    );
  };

  useEffect(() => {
    if (selectedPeak) {
      setManualStart(selectedPeak.startTime.toFixed(3));
      setManualEnd(selectedPeak.endTime.toFixed(3));
      setPeakLabelInput(selectedPeak.label);
    }
  }, [selectedPeak?.id, selectedPeak?.startTime, selectedPeak?.endTime, selectedPeak?.label]);

  const handleApplyManual = () => {
    if (!selectedPeak) return;
    const s = Number(manualStart);
    const e = Number(manualEnd);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s + 0.01) return;
    onUpdateManualOverride({
      peakId: selectedPeak.id,
      startTime: s,
      endTime: e,
      integrationMode: 'manual',
      label: peakLabelInput.trim() || selectedPeak.label,
    });
  };

  const hasManualOverride = selectedPeak
    ? manualOverrides.some((m) => m.peakId === selectedPeak.id)
    : false;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'rt' ? 'asc' : 'desc');
    }
  };

  // Filtered & sorted accepted peaks
  const sortedPeaks = useMemo(() => {
    const q = peakSearch.trim().toLowerCase();
    const filtered = processed.peaks.filter((p) => {
      if (classFilter !== 'all' && (p.classification ?? 'confirmed') !== classFilter) return false;
      if (!q) return true;
      const linkedName = peakLinks?.[`${processed.raw.id}::${p.id}`]?.compound?.name ?? '';
      return (
        p.id.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        linkedName.toLowerCase().includes(q) ||
        p.retentionTime.toFixed(3).includes(q) ||
        (p.classification ?? 'confirmed').toLowerCase().includes(q) ||
        p.flags.some((f) => f.toLowerCase().includes(q))
      );
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (sortKey) {
        case 'area':
          return (a.area - b.area) * mult;
        case 'areaPct':
          return (a.areaPercent - b.areaPercent) * mult;
        case 'height':
          return (a.height - b.height) * mult;
        case 'prominence':
          return ((a.prominence ?? 0) - (b.prominence ?? 0)) * mult;
        case 'width':
          return (a.width - b.width) * mult;
        case 'fwhm':
          return (a.widthHalfHeight - b.widthHalfHeight) * mult;
        case 'snr':
          return (a.snr - b.snr) * mult;
        case 'rt':
        default:
          return (a.retentionTime - b.retentionTime) * mult;
      }
    });
    return filtered;
  }, [processed.peaks, processed.raw.id, peakLinks, peakSearch, classFilter, sortKey, sortDir]);

  // Filtered & sorted all candidates (accepted + uncertain + rejected pool)
  const sortedCandidates = useMemo(() => {
    const base = processed.candidates ?? [];
    const q = peakSearch.trim().toLowerCase();
    const filtered = base.filter((c) => {
      if (classFilter !== 'all' && c.classification !== classFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        (c.acceptedPeakId?.toLowerCase().includes(q) ?? false) ||
        c.retentionTime.toFixed(3).includes(q) ||
        c.classification.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q) ||
        c.reasons.some((r) => r.toLowerCase().includes(q))
      );
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (sortKey) {
        case 'area':
          return (a.area - b.area) * mult;
        case 'height':
          return (a.height - b.height) * mult;
        case 'prominence':
          return (a.prominence - b.prominence) * mult;
        case 'width':
          return (a.width - b.width) * mult;
        case 'fwhm':
          return (a.fwhm - b.fwhm) * mult;
        case 'snr':
          return (a.snr - b.snr) * mult;
        case 'rt':
        default:
          return (a.retentionTime - b.retentionTime) * mult;
      }
    });
    return filtered;
  }, [processed.candidates, classFilter, sortKey, sortDir]);

  const handleExportPeakTableCsv = () => {
    const headers = [
      'Peak_ID',
      'Label',
      `RT_${processed.raw.timeUnit}`,
      `Start_${processed.raw.timeUnit}`,
      `End_${processed.raw.timeUnit}`,
      `Width_${processed.raw.timeUnit}`,
      `FWHM_${processed.raw.timeUnit}`,
      `Height_${processed.raw.signalUnit}`,
      `Baseline_Height`,
      'Prominence',
      'Area',
      'Area_Percent',
      'SNR',
      'USP_Tailing_Tf',
      'Symmetry_As',
      'Plates_N',
      'Classification',
      'Confidence',
      'Integration_Mode',
      'Quality_Flags',
    ];
    const rows = sortedPeaks.map((p) =>
      [
        p.id,
        `"${p.label.replace(/"/g, '""')}"`,
        p.retentionTime.toFixed(4),
        p.startTime.toFixed(4),
        p.endTime.toFixed(4),
        p.width.toFixed(4),
        p.widthHalfHeight.toFixed(4),
        p.height.toFixed(4),
        (p.baselineHeight ?? 0).toFixed(4),
        (p.prominence ?? 0).toFixed(4),
        p.area.toFixed(4),
        p.areaPercent.toFixed(2),
        p.snr.toFixed(2),
        p.tailingFactor.toFixed(3),
        p.symmetryFactor.toFixed(3),
        Math.round(p.theoreticalPlates),
        p.classification ?? 'confirmed',
        ((p.confidenceScore ?? 0.9) * 100).toFixed(0) + '%',
        p.integrationModeUsed,
        `"${p.flags.join('; ')}"`,
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const safeName = processed.raw.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `ChromAI_Peaks_${safeName}.csv`);
    onNotify?.('success', isAr ? 'تم تصدير جدول القمم (CSV)' : 'Peak Table Exported (CSV)');
  };

  const handleExportPeakTableXlsx = () => {
    const sheetRows: unknown[][] = [
      [
        'Peak_ID',
        'Label',
        `RT_${processed.raw.timeUnit}`,
        'Start_Time',
        'End_Time',
        'Width',
        'FWHM',
        'Height',
        'Baseline_Height',
        'Prominence',
        'Area',
        'Area_Percent',
        'SNR',
        'USP_Tf',
        'Symmetry_As',
        'Plates_N',
        'Classification',
        'Confidence_Pct',
        'Integration_Mode',
        'Quality_Flags',
      ],
      ...sortedPeaks.map((p) => [
        p.id,
        p.label,
        Number(p.retentionTime.toFixed(4)),
        Number(p.startTime.toFixed(4)),
        Number(p.endTime.toFixed(4)),
        Number(p.width.toFixed(4)),
        Number(p.widthHalfHeight.toFixed(4)),
        Number(p.height.toFixed(4)),
        Number((p.baselineHeight ?? 0).toFixed(4)),
        Number((p.prominence ?? 0).toFixed(4)),
        Number(p.area.toFixed(4)),
        Number(p.areaPercent.toFixed(2)),
        Number(p.snr.toFixed(2)),
        Number(p.tailingFactor.toFixed(3)),
        Number(p.symmetryFactor.toFixed(3)),
        Math.round(p.theoreticalPlates),
        p.classification ?? 'confirmed',
        Math.round((p.confidenceScore ?? 0.9) * 100),
        p.integrationModeUsed,
        p.flags.join(', '),
      ]),
    ];
    const bytes = buildXlsxUint8Array([{ name: 'PeakAnalysis', rows: sheetRows }]);
    const safeName = processed.raw.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
    downloadBlob(
      new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `ChromAI_Peaks_${safeName}.xlsx`
    );
    onNotify?.('success', isAr ? 'تم تصدير جدول القمم (Excel)' : 'Peak Table Exported (Excel)');
  };

  const activeStats = previewProcessed ?? processed;

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0B1526] text-sky-400 dark:bg-sky-950/70 dark:text-sky-300 border border-[#1D3252] dark:border-sky-900/60 flex items-center justify-center shrink-0 mt-0.5">
            {mode === 'integration' ? (
              <PeakIntegrationIcon className="w-4.5 h-4.5" />
            ) : (
              <ChromatogramIcon className="w-4.5 h-4.5" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {mode === 'viewer'
                ? t.nav.viewer
                : mode === 'peaks'
                ? t.nav.peaks
                : t.nav.integration}
            </h1>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-700 dark:text-slate-300">{processed.raw.name}</span>
              <span>·</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                {processed.peaks.length} {isAr ? 'مقبولة' : 'accepted'}
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {processed.totalUncertainCount ?? 0} {isAr ? 'غير مؤكدة' : 'uncertain'}
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                {processed.totalRejectedCount ?? 0} {isAr ? 'مرفوضة' : 'rejected'}
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums">
                RMS = {processed.noiseRms.toFixed(3)} {processed.raw.signalUnit}
              </span>
              {processed.processingTimeMs !== undefined && (
                <>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    {processed.processingTimeMs.toFixed(1)} ms ({processed.raw.times.length.toLocaleString()} pts)
                  </span>
                </>
              )}
              {processed.raw.isSynthetic && (
                <>
                  <span>·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-medium">{t.badges.synthetic}</span>
                </>
              )}
              {processed.raw.isImageApproximate && (
                <>
                  <span>·</span>
                  <span className="text-amber-700 dark:text-amber-400 font-medium">{t.badges.imageApprox}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Integration Method Quick Segmented Control */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
            {(
              [
                { id: 'automatic', en: 'Automatic', ar: 'تلقائي' },
                { id: 'baseline-to-baseline', en: 'Baseline', ar: 'خط الأساس' },
                { id: 'valley-to-valley', en: 'Valley-to-Valley', ar: 'وادي لوادي' },
                { id: 'tangential-skimming', en: 'Tangential Skim', ar: 'كشط مماسي' },
              ] as { id: IntegrationMethod; en: string; ar: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  commitParamsWithAudit(
                    { ...params, integrationMethod: opt.id },
                    `Integration method changed to ${opt.en}`
                  )
                }
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  params.integrationMethod === opt.id
                    ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {isAr ? opt.ar : opt.en}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAuditHistory((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showAuditHistory
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {isAr ? `سجل التشغيل (${auditHistory.length})` : `Run Audit (${auditHistory.length})`}
          </button>

          <button
            type="button"
            onClick={handleResetProcessing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isAr ? 'إعادة ضبط' : 'Reset Processing'}
          </button>
        </div>
      </div>

      {/* Processing Run Audit & Reproducibility Panel (collapsible) */}
      {showAuditHistory && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {isAr
                  ? 'سجل المعالجة وقابلية إعادة الإنتاج (Processing Audit & Version History)'
                  : 'Processing Run Audit & Reproducibility History'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'تُحفظ البيانات الخام دون تعديل أبداً؛ يمكنك استعادة أي إصدار معالجة سابق بدقة مطابقة.'
                  : 'Raw signal arrays remain immutable; restore any previous parameter snapshot to reproduce identical results.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAuditHistory(false)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-1.5 text-start font-medium">Ver</th>
                  <th className="px-2.5 py-1.5 text-start font-medium">Timestamp</th>
                  <th className="px-2.5 py-1.5 text-start font-medium">Profile / Algorithms</th>
                  <th className="px-2.5 py-1.5 text-end font-medium">Accepted / Uncertain / Rej</th>
                  <th className="px-2.5 py-1.5 text-end font-medium">Manual</th>
                  <th className="px-2.5 py-1.5 text-end font-medium">Time</th>
                  <th className="px-2.5 py-1.5 text-end font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {auditHistory.map((run) => (
                  <tr key={run.id}>
                    <td className="px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-400">
                      v{run.version}
                    </td>
                    <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-400">
                      {new Date(run.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-2.5 py-1.5 font-sans text-slate-700 dark:text-slate-300">
                      <span className="font-semibold uppercase text-[10px] me-1.5">{run.profileId}</span>
                      {run.algorithms.smoothing} · {run.algorithms.baseline} · {run.algorithms.noise} ·{' '}
                      {run.finalIntegrationMethod}
                    </td>
                    <td className="px-2.5 py-1.5 text-end">
                      <span className="text-emerald-700 dark:text-emerald-400">{run.acceptedCount}</span> /{' '}
                      <span className="text-amber-600">{run.uncertainCount}</span> /{' '}
                      <span className="text-rose-600">{run.rejectedCount}</span>
                    </td>
                    <td className="px-2.5 py-1.5 text-end">{run.manualEditsCount}</td>
                    <td className="px-2.5 py-1.5 text-end">{run.processingTimeMs.toFixed(1)} ms</td>
                    <td className="px-2.5 py-1.5 text-end">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftParams(null);
                          setDebouncedDraftParams(null);
                          commitParamsWithAudit(
                            { ...run.params },
                            `Reproduced processing snapshot v${run.version}`
                          );
                        }}
                        className="font-sans text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {isAr ? 'استعادة' : 'Reproduce'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Before/After Staged Preview Banner */}
      {previewProcessed && draftParams && (
        <div className="bg-violet-50 dark:bg-violet-950/35 border border-violet-200 dark:border-violet-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-violet-900 dark:text-violet-200 flex items-center gap-1.5">
              <Eye className="w-4 h-4" />
              {isAr
                ? 'وضع معاينة قبل التطبيق (مقارنة قبل / بعد)'
                : 'Before / After Processing Preview (Unapplied Changes)'}
            </div>
            <div className="font-mono tabular-nums text-violet-800 dark:text-violet-300">
              Accepted: {processed.peaks.length} → <strong>{previewProcessed.peaks.length}</strong> · Rejected:{' '}
              {processed.totalRejectedCount ?? 0} →{' '}
              <strong>{previewProcessed.totalRejectedCount ?? 0}</strong> · Noise RMS:{' '}
              {processed.noiseRms.toFixed(3)} → <strong>{previewProcessed.noiseRms.toFixed(3)}</strong> · Total Area:{' '}
              {processed.totalArea.toFixed(2)} → <strong>{previewProcessed.totalArea.toFixed(2)}</strong>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDraftParams(null);
                setDebouncedDraftParams(null);
                setDraftReason('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded font-medium"
            >
              <X className="w-3.5 h-3.5" />
              {isAr ? 'تجاهل' : 'Discard'}
            </button>
            <button
              type="button"
              onClick={handleApplyDraft}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-violet-700 hover:bg-violet-800 text-white rounded font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {isAr ? 'تطبيق المعالجة' : 'Apply Processing'}
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Control/Inspector + Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Control Column in Peaks Mode */}
        {mode === 'peaks' && (
          <div className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Sliders className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {t.processing.signalTitle}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={previewMode}
                  onChange={(e) => {
                    setPreviewMode(e.target.checked);
                    if (!e.target.checked && draftParams) {
                      handleApplyDraft();
                    }
                  }}
                  className="accent-violet-700"
                />
                <span>{isAr ? 'معاينة أولاً' : 'Preview'}</span>
              </label>
            </div>

            {/* Adaptive Processing Profiles (Starting Presets) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? 'ملفات البدء (Presets)' : 'Starting Profiles'}
                </span>
                <span className="text-[10px] text-slate-500">
                  {isAr ? 'ليست طرقاً معتمدة عالمياً' : 'Starting presets only'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['sensitive', 'balanced', 'strict'] as const).map((pid) => {
                  const active = (effectiveParams.profileId ?? 'balanced') === pid;
                  const preset = PROCESSING_PROFILES[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      title={isAr ? preset.descriptionAr : preset.descriptionEn}
                      onClick={() => handleSelectProfile(pid)}
                      className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                      }`}
                    >
                      {pid === 'sensitive'
                        ? isAr ? 'حساس' : 'Sensitive'
                        : pid === 'balanced'
                        ? isAr ? 'متوازن' : 'Balanced'
                        : isAr ? 'صارم' : 'Strict'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Candidate Summary Counters */}
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums text-[11px]">
              <div className="rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 py-1.5">
                <div className="text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                  {activeStats.peaks.length}
                </div>
                <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-sans">
                  {isAr ? 'مقبول' : 'Accepted'}
                </div>
              </div>
              <div className="rounded border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 py-1.5">
                <div className="text-amber-800 dark:text-amber-300 font-bold text-xs">
                  {activeStats.totalUncertainCount ?? 0}
                </div>
                <div className="text-[10px] text-amber-700 dark:text-amber-400 font-sans">
                  {isAr ? 'غير مؤكد' : 'Uncertain'}
                </div>
              </div>
              <div className="rounded border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 py-1.5">
                <div className="text-rose-800 dark:text-rose-300 font-bold text-xs">
                  {activeStats.totalRejectedCount ?? 0}
                </div>
                <div className="text-[10px] text-rose-700 dark:text-rose-400 font-sans">
                  {isAr ? 'مرفوض' : 'Rejected'}
                </div>
              </div>
            </div>

            {/* Noise Analysis Controls */}
            <div className="space-y-2.5 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label htmlFor="dsp-noise" className="block text-slate-600 dark:text-slate-400 mb-1">
                  {isAr ? 'طريقة تقدير الضوضاء' : 'Noise Estimation Method'}
                  <InfoTooltip text="Auto-Robust combines peak-free windowed MAD and first-difference MAD so Savitzky-Golay smoothing or dense peaks never distort the SNR baseline." />
                </label>
                <select
                  id="dsp-noise"
                  value={effectiveParams.noiseMethod ?? 'auto-robust'}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, noiseMethod: e.target.value as NoiseEstimationMethod },
                      `Noise method changed to ${e.target.value}`
                    )
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value="auto-robust">Auto-Robust (Peak-Free + Diff MAD)</option>
                  <option value="peak-free-mad">Peak-Free Baseline MAD</option>
                  <option value="windowed-mad">Windowed Detrended MAD</option>
                  <option value="mad-diff">First-Difference MAD</option>
                </select>
                {activeStats.noiseAnalysis && (
                  <div className="mt-1.5 text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 space-y-0.5">
                    <div>
                      Eff RMS: <strong>{activeStats.noiseAnalysis.noiseRms.toFixed(4)}</strong> · Raw MAD:{' '}
                      {activeStats.noiseAnalysis.rawNoiseMad.toFixed(4)}
                    </div>
                    <div>
                      Quiet baseline:{' '}
                      {(activeStats.noiseAnalysis.peakFreeRegionFraction * 100).toFixed(0)}% (
                      {activeStats.noiseAnalysis.peakFreeWindowCount}/
                      {activeStats.noiseAnalysis.totalWindowCount} wins)
                    </div>
                  </div>
                )}
              </div>

              {/* Smoothing Controls */}
              <div>
                <label htmlFor="dsp-smooth" className="block text-slate-600 dark:text-slate-400 mb-1">
                  {t.processing.smoothing}
                  <InfoTooltip text="Savitzky-Golay preserves peak heights and RTs; Median removes impulsive electronic spikes; Gaussian gives smooth low-pass denoising." />
                </label>
                <select
                  id="dsp-smooth"
                  value={effectiveParams.smoothingMethod}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, smoothingMethod: e.target.value as SmoothingMethod },
                      `Smoothing changed to ${e.target.value}`
                    )
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value="none">{isAr ? 'بدون تنعيم (خام)' : 'None (Raw)'}</option>
                  <option value="savitzky-golay">Savitzky-Golay Filter</option>
                  <option value="gaussian">Gaussian Filter</option>
                  <option value="median">Median Filter (Spike Removal)</option>
                  <option value="moving-average">Moving Average</option>
                </select>
              </div>

              {effectiveParams.smoothingMethod !== 'none' && (
                <div className="space-y-2">
                  <div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                      <label htmlFor="dsp-window">{t.processing.window}</label>
                      <span className="font-mono tabular-nums">{effectiveParams.smoothingWindow} pts</span>
                    </div>
                    <input
                      id="dsp-window"
                      type="range"
                      min={3}
                      max={45}
                      step={2}
                      value={effectiveParams.smoothingWindow}
                      onChange={(e) =>
                        updateDspParam(
                          { ...effectiveParams, smoothingWindow: Number(e.target.value) },
                          `Smoothing window set to ${e.target.value}`
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                  {effectiveParams.smoothingMethod === 'savitzky-golay' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="dsp-sg-order" className="block text-[11px] text-slate-500 mb-0.5">
                          SG Order
                        </label>
                        <select
                          id="dsp-sg-order"
                          value={effectiveParams.sgPolynomialOrder}
                          onChange={(e) =>
                            updateDspParam(
                              {
                                ...effectiveParams,
                                sgPolynomialOrder: Number(e.target.value) as 2 | 3,
                              },
                              `SG polynomial order set to ${e.target.value}`
                            )
                          }
                          className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        >
                          <option value={2}>Quadratic (2)</option>
                          <option value={3}>Cubic (3)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="dsp-strength" className="block text-[11px] text-slate-500 mb-0.5">
                          {isAr ? 'القوة' : 'Strength'}
                        </label>
                        <input
                          id="dsp-strength"
                          type="number"
                          min={0.5}
                          max={2.0}
                          step={0.1}
                          value={effectiveParams.smoothingStrength ?? 1.0}
                          onChange={(e) =>
                            updateDspParam(
                              { ...effectiveParams, smoothingStrength: Number(e.target.value) || 1.0 },
                              `Smoothing strength set to ${e.target.value}`
                            )
                          }
                          className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeStats.smoothingDistortionWarning && (
                <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                  {activeStats.smoothingDistortionWarning}
                </div>
              )}

              {/* Baseline Correction */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="dsp-base" className="text-slate-600 dark:text-slate-400">
                    {t.processing.baseline}
                    <InfoTooltip text="AsLS fits smooth asymmetric baselines beneath peaks; Adaptive Local preserves broad peaks across curved drift." />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowBaselineCompare((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <Layers className="w-3 h-3" />
                    {isAr ? 'مقارنة' : 'Compare'}
                  </button>
                </div>
                <select
                  id="dsp-base"
                  value={effectiveParams.baselineMethod}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, baselineMethod: e.target.value as BaselineMethod },
                      `Baseline correction set to ${e.target.value}`
                    )
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value="als">Asymmetric Least Squares (AsLS)</option>
                  <option value="adaptive-local">Adaptive Local (Broad-Peak Safe)</option>
                  <option value="polynomial">Polynomial (ModPoly)</option>
                  <option value="linear-drift">Linear Drift Subtraction</option>
                  <option value="none">{isAr ? 'بدون تصحيح' : 'None'}</option>
                </select>

                {effectiveParams.baselineMethod === 'als' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="dsp-lambda" className="block text-slate-500 mb-1">
                        λ (smooth)
                      </label>
                      <select
                        id="dsp-lambda"
                        value={effectiveParams.alsLambda}
                        onChange={(e) =>
                          updateDspParam(
                            { ...effectiveParams, alsLambda: Number(e.target.value) },
                            `AsLS lambda set to ${e.target.value}`
                          )
                        }
                        className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        <option value={1e4}>1e4</option>
                        <option value={1e5}>1e5</option>
                        <option value={1e6}>1e6</option>
                        <option value={1e7}>1e7</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="dsp-alsp" className="block text-slate-500 mb-1">
                        p (asym)
                      </label>
                      <select
                        id="dsp-alsp"
                        value={effectiveParams.alsP}
                        onChange={(e) =>
                          updateDspParam(
                            { ...effectiveParams, alsP: Number(e.target.value) },
                            `AsLS p set to ${e.target.value}`
                          )
                        }
                        className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        <option value={0.0005}>0.0005</option>
                        <option value={0.001}>0.001</option>
                        <option value={0.005}>0.005</option>
                        <option value={0.02}>0.02</option>
                      </select>
                    </div>
                  </div>
                )}

                {effectiveParams.baselineMethod === 'polynomial' && (
                  <div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                      <label htmlFor="dsp-poly">{t.processing.polyDegree}</label>
                      <span className="font-mono">{effectiveParams.polyDegree}</span>
                    </div>
                    <input
                      id="dsp-poly"
                      type="range"
                      min={1}
                      max={5}
                      value={effectiveParams.polyDegree}
                      onChange={(e) =>
                        updateDspParam(
                          { ...effectiveParams, polyDegree: Number(e.target.value) },
                          `Polynomial baseline degree set to ${e.target.value}`
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                )}

                {effectiveParams.baselineMethod === 'adaptive-local' && (
                  <div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                      <label htmlFor="dsp-adapt-win">
                        {isAr ? 'نافذة خط الأساس (%)' : 'Local Anchor Window (%)'}
                      </label>
                      <span className="font-mono">
                        {Math.round((effectiveParams.adaptiveBaselineWindow ?? 0.14) * 100)}%
                      </span>
                    </div>
                    <input
                      id="dsp-adapt-win"
                      type="range"
                      min={6}
                      max={30}
                      step={2}
                      value={Math.round((effectiveParams.adaptiveBaselineWindow ?? 0.14) * 100)}
                      onChange={(e) =>
                        updateDspParam(
                          { ...effectiveParams, adaptiveBaselineWindow: Number(e.target.value) / 100 },
                          `Adaptive baseline window set to ${e.target.value}%`
                        )
                      }
                      className="w-full accent-blue-700"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={effectiveParams.driftCorrection}
                    onChange={(e) =>
                      updateDspParam(
                        { ...effectiveParams, driftCorrection: e.target.checked },
                        `Linear drift removal ${e.target.checked ? 'enabled' : 'disabled'}`
                      )
                    }
                    className="accent-blue-700"
                  />
                  <span>{t.processing.driftCorrection}</span>
                </label>

                <div>
                  <label htmlFor="dsp-norm" className="block text-slate-600 dark:text-slate-400 mb-1">
                    {t.processing.normalization}
                  </label>
                  <select
                    id="dsp-norm"
                    value={effectiveParams.normalization}
                    onChange={(e) =>
                      updateDspParam(
                        { ...effectiveParams, normalization: e.target.value as NormalizationMethod },
                        `Normalization set to ${e.target.value}`
                      )
                    }
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    <option value="none">{isAr ? 'بدون تطبيع' : 'None'}</option>
                    <option value="minmax">Min–Max (0–100)</option>
                    <option value="area">Area Normalization (%)</option>
                    <option value="zscore">Z-Score Standardization</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Multi-Criteria Peak Detection Controls */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {t.processing.detectionTitle}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="det-mode" className="block text-[11px] text-slate-500 mb-0.5">
                    {isAr ? 'نمط العتبة' : 'Threshold Mode'}
                  </label>
                  <select
                    id="det-mode"
                    value={effectiveParams.thresholdMode ?? 'hybrid'}
                    onChange={(e) =>
                      updateDspParam(
                        { ...effectiveParams, thresholdMode: e.target.value as ThresholdMode },
                        `Threshold mode set to ${e.target.value}`
                      )
                    }
                    className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    <option value="hybrid">Hybrid</option>
                    <option value="relative">Relative (%)</option>
                    <option value="absolute">Absolute</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="det-sens" className="block text-[11px] text-slate-500 mb-0.5">
                    {isAr ? 'حساسية التصنيف' : 'Classifier'}
                  </label>
                  <select
                    id="det-sens"
                    value={effectiveParams.classificationSensitivity ?? 'balanced'}
                    onChange={(e) =>
                      updateDspParam(
                        {
                          ...effectiveParams,
                          classificationSensitivity: e.target.value as 'sensitive' | 'balanced' | 'strict',
                        },
                        `Classifier sensitivity set to ${e.target.value}`
                      )
                    }
                    className="w-full px-2 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    <option value="sensitive">Sensitive</option>
                    <option value="balanced">Balanced</option>
                    <option value="strict">Strict</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-0.5">
                  <label htmlFor="det-snr">{t.processing.snrThreshold}</label>
                  <span className="font-mono tabular-nums">{effectiveParams.snrThreshold}</span>
                </div>
                <input
                  id="det-snr"
                  type="range"
                  min={2}
                  max={30}
                  step={0.5}
                  value={effectiveParams.snrThreshold}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, snrThreshold: Number(e.target.value) },
                      `SNR threshold set to ${e.target.value}`
                    )
                  }
                  className="w-full accent-blue-700"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-0.5">
                  <label htmlFor="det-height">{t.processing.minHeight}</label>
                  <span className="font-mono tabular-nums">
                    {effectiveParams.minPeakHeightPercent.toFixed(1)}%
                  </span>
                </div>
                <input
                  id="det-height"
                  type="range"
                  min={0.2}
                  max={15}
                  step={0.2}
                  value={effectiveParams.minPeakHeightPercent}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, minPeakHeightPercent: Number(e.target.value) },
                      `Min peak height set to ${e.target.value}%`
                    )
                  }
                  className="w-full accent-blue-700"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-0.5">
                  <label htmlFor="det-prom">{t.processing.minProminence}</label>
                  <span className="font-mono tabular-nums">
                    {effectiveParams.minPeakProminencePercent.toFixed(1)}%
                  </span>
                </div>
                <input
                  id="det-prom"
                  type="range"
                  min={0.2}
                  max={15}
                  step={0.2}
                  value={effectiveParams.minPeakProminencePercent}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, minPeakProminencePercent: Number(e.target.value) },
                      `Min prominence set to ${e.target.value}%`
                    )
                  }
                  className="w-full accent-blue-700"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="det-min-w" className="block text-[11px] text-slate-500 mb-0.5">
                    {isAr ? `أدنى عرض (${processed.raw.timeUnit})` : `Min Width (${processed.raw.timeUnit})`}
                  </label>
                  <input
                    id="det-min-w"
                    type="number"
                    min={0}
                    step={processed.raw.timeUnit === 's' ? 0.5 : 0.01}
                    value={effectiveParams.minPeakWidth}
                    onChange={(e) =>
                      updateDspParam(
                        { ...effectiveParams, minPeakWidth: Math.max(0, Number(e.target.value) || 0) },
                        `Min peak width set to ${e.target.value}`
                      )
                    }
                    className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="det-min-dist" className="block text-[11px] text-slate-500 mb-0.5">
                    {isAr ? `أدنى مسافة (${processed.raw.timeUnit})` : `Min Dist (${processed.raw.timeUnit})`}
                  </label>
                  <input
                    id="det-min-dist"
                    type="number"
                    min={0}
                    step={processed.raw.timeUnit === 's' ? 0.5 : 0.01}
                    value={effectiveParams.minPeakDistance ?? 0.05}
                    onChange={(e) =>
                      updateDspParam(
                        { ...effectiveParams, minPeakDistance: Math.max(0, Number(e.target.value) || 0) },
                        `Min peak distance set to ${e.target.value}`
                      )
                    }
                    className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>

              {(effectiveParams.thresholdMode === 'absolute' ||
                effectiveParams.thresholdMode === 'hybrid') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="det-abs-h" className="block text-[11px] text-slate-500 mb-0.5">
                      Min Height ({processed.raw.signalUnit})
                    </label>
                    <input
                      id="det-abs-h"
                      type="number"
                      min={0}
                      step={0.5}
                      value={effectiveParams.minPeakHeightAbs ?? 0}
                      onChange={(e) =>
                        updateDspParam(
                          { ...effectiveParams, minPeakHeightAbs: Math.max(0, Number(e.target.value) || 0) },
                          `Absolute height floor set to ${e.target.value}`
                        )
                      }
                      className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label htmlFor="det-max-w" className="block text-[11px] text-slate-500 mb-0.5">
                      Max Width ({processed.raw.timeUnit})
                    </label>
                    <input
                      id="det-max-w"
                      type="number"
                      min={0}
                      step={0.1}
                      placeholder="Auto"
                      value={effectiveParams.maxPeakWidth ?? ''}
                      onChange={(e) =>
                        updateDspParam(
                          {
                            ...effectiveParams,
                            maxPeakWidth: e.target.value === '' ? null : Number(e.target.value),
                          },
                          `Max peak width set to ${e.target.value || 'Auto'}`
                        )
                      }
                      className="w-full px-2 py-1 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 pt-1">
                <input
                  type="checkbox"
                  checked={Boolean(effectiveParams.useDerivativeDetection)}
                  onChange={(e) =>
                    updateDspParam(
                      { ...effectiveParams, useDerivativeDetection: e.target.checked },
                      `2nd-derivative shoulder detection ${e.target.checked ? 'enabled' : 'disabled'}`
                    )
                  }
                  className="accent-blue-700"
                />
                <span>
                  {isAr ? 'اكتشاف الأكتاف بالمشتقة الثانية' : '2nd-Derivative Shoulder Detection'}
                </span>
              </label>

              {draftParams && (
                <button
                  type="button"
                  onClick={handleApplyDraft}
                  className="w-full py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded transition-colors"
                >
                  {isAr ? 'تطبيق المعالجة' : 'Apply Processing'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Focal Interactive Chromatogram Canvas */}
        <div className={mode === 'peaks' ? 'xl:col-span-9' : 'xl:col-span-8'}>
          <ChromatogramChart
            processed={processed}
            previewProcessed={previewProcessed}
            language={language}
            selectedPeakId={selectedPeak?.id ?? null}
            onSelectPeak={onSelectPeak}
            onSelectCandidate={(cand) => {
              setHighlightedCandidate(cand);
              setTableScope('all-candidates');
            }}
            onNotify={onNotify}
            showManualHandles={mode === 'integration' || mode === 'viewer'}
            onManualBoundsChange={(peakId, startTime, endTime) =>
              onUpdateManualOverride({
                peakId,
                startTime,
                endTime,
                integrationMode: 'manual',
              })
            }
            height={mode === 'peaks' ? 430 : 450}
            chartId={`workspace-${mode}`}
          />

          {/* Baseline Model Comparison Panel */}
          {showBaselineCompare && baselineComparisons.length > 0 && (
            <div className="mt-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {isAr ? 'مقارنة نماذج خط الأساس (Baseline Model Comparison)' : 'Baseline Model Comparison'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowBaselineCompare(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">Model</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">Drift %</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">Residual RMS</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">Undershoot %</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">Est. Pos Area</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">Select</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {baselineComparisons.map((m) => (
                      <tr key={m.method}>
                        <td className="px-2.5 py-1.5 font-sans text-slate-800 dark:text-slate-200">
                          {m.label}
                        </td>
                        <td className="px-2.5 py-1.5 text-end">{m.driftPercent.toFixed(1)}%</td>
                        <td className="px-2.5 py-1.5 text-end">{m.residualNoiseRms.toFixed(4)}</td>
                        <td className="px-2.5 py-1.5 text-end">{m.negativeUndershootPercent.toFixed(1)}%</td>
                        <td className="px-2.5 py-1.5 text-end">{m.positiveAreaEstimate.toFixed(2)}</td>
                        <td className="px-2.5 py-1.5 text-end">
                          <button
                            type="button"
                            onClick={() =>
                              updateDspParam(
                                { ...effectiveParams, baselineMethod: m.method },
                                `Selected ${m.label} from baseline comparison`
                              )
                            }
                            className={`font-sans text-[11px] px-2 py-0.5 rounded border ${
                              effectiveParams.baselineMethod === m.method
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800'
                            }`}
                          >
                            {effectiveParams.baselineMethod === m.method
                              ? isAr ? 'نشط' : 'Active'
                              : isAr ? 'استخدام' : 'Use'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Selected Rejected/Uncertain Candidate Banner (when clicked on chart) */}
          {highlightedCandidate && (
            <div className="mt-3 p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-rose-900 dark:text-rose-200">
                  {isAr ? 'مرشح مستبعد محدد:' : 'Inspected Non-Accepted Candidate:'} RT ={' '}
                  {highlightedCandidate.retentionTime.toFixed(3)} {processed.raw.timeUnit} ·{' '}
                  <span className="uppercase">{highlightedCandidate.classification}</span> (SNR{' '}
                  {highlightedCandidate.snr.toFixed(1)}, Prom {highlightedCandidate.prominence.toFixed(2)})
                </div>
                <div className="text-rose-800 dark:text-rose-300 mt-0.5">
                  {highlightedCandidate.reasons.join(' ')}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleRestoreCandidate(highlightedCandidate);
                    setHighlightedCandidate(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-medium"
                >
                  <Undo2 className="w-3 h-3" />
                  {isAr ? 'استعادة كقمة مقبولة' : 'Restore Peak'}
                </button>
                <button
                  type="button"
                  onClick={() => setHighlightedCandidate(null)}
                  className="p-1 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Quality Warnings Directly Under Chart */}
          {processed.warnings.length > 0 && (
            <div className="mt-3 space-y-2">
              {processed.warnings.map((w) => (
                <div
                  key={w.id}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs ${
                    w.severity === 'critical'
                      ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      {isAr ? w.titleAr : w.titleEn}
                    </span>{' '}
                    — {isAr ? w.messageAr : w.messageEn}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Selected Peak Side Inspector (Viewer & Integration Modes) */}
        {mode !== 'peaks' && (
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {t.viewer.inspectorTitle}
                </h2>
                {selectedPeak && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedPeak.id} · {selectedPeak.label} · {selectedPeak.integrationModeUsed}
                  </p>
                )}
              </div>
              {selectedPeak && (
                <button
                  type="button"
                  onClick={() => onAskAiAboutPeak(selectedPeak.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0"
                >
                  <Brain className="w-3.5 h-3.5" />
                  {t.actions.askAi}
                </button>
              )}
            </div>

            {!selectedPeak ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                {t.viewer.noPeakSelected}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded font-medium text-[11px] ${
                      CLASSIFICATION_STYLES[selectedPeak.classification ?? 'confirmed']
                    }`}
                  >
                    {(selectedPeak.classification ?? 'confirmed').toUpperCase()}
                  </span>
                  {selectedPeak.confidenceScore !== undefined && (
                    <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      Conf: {Math.round(selectedPeak.confidenceScore * 100)}%
                    </span>
                  )}
                  {selectedPeak.flags.length > 0 && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Flags: {selectedPeak.flags.join(', ')}
                    </span>
                  )}
                </div>

                {selectedPeak.deconvolutionEstimated && (
                  <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                    {isAr
                      ? 'تنبيه تداخل: هذه القمة متداخلة مع قمة مجاورة؛ المساحة المحسوبة بالتكامل وادي-إلى-وادي أو الكشط المماسي تقديرية ويجب التحقق منها.'
                      : 'Overlap notice: Area for this co-eluting peak is estimated via perpendicular/valley or skim partitioning, not definitive deconvolution.'}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.rt}</div>
                    <div className="font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {selectedPeak.retentionTime.toFixed(3)} {processed.raw.timeUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.area}</div>
                    <div className="font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {selectedPeak.area.toFixed(3)} ({selectedPeak.areaPercent.toFixed(1)}%)
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.height}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.height.toFixed(2)} {processed.raw.signalUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'البروز / خط الأساس' : 'Prominence / Base'}
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {(selectedPeak.prominence ?? selectedPeak.height).toFixed(2)} /{' '}
                      {(selectedPeak.baselineHeight ?? 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.fwhm}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.widthHalfHeight.toFixed(3)} {processed.raw.timeUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.width}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.width.toFixed(3)} {processed.raw.timeUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.tailing}</div>
                    <div
                      className={`font-mono tabular-nums font-medium ${
                        selectedPeak.isTailing || selectedPeak.isFronting
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {selectedPeak.tailingFactor.toFixed(2)}
                      {selectedPeak.isTailing
                        ? isAr ? ' (تذييل)' : ' (Tailing)'
                        : selectedPeak.isFronting
                        ? isAr ? ' (تقدّم)' : ' (Fronting)'
                        : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.symmetry}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.symmetryFactor.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.snr}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.snr.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.plates}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {Math.round(selectedPeak.theoreticalPlates).toLocaleString()} ({selectedPeak.hetpMm.toFixed(3)} mm)
                    </div>
                  </div>
                </div>

                {/* Manual Integration Bounds Editor */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {t.viewer.editBounds}
                    </span>
                    {hasManualOverride && (
                      <button
                        type="button"
                        onClick={() => onResetManualOverride(selectedPeak.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {t.viewer.resetAuto}
                      </button>
                    )}
                  </div>

                  <div>
                    <label htmlFor="manual-peak-label" className="block text-[11px] text-slate-500 mb-1">
                      {isAr ? 'تسمية القمة (ملاحظة المستخدم)' : 'Peak Label (User Annotation)'}
                    </label>
                    <input
                      id="manual-peak-label"
                      type="text"
                      value={peakLabelInput}
                      onChange={(e) => setPeakLabelInput(e.target.value)}
                      className="w-full px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="manual-start" className="block text-[11px] text-slate-500 mb-1">
                        {t.metrics.start} ({processed.raw.timeUnit})
                      </label>
                      <input
                        id="manual-start"
                        type="number"
                        step="0.01"
                        value={manualStart}
                        onChange={(e) => setManualStart(e.target.value)}
                        className="w-full px-2.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-end" className="block text-[11px] text-slate-500 mb-1">
                        {t.metrics.end} ({processed.raw.timeUnit})
                      </label>
                      <input
                        id="manual-end"
                        type="number"
                        step="0.01"
                        value={manualEnd}
                        onChange={(e) => setManualEnd(e.target.value)}
                        className="w-full px-2.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyManual}
                    className="w-full py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded transition-colors"
                  >
                    {t.viewer.applyManual}
                  </button>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'يمكنك أيضاً سحب المقبضين الأخضر (L) والأحمر (R) مباشرة على الرسم البياني لتعديل الحدود فورياً.'
                      : 'Tip: Drag the green (L) and red (R) boundary handles directly on the chart for live recalculation.'}
                  </p>
                </div>

                {/* Peak-to-Compound Molecular Intelligence */}
                {onSavePeakLink && onClearPeakLink && onOpenInMolecularStudio && (
                  <PeakCompoundPanel
                    language={language}
                    datasetId={processed.raw.id}
                    peak={selectedPeak}
                    link={peakLinks?.[`${processed.raw.id}::${selectedPeak.id}`] ?? null}
                    onSaveLink={onSavePeakLink}
                    onClearLink={onClearPeakLink}
                    onOpenInMolecularStudio={onOpenInMolecularStudio}
                    onNotify={onNotify}
                  />
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Interactive Peak & Candidate Analysis Table */}
      <div className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#dce4ee] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {isAr ? 'جدول تحليل القمم والمرشحين' : 'Peak Analysis & Candidate Classification Table'}
            </h2>
            <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-[11px]">
              <button
                type="button"
                onClick={() => setTableScope('accepted')}
                className={`px-2.5 py-1 rounded font-medium ${
                  tableScope === 'accepted'
                    ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isAr ? `القمم المقبولة (${processed.peaks.length})` : `Accepted Peaks (${processed.peaks.length})`}
              </button>
              <button
                type="button"
                onClick={() => setTableScope('all-candidates')}
                className={`px-2.5 py-1 rounded font-medium ${
                  tableScope === 'all-candidates'
                    ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isAr
                  ? `كل المرشحين والمرفوضين (${(processed.candidates ?? []).length})`
                  : `All Candidates & Rejected (${(processed.candidates ?? []).length})`}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label={isAr ? 'بحث في جدول القمم' : 'Search peak table'}
                value={peakSearch}
                onChange={(e) => setPeakSearch(e.target.value)}
                placeholder={isAr ? 'ابحث بالقمة، RT، المركب...' : 'Search ID, RT, compound...'}
                className="w-44 sm:w-52 ps-8 pe-6 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
              {peakSearch && (
                <button
                  type="button"
                  onClick={() => setPeakSearch('')}
                  aria-label="Clear peak search"
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by peak classification"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value as 'all' | PeakClassification)}
              className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            >
              <option value="all">{isAr ? 'كل التصنيفات' : 'All Classifications'}</option>
              <option value="confirmed">Confirmed</option>
              <option value="overlapping">Overlapping</option>
              <option value="low-snr">Low-SNR</option>
              <option value="shoulder">Shoulder</option>
              <option value="saturated">Saturated</option>
              <option value="uncertain">Uncertain</option>
              <option value="noise">Noise</option>
            </select>

            <button
              type="button"
              onClick={handleExportPeakTableCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportPeakTableXlsx}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet className="w-3 h-3" />
              Excel
            </button>
          </div>
        </div>

        <div className={tableScope === 'all-candidates' ? 'overflow-x-auto max-h-[480px] overflow-y-auto' : 'overflow-x-auto'}>
          {tableScope === 'accepted' ? (
            <table className="chromai-sci-table">
              <thead>
                <tr>
                  <th className="text-start">ID</th>
                  <th className="text-start">{isAr ? 'التصنيف' : 'Class'}</th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('rt')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      RT ({processed.raw.timeUnit}) <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">Start–End</th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('width')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      Width / FWHM <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('height')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      Height <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('prominence')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      Prom <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('area')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      Area <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('areaPct')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      Area (%) <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">
                    <button type="button" onClick={() => toggleSort('snr')} className="inline-flex items-center gap-0.5 hover:text-sky-700 dark:hover:text-sky-400">
                      S/N <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-end">USP Tf</th>
                  <th className="text-start">{isAr ? 'العلامات / التكامل' : 'Flags & Mode'}</th>
                  <th className="text-end">{isAr ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody>
                {sortedPeaks.map((pk) => {
                  const isSel = pk.id === selectedPeak?.id;
                  const cls = pk.classification ?? 'confirmed';
                  return (
                    <tr
                      key={pk.id}
                      onClick={() => onSelectPeak(pk.id)}
                      className={`cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-sky-50/90 dark:bg-sky-950/40'
                          : ''
                      }`}
                    >
                      <td className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                        <div>{pk.id}</div>
                        {peakLinks?.[`${processed.raw.id}::${pk.id}`]?.compound && (
                          <div className="text-[10px] font-sans font-medium text-teal-700 dark:text-teal-400 truncate max-w-[128px]">
                            {peakLinks[`${processed.raw.id}::${pk.id}`].compound!.name}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${CLASSIFICATION_STYLES[cls]}`}>
                          {cls}
                        </span>
                      </td>
                      <td className="text-end font-mono tabular-nums">{pk.retentionTime.toFixed(3)}</td>
                      <td className="text-end font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {pk.startTime.toFixed(2)}–{pk.endTime.toFixed(2)}
                      </td>
                      <td className="text-end font-mono tabular-nums">
                        {pk.width.toFixed(3)} / {pk.widthHalfHeight.toFixed(3)}
                      </td>
                      <td className="text-end font-mono tabular-nums">{pk.height.toFixed(2)}</td>
                      <td className="text-end font-mono tabular-nums">
                        {(pk.prominence ?? pk.height).toFixed(2)}
                      </td>
                      <td className="text-end font-mono tabular-nums">{pk.area.toFixed(3)}</td>
                      <td className="text-end font-mono tabular-nums">{pk.areaPercent.toFixed(2)}%</td>
                      <td className="text-end font-mono tabular-nums">{pk.snr.toFixed(1)}</td>
                      <td
                        className={`text-end font-mono tabular-nums ${
                          pk.isTailing || pk.isFronting ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''
                        }`}
                      >
                        {pk.tailingFactor.toFixed(2)}
                      </td>
                      <td className="text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {pk.integrationModeUsed}
                        {pk.flags.length > 0 ? ` · ${pk.flags.join(', ')}` : ''}
                      </td>
                      <td className="text-end">
                        {pk.candidateId ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRejectPeak(pk);
                            }}
                            className="text-[11px] text-rose-700 dark:text-rose-400 hover:underline"
                          >
                            {isAr ? 'استبعاد' : 'Reject'}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {sortedPeaks.length === 0 && (
                  <tr>
                    <td colSpan={13} className="px-4 py-8 text-center text-slate-500">
                      {isAr
                        ? 'لا توجد قمم مقبولة ضمن الفلتر والبحث الحالي.'
                        : 'No accepted peaks match the current search and filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="chromai-sci-table">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">Status</th>
                  <th className="px-3 py-2 text-start font-medium">Class</th>
                  <th className="px-3 py-2 text-end font-medium">RT ({processed.raw.timeUnit})</th>
                  <th className="px-3 py-2 text-end font-medium">Height</th>
                  <th className="px-3 py-2 text-end font-medium">Prominence</th>
                  <th className="px-3 py-2 text-end font-medium">S/N</th>
                  <th className="px-3 py-2 text-end font-medium">Width</th>
                  <th className="px-3 py-2 text-start font-medium">{isAr ? 'السبب / التشخيص' : 'Decision Reason'}</th>
                  <th className="px-3 py-2 text-end font-medium">{isAr ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedCandidates.slice(0, 100).map((cand) => (
                  <tr
                    key={cand.id}
                    className={
                      cand.status === 'accepted'
                        ? 'bg-emerald-50/30 dark:bg-emerald-950/15'
                        : cand.status === 'uncertain'
                        ? 'bg-amber-50/30 dark:bg-amber-950/15'
                        : ''
                    }
                  >
                    <td className="px-3 py-2 font-mono text-[11px] uppercase font-semibold">
                      <span
                        className={
                          cand.status === 'accepted'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : cand.status === 'uncertain'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }
                      >
                        {cand.status}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          CLASSIFICATION_STYLES[cand.classification]
                        }`}
                      >
                        {cand.classification}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {cand.retentionTime.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{cand.height.toFixed(2)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {cand.prominence.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{cand.snr.toFixed(1)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{cand.width.toFixed(3)}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400 max-w-md">
                      {cand.reasons[0] ?? 'Passed all multi-criteria checks.'}
                    </td>
                    <td className="px-3 py-2 text-end">
                      {cand.status !== 'accepted' ? (
                        <button
                          type="button"
                          onClick={() => handleRestoreCandidate(cand)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          <Undo2 className="w-3 h-3" />
                          {isAr ? 'استعادة' : 'Restore'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (cand.acceptedPeakId) {
                              onSelectPeak(cand.acceptedPeakId);
                              setTableScope('accepted');
                            }
                          }}
                          className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          {cand.acceptedPeakId ?? 'Inspect'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Area-% Denominator Transparency Footer */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {processed.areaDenominatorNote ??
              'Area % is computed exclusively over accepted integrated peaks.'}
          </span>
          <span className="font-mono tabular-nums">
            Σ Area = {processed.totalArea.toFixed(3)} · Raw maxima scanned:{' '}
            {(processed.totalRawMaximaCount ?? 0).toLocaleString()}
          </span>
        </div>
      </div>

      {/* Adjacent Peak Resolution & Separation Efficiency Table */}
      {processed.resolutions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {isAr
                ? 'دقة الفصل بين القمم المتجاورة (Peak Resolution & Overlap)'
                : 'Adjacent Peak Resolution (Rs) & Separation Efficiency'}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{isAr ? 'الزوج' : 'Peak Pair'}</th>
                  <th className="px-3 py-2 text-end font-medium">RT A → RT B</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.resolution}</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.selectivity}</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.overlap}</th>
                  <th className="px-3 py-2 text-start font-medium">{isAr ? 'التقييم' : 'Assessment'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {processed.resolutions.map((r) => (
                  <tr key={`${r.peakAId}-${r.peakBId}`}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {r.peakAId} – {r.peakBId}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {r.rtA.toFixed(2)} → {r.rtB.toFixed(2)} {processed.raw.timeUnit}
                    </td>
                    <td
                      className={`px-3 py-2 text-end font-mono tabular-nums font-semibold ${
                        r.resolution < 1.0
                          ? 'text-rose-600 dark:text-rose-400'
                          : r.resolution < 1.5
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {r.resolution.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {r.selectivityAlpha !== null ? r.selectivityAlpha.toFixed(3) : '—'}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {(r.overlapRatio * 100).toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {r.status === 'baseline-resolved'
                        ? isAr
                          ? 'فصل قاعدي ممتاز (Rs ≥ 2.0)'
                          : 'Baseline resolved (Rs ≥ 2.0)'
                        : r.status === 'acceptable'
                        ? isAr
                          ? 'فصل مقبول (1.5 ≤ Rs < 2.0)'
                          : 'Acceptable separation (1.5 ≤ Rs < 2.0)'
                        : r.status === 'partial-overlap'
                        ? isAr
                          ? '▲ تداخل جزئي — قد تتأثر دقة التكامل (مساحة تقديرية)'
                          : '▲ Partial overlap — estimated area; verify integration'
                        : isAr
                        ? '✖ تداخل شديد — يلزم تحسين طريقة الفصل'
                        : '✖ Severe overlap — method optimization required'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
