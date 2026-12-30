import React, { useMemo, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  FileSearch,
  Loader2,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  inspectAnalyticalFileFormat,
  InstrumentAssetRecord,
  LabWorkspaceState,
  TROUBLESHOOTING_KB,
} from '../engine/labOpsEngine';
import { ProcessedChromatogram } from '../engine/types';
import { Language } from '../i18n/translations';

const SUPPORTED_TECHNIQUES: InstrumentAssetRecord['technique'][] = [
  'HPLC',
  'UHPLC',
  'GC',
  'GC-MS',
  'LC-MS',
  'ICP-OES',
  'ICP-MS',
  'IC',
  'FTIR',
  'UV-Vis',
  'Raman',
  'NMR',
];

// ============================================================================
// MODULE 8: INSTRUMENT INTELLIGENCE (OFFLINE DATA WORKFLOW & FLEET TRACKER)
// ============================================================================

interface InstrumentIntelligenceViewProps {
  language: Language;
  labState: LabWorkspaceState;
  onUpdateLabState: (next: LabWorkspaceState) => void;
}

export const InstrumentIntelligenceView: React.FC<InstrumentIntelligenceViewProps> = ({
  language,
  labState,
  onUpdateLabState,
}) => {
  const isAr = language === 'ar';
  const [techniqueFilter, setTechniqueFilter] = useState<string>('ALL');
  const [testFileName, setTestFileName] = useState('Nexis_GC2030_Batch04.csv');
  const [testFileHeader, setTestFileHeader] = useState('[Header]\nApplication Name\tLabSolutions\nR.Time (min)\tIntensity');

  const formatReport = useMemo(
    () => inspectAnalyticalFileFormat(testFileName, testFileHeader),
    [testFileName, testFileHeader]
  );

  const filteredAssets = useMemo(
    () =>
      techniqueFilter === 'ALL'
        ? labState.instrumentAssets
        : labState.instrumentAssets.filter((a) => a.technique === techniqueFilter),
    [labState.instrumentAssets, techniqueFilter]
  );

  const handleUpdateAssetStatus = (id: string, status: InstrumentAssetRecord['status']) => {
    onUpdateLabState({
      ...labState,
      instrumentAssets: labState.instrumentAssets.map((a) => (a.id === id ? { ...a, status } : a)),
    });
  };

  const handleFileInspectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTestFileName(file.name);
    try {
      const slice = await file.slice(0, 800).text();
      setTestFileHeader(slice);
    } catch {
      setTestFileHeader('');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
          {isAr
            ? 'ذكاء الأجهزة التحليلية وسير عمل البيانات (Instrument Intelligence)'
            : 'Instrument Intelligence & Open File Format Registry'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? 'سجل 12 تقنية تحليلية، فاحص تنسيقات الملفات المفتوحة، متابعة المعايرة والصيانة، واتجاهات الأداء (%RSD) دون اتصال مباشر بالأجهزة.'
            : '12-technique analytical registry, open file format validator (CSV, JCAMP-DX, mzML, NetCDF), calibration/maintenance tracking, and check-standard %RSD performance trends.'}
        </p>
      </div>

      {/* Explicit Offline-Only Boundary Banner */}
      <div className="px-4 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
        <Cpu className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
        <span>
          {isAr
            ? 'ملاحظة: هذه الوحدة تعمل على ملفات البيانات المصدرة فقط ولا تدعي وجود اتصال حي أو تحكم مباشر بأجهزة المختبر.'
            : 'Offline Data-Workflow Only: ChromAI tracks exported open data files, maintenance schedules, and performance trends — it never claims live serial/LAN instrument control or native vendor binary decoding.'}
        </span>
      </div>

      {/* 12-Technique Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setTechniqueFilter('ALL')}
          className={`px-2.5 py-1 rounded border font-medium ${
            techniqueFilter === 'ALL'
              ? 'bg-blue-700 text-white border-blue-700'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          All 12 Techniques
        </button>
        {SUPPORTED_TECHNIQUES.map((tech) => (
          <button
            key={tech}
            type="button"
            onClick={() => setTechniqueFilter(tech)}
            className={`px-2.5 py-1 rounded border font-mono text-[11px] ${
              techniqueFilter === tech
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {tech}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Instrument Fleet Cards + %RSD Sparklines */}
        <div className="xl:col-span-8 space-y-4">
          {filteredAssets.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs text-slate-500">
              No benchtop assets currently registered for <strong>{techniqueFilter}</strong>. Open file formats (CSV, JCAMP-DX, mzML) remain supported in New Analysis & Spectral Intelligence.
            </div>
          ) : (
            filteredAssets.map((asset) => {
              const trend = asset.performanceTrendRsd;
              const maxRsd = Math.max(2.0, ...trend);
              const sparkPts = trend
                .map((v, i) => {
                  const x = trend.length > 1 ? (i / (trend.length - 1)) * 120 : 60;
                  const y = 32 - (v / maxRsd) * 26;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              const latestRsd = trend[trend.length - 1] ?? 0;

              return (
                <div
                  key={asset.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {asset.technique}
                        </span>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {asset.name}
                        </h3>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {asset.manufacturer} {asset.model} · S/N <span className="font-mono">{asset.serialNumber}</span>
                      </div>
                    </div>

                    <select
                      aria-label={`Status for ${asset.name}`}
                      value={asset.status}
                      onChange={(e) =>
                        handleUpdateAssetStatus(asset.id, e.target.value as InstrumentAssetRecord['status'])
                      }
                      className="px-2 py-1 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      <option value="Operational">Operational</option>
                      <option value="Calibration Due">Calibration Due</option>
                      <option value="Maintenance Required">Maintenance Required</option>
                      <option value="Offline">Offline</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="md:col-span-7 space-y-1">
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        Last Cal: {asset.lastCalibrationDate} · Next Cal Due:{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {asset.nextCalibrationDue}
                        </strong>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Open Formats: {asset.supportedOpenFormats.join(' · ')}
                      </div>
                      <div className="text-[11px] text-slate-500">{asset.serviceNotes}</div>
                    </div>

                    {/* %RSD Performance Sparkline */}
                    <div className="md:col-span-5 flex items-center justify-end gap-3">
                      <div className="text-end">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          Check Std %RSD
                        </div>
                        <div className="font-mono font-semibold text-sm tabular-nums">
                          {latestRsd.toFixed(2)}%
                        </div>
                      </div>
                      <svg viewBox="0 0 124 36" className="w-32 h-9 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 p-1">
                        <polyline
                          points={sparkPts}
                          fill="none"
                          stroke="#1d4ed8"
                          strokeWidth={1.8}
                        />
                      </svg>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Open File Format Recognizer Widget */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3.5 h-fit text-xs">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
            <FileSearch className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            Analytical File Format Recognizer
          </h2>
          <p className="text-[11px] text-slate-500">
            Verify whether an instrument export file uses an open documented format (CSV, JCAMP-DX, mzML, NetCDF) or a proprietary vendor binary (.raw, .lcd, .gcd, .d).
          </p>

          <div className="space-y-2">
            <div>
              <label className="block text-slate-500 mb-1">Filename (or drop file to inspect)</label>
              <input
                type="text"
                value={testFileName}
                onChange={(e) => setTestFileName(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <label className="inline-block text-[11px] text-blue-700 dark:text-blue-400 hover:underline cursor-pointer">
              Inspect a local file header...
              <input type="file" onChange={handleFileInspectUpload} className="hidden" />
            </label>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {['sample.jdx', 'lcms_run.mzML', 'shimadzu_export.csv', 'vendor_binary.gcd'].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setTestFileName(ex);
                    setTestFileHeader(ex.endsWith('.jdx') ? '##JCAMP-DX=5.00\n##DATA TYPE=INFRARED SPECTRUM' : '');
                  }}
                  className="px-2 py-0.5 font-mono text-[10px] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold">
              {formatReport.isOpenDocumentedFormat ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span>{formatReport.validationStatus}</span>
            </div>
            <div className="text-slate-700 dark:text-slate-300">{formatReport.recognizedFormat}</div>
            <div className="text-[11px] text-slate-500">
              Technique: <span className="font-mono">{formatReport.suggestedTechnique}</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
              {formatReport.guidance}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 9: AI ANALYTICAL TROUBLESHOOTING CENTER
// ============================================================================

interface TroubleshootingCenterViewProps {
  language: Language;
  activeProcessed: ProcessedChromatogram;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
}

interface AiTroubleshootResponse {
  safetyWarnings: string[];
  rankedCauses: {
    cause: string;
    evidenceBasis: string;
    safeVerificationStep: string;
    distinguishingObservation: string;
  }[];
  recommendedDocumentation: string[];
}

export const TroubleshootingCenterView: React.FC<TroubleshootingCenterViewProps> = ({
  language,
  activeProcessed,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
}) => {
  const isAr = language === 'ar';
  const [selectedTech, setSelectedTech] = useState<'HPLC' | 'GC' | 'UV-Vis' | 'FTIR'>('HPLC');
  const matchingEntries = useMemo(
    () => TROUBLESHOOTING_KB.filter((e) => e.technique === selectedTech),
    [selectedTech]
  );
  const [selectedEntryId, setSelectedEntryId] = useState<string>(matchingEntries[0]?.id ?? TROUBLESHOOTING_KB[0].id);

  const activeEntry =
    matchingEntries.find((e) => e.id === selectedEntryId) ?? matchingEntries[0] ?? TROUBLESHOOTING_KB[0];

  const [customDetails, setCustomDetails] = useState('');
  const [aiResult, setAiResult] = useState<AiTroubleshootResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleAiTroubleshoot = async () => {
    if (!aiDataAuthorized) {
      setAiError(
        isAr
          ? 'يرجى تفويض مشاركة البيانات التحليلية مع الذكاء الاصطناعي أولاً.'
          : 'Please authorize sharing active chromatogram diagnostic metrics with Gemini AI first.'
      );
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/ai/troubleshoot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          userAuthorizedDataShare: true,
          technique: selectedTech,
          symptom: activeEntry.symptom,
          observedDetails: customDetails,
          activeMetrics: {
            dataset: activeProcessed.raw.name,
            technique: activeProcessed.raw.technique,
            noiseRms: activeProcessed.noiseRms,
            baselineDriftPercent: activeProcessed.baselineDriftPercent,
            peakCount: activeProcessed.peaks.length,
            worstTailingTf: activeProcessed.peaks.length
              ? Math.max(...activeProcessed.peaks.map((p) => p.tailingFactor))
              : null,
            lowestResolutionRs:
              activeProcessed.resolutions
                .map((r) => r.resolution)
                .filter((r) => Number.isFinite(r))
                .sort((a, b) => a - b)[0] ?? null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Troubleshooting failed');
      setAiResult(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI Troubleshooting request failed');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {isAr
              ? 'مركز استكشاف الأعطال التحليلية (AI Troubleshooting Center)'
              : 'Analytical Instrument Troubleshooting Center'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? 'دليل استكشاف أعطال HPLC وGC وUV-Vis وFTIR مرتب حسب الدليل العلمي مع تحذيرات السلامة المخبرية واختبارات التمييز.'
              : 'Evidence-ranked root causes, mandatory laboratory safety warnings, safe diagnostic checks, and AI troubleshooting grounded in your active chromatogram metrics.'}
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 text-xs">
          {(['HPLC', 'GC', 'UV-Vis', 'FTIR'] as const).map((tech) => (
            <button
              key={tech}
              type="button"
              onClick={() => {
                setSelectedTech(tech);
                const first = TROUBLESHOOTING_KB.find((e) => e.technique === tech);
                if (first) setSelectedEntryId(first.id);
                setAiResult(null);
              }}
              className={`px-3 py-1.5 rounded font-medium ${
                selectedTech === tech
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tech}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Symptom Selector + Structured Safety & Root Cause Guide */}
        <div className="xl:col-span-7 space-y-4">
          <div className="flex flex-wrap gap-2">
            {matchingEntries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedEntryId(entry.id)}
                className={`px-3 py-1.5 text-xs rounded-md border font-medium ${
                  activeEntry.id === entry.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {entry.symptom}
              </button>
            ))}
          </div>

          {/* Mandatory Safety Warning */}
          <div className="p-4 rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <div className="font-bold uppercase tracking-wider text-[11px]">
                Mandatory Laboratory Safety Warning
              </div>
              <p className="mt-1 leading-relaxed">{activeEntry.safetyWarning}</p>
            </div>
          </div>

          {/* Evidence-Ranked Root Causes */}
          <div className="space-y-3">
            {activeEntry.possibleCauses.map((c, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 text-xs"
              >
                <div className="flex items-start gap-2">
                  <Wrench className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {idx + 1}. {c.cause}
                    </h3>
                    <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                      <strong>Evidence Indicator:</strong> {c.evidenceIndicator}
                    </div>
                  </div>
                </div>
                <div className="ps-6 space-y-2">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Safe Verification Steps:
                    </div>
                    <ul className="list-disc ps-4 mt-0.5 space-y-0.5 text-slate-600 dark:text-slate-300">
                      {c.safeVerificationSteps.map((st, sIdx) => (
                        <li key={sIdx}>{st}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <strong>Distinguishing Observation:</strong> {c.distinguishingObservation}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">Ref: {c.referenceDoc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: AI Context-Grounded Troubleshooter */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4 h-fit text-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              AI Evidence-Based Troubleshooting Assistant
            </h2>
            <p className="text-[11px] text-slate-500 mt-1">
              Grounds troubleshooting in your active chromatogram ({activeProcessed.raw.name}:{' '}
              {activeProcessed.peaks.length} peaks, noise RMS {activeProcessed.noiseRms.toFixed(3)}) without fabricating numerical probabilities.
            </p>
          </div>

          <textarea
            rows={3}
            value={customDetails}
            onChange={(e) => setCustomDetails(e.target.value)}
            placeholder="Describe additional observations (e.g. pressure rose from 140 to 260 bar during 75% ACN ramp, neutral peaks symmetric while amine peaks tail)..."
            className="w-full px-2.5 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          />

          <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={aiDataAuthorized}
              onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
              className="mt-0.5 accent-blue-700"
            />
            <span>Authorize sending active run metrics & symptom details to Gemini AI.</span>
          </label>

          <button
            type="button"
            disabled={aiLoading}
            onClick={handleAiTroubleshoot}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
            Generate Evidence-Ranked Diagnostic Plan
          </button>

          {aiError && (
            <div className="p-2.5 rounded border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300">
              {aiError}
            </div>
          )}

          {aiResult && (
            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-900 dark:text-rose-200">
                <div className="font-semibold">AI Safety Reminders</div>
                <ul className="list-disc ps-4 mt-1 space-y-0.5">
                  {aiResult.safetyWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
              {aiResult.rankedCauses.map((rc, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {i + 1}. {rc.cause}
                  </div>
                  <div className="text-blue-700 dark:text-blue-400">Evidence: {rc.evidenceBasis}</div>
                  <div>Check: {rc.safeVerificationStep}</div>
                  <div className="text-slate-500">Distinguishes via: {rc.distinguishingObservation}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
