import { CalibrationResult, Peak, ProcessedChromatogram } from './types';

export interface AlignedPeakMatch {
  chromatogramId: string;
  chromatogramName: string;
  sampleRole: string;
  peak: Peak | null;
  rtShiftFromRef: number | null;
  areaPercentOfRef: number | null;
  estimatedConcentration: number | null;
}

export interface AlignedPeakGroup {
  groupId: string;
  referenceRt: number;
  matches: AlignedPeakMatch[];
  maxRtShift: number;
  areaRsdPercent: number | null;
  anomalyFlags: string[];
}

export interface ComparisonSummary {
  referenceId: string;
  referenceName: string;
  groups: AlignedPeakGroup[];
  baselineComparison: {
    chromatogramId: string;
    chromatogramName: string;
    sampleRole: string;
    noiseRms: number;
    driftSlope: number;
    driftPercent: number;
    totalArea: number;
    peakCount: number;
    minResolution: number | null;
    anomalyNote: string | null;
  }[];
  anomalies: {
    severity: 'warning' | 'critical';
    chromatogramName: string;
    messageEn: string;
    messageAr: string;
  }[];
}

/**
 * Align peaks across multiple chromatograms (Blank, Standard, Samples) within rtTolerance
 * and detect retention time shifts, area anomalies, blank carryover, and baseline drift differences.
 */
export function compareChromatograms(
  items: readonly ProcessedChromatogram[],
  rtTolerance: number = 0.25,
  calibration?: CalibrationResult | null
): ComparisonSummary | null {
  if (items.length === 0) return null;

  // Prefer a 'standard' role run as reference, otherwise first run
  const ref = items.find((c) => c.raw.sampleRole === 'standard') ?? items[0];

  // Collect cluster anchor retention times starting with reference peaks
  const clusterRts: number[] = ref.peaks.map((p) => p.retentionTime);

  for (const item of items) {
    for (const p of item.peaks) {
      const hasMatch = clusterRts.some((rt) => Math.abs(rt - p.retentionTime) <= rtTolerance);
      if (!hasMatch) {
        clusterRts.push(p.retentionTime);
      }
    }
  }
  clusterRts.sort((a, b) => a - b);

  const anomalies: ComparisonSummary['anomalies'] = [];

  const groups: AlignedPeakGroup[] = clusterRts.map((anchorRt, idx) => {
    const refPeak =
      ref.peaks.find((p) => Math.abs(p.retentionTime - anchorRt) <= rtTolerance) ?? null;

    const matches: AlignedPeakMatch[] = items.map((item) => {
      // Find closest peak within tolerance
      let best: Peak | null = null;
      let bestDist = Infinity;
      for (const p of item.peaks) {
        const d = Math.abs(p.retentionTime - anchorRt);
        if (d <= rtTolerance && d < bestDist) {
          bestDist = d;
          best = p;
        }
      }

      const rtShiftFromRef =
        best && refPeak ? best.retentionTime - refPeak.retentionTime : null;
      const areaPercentOfRef =
        best && refPeak && refPeak.area > 1e-9 ? (best.area / refPeak.area) * 100 : null;

      let estimatedConcentration: number | null = null;
      if (best && calibration && calibration.pointsUsed >= 2 && Math.abs(calibration.slope) > 1e-12) {
        estimatedConcentration = (best.area - calibration.intercept) / calibration.slope;
      }

      return {
        chromatogramId: item.raw.id,
        chromatogramName: item.raw.name,
        sampleRole: item.raw.sampleRole,
        peak: best,
        rtShiftFromRef,
        areaPercentOfRef,
        estimatedConcentration,
      };
    });

    const anomalyFlags: string[] = [];
    let maxRtShift = 0;
    const sampleAreas: number[] = [];

    for (const m of matches) {
      if (m.rtShiftFromRef !== null && Math.abs(m.rtShiftFromRef) > maxRtShift) {
        maxRtShift = Math.abs(m.rtShiftFromRef);
      }
      if (m.rtShiftFromRef !== null && Math.abs(m.rtShiftFromRef) > 0.1) {
        anomalyFlags.push('RT_SHIFT');
        anomalies.push({
          severity: 'warning',
          chromatogramName: m.chromatogramName,
          messageEn: `Peak near ${anchorRt.toFixed(2)} ${ref.raw.timeUnit} shifted by ${m.rtShiftFromRef > 0 ? '+' : ''}${m.rtShiftFromRef.toFixed(3)} ${ref.raw.timeUnit} relative to ${ref.raw.name}.`,
          messageAr: `انزاح زمن احتجاز القمة قرب ${anchorRt.toFixed(2)} ${ref.raw.timeUnit} بمقدار ${m.rtShiftFromRef > 0 ? '+' : ''}${m.rtShiftFromRef.toFixed(3)} مقارنة بالمعيار المرجعي.`,
        });
      }
      if (m.sampleRole === 'blank' && m.peak && m.areaPercentOfRef !== null && m.areaPercentOfRef > 2 && anchorRt > 2.2) {
        anomalyFlags.push('BLANK_CARRYOVER');
        anomalies.push({
          severity: 'critical',
          chromatogramName: m.chromatogramName,
          messageEn: `Possible carryover in Blank at RT ${m.peak.retentionTime.toFixed(2)} ${ref.raw.timeUnit} (${m.areaPercentOfRef.toFixed(1)}% of Standard area).`,
          messageAr: `احتمالية تلوث مرحّل (Carryover) في العينة الفارغة (Blank) عند زمن احتجاز ${m.peak.retentionTime.toFixed(2)} (${m.areaPercentOfRef.toFixed(1)}% من مساحة المعيار).`,
        });
      }
      if (m.peak?.isSaturated) {
        anomalyFlags.push('SATURATION');
        anomalies.push({
          severity: 'critical',
          chromatogramName: m.chromatogramName,
          messageEn: `Detector saturation plateau detected near RT ${m.peak.retentionTime.toFixed(2)} ${ref.raw.timeUnit}.`,
          messageAr: `رُصد تشبع في الكاشف قرب زمن احتجاز ${m.peak.retentionTime.toFixed(2)} ${ref.raw.timeUnit}.`,
        });
      }
      if (m.sampleRole !== 'blank' && m.peak) {
        sampleAreas.push(m.peak.area);
      }
    }

    let areaRsdPercent: number | null = null;
    if (sampleAreas.length >= 2) {
      const mean = sampleAreas.reduce((a, b) => a + b, 0) / sampleAreas.length;
      if (mean > 1e-9) {
        const sd = Math.sqrt(
          sampleAreas.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (sampleAreas.length - 1)
        );
        areaRsdPercent = (sd / mean) * 100;
      }
    }

    return {
      groupId: `G${idx + 1}`,
      referenceRt: anchorRt,
      matches,
      maxRtShift,
      areaRsdPercent,
      anomalyFlags: Array.from(new Set(anomalyFlags)),
    };
  });

  const baselineComparison = items.map((item) => {
    const minResolution =
      item.resolutions.length > 0
        ? Math.min(...item.resolutions.map((r) => r.resolution))
        : null;
    let anomalyNote: string | null = null;
    if (item.baselineDriftPercent > ref.baselineDriftPercent * 1.6 && item.baselineDriftPercent > 8) {
      anomalyNote = `Elevated baseline drift (${item.baselineDriftPercent.toFixed(1)}%) vs reference (${ref.baselineDriftPercent.toFixed(1)}%)`;
      anomalies.push({
        severity: 'warning',
        chromatogramName: item.raw.name,
        messageEn: anomalyNote,
        messageAr: `انحراف مرتفع في خط الأساس (${item.baselineDriftPercent.toFixed(1)}%) مقارنة بالمرجع (${ref.baselineDriftPercent.toFixed(1)}%).`,
      });
    }
    return {
      chromatogramId: item.raw.id,
      chromatogramName: item.raw.name,
      sampleRole: item.raw.sampleRole,
      noiseRms: item.noiseRms,
      driftSlope: item.baselineDriftSlope,
      driftPercent: item.baselineDriftPercent,
      totalArea: item.totalArea,
      peakCount: item.peaks.length,
      minResolution,
      anomalyNote,
    };
  });

  return {
    referenceId: ref.raw.id,
    referenceName: ref.raw.name,
    groups,
    baselineComparison,
    anomalies,
  };
}
