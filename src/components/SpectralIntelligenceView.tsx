import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import { SpectralContextSnapshot } from '../types/copilot';
import {
  AlertTriangle,
  Atom,
  Brain,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { SpectraWaveIcon } from './ui/ScientificIcons';
import {
  buildReferenceSpectralLibrary,
  buildSampleSpectra,
  DEFAULT_SPECTRAL_PARAMS,
  matchSpectrumAgainstLibrary,
  parseSpectrumCsv,
  processSpectrum,
  RawSpectrum,
  SpectralProcessingParams,
  SpectralTechnique,
} from '../engine/spectralEngine';
import { Language } from '../i18n/translations';
import { exportSvgElementAsPng, exportSvgElementAsSvg } from '../utils/chartExport';

interface SpectralIntelligenceViewProps {
  language: Language;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  onInspectCompoundInExplorer?: (query: string) => void;
  onActiveSpectrumChange?: (snapshot: SpectralContextSnapshot) => void;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

interface AiSpectrumResult {
  overview: string;
  regionAssignments: string[];
  overlappingOrArtifactNotes: string[];
  candidateAssessment: string;
  limitationsAndNextChecks: string;
}

export const SpectralIntelligenceView: React.FC<SpectralIntelligenceViewProps> = ({
  language,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  onInspectCompoundInExplorer,
  onActiveSpectrumChange,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [spectra, setSpectra] = useState<RawSpectrum[]>(() => buildSampleSpectra());
  const referenceLibrary = useMemo(() => buildReferenceSpectralLibrary(), []);
  const [activeId, setActiveId] = useState<string>('syn-spec-ftir-1');
  const [compareRefId, setCompareRefId] = useState<string>('ref-ftir-aspirin');
  const [params, setParams] = useState<SpectralProcessingParams>(DEFAULT_SPECTRAL_PARAMS);
  const [showRaw, setShowRaw] = useState<boolean>(true);
  const [showBaseline, setShowBaseline] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [libSearch, setLibSearch] = useState<string>('');
  const [uploadTech, setUploadTech] = useState<SpectralTechnique>('FTIR');
  const [xRange, setXRange] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; px: number; py: number } | null>(null);

  const [aiResult, setAiResult] = useState<AiSpectrumResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeRaw = useMemo(() => spectra.find((s) => s.id === activeId) ?? spectra[0], [spectra, activeId]);
  const processed = useMemo(() => processSpectrum(activeRaw, params), [activeRaw, params]);
  const matches = useMemo(
    () => matchSpectrumAgainstLibrary(processed, referenceLibrary),
    [processed, referenceLibrary]
  );

  useEffect(() => {
    if (!onActiveSpectrumChange || !activeRaw) return;
    const topMatch = matches[0]
      ? { name: matches[0].name, score: Number((matches[0].cosineScore * 100).toFixed(1)) }
      : null;
    onActiveSpectrumChange({
      spectrumId: activeRaw.id,
      name: activeRaw.name,
      technique: activeRaw.technique,
      xUnit: activeRaw.xUnit,
      yUnit: activeRaw.yUnit,
      peakCount: processed.peaks.length,
      majorPeaks: processed.peaks.slice(0, 8).map((p) => ({
        position: Number(p.x.toFixed(1)),
        intensity: Number(p.y.toFixed(3)),
        assignment: p.regionHint || undefined,
      })),
      topLibraryMatch: topMatch,
    });
  }, [onActiveSpectrumChange, activeRaw, processed, matches]);

  const compareRef = useMemo(
    () => referenceLibrary.find((r) => r.id === compareRefId && r.technique === activeRaw.technique) ?? null,
    [referenceLibrary, compareRefId, activeRaw.technique]
  );

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return referenceLibrary.filter(
      (r) => !q || r.name.toLowerCase().includes(q) || r.technique.toLowerCase().includes(q)
    );
  }, [referenceLibrary, libSearch]);

  const handleSelectSpectrum = (id: string) => {
    setActiveId(id);
    setXRange(null);
    setAiResult(null);
    const next = spectra.find((s) => s.id === id);
    if (next) {
      const matchingRef = referenceLibrary.find((r) => r.technique === next.technique);
      setCompareRefId(matchingRef?.id ?? '');
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSpectrumCsv(text, file.name, uploadTech);
    if (!parsed) {
      onNotify?.('error', 'Invalid Spectrum File', 'Expected two-column numeric CSV/TSV/TXT (X, Y) with at least 5 points.');
      return;
    }
    setSpectra((prev) => [parsed, ...prev]);
    setActiveId(parsed.id);
    setXRange(null);
    onNotify?.('success', 'Spectrum Imported', `${parsed.name} (${parsed.x.length} points)`);
  };

  const handleAiInterpret = async () => {
    if (!aiDataAuthorized) {
      setAiError('Enable AI data-sharing authorization first to request AI Spectral Interpretation.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await apiFetch('/api/ai/spectrum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          userAuthorizedDataShare: true,
          spectrumContext: {
            name: activeRaw.name,
            technique: activeRaw.technique,
            xUnit: activeRaw.xUnit,
            yUnit: activeRaw.yUnit,
            isSynthetic: activeRaw.isSynthetic,
            detectedPeaks: processed.peaks.slice(0, 15).map((p) => ({
              id: p.id,
              x: Number(p.x.toFixed(1)),
              intensity: Number(p.y.toFixed(4)),
              snr: Number(p.snr.toFixed(1)),
              regionHint: p.regionHint,
            })),
            topReferenceMatches: matches.slice(0, 3).map((m) => ({
              name: m.name,
              cosineScore: Number(m.cosineScore.toFixed(4)),
              pearsonR: Number(m.pearsonR.toFixed(4)),
              matchedPeaks: `${m.matchedPeaksCount}/${m.totalRefPeaks}`,
              source: m.sourceAttribution,
            })),
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI Spectral interpretation failed.');
      setAiResult(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Spectral AI error');
    } finally {
      setAiLoading(false);
    }
  };

  // --- SVG Plot Geometry ---
  const W = 960;
  const H = 350;
  const pad = { top: 24, right: 28, bottom: 44, left: 60 };
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;

  const fullMinX = Math.min(...activeRaw.x);
  const fullMaxX = Math.max(...activeRaw.x);
  const minX = xRange ? xRange[0] : fullMinX;
  const maxX = xRange ? xRange[1] : fullMaxX;

  const allY = [
    ...processed.corrected,
    ...(showRaw ? activeRaw.y : []),
    ...(compareRef ? compareRef.y : []),
  ];
  const minY = Math.min(0, ...allY);
  const maxY = Math.max(...allY, 0.1) * 1.12;

  const xScale = (xv: number) => {
    const t = (xv - minX) / Math.max(maxX - minX, 1e-9);
    return activeRaw.invertX ? pad.left + (1 - t) * pw : pad.left + t * pw;
  };
  const yScale = (yv: number) => pad.top + (1 - (yv - minY) / Math.max(maxY - minY, 1e-9)) * ph;

  const buildPath = (xs: number[], ys: number[]) =>
    xs
      .map((xv, i) => `${i === 0 ? 'M' : 'L'}${xScale(xv).toFixed(1)},${yScale(ys[i]).toFixed(1)}`)
      .join(' ');

  const zoomWindow = (factor: number) => {
    const mid = 0.5 * (minX + maxX);
    const half = 0.5 * (maxX - minX) * factor;
    const nMin = Math.max(fullMinX, mid - half);
    const nMax = Math.min(fullMaxX, mid + half);
    if (nMax - nMin >= fullMaxX - fullMinX - 1e-3) setXRange(null);
    else setXRange([nMin, nMax]);
  };

  const handleExport = async (fmt: 'png' | 'svg' | 'csv') => {
    const isDark = document.documentElement.classList.contains('dark');
    const safe = activeRaw.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 36);
    if (fmt === 'csv') {
      const header = [activeRaw.xLabel, 'Raw', 'Baseline', 'Processed'].join(',');
      const lines = activeRaw.x.map((x, i) =>
        [x, activeRaw.y[i], processed.baseline[i], processed.corrected[i]].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safe}_spectrum.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.('success', 'Spectrum CSV Exported');
      return;
    }
    const ok =
      fmt === 'png'
        ? await exportSvgElementAsPng(svgRef.current, `${safe}.png`, isDark, 2)
        : exportSvgElementAsSvg(svgRef.current, `${safe}.svg`, isDark);
    onNotify?.(ok ? 'success' : 'error', ok ? `Exported ${safe}.${fmt}` : 'Export failed');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[#dce4ee] dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0B1526] text-teal-400 dark:bg-teal-950/70 dark:text-teal-300 border border-[#1D3252] dark:border-teal-900/60 flex items-center justify-center shrink-0 mt-0.5">
            <SpectraWaveIcon className="w-4.5 h-4.5" />
          </div>
          <div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              FTIR · UV-Vis · Raman · Mass Spectrometry · Spectral Library Matching
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-0.5">
              {isAr ? 'الذكاء الطيفي (Spectral Intelligence)' : 'Spectral Intelligence Workspace'}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={uploadTech}
            onChange={(e) => setUploadTech(e.target.value as SpectralTechnique)}
            className="px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="FTIR">FTIR</option>
            <option value="UV-Vis">UV-Vis</option>
            <option value="Raman">Raman</option>
            <option value="MS">Mass Spec (m/z)</option>
          </select>
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 rounded-md cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            {isAr ? 'رفع طيف CSV' : 'Upload Spectrum CSV'}
            <input type="file" accept=".csv,.tsv,.txt" onChange={handleUploadFile} className="hidden" />
          </label>
        </div>
      </div>

      {/* Spectrum Selector Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {spectra.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => handleSelectSpectrum(s.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              s.id === activeRaw.id
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
            }`}
          >
            <span className="font-mono opacity-80 me-1.5">[{s.technique}]</span>
            {s.name}
          </button>
        ))}
      </div>

      {/* Interactive Spectrum Viewer */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded border ${showRaw ? 'bg-slate-800 text-white border-slate-800' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'}`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => setShowBaseline((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded border ${showBaseline ? 'bg-amber-600 text-white border-amber-600' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'}`}
            >
              AsLS Baseline
            </button>
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded border ${showLabels ? 'bg-blue-700 text-white border-blue-700' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'}`}
            >
              Peak Labels ({processed.peaks.length})
            </button>
            <select
              value={compareRefId}
              onChange={(e) => setCompareRefId(e.target.value)}
              className="px-2 py-1 text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
            >
              <option value="">No Reference Overlay</option>
              {referenceLibrary
                .filter((r) => r.technique === activeRaw.technique)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    Overlay: {r.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={() => zoomWindow(0.65)} className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">Zoom +</button>
            <button type="button" onClick={() => zoomWindow(1.5)} className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">Zoom −</button>
            <button type="button" onClick={() => setXRange(null)} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
            <button type="button" onClick={() => handleExport('png')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"><ImageIcon className="w-3 h-3" /> PNG</button>
            <button type="button" onClick={() => handleExport('svg')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"><Download className="w-3 h-3" /> SVG</button>
            <button type="button" onClick={() => handleExport('csv')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"><FileSpreadsheet className="w-3 h-3" /> CSV</button>
          </div>
        </div>

        {/* DSP Controls Ribbon */}
        {!activeRaw.isStickSpectrum && (
          <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-slate-500">SG Smooth:</span>
              <select
                value={params.smoothWindow}
                onChange={(e) => setParams((p) => ({ ...p, smoothWindow: Number(e.target.value) }))}
                className="px-2 py-0.5 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
              >
                <option value={1}>Off</option>
                <option value={5}>5 pts</option>
                <option value={7}>7 pts</option>
                <option value={11}>11 pts</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={params.applyBaseline}
                onChange={(e) => setParams((p) => ({ ...p, applyBaseline: e.target.checked }))}
              />
              <span>AsLS Baseline Correction</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-500">Min Prominence:</span>
              <input
                type="range"
                min={3}
                max={35}
                value={params.prominencePercent}
                onChange={(e) => setParams((p) => ({ ...p, prominencePercent: Number(e.target.value) }))}
                className="w-24"
              />
              <span className="font-mono tabular-nums">{params.prominencePercent}%</span>
            </label>
            <span className="ms-auto text-[11px] font-mono text-slate-500">
              {activeRaw.sourceAttribution}
            </span>
          </div>
        )}

        <div className="p-3 relative">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto cursor-crosshair select-none"
            onDoubleClick={() => setXRange(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const px = ((e.clientX - rect.left) / rect.width) * W;
              const py = ((e.clientY - rect.top) / rect.height) * H;
              if (px < pad.left || px > W - pad.right) {
                setCursor(null);
                return;
              }
              const frac = (px - pad.left) / pw;
              const xv = activeRaw.invertX ? maxX - frac * (maxX - minX) : minX + frac * (maxX - minX);
              let bestIdx = 0;
              let bestD = Infinity;
              activeRaw.x.forEach((x, idx) => {
                const d = Math.abs(x - xv);
                if (d < bestD) {
                  bestD = d;
                  bestIdx = idx;
                }
              });
              setCursor({
                x: activeRaw.x[bestIdx],
                y: processed.corrected[bestIdx],
                px: xScale(activeRaw.x[bestIdx]),
                py: yScale(processed.corrected[bestIdx]),
              });
            }}
            onMouseLeave={() => setCursor(null)}
          >
            <defs>
              <clipPath id="spec-clip">
                <rect x={pad.left} y={pad.top} width={pw} height={ph} />
              </clipPath>
            </defs>

            {/* Gridlines */}
            {Array.from({ length: 6 }, (_, i) => {
              const xv = minX + (i / 5) * (maxX - minX);
              const px = xScale(xv);
              return (
                <g key={`gx-${i}`}>
                  <line x1={px} x2={px} y1={pad.top} y2={pad.top + ph} className="stroke-slate-100 dark:stroke-slate-800" />
                  <text x={px} y={pad.top + ph + 16} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono tabular-nums">
                    {xv.toFixed(0)}
                  </text>
                </g>
              );
            })}
            {Array.from({ length: 5 }, (_, i) => {
              const yv = minY + (i / 4) * (maxY - minY);
              const py = yScale(yv);
              return (
                <g key={`gy-${i}`}>
                  <line x1={pad.left} x2={pad.left + pw} y1={py} y2={py} className="stroke-slate-100 dark:stroke-slate-800" />
                  <text x={pad.left - 8} y={py + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono tabular-nums">
                    {yv.toFixed(2)}
                  </text>
                </g>
              );
            })}

            <rect x={pad.left} y={pad.top} width={pw} height={ph} fill="none" className="stroke-slate-300 dark:stroke-slate-700" />

            <g clipPath="url(#spec-clip)">
              {activeRaw.isStickSpectrum ? (
                <>
                  {compareRef &&
                    compareRef.x.map((mz, i) => (
                      <line
                        key={`ref-st-${i}`}
                        x1={xScale(mz) + 2}
                        x2={xScale(mz) + 2}
                        y1={yScale(0)}
                        y2={yScale(compareRef.y[i])}
                        stroke="#10b981"
                        strokeWidth={2}
                        opacity={0.55}
                      />
                    ))}
                  {activeRaw.x.map((mz, i) => (
                    <line
                      key={`st-${i}`}
                      x1={xScale(mz)}
                      x2={xScale(mz)}
                      y1={yScale(0)}
                      y2={yScale(activeRaw.y[i])}
                      stroke="#1d4ed8"
                      strokeWidth={2.5}
                    />
                  ))}
                </>
              ) : (
                <>
                  {showRaw && (
                    <path d={buildPath(activeRaw.x, activeRaw.y)} fill="none" stroke="#94a3b8" strokeWidth={1.2} strokeDasharray="3,2" />
                  )}
                  {showBaseline && params.applyBaseline && (
                    <path d={buildPath(activeRaw.x, processed.baseline)} fill="none" stroke="#d97706" strokeWidth={1.2} strokeDasharray="4,3" />
                  )}
                  {compareRef && (
                    <path d={buildPath(compareRef.x, compareRef.y)} fill="none" stroke="#059669" strokeWidth={1.5} opacity={0.7} />
                  )}
                  <path d={buildPath(activeRaw.x, processed.corrected)} fill="none" stroke="#1d4ed8" strokeWidth={2} />
                </>
              )}

              {showLabels &&
                processed.peaks.map((pk) => (
                  <g key={pk.id}>
                    <circle cx={xScale(pk.x)} cy={yScale(pk.y)} r={3} fill="#1d4ed8" />
                    <text
                      x={xScale(pk.x)}
                      y={Math.max(pad.top + 12, yScale(pk.y) - 8)}
                      textAnchor="middle"
                      className="fill-slate-800 dark:fill-slate-200 text-[9.5px] font-mono"
                    >
                      {pk.x.toFixed(0)}
                    </text>
                  </g>
                ))}

              {cursor && (
                <g>
                  <line x1={cursor.px} x2={cursor.px} y1={pad.top} y2={pad.top + ph} stroke="#64748b" strokeDasharray="2,2" />
                  <circle cx={cursor.px} cy={cursor.py} r={3.5} fill="#0ea5e9" />
                </g>
              )}
            </g>

            <text x={pad.left + pw / 2} y={H - 8} textAnchor="middle" className="fill-slate-600 dark:fill-slate-400 text-[11px]">
              {activeRaw.xLabel} ({activeRaw.xUnit}){activeRaw.invertX ? ' [Standard Inverted Axis]' : ''}
            </text>
            <text
              x={16}
              y={pad.top + ph / 2}
              textAnchor="middle"
              transform={`rotate(-90 16 ${pad.top + ph / 2})`}
              className="fill-slate-600 dark:fill-slate-400 text-[11px]"
            >
              {activeRaw.yLabel} ({activeRaw.yUnit})
            </text>
          </svg>

          {cursor && (
            <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
              Cursor: {activeRaw.xLabel} = {cursor.x.toFixed(2)} {activeRaw.xUnit} · Processed = {cursor.y.toFixed(4)} {activeRaw.yUnit}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Detected Peaks + Reference Library Screening + AI Spectral Interpretation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Detected Spectral Peaks & Tentative Region Hints
          </h2>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-start">
                  <th className="py-1.5 text-start">ID</th>
                  <th className="py-1.5 text-end">{activeRaw.xLabel} ({activeRaw.xUnit})</th>
                  <th className="py-1.5 text-end">Intensity</th>
                  <th className="py-1.5 text-start ps-3">Possible Functional Group / Region</th>
                </tr>
              </thead>
              <tbody>
                {processed.peaks.map((pk) => (
                  <tr key={pk.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-1.5 font-mono font-semibold text-blue-700 dark:text-blue-400">{pk.id}</td>
                    <td className="py-1.5 text-end font-mono tabular-nums">{pk.x.toFixed(1)}</td>
                    <td className="py-1.5 text-end font-mono tabular-nums">{pk.y.toFixed(3)}</td>
                    <td className="py-1.5 ps-3 text-slate-600 dark:text-slate-300">{pk.regionHint || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Note: Functional-group regions are tentative screening indicators only; overlapping bands require orthogonal confirmation (authentic standard, MS, or NMR).
          </p>
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Reference Spectral Library Screening</h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute start-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Search reference..."
                className="ps-7 pe-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
              />
            </div>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {matches.map((m) => (
              <div
                key={m.referenceId}
                className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{m.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{m.sourceAttribution}</div>
                </div>
                <div className="text-end shrink-0 font-mono tabular-nums">
                  <div className="font-semibold text-blue-700 dark:text-blue-400">
                    Cosine {(m.cosineScore * 100).toFixed(1)}%
                  </div>
                  <div className="text-[10px] text-slate-500">
                    r={m.pearsonR.toFixed(3)} · {m.matchedPeaksCount}/{m.totalRefPeaks} peaks
                  </div>
                  <div className="flex items-center justify-end gap-2 mt-0.5">
                    <button
                      type="button"
                      onClick={() => setCompareRefId(m.referenceId)}
                      className="text-[10px] text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Overlay on plot
                    </button>
                    {onInspectCompoundInExplorer && (
                      <button
                        type="button"
                        onClick={() =>
                          onInspectCompoundInExplorer(
                            m.name.replace(/\s*\([^)]*\)/g, '').replace(/\s*[-—].*$/, '').trim()
                          )
                        }
                        className="inline-flex items-center gap-0.5 text-[10px] text-cyan-700 dark:text-cyan-400 hover:underline"
                      >
                        <Atom className="w-2.5 h-2.5" />
                        {isAr ? 'استكشاف 3D' : '3D Structure'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {libSearch && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                Library records matching "{libSearch}": {filteredLibrary.length} across all techniques.
              </div>
            )}
          </div>
          <div className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>Similarity scores are screening aids only — never conclusive identification on ambiguous matches.</span>
          </div>
        </div>
      </div>

      {/* AI Spectral Interpretation Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              AI Spectral Interpretation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Interprets detected bands, possible functional groups, overlapping regions, and screening limitations using Gemini AI.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={aiDataAuthorized}
                onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
              />
              Authorize AI
            </label>
            <button
              type="button"
              onClick={handleAiInterpret}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
              Interpret Active Spectrum
            </button>
          </div>
        </div>

        {aiError && <div className="text-xs text-rose-600 dark:text-rose-400">{aiError}</div>}

        {aiResult && (
          <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{aiResult.overview}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Region & Functional Group Assignments</div>
                <ul className="list-disc ps-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {aiResult.regionAssignments.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Overlapping Bands & Artifact Notes</div>
                <ul className="list-disc ps-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {aiResult.overlappingOrArtifactNotes.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            </div>
            <div className="text-slate-700 dark:text-slate-300">
              <strong>Candidate Assessment:</strong> {aiResult.candidateAssessment}
            </div>
            <div className="text-[11px] text-amber-800 dark:text-amber-300 pt-2 border-t border-slate-200 dark:border-slate-800">
              <strong>Limitations & Orthogonal Verification:</strong> {aiResult.limitationsAndNextChecks}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
