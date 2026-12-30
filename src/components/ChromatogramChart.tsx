import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Peak, PeakCandidate, ProcessedChromatogram } from '../engine/types';
import { Language, TRANSLATIONS } from '../i18n/translations';
import {
  exportPlottedDataAsCsv,
  exportSvgElementAsPng,
  exportSvgElementAsSvg,
} from '../utils/chartExport';

export interface OverlaySeries {
  id: string;
  name: string;
  color: string;
  times: readonly number[];
  values: readonly number[];
}

interface ChromatogramChartProps {
  processed: ProcessedChromatogram;
  previewProcessed?: ProcessedChromatogram | null;
  language: Language;
  selectedPeakId: string | null;
  onSelectPeak?: (peakId: string | null) => void;
  onSelectCandidate?: (candidate: PeakCandidate) => void;
  onManualBoundsChange?: (peakId: string, startTime: number, endTime: number) => void;
  onNotify?: (variant: 'success' | 'error' | 'info', title: string, message?: string) => void;
  showManualHandles?: boolean;
  overlaySeries?: OverlaySeries[];
  overlayWaterfallOffset?: boolean;
  height?: number;
  compact?: boolean;
  chartId?: string;
}

const TRACE_COLORS = ['#1d4ed8', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];

export function getSeriesColor(index: number): string {
  return TRACE_COLORS[index % TRACE_COLORS.length];
}

/**
 * Min–Max Envelope Downsampling: preserves every sharp narrow peak and deep valley
 * across 100k–1M point chromatograms while bounding rendered SVG vertices to <= 2 * maxBuckets.
 */
function downsampleEnvelopeIndices(
  values: readonly number[],
  startIdx: number,
  endIdx: number,
  maxBuckets: number
): number[] {
  const count = endIdx - startIdx + 1;
  if (count <= maxBuckets * 2) {
    const out: number[] = [];
    for (let i = startIdx; i <= endIdx; i++) out.push(i);
    return out;
  }
  const bucketSize = count / maxBuckets;
  const out: number[] = [startIdx];
  for (let b = 0; b < maxBuckets; b++) {
    const bStart = Math.floor(startIdx + b * bucketSize);
    const bEnd = Math.min(endIdx, Math.floor(startIdx + (b + 1) * bucketSize) - 1);
    if (bEnd < bStart) continue;
    let minIdx = bStart;
    let maxIdx = bStart;
    let minV = values[bStart];
    let maxV = values[bStart];
    for (let i = bStart + 1; i <= bEnd; i++) {
      const v = values[i];
      if (v < minV) {
        minV = v;
        minIdx = i;
      }
      if (v > maxV) {
        maxV = v;
        maxIdx = i;
      }
    }
    if (minIdx < maxIdx) {
      if (out[out.length - 1] !== minIdx) out.push(minIdx);
      if (out[out.length - 1] !== maxIdx) out.push(maxIdx);
    } else if (maxIdx < minIdx) {
      if (out[out.length - 1] !== maxIdx) out.push(maxIdx);
      if (out[out.length - 1] !== minIdx) out.push(minIdx);
    } else if (out[out.length - 1] !== minIdx) {
      out.push(minIdx);
    }
  }
  if (out[out.length - 1] !== endIdx) out.push(endIdx);
  return out;
}

function sampleSeriesAtTime(times: readonly number[], values: readonly number[], t: number): number | null {
  if (times.length === 0) return null;
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return values[lo] ?? null;
}

export const ChromatogramChart: React.FC<ChromatogramChartProps> = ({
  processed,
  previewProcessed = null,
  language,
  selectedPeakId,
  onSelectPeak,
  onSelectCandidate,
  onManualBoundsChange,
  onNotify,
  showManualHandles = false,
  overlaySeries,
  overlayWaterfallOffset = false,
  height = 420,
  compact = false,
  chartId = 'main-chromatogram',
}) => {
  const t = TRANSLATIONS[language];
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [showRaw, setShowRaw] = useState(false);
  const [showSmoothed, setShowSmoothed] = useState(false);
  const [showProcessed, setShowProcessed] = useState(true);
  const [showBaseline, setShowBaseline] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showAreaAnnotations, setShowAreaAnnotations] = useState(false);
  const [showIntegration, setShowIntegration] = useState(true);
  const [showRejectedCandidates, setShowRejectedCandidates] = useState(false);
  const [highlightOverlap, setHighlightOverlap] = useState(true);
  const [hoveredCandidate, setHoveredCandidate] = useState<PeakCandidate | null>(null);
  const [interactionMode, setInteractionMode] = useState<'zoom' | 'pan'>('zoom');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hiddenOverlayIds, setHiddenOverlayIds] = useState<Record<string, boolean>>({});

  const isOverlayMode = Boolean(overlaySeries && overlaySeries.length > 0);
  const visibleOverlaySeries = useMemo(
    () => (overlaySeries ? overlaySeries.filter((s) => !hiddenOverlayIds[s.id]) : []),
    [overlaySeries, hiddenOverlayIds]
  );

  // Close fullscreen on Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  // Full data bounds
  const fullBounds = useMemo(() => {
    if (isOverlayMode && visibleOverlaySeries.length > 0) {
      let xMin = Infinity;
      let xMax = -Infinity;
      let yMin = Infinity;
      let yMax = -Infinity;
      let maxRange = 0;
      for (const s of visibleOverlaySeries) {
        if (s.times.length === 0) continue;
        xMin = Math.min(xMin, s.times[0]);
        xMax = Math.max(xMax, s.times[s.times.length - 1]);
        let sMin = Infinity;
        let sMax = -Infinity;
        for (const v of s.values) {
          if (v < sMin) sMin = v;
          if (v > sMax) sMax = v;
        }
        maxRange = Math.max(maxRange, sMax - sMin);
        yMin = Math.min(yMin, sMin);
        yMax = Math.max(yMax, sMax);
      }
      if (overlayWaterfallOffset && visibleOverlaySeries.length > 1) {
        yMax += maxRange * 0.45 * (visibleOverlaySeries.length - 1);
      }
      if (!Number.isFinite(xMin)) return { xMin: 0, xMax: 10, yMin: 0, yMax: 100 };
      const yPad = Math.max((yMax - yMin) * 0.12, 1);
      return { xMin, xMax, yMin: yMin - yPad * 0.4, yMax: yMax + yPad };
    }

    const times = processed.raw.times;
    if (times.length === 0) return { xMin: 0, xMax: 10, yMin: 0, yMax: 100 };
    const xMin = times[0];
    const xMax = times[times.length - 1];
    let yMin = Infinity;
    let yMax = -Infinity;

    const consider = (arr: readonly number[]) => {
      for (const v of arr) {
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
    };
    if (showProcessed || (!showRaw && !showSmoothed && !showBaseline)) consider(processed.corrected);
    if (previewProcessed) consider(previewProcessed.corrected);
    if (showRaw) consider(processed.raw.signals);
    if (showSmoothed) consider(processed.smoothed);
    if (showBaseline && (showRaw || showSmoothed)) consider(processed.baseline);

    if (!Number.isFinite(yMin)) {
      yMin = 0;
      yMax = 100;
    }
    const ySpan = Math.max(yMax - yMin, 1);
    return {
      xMin,
      xMax: Math.max(xMax, xMin + 0.1),
      yMin: yMin - ySpan * 0.08,
      yMax: yMax + ySpan * 0.16,
    };
  }, [
    processed,
    previewProcessed,
    showRaw,
    showSmoothed,
    showProcessed,
    showBaseline,
    isOverlayMode,
    visibleOverlaySeries,
    overlayWaterfallOffset,
  ]);

  const [viewBox, setViewBox] = useState<{ xMin: number; xMax: number; yMin: number; yMax: number } | null>(null);

  // Reset zoom when switching dataset or raw/smoothed scale
  const datasetKey = isOverlayMode
    ? overlaySeries?.map((s) => s.id).join(',')
    : `${processed.raw.id}:${showRaw}:${showSmoothed}`;
  const lastDatasetKeyRef = useRef(datasetKey);
  if (lastDatasetKeyRef.current !== datasetKey) {
    lastDatasetKeyRef.current = datasetKey;
    if (viewBox !== null) {
      setViewBox(null);
    }
  }

  const activeBounds = viewBox ?? fullBounds;

  const [cursor, setCursor] = useState<{
    xPx: number;
    yPx: number;
    time: number;
    processedY: number;
    rawY: number;
    baselineY: number;
    hoveredPeak: Peak | null;
    overlayValues: { name: string; color: string; value: number }[];
  } | null>(null);

  const [dragState, setDragState] = useState<{
    type: 'zoom' | 'pan' | 'handle-start' | 'handle-end';
    startPx: { x: number; y: number };
    currentPx: { x: number; y: number };
    initialBounds: { xMin: number; xMax: number; yMin: number; yMax: number };
    peak?: Peak;
  } | null>(null);

  const effectiveHeight = isFullscreen ? 560 : height;
  const svgWidth = 1040;
  const svgHeight = effectiveHeight;
  const margin = compact
    ? { top: 18, right: 20, bottom: 32, left: 56 }
    : { top: 26, right: 28, bottom: 44, left: 68 };
  const plotW = svgWidth - margin.left - margin.right;
  const plotH = svgHeight - margin.top - margin.bottom;

  const xScale = (tVal: number) =>
    margin.left + ((tVal - activeBounds.xMin) / Math.max(activeBounds.xMax - activeBounds.xMin, 1e-9)) * plotW;
  const yScale = (yVal: number) =>
    margin.top + (1 - (yVal - activeBounds.yMin) / Math.max(activeBounds.yMax - activeBounds.yMin, 1e-9)) * plotH;
  const xInvert = (px: number) =>
    activeBounds.xMin + ((px - margin.left) / plotW) * (activeBounds.xMax - activeBounds.xMin);
  const yInvert = (py: number) =>
    activeBounds.yMin + (1 - (py - margin.top) / plotH) * (activeBounds.yMax - activeBounds.yMin);

  const xTicks = useMemo(() => {
    const count = compact ? 5 : 8;
    const span = activeBounds.xMax - activeBounds.xMin;
    return Array.from({ length: count + 1 }, (_, i) => activeBounds.xMin + (span * i) / count);
  }, [activeBounds.xMin, activeBounds.xMax, compact]);

  const yTicks = useMemo(() => {
    const count = compact ? 4 : 5;
    const span = activeBounds.yMax - activeBounds.yMin;
    return Array.from({ length: count + 1 }, (_, i) => activeBounds.yMin + (span * i) / count);
  }, [activeBounds.yMin, activeBounds.yMax, compact]);

  const buildPath = (times: readonly number[], values: readonly number[], yOffset = 0): string => {
    const n = times.length;
    if (n === 0) return '';
    // Binary search visible window for instant O(log N) zoom/pan even on 1M-point runs
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < activeBounds.xMin) lo = mid + 1;
      else hi = mid;
    }
    const sIdx = Math.max(0, lo - 1);
    lo = sIdx;
    hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (times[mid] > activeBounds.xMax) hi = mid - 1;
      else lo = mid;
    }
    const eIdx = Math.min(n - 1, lo + 1);
    const indices = downsampleEnvelopeIndices(values, sIdx, eIdx, 600);
    let d = '';
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      const px = xScale(times[i]).toFixed(1);
      const py = yScale(values[i] + yOffset).toFixed(1);
      d += k === 0 ? `M${px},${py}` : `L${px},${py}`;
    }
    return d;
  };

  const processedPath = useMemo(
    () => (isOverlayMode ? '' : buildPath(processed.raw.times, processed.corrected)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [processed, activeBounds, isOverlayMode]
  );

  const smoothedPath = useMemo(
    () => (isOverlayMode || !showSmoothed ? '' : buildPath(processed.raw.times, processed.smoothed)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [processed, activeBounds, showSmoothed, isOverlayMode]
  );

  const previewPath = useMemo(
    () =>
      isOverlayMode || !previewProcessed
        ? ''
        : buildPath(previewProcessed.raw.times, previewProcessed.corrected),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewProcessed, activeBounds, isOverlayMode]
  );

  const rawPath = useMemo(
    () => (isOverlayMode || !showRaw ? '' : buildPath(processed.raw.times, processed.raw.signals)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [processed, activeBounds, showRaw, isOverlayMode]
  );

  const baselinePath = useMemo(() => {
    if (isOverlayMode || !showBaseline) return '';
    if (showRaw || showSmoothed) {
      return buildPath(processed.raw.times, processed.baseline);
    }
    const y0 = yScale(0).toFixed(1);
    return `M${margin.left},${y0}L${margin.left + plotW},${y0}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed, activeBounds, showBaseline, showRaw, showSmoothed, isOverlayMode]);

  const peakPolygons = useMemo(() => {
    if (isOverlayMode || !showIntegration || !showProcessed) return [];
    const times = processed.raw.times;
    const y = processed.corrected;

    return processed.peaks.map((peak) => {
      const pts: string[] = [];
      const xStart = xScale(peak.startTime);
      const yBaseStart = yScale(peak.baselineStartY);
      const xEnd = xScale(peak.endTime);
      const yBaseEnd = yScale(peak.baselineEndY);

      pts.push(`${xStart.toFixed(1)},${yBaseStart.toFixed(1)}`);
      const indices = downsampleEnvelopeIndices(y, peak.startIndex, peak.endIndex, 70);
      for (const idx of indices) {
        pts.push(`${xScale(times[idx]).toFixed(1)},${yScale(y[idx]).toFixed(1)}`);
      }
      pts.push(`${xEnd.toFixed(1)},${yBaseEnd.toFixed(1)}`);

      return {
        peak,
        pointsAttr: pts.join(' '),
        chord: { x1: xStart, y1: yBaseStart, x2: xEnd, y2: yBaseEnd },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed, activeBounds, showIntegration, showProcessed, isOverlayMode]);

  const nonAcceptedVisibleCandidates = useMemo(() => {
    if (isOverlayMode || !showRejectedCandidates) return [];
    const pool = [...(processed.uncertainCandidates ?? []), ...(processed.rejectedCandidates ?? [])];
    return pool
      .filter((c) => c.retentionTime >= activeBounds.xMin && c.retentionTime <= activeBounds.xMax)
      .slice(0, 80);
  }, [
    isOverlayMode,
    showRejectedCandidates,
    processed.uncertainCandidates,
    processed.rejectedCandidates,
    activeBounds.xMin,
    activeBounds.xMax,
  ]);

  const getSvgCoords = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * svgWidth,
      y: ((e.clientY - rect.top) / rect.height) * svgHeight,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = getSvgCoords(e);

    if (dragState) {
      if (dragState.type === 'pan') {
        const dxTime =
          ((dragState.startPx.x - pt.x) / plotW) *
          (dragState.initialBounds.xMax - dragState.initialBounds.xMin);
        const dySig =
          ((pt.y - dragState.startPx.y) / plotH) *
          (dragState.initialBounds.yMax - dragState.initialBounds.yMin);
        setViewBox({
          xMin: dragState.initialBounds.xMin + dxTime,
          xMax: dragState.initialBounds.xMax + dxTime,
          yMin: dragState.initialBounds.yMin + dySig,
          yMax: dragState.initialBounds.yMax + dySig,
        });
      } else if (
        (dragState.type === 'handle-start' || dragState.type === 'handle-end') &&
        dragState.peak &&
        onManualBoundsChange
      ) {
        const clampedPx = Math.max(margin.left, Math.min(margin.left + plotW, pt.x));
        const newTime = Number(xInvert(clampedPx).toFixed(4));
        const pk = dragState.peak;
        if (dragState.type === 'handle-start' && newTime < pk.endTime - 0.02) {
          onManualBoundsChange(pk.id, newTime, pk.endTime);
        } else if (dragState.type === 'handle-end' && newTime > pk.startTime + 0.02) {
          onManualBoundsChange(pk.id, pk.startTime, newTime);
        }
      } else {
        setDragState({ ...dragState, currentPx: pt });
      }
      return;
    }

    if (
      pt.x < margin.left ||
      pt.x > margin.left + plotW ||
      pt.y < margin.top ||
      pt.y > margin.top + plotH
    ) {
      setCursor(null);
      return;
    }

    const tHover = xInvert(pt.x);
    if (isOverlayMode) {
      const overlayVals = visibleOverlaySeries
        .map((s) => {
          const val = sampleSeriesAtTime(s.times, s.values, tHover);
          return val !== null ? { name: s.name, color: s.color, value: val } : null;
        })
        .filter((v): v is { name: string; color: string; value: number } => v !== null);
      setCursor({
        xPx: pt.x,
        yPx: pt.y,
        time: tHover,
        processedY: yInvert(pt.y),
        rawY: 0,
        baselineY: 0,
        hoveredPeak: null,
        overlayValues: overlayVals,
      });
      return;
    }

    const times = processed.raw.times;
    if (times.length === 0) return;

    let lo = 0;
    let hi = times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < tHover) lo = mid + 1;
      else hi = mid;
    }
    const idx = lo;
    const tSnap = times[idx];
    const hoveredPeak =
      processed.peaks.find((pk) => tSnap >= pk.startTime && tSnap <= pk.endTime) ?? null;

    setCursor({
      xPx: xScale(tSnap),
      yPx: yScale(processed.corrected[idx]),
      time: tSnap,
      processedY: processed.corrected[idx] ?? 0,
      rawY: processed.raw.signals[idx] ?? 0,
      baselineY: processed.baseline[idx] ?? 0,
      hoveredPeak,
      overlayValues: [],
    });
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (compact) return;
    const pt = getSvgCoords(e);
    if (
      pt.x < margin.left ||
      pt.x > margin.left + plotW ||
      pt.y < margin.top ||
      pt.y > margin.top + plotH
    ) {
      return;
    }
    const mode = e.shiftKey || interactionMode === 'pan' ? 'pan' : 'zoom';
    setDragState({
      type: mode,
      startPx: pt,
      currentPx: pt,
      initialBounds: { ...activeBounds },
    });
  };

  const handleMouseUp = () => {
    if (!dragState) return;
    if (dragState.type === 'zoom') {
      const dx = Math.abs(dragState.currentPx.x - dragState.startPx.x);
      if (dx > 14) {
        const x1 = xInvert(Math.min(dragState.startPx.x, dragState.currentPx.x));
        const x2 = xInvert(Math.max(dragState.startPx.x, dragState.currentPx.x));
        const yTop = yInvert(Math.min(dragState.startPx.y, dragState.currentPx.y));
        const yBot = yInvert(Math.max(dragState.startPx.y, dragState.currentPx.y));
        const dy = Math.abs(dragState.currentPx.y - dragState.startPx.y);
        setViewBox({
          xMin: Math.max(fullBounds.xMin, x1),
          xMax: Math.min(fullBounds.xMax, x2),
          yMin: dy > 18 ? yBot : activeBounds.yMin,
          yMax: dy > 18 ? yTop : activeBounds.yMax,
        });
      }
    }
    setDragState(null);
  };

  const handleDoubleClick = () => {
    if (compact) return;
    setViewBox(null);
  };

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || compact) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ptX = ((e.clientX - rect.left) / rect.width) * svgWidth;
      const clampedX = Math.max(margin.left, Math.min(margin.left + plotW, ptX));
      const centerT =
        activeBounds.xMin +
        ((clampedX - margin.left) / plotW) * (activeBounds.xMax - activeBounds.xMin);
      const factor = e.deltaY > 0 ? 1.2 : 0.8;
      const newXMin = centerT - (centerT - activeBounds.xMin) * factor;
      const newXMax = centerT + (activeBounds.xMax - centerT) * factor;

      if (newXMax - newXMin >= fullBounds.xMax - fullBounds.xMin) {
        setViewBox(null);
      } else {
        setViewBox({
          ...activeBounds,
          xMin: Math.max(fullBounds.xMin, newXMin),
          xMax: Math.min(fullBounds.xMax, newXMax),
        });
      }
    };
    svgEl.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      svgEl.removeEventListener('wheel', onNativeWheel);
    };
  }, [compact, activeBounds, fullBounds, margin.left, plotW, svgWidth, isFullscreen]);

  const zoomByFactor = (factor: number) => {
    const centerT = 0.5 * (activeBounds.xMin + activeBounds.xMax);
    const halfSpan = 0.5 * (activeBounds.xMax - activeBounds.xMin) * factor;
    const nextMin = Math.max(fullBounds.xMin, centerT - halfSpan);
    const nextMax = Math.min(fullBounds.xMax, centerT + halfSpan);
    if (nextMax - nextMin >= fullBounds.xMax - fullBounds.xMin - 1e-4) {
      setViewBox(null);
    } else {
      setViewBox({ ...activeBounds, xMin: nextMin, xMax: nextMax });
    }
  };

  // Autoscale Y axis cleanly to the currently visible X window
  const handleAutoscaleY = () => {
    let yMin = Infinity;
    let yMax = -Infinity;
    if (isOverlayMode) {
      for (const s of visibleOverlaySeries) {
        for (let i = 0; i < s.times.length; i++) {
          if (s.times[i] >= activeBounds.xMin && s.times[i] <= activeBounds.xMax) {
            if (s.values[i] < yMin) yMin = s.values[i];
            if (s.values[i] > yMax) yMax = s.values[i];
          }
        }
      }
    } else {
      const times = processed.raw.times;
      for (let i = 0; i < times.length; i++) {
        if (times[i] >= activeBounds.xMin && times[i] <= activeBounds.xMax) {
          const val = showRaw ? processed.raw.signals[i] : processed.corrected[i];
          if (val < yMin) yMin = val;
          if (val > yMax) yMax = val;
        }
      }
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      setViewBox(null);
      return;
    }
    const span = Math.max(yMax - yMin, 0.5);
    setViewBox({
      ...activeBounds,
      yMin: yMin - span * 0.08,
      yMax: yMax + span * 0.16,
    });
  };

  const handleExportPng = async () => {
    const isDark = document.documentElement.classList.contains('dark');
    const safeName = processed.raw.name.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const ok = await exportSvgElementAsPng(svgRef.current, `${safeName}_${chartId}.png`, isDark, 2);
    onNotify?.(
      ok ? 'success' : 'error',
      ok
        ? language === 'ar'
          ? 'تم تصدير الرسم بصيغة PNG'
          : 'Chart exported as PNG'
        : language === 'ar'
        ? 'فشل تصدير PNG'
        : 'PNG export failed'
    );
  };

  const handleExportSvg = () => {
    const isDark = document.documentElement.classList.contains('dark');
    const safeName = processed.raw.name.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const ok = exportSvgElementAsSvg(svgRef.current, `${safeName}_${chartId}.svg`, isDark);
    onNotify?.(
      ok ? 'success' : 'error',
      ok
        ? language === 'ar'
          ? 'تم تصدير الرسم المتجه SVG'
          : 'Chart exported as SVG'
        : language === 'ar'
        ? 'فشل تصدير SVG'
        : 'SVG export failed'
    );
  };

  const handleExportDataCsv = () => {
    const ok = exportPlottedDataAsCsv(
      processed,
      isOverlayMode ? visibleOverlaySeries : undefined,
      processed.raw.name
    );
    onNotify?.(
      ok ? 'success' : 'error',
      language === 'ar' ? 'تم تصدير بيانات الرسم (CSV)' : 'Plotted data exported as CSV'
    );
  };

  const selectedPeak = processed.peaks.find((p) => p.id === selectedPeakId) ?? null;

  const handleZoomToSelectedPeak = () => {
    if (!selectedPeak) return;
    const width = Math.max(selectedPeak.endTime - selectedPeak.startTime, 0.08);
    const pad = Math.max(width * 0.85, 0.12);
    const xMin = Math.max(fullBounds.xMin, selectedPeak.startTime - pad);
    const xMax = Math.min(fullBounds.xMax, selectedPeak.endTime + pad);
    let yMin = Infinity;
    let yMax = -Infinity;
    const times = processed.raw.times;
    const arr = showRaw ? processed.raw.signals : showSmoothed ? processed.smoothed : processed.corrected;
    for (let i = 0; i < times.length; i++) {
      if (times[i] >= xMin && times[i] <= xMax) {
        if (arr[i] < yMin) yMin = arr[i];
        if (arr[i] > yMax) yMax = arr[i];
      }
    }
    if (!Number.isFinite(yMin)) {
      yMin = fullBounds.yMin;
      yMax = fullBounds.yMax;
    }
    const ySpan = Math.max(yMax - yMin, 1);
    setViewBox({
      xMin,
      xMax,
      yMin: yMin - ySpan * 0.12,
      yMax: yMax + ySpan * 0.2,
    });
  };

  // Floating tooltip position inside container percentage
  const tooltipLeftPct = cursor ? Math.min(Math.max((cursor.xPx / svgWidth) * 100, 12), 72) : 0;
  const tooltipTopPct = cursor ? Math.min(Math.max((cursor.yPx / svgHeight) * 100 - 16, 4), 56) : 0;

  const chartBody = (
    <div
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden ${
        isFullscreen ? 'w-full h-full flex flex-col shadow-2xl' : ''
      }`}
    >
      {/* Interactive Scientific Chart Toolbar */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {!isOverlayMode && (
              <>
                <button
                  type="button"
                  onClick={() => setShowProcessed((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showProcessed
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.viewer.showProcessed}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRaw((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showRaw
                      ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.viewer.showRaw}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSmoothed((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showSmoothed
                      ? 'bg-cyan-700 text-white border-cyan-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'ar' ? 'المُنعّم' : 'Smoothed'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBaseline((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showBaseline
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.viewer.showBaseline}
                </button>
                <button
                  type="button"
                  onClick={() => setShowIntegration((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showIntegration
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.viewer.showIntegration}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRejectedCandidates((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showRejectedCandidates
                      ? 'bg-rose-700 text-white border-rose-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'ar'
                    ? `مرفوض/غير مؤكد (${(processed.totalRejectedCount ?? 0) + (processed.totalUncertainCount ?? 0)})`
                    : `Rejected (${(processed.totalRejectedCount ?? 0) + (processed.totalUncertainCount ?? 0)})`}
                </button>
                <button
                  type="button"
                  onClick={() => setHighlightOverlap((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    highlightOverlap
                      ? 'bg-amber-700/90 text-white border-amber-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {language === 'ar' ? 'تداخل' : 'Overlap'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowLabels((v) => !v)}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showLabels
                      ? 'bg-slate-700 text-white border-slate-700'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t.viewer.showLabels}
                </button>
                {showLabels && (
                  <button
                    type="button"
                    onClick={() => setShowAreaAnnotations((v) => !v)}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      showAreaAnnotations
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {language === 'ar' ? 'RT + المساحة' : 'RT + Area'}
                  </button>
                )}
              </>
            )}
            {isOverlayMode && overlaySeries && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {overlaySeries.map((s) => {
                  const hidden = Boolean(hiddenOverlayIds[s.id]);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setHiddenOverlayIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                      }
                      title={hidden ? 'Click to show dataset' : 'Click to hide dataset'}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] transition-opacity ${
                        hidden
                          ? 'opacity-40 line-through border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <span
                        className="inline-block w-3 h-0.5 rounded shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span dir="ltr" className="truncate max-w-[165px]">
                        {s.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Zoom / Pan / Autoscale / Reset / Export / Fullscreen Controls */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setInteractionMode(interactionMode === 'zoom' ? 'pan' : 'zoom')}
              title={interactionMode === 'pan' ? 'Pan Mode Active (click to switch to Box Zoom)' : 'Switch to Pan Mode'}
              aria-label="Toggle Pan Mode"
              className={`p-1.5 rounded border text-xs transition-colors ${
                interactionMode === 'pan'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomByFactor(0.7)}
              title="Zoom In"
              aria-label="Zoom In"
              className="p-1.5 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomByFactor(1.4)}
              title="Zoom Out"
              aria-label="Zoom Out"
              className="p-1.5 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleAutoscaleY}
              title={t.actions.autoscale}
              aria-label={t.actions.autoscale}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Scan className="w-3 h-3" />
              {t.actions.autoscale}
            </button>
            {!isOverlayMode && selectedPeak && (
              <button
                type="button"
                onClick={handleZoomToSelectedPeak}
                title={language === 'ar' ? 'تكبير القمة المحددة' : 'Zoom to Selected Peak'}
                aria-label="Zoom to Selected Peak"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950 whitespace-nowrap shrink-0"
              >
                <Crosshair className="w-3 h-3" />
                {selectedPeak.id}
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewBox(null)}
              title={t.actions.resetZoom}
              aria-label={t.actions.resetZoom}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              {t.actions.resetZoom}
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={handleExportPng}
              title="Export Chart PNG"
              aria-label="Export Chart PNG"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3 h-3" />
              PNG
            </button>
            <button
              type="button"
              onClick={handleExportSvg}
              title="Export Chart SVG"
              aria-label="Export Chart SVG"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3" />
              SVG
            </button>
            <button
              type="button"
              onClick={handleExportDataCsv}
              title="Export Plotted Data CSV"
              aria-label="Export Plotted Data CSV"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen Chart Mode'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Chart Mode'}
              className="p-1.5 rounded border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Interactive SVG Canvas */}
      <div
        className={`relative select-none ${isFullscreen ? 'flex-1 flex flex-col justify-between' : ''}`}
        data-testid={chartId}
        data-zoomed={viewBox !== null ? 'true' : 'false'}
        data-xmin={activeBounds.xMin.toFixed(3)}
        data-xmax={activeBounds.xMax.toFixed(3)}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className={`w-full block ${
            compact
              ? 'cursor-default'
              : interactionMode === 'pan'
              ? 'cursor-grab active:cursor-grabbing'
              : 'cursor-crosshair'
          }`}
          style={{ height: `${effectiveHeight}px` }}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onMouseLeave={() => {
            setCursor(null);
            if (dragState) setDragState(null);
          }}
        >
          <defs>
            <clipPath id={`clip-${chartId}-${isFullscreen ? 'fs' : 'std'}`}>
              <rect x={margin.left} y={margin.top} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* Gridlines */}
          {xTicks.map((tick, i) => {
            const x = xScale(tick);
            return (
              <g key={`x-${i}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  className="stroke-slate-100 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={margin.top + plotH + 16}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono tabular-nums"
                >
                  {tick.toFixed(2)}
                </text>
              </g>
            );
          })}

          {yTicks.map((tick, i) => {
            const y = yScale(tick);
            return (
              <g key={`y-${i}`}>
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={y}
                  y2={y}
                  className="stroke-slate-100 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono tabular-nums"
                >
                  {tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Axes frame */}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotW}
            height={plotH}
            fill="none"
            className="stroke-slate-300 dark:stroke-slate-700"
            strokeWidth={1}
          />

          {/* Axis Labels */}
          <text
            x={margin.left + plotW / 2}
            y={svgHeight - 6}
            textAnchor="middle"
            className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
          >
            {language === 'ar'
              ? `زمن الاحتجاز (${processed.raw.timeUnit})`
              : `Retention Time (${processed.raw.timeUnit})`}
          </text>
          <text
            x={16}
            y={margin.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${margin.top + plotH / 2})`}
            className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
          >
            {language === 'ar'
              ? `الإشارة (${processed.raw.signalUnit})`
              : `Signal (${processed.raw.signalUnit})`}
          </text>

          {/* Clipped Plot Contents */}
          <g clipPath={`url(#clip-${chartId}-${isFullscreen ? 'fs' : 'std'})`}>
            {/* Integrated Peak Shading Polygons */}
            {peakPolygons.map(({ peak, pointsAttr, chord }) => {
              const isSelected = peak.id === selectedPeakId;
              const fillClass = isSelected
                ? 'fill-blue-500/30 dark:fill-blue-400/30'
                : highlightOverlap && peak.isOverlapping
                ? 'fill-amber-500/25 dark:fill-amber-400/25'
                : 'fill-emerald-500/18 dark:fill-emerald-400/18';

              return (
                <g
                  key={peak.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPeak?.(peak.id);
                  }}
                >
                  <polygon points={pointsAttr} className={fillClass} />
                  <line
                    x1={chord.x1}
                    y1={chord.y1}
                    x2={chord.x2}
                    y2={chord.y2}
                    stroke={peak.integrationModeUsed === 'tangential-skimming' ? '#d97706' : '#059669'}
                    strokeWidth={isSelected ? 2 : 1.2}
                    strokeDasharray={peak.integrationModeUsed === 'tangential-skimming' ? '4 2' : undefined}
                  />
                  <line
                    x1={chord.x1}
                    y1={chord.y1 - 5}
                    x2={chord.x1}
                    y2={chord.y1 + 5}
                    stroke="#059669"
                    strokeWidth={1.3}
                  />
                  <line
                    x1={chord.x2}
                    y1={chord.y2 - 5}
                    x2={chord.x2}
                    y2={chord.y2 + 5}
                    stroke="#059669"
                    strokeWidth={1.3}
                  />
                </g>
              );
            })}

            {/* Overlay Comparison Traces */}
            {isOverlayMode &&
              visibleOverlaySeries.length > 0 &&
              (() => {
                const maxValSpan = Math.max(
                  ...visibleOverlaySeries.map((s) => {
                    let lo = Infinity;
                    let hi = -Infinity;
                    for (const v of s.values) {
                      if (v < lo) lo = v;
                      if (v > hi) hi = v;
                    }
                    return hi - lo;
                  }),
                  10
                );
                return visibleOverlaySeries.map((series, idx) => {
                  const offset = overlayWaterfallOffset ? idx * maxValSpan * 0.45 : 0;
                  return (
                    <path
                      key={series.id}
                      d={buildPath(series.times, series.values, offset)}
                      fill="none"
                      stroke={series.color}
                      strokeWidth={1.8}
                      strokeLinejoin="round"
                    />
                  );
                });
              })()}

            {/* Raw Original Signal */}
            {!isOverlayMode && showRaw && rawPath && (
              <path
                d={rawPath}
                fill="none"
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth={1.3}
                strokeDasharray="4 2"
              />
            )}

            {/* Smoothed Pre-Baseline Signal */}
            {!isOverlayMode && showSmoothed && smoothedPath && (
              <path
                d={smoothedPath}
                fill="none"
                stroke="#0891b2"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            )}

            {/* Baseline Curve */}
            {!isOverlayMode && showBaseline && baselinePath && (
              <path
                d={baselinePath}
                fill="none"
                stroke="#d97706"
                strokeWidth={1.4}
                strokeDasharray="5 3"
              />
            )}

            {/* Processed Chromatogram Signal */}
            {!isOverlayMode && showProcessed && processedPath && (
              <path
                d={processedPath}
                fill="none"
                className="stroke-blue-700 dark:stroke-blue-400"
                strokeWidth={1.9}
                strokeLinejoin="round"
              />
            )}

            {/* Rejected & Uncertain Candidate Markers */}
            {!isOverlayMode &&
              showRejectedCandidates &&
              nonAcceptedVisibleCandidates.map((cand) => {
                const cx = xScale(cand.retentionTime);
                const cy = yScale(processed.corrected[cand.apexIndex] ?? cand.height);
                const isUncertain = cand.status === 'uncertain';
                return (
                  <g
                    key={cand.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredCandidate(cand)}
                    onMouseLeave={() => setHoveredCandidate(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectCandidate?.(cand);
                    }}
                  >
                    <polygon
                      points={`${cx},${cy - 5} ${cx + 4.5},${cy} ${cx},${cy + 5} ${cx - 4.5},${cy}`}
                      className={
                        isUncertain
                          ? 'fill-amber-500/85 stroke-white dark:stroke-slate-900'
                          : 'fill-rose-500/80 stroke-white dark:stroke-slate-900'
                      }
                      strokeWidth={1.1}
                    />
                  </g>
                );
              })}

            {/* Staged Before/After Preview Trace */}
            {!isOverlayMode && previewPath && (
              <path
                d={previewPath}
                fill="none"
                stroke="#7c3aed"
                strokeWidth={1.8}
                strokeDasharray="6 3"
                strokeLinejoin="round"
              />
            )}

            {/* Peak Apex Markers & Labels */}
            {!isOverlayMode &&
              showLabels &&
              (() => {
                let prevLabelX = -999;
                let prevLabelY = -999;
                return processed.peaks.map((peak) => {
                  const px = xScale(peak.retentionTime);
                  const py = yScale(processed.corrected[peak.apexIndex] ?? peak.height);
                  const isSelected = peak.id === selectedPeakId;

                  let labelX = px;
                  let labelY = Math.max(margin.top + 14, py - 10);
                  let anchor: 'middle' | 'start' = 'middle';

                  if (Math.abs(px - prevLabelX) < (showAreaAnnotations ? 98 : 62) && Math.abs(labelY - prevLabelY) < 28) {
                    labelX = px + 8;
                    labelY = Math.max(margin.top + 14, Math.min(py - 6, prevLabelY + 14));
                    anchor = 'start';
                  }
                  prevLabelX = labelX;
                  prevLabelY = labelY;

                  return (
                    <g
                      key={`lbl-${peak.id}`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPeak?.(peak.id);
                      }}
                    >
                      <circle
                        cx={px}
                        cy={py}
                        r={isSelected ? 5 : 3.2}
                        className={
                          isSelected
                            ? 'fill-blue-700 stroke-white dark:fill-blue-400 dark:stroke-slate-900'
                            : peak.isSaturated
                            ? 'fill-rose-600 stroke-white'
                            : peak.isOverlapping
                            ? 'fill-amber-600 stroke-white'
                            : 'fill-blue-700/80 stroke-white'
                        }
                        strokeWidth={1.5}
                      />
                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor={anchor}
                        style={{ paintOrder: 'stroke' }}
                        strokeWidth={3}
                        className={`text-[10.5px] font-mono tabular-nums font-semibold stroke-white dark:stroke-slate-900 ${
                          isSelected
                            ? 'fill-blue-800 dark:fill-blue-300'
                            : 'fill-slate-700 dark:fill-slate-200'
                        }`}
                      >
                        {showAreaAnnotations
                          ? `${peak.id} · ${peak.retentionTime.toFixed(2)} (A=${peak.area.toFixed(1)})`
                          : `${peak.id} · ${peak.retentionTime.toFixed(2)}`}
                      </text>
                    </g>
                  );
                });
              })()}

            {/* Interactive Manual Integration Boundary Drag Handles */}
            {!isOverlayMode && showManualHandles && selectedPeak && onManualBoundsChange && (
              <g>
                <g
                  className="cursor-ew-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const pt = getSvgCoords(e as unknown as React.MouseEvent<SVGSVGElement>);
                    setDragState({
                      type: 'handle-start',
                      startPx: pt,
                      currentPx: pt,
                      initialBounds: { ...activeBounds },
                      peak: selectedPeak,
                    });
                  }}
                >
                  <line
                    x1={xScale(selectedPeak.startTime)}
                    x2={xScale(selectedPeak.startTime)}
                    y1={margin.top}
                    y2={margin.top + plotH}
                    stroke="#059669"
                    strokeWidth={1.8}
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={xScale(selectedPeak.startTime) - 6}
                    y={margin.top + 4}
                    width={12}
                    height={18}
                    rx={2}
                    fill="#059669"
                  />
                  <text
                    x={xScale(selectedPeak.startTime)}
                    y={margin.top + 16}
                    textAnchor="middle"
                    className="fill-white text-[9px] font-mono font-bold"
                  >
                    L
                  </text>
                </g>
                <g
                  className="cursor-ew-resize"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const pt = getSvgCoords(e as unknown as React.MouseEvent<SVGSVGElement>);
                    setDragState({
                      type: 'handle-end',
                      startPx: pt,
                      currentPx: pt,
                      initialBounds: { ...activeBounds },
                      peak: selectedPeak,
                    });
                  }}
                >
                  <line
                    x1={xScale(selectedPeak.endTime)}
                    x2={xScale(selectedPeak.endTime)}
                    y1={margin.top}
                    y2={margin.top + plotH}
                    stroke="#dc2626"
                    strokeWidth={1.8}
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={xScale(selectedPeak.endTime) - 6}
                    y={margin.top + 4}
                    width={12}
                    height={18}
                    rx={2}
                    fill="#dc2626"
                  />
                  <text
                    x={xScale(selectedPeak.endTime)}
                    y={margin.top + 16}
                    textAnchor="middle"
                    className="fill-white text-[9px] font-mono font-bold"
                  >
                    R
                  </text>
                </g>
              </g>
            )}

            {/* Box-Zoom Selection Overlay */}
            {dragState?.type === 'zoom' && (
              <rect
                x={Math.min(dragState.startPx.x, dragState.currentPx.x)}
                y={Math.min(dragState.startPx.y, dragState.currentPx.y)}
                width={Math.abs(dragState.currentPx.x - dragState.startPx.x)}
                height={Math.abs(dragState.currentPx.y - dragState.startPx.y)}
                className="fill-blue-500/15 stroke-blue-600"
                strokeWidth={1.2}
                strokeDasharray="4 2"
              />
            )}

            {/* Live Crosshair Cursor */}
            {cursor && !dragState && (
              <g pointerEvents="none">
                <line
                  x1={cursor.xPx}
                  x2={cursor.xPx}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  className="stroke-slate-400 dark:stroke-slate-500"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={cursor.yPx}
                  y2={cursor.yPx}
                  className="stroke-slate-400 dark:stroke-slate-500"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {!isOverlayMode && (
                  <circle
                    cx={cursor.xPx}
                    cy={cursor.yPx}
                    r={3.5}
                    className="fill-blue-700 stroke-white dark:fill-blue-400 dark:stroke-slate-900"
                    strokeWidth={1.5}
                  />
                )}
              </g>
            )}
          </g>
        </svg>

        {/* Accurate Floating Scientific Hover Tooltip */}
        {!compact && cursor && !dragState && (
          <div
            style={{
              left: `${tooltipLeftPct}%`,
              top: `${tooltipTopPct}%`,
            }}
            className="pointer-events-none absolute z-20 px-2.5 py-2 rounded-md bg-slate-900/95 text-slate-50 border border-slate-700 shadow-lg text-[11px] font-mono tabular-nums min-w-[165px]"
          >
            <div className="font-semibold text-blue-300 border-b border-slate-700 pb-1 mb-1">
              RT = {cursor.time.toFixed(3)} {processed.raw.timeUnit}
            </div>
            {!isOverlayMode ? (
              <div className="space-y-0.5">
                <div>
                  Proc: <span className="text-white">{cursor.processedY.toFixed(2)}</span> {processed.raw.signalUnit}
                </div>
                <div className="text-slate-300">Raw: {cursor.rawY.toFixed(2)}</div>
                <div className="text-amber-300">Base: {cursor.baselineY.toFixed(2)}</div>
                {cursor.hoveredPeak && (
                  <div className="pt-1 mt-1 border-t border-slate-700 text-emerald-300">
                    {cursor.hoveredPeak.id} · {cursor.hoveredPeak.classification ?? 'confirmed'} · Area{' '}
                    {cursor.hoveredPeak.area.toFixed(2)} ({cursor.hoveredPeak.areaPercent.toFixed(1)}%)
                  </div>
                )}
                {hoveredCandidate && (
                  <div className="pt-1 mt-1 border-t border-slate-700 text-rose-300 max-w-[230px] whitespace-normal">
                    <div>
                      [{hoveredCandidate.status.toUpperCase()} · {hoveredCandidate.classification}] RT{' '}
                      {hoveredCandidate.retentionTime.toFixed(3)} · SNR {hoveredCandidate.snr.toFixed(1)}
                    </div>
                    <div className="text-[10px] text-slate-300 mt-0.5">
                      {hoveredCandidate.reasons[0] ?? 'Filtered by detection thresholds'}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-0.5">
                {cursor.overlayValues.slice(0, 5).map((ov) => (
                  <div key={ov.name} className="flex items-center justify-between gap-2">
                    <span className="truncate max-w-[115px]" style={{ color: ov.color }}>
                      {ov.name}
                    </span>
                    <span className="text-white">{ov.value.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Live Monospace Coordinate HUD */}
        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-2">
              <span>{t.viewer.zoomHint}</span>
              {previewProcessed && (
                <span className="text-violet-700 dark:text-violet-400 font-medium">
                  · {language === 'ar' ? 'معاينة المعالجة (بنفسجي متقطع)' : 'Preview Trace (Dashed Violet)'}
                </span>
              )}
            </span>
            <div className="font-mono tabular-nums flex items-center gap-4 text-slate-800 dark:text-slate-200">
              {cursor ? (
                <>
                  <span>
                    t = {cursor.time.toFixed(3)} {processed.raw.timeUnit}
                  </span>
                  {!isOverlayMode && (
                    <>
                      <span>
                        y = {cursor.processedY.toFixed(2)} {processed.raw.signalUnit}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        raw = {cursor.rawY.toFixed(2)}
                      </span>
                      <span className="text-amber-700 dark:text-amber-400">
                        base = {cursor.baselineY.toFixed(2)}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span dir="ltr" className="text-slate-500 dark:text-slate-400">
                  {isOverlayMode
                    ? `${visibleOverlaySeries.length}/${overlaySeries?.length ?? 0} ${
                        language === 'ar' ? 'تشغيلات مرئية' : 'runs visible'
                      }`
                    : `${processed.raw.times.length} pts · ${processed.peaks.length} ${
                        language === 'ar' ? 'قمم' : 'peaks'
                      }`}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fullscreen Chromatogram Chart"
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs p-4 lg:p-8 flex items-center justify-center"
      >
        <div className="w-full max-w-[1400px] h-full max-h-[820px]">{chartBody}</div>
      </div>
    );
  }

  return chartBody;
};
