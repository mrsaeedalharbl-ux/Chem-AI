import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { compareChromatograms } from '../engine/comparison';
import { processChromatogram } from '../engine/peakEngine';
import {
  CalibrationResult,
  ProcessingParams,
  RawChromatogram,
} from '../engine/types';
import { Language } from '../i18n/translations';
import { ChromatogramChart, getSeriesColor, OverlaySeries } from './ChromatogramChart';

interface ComparisonViewProps {
  language: Language;
  datasets: RawChromatogram[];
  params: ProcessingParams;
  calibration: CalibrationResult | null;
}

export const ComparisonView: React.FC<ComparisonViewProps> = ({
  language,
  datasets,
  params,
  calibration,
}) => {
  // Default select the 5-run batch (Blank, Standard, Sample 1, Sample 2, Sample 3) if present
  const defaultSelected = useMemo(() => {
    const batchIds = datasets
      .filter((d) => d.id.startsWith('syn-batch-'))
      .map((d) => d.id);
    if (batchIds.length >= 2) return batchIds;
    return datasets.slice(0, 4).map((d) => d.id);
  }, [datasets]);

  const [selectedIds, setSelectedIds] = useState<string[]>(defaultSelected);
  const [waterfall, setWaterfall] = useState(false);
  const [useRawSignal, setUseRawSignal] = useState(false);
  const [rtTolerance, setRtTolerance] = useState(0.25);

  const toggleRun = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const processedList = useMemo(() => {
    return datasets
      .filter((d) => selectedIds.includes(d.id))
      .map((raw) => processChromatogram(raw, params));
  }, [datasets, selectedIds, params]);

  const comparison = useMemo(
    () => compareChromatograms(processedList, rtTolerance, calibration),
    [processedList, rtTolerance, calibration]
  );

  const overlaySeries: OverlaySeries[] = useMemo(() => {
    return processedList.map((p, idx) => ({
      id: p.raw.id,
      name: p.raw.name,
      color: getSeriesColor(idx),
      times: p.raw.times,
      values: useRawSignal ? p.raw.signals : p.corrected,
    }));
  }, [processedList, useRawSignal]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar'
              ? 'مقارنة العينات وتراكب الكروماتوجرامات'
              : 'Multi-Sample Overlay & Batch Comparison'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {language === 'ar'
              ? 'قارن بين Blank وStandard والعينات لاكتشاف انزياح زمن الاحتجاز وتغير المساحات والترحيل وانحراف خط الأساس.'
              : 'Overlay Blank, Standard, and Sample runs to compare RT, Peak Area, Height, Resolution, Concentration, Baseline Drift, and batch anomalies.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={waterfall}
              onChange={(e) => setWaterfall(e.target.checked)}
              className="accent-blue-700"
            />
            <span>{language === 'ar' ? 'إزاحة رأسية (Waterfall)' : 'Vertical Offset (Waterfall)'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={useRawSignal}
              onChange={(e) => setUseRawSignal(e.target.checked)}
              className="accent-blue-700"
            />
            <span>{language === 'ar' ? 'عرض الإشارة الخام (مع خط الأساس)' : 'Compare Raw Signal (With Baseline)'}</span>
          </label>
          <div className="flex items-center gap-1.5">
            <label htmlFor="rt-tol" className="text-slate-500">
              {language === 'ar' ? 'سماحية RT:' : 'RT Tolerance:'}
            </label>
            <input
              id="rt-tol"
              type="number"
              step="0.05"
              min="0.05"
              max="1.0"
              value={rtTolerance}
              onChange={(e) => setRtTolerance(Number(e.target.value) || 0.25)}
              className="w-16 px-2 py-1 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
        </div>
      </div>

      {/* Run Selection Checklist */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
          {language === 'ar'
            ? 'اختر التشغيلات للمقارنة والتراكب:'
            : 'Select Runs to Overlay & Compare:'}
        </div>
        <div className="flex flex-wrap gap-2">
          {datasets.map((ds) => {
            const active = selectedIds.includes(ds.id);
            const activeIndex = processedList.findIndex((p) => p.raw.id === ds.id);
            return (
              <button
                key={ds.id}
                type="button"
                onClick={() => toggleRun(ds.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-md border transition-colors ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 font-medium'
                    : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {active && (
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: getSeriesColor(activeIndex) }}
                  />
                )}
                <span>{ds.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Overlay Chart */}
      {processedList.length > 0 ? (
        <ChromatogramChart
          processed={processedList[0]}
          language={language}
          selectedPeakId={null}
          overlaySeries={overlaySeries}
          overlayWaterfallOffset={waterfall}
          height={410}
          chartId="comparison-overlay"
        />
      ) : (
        <div className="p-10 text-center text-sm text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">
          {language === 'ar'
            ? 'اختر كروماتوجرامين على الأقل للمقارنة.'
            : 'Select at least two chromatograms above to overlay and compare.'}
        </div>
      )}

      {/* Batch Anomaly Detection Panel */}
      {comparison && comparison.anomalies.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4" />
            <span>
              {language === 'ar'
                ? `تم رصد ${comparison.anomalies.length} تغيرات غير طبيعية بين التشغيلات`
                : `${comparison.anomalies.length} Abnormal Inter-Run Shifts Detected`}
            </span>
          </div>
          <ul className="space-y-1 text-xs text-amber-900/90 dark:text-amber-200/90 list-disc ps-5">
            {comparison.anomalies.map((a, i) => (
              <li key={i}>
                <strong>{a.chromatogramName}:</strong>{' '}
                {language === 'ar' ? a.messageAr : a.messageEn}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Aligned Peak Matrix */}
      {comparison && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar'
                ? 'مقارنة القمم المتناظرة (RT، المساحة، % من المعيار)'
                : 'Aligned Peak Comparison Matrix (RT, Area, % of Reference)'}
            </h2>
            <span className="text-xs text-slate-500">
              {language === 'ar' ? 'المرجع:' : 'Reference:'} {comparison.referenceName}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">
                    {language === 'ar' ? 'المجموعة / RT المرجعي' : 'Group / Ref RT'}
                  </th>
                  {processedList.map((p) => (
                    <th key={p.raw.id} className="px-3 py-2 text-end font-medium">
                      <div className="truncate max-w-[150px] ms-auto">{p.raw.name}</div>
                    </th>
                  ))}
                  <th className="px-3 py-2 text-end font-medium">Max ΔRT</th>
                  <th className="px-3 py-2 text-end font-medium">Area %RSD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {comparison.groups.map((g) => (
                  <tr key={g.groupId}>
                    <td className="px-3 py-2 font-mono font-medium text-slate-800 dark:text-slate-200">
                      {g.groupId} · {g.referenceRt.toFixed(2)} min
                      {g.anomalyFlags.length > 0 && (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          {g.anomalyFlags.join(', ')}
                        </div>
                      )}
                    </td>
                    {g.matches.map((m) => (
                      <td key={m.chromatogramId} className="px-3 py-2 text-end font-mono tabular-nums">
                        {m.peak ? (
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {m.peak.area.toFixed(1)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              RT {m.peak.retentionTime.toFixed(2)}
                              {m.rtShiftFromRef !== null && Math.abs(m.rtShiftFromRef) >= 0.02
                                ? ` (${m.rtShiftFromRef > 0 ? '+' : ''}${m.rtShiftFromRef.toFixed(2)})`
                                : ''}
                            </div>
                            {m.areaPercentOfRef !== null && (
                              <div className="text-[10px] text-blue-700 dark:text-blue-400">
                                {m.areaPercentOfRef.toFixed(1)}% ref
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    ))}
                    <td
                      className={`px-3 py-2 text-end font-mono tabular-nums ${
                        g.maxRtShift > 0.1 ? 'text-amber-600 font-semibold' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      ±{g.maxRtShift.toFixed(3)}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {g.areaRsdPercent !== null ? `${g.areaRsdPercent.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Baseline & Separation Quality Comparison */}
      {comparison && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar'
                ? 'مقارنة خط الأساس والضوضاء ودقة الفصل'
                : 'Baseline Drift, Noise RMS & Separation Quality Summary'}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'التشغيل' : 'Run'}</th>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'الدور' : 'Role'}</th>
                  <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'القمم' : 'Peaks'}</th>
                  <th className="px-3 py-2 text-end font-medium">Total Area</th>
                  <th className="px-3 py-2 text-end font-medium">Noise RMS</th>
                  <th className="px-3 py-2 text-end font-medium">Drift %</th>
                  <th className="px-3 py-2 text-end font-medium">Min Rs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {comparison.baselineComparison.map((row) => (
                  <tr key={row.chromatogramId}>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                      {row.chromatogramName}
                    </td>
                    <td className="px-3 py-2 uppercase font-mono text-[11px] text-slate-500">
                      {row.sampleRole}
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{row.peakCount}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{row.totalArea.toFixed(1)}</td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">{row.noiseRms.toFixed(3)}</td>
                    <td
                      className={`px-3 py-2 text-end font-mono tabular-nums ${
                        row.driftPercent > 15 ? 'text-amber-600 font-semibold' : ''
                      }`}
                    >
                      {row.driftPercent.toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-end font-mono tabular-nums">
                      {row.minResolution !== null ? row.minResolution.toFixed(2) : '—'}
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
