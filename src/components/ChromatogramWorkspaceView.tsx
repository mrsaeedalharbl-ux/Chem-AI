import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Brain, Check, Eye, RotateCcw, Sliders, X } from 'lucide-react';
import { processChromatogram } from '../engine/peakEngine';
import {
  BaselineMethod,
  IntegrationMethod,
  ManualPeakOverride,
  NormalizationMethod,
  ProcessedChromatogram,
  ProcessingParams,
  SmoothingMethod,
} from '../engine/types';
import { Language, TRANSLATIONS } from '../i18n/translations';
import { ChromatogramChart } from './ChromatogramChart';
import { InfoTooltip } from './InfoTooltip';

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
  onNotify?: (variant: 'success' | 'error' | 'info', title: string, message?: string) => void;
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
  onNotify,
}) => {
  const t = TRANSLATIONS[language];
  const selectedPeak =
    processed.peaks.find((p) => p.id === selectedPeakId) ?? processed.peaks[0] ?? null;

  const [manualStart, setManualStart] = useState<string>('');
  const [manualEnd, setManualEnd] = useState<string>('');
  const [peakLabelInput, setPeakLabelInput] = useState<string>('');

  // Phase 5: Preview-Before-Apply staging workflow
  const [previewMode, setPreviewMode] = useState<boolean>(true);
  const [draftParams, setDraftParams] = useState<ProcessingParams | null>(null);
  const [draftReason, setDraftReason] = useState<string>('');

  useEffect(() => {
    setDraftParams(null);
    setDraftReason('');
  }, [processed.raw.id]);

  const effectiveParams = draftParams ?? params;

  const previewProcessed = useMemo(() => {
    if (!draftParams) return null;
    return processChromatogram(processed.raw, draftParams, manualOverrides);
  }, [draftParams, processed.raw, manualOverrides]);

  const updateDspParam = (next: ProcessingParams, reason: string) => {
    if (previewMode && mode === 'peaks') {
      setDraftParams(next);
      setDraftReason(reason);
    } else {
      onChangeParams(next, reason);
    }
  };

  const handleApplyDraft = () => {
    if (!draftParams) return;
    onChangeParams(draftParams, draftReason || 'Applied previewed signal processing parameters');
    setDraftParams(null);
    setDraftReason('');
    onNotify?.(
      'success',
      language === 'ar' ? 'تم تطبيق إعدادات المعالجة' : 'Processing Changes Applied',
      language === 'ar' ? 'تم الحفاظ على البيانات الخام دون تعديل.' : 'Original raw signal preserved unmodified.'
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

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            {mode === 'viewer'
              ? t.nav.viewer
              : mode === 'peaks'
              ? t.nav.peaks
              : t.nav.integration}
          </h1>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
            <span>{processed.raw.name}</span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              {processed.peaks.length} {language === 'ar' ? 'قمم' : 'peaks'}
            </span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              RMS = {processed.noiseRms.toFixed(3)} {processed.raw.signalUnit}
            </span>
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
                onChangeParams(
                  { ...params, integrationMethod: opt.id },
                  `Integration method changed to ${opt.en}`
                )
              }
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                params.integrationMethod === opt.id
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              {language === 'ar' ? opt.ar : opt.en}
            </button>
          ))}
        </div>
      </div>

      {/* Before/After Staged Preview Banner */}
      {previewProcessed && draftParams && (
        <div className="bg-violet-50 dark:bg-violet-950/35 border border-violet-200 dark:border-violet-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-violet-900 dark:text-violet-200 flex items-center gap-1.5">
              <Eye className="w-4 h-4" />
              {language === 'ar'
                ? 'وضع معاينة قبل التطبيق (مقارنة قبل / بعد)'
                : 'Before / After Processing Preview (Unapplied Changes)'}
            </div>
            <div className="font-mono tabular-nums text-violet-800 dark:text-violet-300">
              Peaks: {processed.peaks.length} → <strong>{previewProcessed.peaks.length}</strong> · Noise RMS:{' '}
              {processed.noiseRms.toFixed(3)} → <strong>{previewProcessed.noiseRms.toFixed(3)}</strong> · Total Area:{' '}
              {processed.totalArea.toFixed(2)} → <strong>{previewProcessed.totalArea.toFixed(2)}</strong>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDraftParams(null);
                setDraftReason('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded font-medium"
            >
              <X className="w-3.5 h-3.5" />
              {language === 'ar' ? 'تجاهل' : 'Discard'}
            </button>
            <button
              type="button"
              onClick={handleApplyDraft}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-violet-700 hover:bg-violet-800 text-white rounded font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {language === 'ar' ? 'تطبيق التغييرات' : 'Apply Changes'}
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
                <span>{language === 'ar' ? 'معاينة أولاً' : 'Preview'}</span>
              </label>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="dsp-smooth" className="block text-slate-600 dark:text-slate-400 mb-1">
                  {t.processing.smoothing}
                  <InfoTooltip text="Savitzky-Golay fits local polynomials to suppress high-frequency detector noise while preserving narrow peak heights and retention times." />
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
                  <option value="none">{language === 'ar' ? 'بدون تنعيم (خام)' : 'None (Raw)'}</option>
                  <option value="savitzky-golay">Savitzky-Golay Filter</option>
                  <option value="moving-average">Moving Average</option>
                </select>
              </div>

              {effectiveParams.smoothingMethod !== 'none' && (
                <div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                    <label htmlFor="dsp-window">{t.processing.window}</label>
                    <span className="font-mono tabular-nums">{effectiveParams.smoothingWindow}</span>
                  </div>
                  <input
                    id="dsp-window"
                    type="range"
                    min={5}
                    max={25}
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
              )}

              <div>
                <label htmlFor="dsp-base" className="block text-slate-600 dark:text-slate-400 mb-1">
                  {t.processing.baseline}
                  <InfoTooltip text="Asymmetric Least Squares (AsLS) estimates curved or drifting baselines beneath peaks without distorting peak areas." />
                </label>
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
                  <option value="polynomial">Polynomial (ModPoly)</option>
                  <option value="linear-drift">Linear Drift Subtraction</option>
                  <option value="none">{language === 'ar' ? 'بدون تصحيح' : 'None'}</option>
                </select>
              </div>

              {effectiveParams.baselineMethod === 'als' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="dsp-lambda" className="block text-slate-500 mb-1">
                      λ (smooth)
                      <InfoTooltip text="Smoothness penalty (typically 1e5–1e7). Larger λ produces a stiffer, flatter baseline." />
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
                      <InfoTooltip text="Asymmetry weight (0.0005–0.02). Smaller p keeps the estimated baseline strictly below positive peaks." />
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

              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 pt-1">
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
                  <option value="none">{language === 'ar' ? 'بدون تطبيع' : 'None'}</option>
                  <option value="minmax">Min–Max (0–100)</option>
                  <option value="area">Area Normalization (%)</option>
                  <option value="zscore">Z-Score Standardization</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {t.processing.detectionTitle}
              </div>

              <div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                  <label htmlFor="det-snr">{t.processing.snrThreshold}</label>
                  <span className="font-mono tabular-nums">{effectiveParams.snrThreshold}</span>
                </div>
                <input
                  id="det-snr"
                  type="range"
                  min={2}
                  max={25}
                  step={1}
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
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                  <label htmlFor="det-height">{t.processing.minHeight}</label>
                  <span className="font-mono tabular-nums">{effectiveParams.minPeakHeightPercent.toFixed(1)}%</span>
                </div>
                <input
                  id="det-height"
                  type="range"
                  min={0.5}
                  max={15}
                  step={0.5}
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
                <div className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                  <label htmlFor="det-prom">{t.processing.minProminence}</label>
                  <span className="font-mono tabular-nums">{effectiveParams.minPeakProminencePercent.toFixed(1)}%</span>
                </div>
                <input
                  id="det-prom"
                  type="range"
                  min={0.5}
                  max={15}
                  step={0.5}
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
            height={mode === 'peaks' ? 410 : 450}
            chartId={`workspace-${mode}`}
          />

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
                      {language === 'ar' ? w.titleAr : w.titleEn}
                    </span>{' '}
                    — {language === 'ar' ? w.messageAr : w.messageEn}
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
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.fwhm}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.widthHalfHeight.toFixed(3)} {processed.raw.timeUnit}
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
                        ? language === 'ar'
                          ? ' (تذييل)'
                          : ' (Tailing)'
                        : selectedPeak.isFronting
                        ? language === 'ar'
                          ? ' (تقدّم)'
                          : ' (Fronting)'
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
                      {Math.round(selectedPeak.theoreticalPlates).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.hetp}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.hetpMm.toFixed(4)} mm
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.metrics.width}</div>
                    <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {selectedPeak.width.toFixed(3)} {processed.raw.timeUnit}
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
                      {language === 'ar' ? 'تسمية القمة (ملاحظة المستخدم)' : 'Peak Label (User Annotation)'}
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
                    {language === 'ar'
                      ? 'يمكنك أيضاً سحب المقبضين الأخضر (L) والأحمر (R) مباشرة على الرسم البياني لتعديل الحدود فورياً.'
                      : 'Tip: Drag the green (L) and red (R) boundary handles directly on the chart for live recalculation.'}
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Interactive Peak Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar' ? 'جدول القمم المكتشفة والتكامل' : 'Detected Peaks & Integration Table'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {processed.peaks.length} peaks · Σ Area = {processed.totalArea.toFixed(3)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2 text-start font-medium">ID</th>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'التسمية' : 'Label'}</th>
                <th className="px-3 py-2 text-end font-medium">RT ({processed.raw.timeUnit})</th>
                <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'المساحة' : 'Area'}</th>
                <th className="px-3 py-2 text-end font-medium">Area %</th>
                <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'الارتفاع' : 'Height'}</th>
                <th className="px-3 py-2 text-end font-medium">W0.5</th>
                <th className="px-3 py-2 text-end font-medium">USP Tf</th>
                <th className="px-3 py-2 text-end font-medium">As</th>
                <th className="px-3 py-2 text-end font-medium">S/N</th>
                <th className="px-3 py-2 text-end font-medium">N</th>
                <th className="px-3 py-2 text-end font-medium">HETP (mm)</th>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'التكامل / الحالة' : 'Mode / Notes'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {processed.peaks.map((pk) => {
                const isSel = pk.id === selectedPeak?.id;
                return (
                  <tr
                    key={pk.id}
                    onClick={() => onSelectPeak(pk.id)}
                    className={`cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-blue-50/80 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {pk.id}
                    </td>
                    <td className="px-3 py-2 text-slate-800 dark:text-slate-200">{pk.label}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.retentionTime.toFixed(3)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.area.toFixed(3)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.areaPercent.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.height.toFixed(2)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.widthHalfHeight.toFixed(3)}</td>
                    <td
                      className={`px-3 py-2 text-end font-mono tabular-nums ${
                        pk.isTailing || pk.isFronting ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''
                      }`}
                    >
                      {pk.tailingFactor.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.symmetryFactor.toFixed(2)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.snr.toFixed(1)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {Math.round(pk.theoreticalPlates).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{pk.hetpMm.toFixed(3)}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {pk.integrationModeUsed}
                      {pk.flags.length > 0 ? ` · ${pk.flags.join(', ')}` : ''}
                    </td>
                  </tr>
                );
              })}
              {processed.peaks.length === 0 && (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-slate-500">
                    {language === 'ar'
                      ? 'لم يتم اكتشاف قمم وفق العتبات الحالية. جرّب خفض عتبة S/N أو الحد الأدنى للارتفاع.'
                      : 'No peaks detected at current thresholds. Try lowering the S/N or minimum height threshold.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjacent Peak Resolution & Separation Efficiency Table */}
      {processed.resolutions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar'
                ? 'دقة الفصل بين القمم المتجاورة (Peak Resolution & Overlap)'
                : 'Adjacent Peak Resolution (Rs) & Separation Efficiency'}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'الزوج' : 'Peak Pair'}</th>
                  <th className="px-3 py-2 text-end font-medium">RT A → RT B</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.resolution}</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.selectivity}</th>
                  <th className="px-3 py-2 text-end font-medium">{t.metrics.overlap}</th>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'التقييم' : 'Assessment'}</th>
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
                        ? language === 'ar'
                          ? 'فصل قاعدي ممتاز (Rs ≥ 2.0)'
                          : 'Baseline resolved (Rs ≥ 2.0)'
                        : r.status === 'acceptable'
                        ? language === 'ar'
                          ? 'فصل مقبول (1.5 ≤ Rs < 2.0)'
                          : 'Acceptable separation (1.5 ≤ Rs < 2.0)'
                        : r.status === 'partial-overlap'
                        ? language === 'ar'
                          ? '▲ تداخل جزئي — قد تتأثر دقة التكامل'
                          : '▲ Partial overlap — verify integration accuracy'
                        : language === 'ar'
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
