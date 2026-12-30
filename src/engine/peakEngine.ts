import {
  IntegrationMethod,
  ManualPeakOverride,
  Peak,
  PeakFlag,
  PeakPairResolution,
  ProcessedChromatogram,
  ProcessingParams,
  RawChromatogram,
  ResolutionStatus,
  ScientificWarning,
} from './types';
import {
  analyzeBaselineDrift,
  applySmoothing,
  estimateBaseline,
  estimateNoiseRms,
  linearDriftBaseline,
  normalizeSignal,
} from './signalProcessing';

function findNearestIndex(times: readonly number[], targetTime: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < targetTime) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && Math.abs(times[lo - 1] - targetTime) < Math.abs(times[lo] - targetTime)) {
    return lo - 1;
  }
  return lo;
}

/**
 * Linear interpolation to find crossing time at a target signal level.
 */
function findLevelCrossing(
  times: readonly number[],
  y: readonly number[],
  startIdx: number,
  endIdx: number,
  apexIdx: number,
  level: number,
  direction: 'left' | 'right'
): number {
  if (direction === 'left') {
    for (let i = apexIdx; i > startIdx; i--) {
      if (y[i] >= level && y[i - 1] < level) {
        const denom = y[i] - y[i - 1];
        const frac = Math.abs(denom) > 1e-12 ? (level - y[i - 1]) / denom : 0.5;
        return times[i - 1] + frac * (times[i] - times[i - 1]);
      }
    }
    return times[startIdx];
  } else {
    for (let i = apexIdx; i < endIdx; i++) {
      if (y[i] >= level && y[i + 1] < level) {
        const denom = y[i] - y[i + 1];
        const frac = Math.abs(denom) > 1e-12 ? (y[i] - level) / denom : 0.5;
        return times[i] + frac * (times[i + 1] - times[i]);
      }
    }
    return times[endIdx];
  }
}

/**
 * Trapezoidal integration between startIdx and endIdx above the linear chord
 * connecting (times[startIdx], baseStartY) and (times[endIdx], baseEndY).
 */
export function integrateRegion(
  times: readonly number[],
  y: readonly number[],
  startIdx: number,
  endIdx: number,
  baseStartY: number,
  baseEndY: number
): number {
  if (endIdx <= startIdx) return 0;
  const tStart = times[startIdx];
  const tSpan = Math.max(times[endIdx] - tStart, 1e-12);
  let area = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const dt = times[i + 1] - times[i];
    if (dt <= 0) continue;
    const f0 = (times[i] - tStart) / tSpan;
    const f1 = (times[i + 1] - tStart) / tSpan;
    const b0 = baseStartY + f0 * (baseEndY - baseStartY);
    const b1 = baseStartY + f1 * (baseEndY - baseStartY);
    const h0 = Math.max(0, y[i] - b0);
    const h1 = Math.max(0, y[i + 1] - b1);
    area += 0.5 * (h0 + h1) * dt;
  }
  return area;
}

/**
 * Detect flat-top detector saturation near the apex.
 */
function detectSaturation(
  rawSignals: readonly number[],
  apexIdx: number,
  maxGlobalSignal: number
): boolean {
  const n = rawSignals.length;
  const apexVal = rawSignals[apexIdx];
  if (apexVal < maxGlobalSignal * 0.85) return false;
  const tol = Math.max(Math.abs(apexVal) * 0.0015, 1e-5);
  let flatCount = 1;
  for (let i = apexIdx - 1; i >= Math.max(0, apexIdx - 15); i--) {
    if (Math.abs(rawSignals[i] - apexVal) <= tol) flatCount++;
    else break;
  }
  for (let i = apexIdx + 1; i <= Math.min(n - 1, apexIdx + 15); i++) {
    if (Math.abs(rawSignals[i] - apexVal) <= tol) flatCount++;
    else break;
  }
  return flatCount >= 5;
}

interface CandidatePeak {
  apexIdx: number;
  startIdx: number;
  endIdx: number;
  prominence: number;
  leftValleyIdx: number | null;
  rightValleyIdx: number | null;
}

/**
 * Core chromatographic signal processing, peak detection, integration, and resolution pipeline.
 */
export function processChromatogram(
  raw: RawChromatogram,
  params: ProcessingParams,
  manualOverrides: readonly ManualPeakOverride[] = []
): ProcessedChromatogram {
  const times = raw.times;
  const signals = raw.signals;
  const n = times.length;

  if (n < 5) {
    return {
      raw,
      params,
      smoothed: [...signals],
      baseline: new Array<number>(n).fill(0),
      corrected: [...signals],
      noiseRms: 1e-6,
      baselineDriftSlope: 0,
      baselineDriftPercent: 0,
      baselineDriftDetected: false,
      peaks: [],
      resolutions: [],
      totalArea: 0,
      warnings: [],
    };
  }

  // 1. Smoothing
  const smoothed = applySmoothing(
    signals,
    params.smoothingMethod,
    params.smoothingWindow,
    params.sgPolynomialOrder
  );

  // 2. Baseline estimation
  let baseline = estimateBaseline(
    times,
    smoothed,
    params.baselineMethod,
    params.alsLambda,
    params.alsP,
    params.polyDegree
  );

  // 3. Optional extra linear drift correction
  if (params.driftCorrection && params.baselineMethod !== 'linear-drift') {
    const residual = smoothed.map((v, i) => v - baseline[i]);
    const extraDrift = linearDriftBaseline(times, residual);
    baseline = baseline.map((b, i) => b + extraDrift[i]);
  }

  // 4. Subtract baseline and apply optional normalization
  const subtracted = smoothed.map((v, i) => v - baseline[i]);
  const corrected = normalizeSignal(times, subtracted, params.normalization);

  // 5. Noise estimation & baseline drift diagnostics
  const noiseRms = estimateNoiseRms(corrected);
  const driftInfo = analyzeBaselineDrift(times, baseline, signals);

  let maxSignal = 0;
  let maxRawSignal = -Infinity;
  for (let i = 0; i < n; i++) {
    if (corrected[i] > maxSignal) maxSignal = corrected[i];
    if (signals[i] > maxRawSignal) maxRawSignal = signals[i];
  }

  const minHeightAbs = Math.max(
    noiseRms * params.snrThreshold,
    (params.minPeakHeightPercent / 100) * maxSignal
  );
  const minProminenceAbs = Math.max(
    noiseRms * Math.max(2.0, params.snrThreshold * 0.6),
    (params.minPeakProminencePercent / 100) * maxSignal
  );

  // 6. Find local maxima (including flat-top plateau midpoints)
  const rawMaxima: number[] = [];
  let i = 1;
  while (i < n - 1) {
    if (corrected[i] >= corrected[i - 1] && corrected[i] >= corrected[i + 1]) {
      let left = i;
      let right = i;
      while (right < n - 1 && corrected[right + 1] === corrected[i]) {
        right++;
      }
      const isPeak =
        corrected[left] > corrected[Math.max(0, left - 1)] &&
        corrected[right] > corrected[Math.min(n - 1, right + 1)];
      if (isPeak) {
        const mid = Math.floor((left + right) / 2);
        if (corrected[mid] >= minHeightAbs) {
          rawMaxima.push(mid);
        }
      }
      i = right + 1;
    } else {
      i++;
    }
  }

  // 7. Calculate topographic prominence for each local maximum
  const candidates: CandidatePeak[] = [];
  for (const apexIdx of rawMaxima) {
    const apexVal = corrected[apexIdx];

    // Scan left until a higher peak or edge
    let leftMin = apexVal;
    let leftMinIdx = apexIdx;
    for (let j = apexIdx - 1; j >= 0; j--) {
      if (corrected[j] < leftMin) {
        leftMin = corrected[j];
        leftMinIdx = j;
      }
      if (corrected[j] > apexVal) break;
    }

    // Scan right until a higher peak or edge
    let rightMin = apexVal;
    let rightMinIdx = apexIdx;
    for (let j = apexIdx + 1; j < n; j++) {
      if (corrected[j] < rightMin) {
        rightMin = corrected[j];
        rightMinIdx = j;
      }
      if (corrected[j] > apexVal) break;
    }

    const prominence = apexVal - Math.max(leftMin, rightMin);
    if (prominence >= minProminenceAbs) {
      candidates.push({
        apexIdx,
        startIdx: leftMinIdx,
        endIdx: rightMinIdx,
        prominence,
        leftValleyIdx: null,
        rightValleyIdx: null,
      });
    }
  }

  // 8. Refine peak start/end boundaries by descending from apex to baseline or valley
  const baselineStop = Math.max(noiseRms * 1.5, maxSignal * 0.003);
  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const c = candidates[cIdx];
    const prevApex = cIdx > 0 ? candidates[cIdx - 1].apexIdx : 0;
    const nextApex = cIdx < candidates.length - 1 ? candidates[cIdx + 1].apexIdx : n - 1;

    // Descend left from apex to either baselineStop or the valley with previous peak
    let startIdx = c.apexIdx;
    let minLeftVal = corrected[c.apexIdx];
    let minLeftPos = c.apexIdx;
    for (let j = c.apexIdx - 1; j >= prevApex; j--) {
      if (corrected[j] <= minLeftVal) {
        minLeftVal = corrected[j];
        minLeftPos = j;
      }
      if (corrected[j] <= baselineStop) {
        startIdx = j;
        break;
      }
      startIdx = minLeftPos;
    }
    if (cIdx > 0 && minLeftVal > baselineStop * 2) {
      // Find exact minimum between previous apex and current apex
      let vIdx = prevApex;
      let vVal = Infinity;
      for (let j = prevApex; j <= c.apexIdx; j++) {
        if (corrected[j] < vVal) {
          vVal = corrected[j];
          vIdx = j;
        }
      }
      startIdx = vIdx;
      c.leftValleyIdx = vIdx;
    }

    // Descend right from apex
    let endIdx = c.apexIdx;
    let minRightVal = corrected[c.apexIdx];
    let minRightPos = c.apexIdx;
    for (let j = c.apexIdx + 1; j <= nextApex; j++) {
      if (corrected[j] <= minRightVal) {
        minRightVal = corrected[j];
        minRightPos = j;
      }
      if (corrected[j] <= baselineStop) {
        endIdx = j;
        break;
      }
      endIdx = minRightPos;
    }
    if (cIdx < candidates.length - 1 && minRightVal > baselineStop * 2) {
      let vIdx = c.apexIdx;
      let vVal = Infinity;
      for (let j = c.apexIdx; j <= nextApex; j++) {
        if (corrected[j] < vVal) {
          vVal = corrected[j];
          vIdx = j;
        }
      }
      endIdx = vIdx;
      c.rightValleyIdx = vIdx;
    }

    c.startIdx = Math.max(0, startIdx);
    c.endIdx = Math.min(n - 1, endIdx);
  }

  // Filter by minimum peak width
  const validCandidates = candidates.filter(
    (c) => times[c.endIdx] - times[c.startIdx] >= params.minPeakWidth && c.endIdx > c.startIdx + 1
  );

  // 9. Determine overlap groups & build initial peaks
  const overrideMap = new Map<string, ManualPeakOverride>();
  for (const ov of manualOverrides) {
    overrideMap.set(ov.peakId, ov);
  }

  let currentOverlapGroup = 0;
  const peaks: Peak[] = [];

  for (let idx = 0; idx < validCandidates.length; idx++) {
    const c = validCandidates[idx];
    const peakId = `P${idx + 1}`;
    const override = overrideMap.get(peakId);

    let startIdx = c.startIdx;
    let endIdx = c.endIdx;
    let isManual = false;
    let integrationModeUsed: IntegrationMethod = params.integrationMethod;

    if (override) {
      startIdx = findNearestIndex(times, override.startTime);
      endIdx = findNearestIndex(times, override.endTime);
      if (endIdx <= startIdx + 1) {
        startIdx = c.startIdx;
        endIdx = c.endIdx;
      } else {
        isManual = true;
        integrationModeUsed = override.integrationMode ?? 'manual';
      }
    }

    // Check overlap with left or right neighbor
    const sharesLeftValley =
      idx > 0 &&
      Math.abs(startIdx - validCandidates[idx - 1].endIdx) <= 2 &&
      corrected[startIdx] > baselineStop * 2;
    const sharesRightValley =
      idx < validCandidates.length - 1 &&
      Math.abs(endIdx - validCandidates[idx + 1].startIdx) <= 2 &&
      corrected[endIdx] > baselineStop * 2;
    const isOverlapping = sharesLeftValley || sharesRightValley;

    let overlapGroup: number | null = null;
    if (isOverlapping) {
      if (sharesLeftValley && peaks[idx - 1]?.overlapGroup !== null) {
        overlapGroup = peaks[idx - 1].overlapGroup;
      } else {
        currentOverlapGroup++;
        overlapGroup = currentOverlapGroup;
      }
    }

    // Determine effective integration baseline endpoints (baseStartY, baseEndY)
    let baseStartY = 0;
    let baseEndY = 0;

    if (integrationModeUsed === 'automatic') {
      if (!isOverlapping) {
        integrationModeUsed = 'baseline-to-baseline';
        baseStartY = Math.max(0, Math.min(corrected[startIdx], baselineStop));
        baseEndY = Math.max(0, Math.min(corrected[endIdx], baselineStop));
      } else {
        // Check if this peak is a small rider on the tail of a much larger preceding peak
        const prevCand = idx > 0 ? validCandidates[idx - 1] : null;
        if (
          sharesLeftValley &&
          prevCand &&
          corrected[c.apexIdx] < corrected[prevCand.apexIdx] * 0.28 &&
          corrected[startIdx] > corrected[endIdx] * 1.4
        ) {
          integrationModeUsed = 'tangential-skimming';
          baseStartY = corrected[startIdx];
          baseEndY = corrected[endIdx];
        } else {
          integrationModeUsed = 'valley-to-valley';
          baseStartY = 0;
          baseEndY = 0;
        }
      }
    } else if (integrationModeUsed === 'baseline-to-baseline') {
      baseStartY = Math.max(0, Math.min(corrected[startIdx], baselineStop));
      baseEndY = Math.max(0, Math.min(corrected[endIdx], baselineStop));
    } else if (integrationModeUsed === 'valley-to-valley') {
      // Vertical drop from valley to horizontal baseline (y = 0)
      baseStartY = 0;
      baseEndY = 0;
    } else if (integrationModeUsed === 'tangential-skimming') {
      baseStartY = corrected[startIdx];
      baseEndY = corrected[endIdx];
    } else if (integrationModeUsed === 'manual') {
      baseStartY = Math.max(0, corrected[startIdx]);
      baseEndY = Math.max(0, corrected[endIdx]);
    }

    // Re-find apex inside [startIdx, endIdx]
    let apexIdx = c.apexIdx;
    if (apexIdx < startIdx || apexIdx > endIdx) {
      apexIdx = startIdx;
      for (let j = startIdx + 1; j <= endIdx; j++) {
        if (corrected[j] > corrected[apexIdx]) apexIdx = j;
      }
    }

    const startTime = times[startIdx];
    const endTime = times[endIdx];
    const retentionTime = times[apexIdx];
    const tSpan = Math.max(endTime - startTime, 1e-12);
    const apexBaseY =
      baseStartY + ((retentionTime - startTime) / tSpan) * (baseEndY - baseStartY);
    const height = Math.max(0, corrected[apexIdx] - apexBaseY);
    const area = integrateRegion(times, corrected, startIdx, endIdx, baseStartY, baseEndY);

    // Compute peak shape metrics relative to local baseline
    const halfLevel = apexBaseY + height * 0.5;
    const tenLevel = apexBaseY + height * 0.1;
    const fiveLevel = apexBaseY + height * 0.05;

    const tHalfL = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, halfLevel, 'left');
    const tHalfR = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, halfLevel, 'right');
    const widthHalfHeight = Math.max(tHalfR - tHalfL, 1e-6);
    const widthBaseTangent = widthHalfHeight * 1.69864;

    const t10L = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, tenLevel, 'left');
    const t10R = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, tenLevel, 'right');
    const a10 = Math.max(retentionTime - t10L, 1e-6);
    const b10 = Math.max(t10R - retentionTime, 1e-6);
    const symmetryFactor = b10 / a10;

    const t05L = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, fiveLevel, 'left');
    const t05R = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, fiveLevel, 'right');
    const a05 = Math.max(retentionTime - t05L, 1e-6);
    const b05 = Math.max(t05R - retentionTime, 1e-6);
    // USP Tailing Factor: T_f = W_0.05 / (2 * f) = (a05 + b05) / (2 * a05)
    const tailingFactor = (a05 + b05) / (2 * a05);

    const isTailing = tailingFactor > 1.25;
    const isFronting = tailingFactor < 0.82;
    const snr = height / Math.max(noiseRms, 1e-6);
    const theoreticalPlates = 5.545 * Math.pow(retentionTime / widthHalfHeight, 2);
    const columnLengthMm = (raw.columnLengthCm || 15) * 10;
    const hetpMm = theoreticalPlates > 0 ? columnLengthMm / theoreticalPlates : 0;
    const isSaturated = detectSaturation(signals, apexIdx, maxRawSignal);

    const flags: PeakFlag[] = [];
    if (isTailing) flags.push('tailing');
    if (isFronting) flags.push('fronting');
    if (isOverlapping) flags.push('overlap');
    if (snr < 10) flags.push('low_snr');
    if (isSaturated) flags.push('saturated');
    if (isManual) flags.push('manual');
    if (integrationModeUsed === 'tangential-skimming') flags.push('skimmed');

    peaks.push({
      id: peakId,
      index: idx + 1,
      label: override?.label?.trim() || `Peak ${idx + 1}`,
      retentionTime,
      area,
      areaPercent: 0,
      height,
      startTime,
      endTime,
      startIndex: startIdx,
      endIndex: endIdx,
      apexIndex: apexIdx,
      width: endTime - startTime,
      widthHalfHeight,
      widthBaseTangent,
      symmetryFactor,
      tailingFactor,
      isTailing,
      isFronting,
      snr,
      theoreticalPlates,
      hetpMm,
      integrationModeUsed,
      baselineStartY: baseStartY,
      baselineEndY: baseEndY,
      isOverlapping,
      overlapGroup,
      isManual,
      isSaturated,
      flags,
    });
  }

  // If a peak used tangential skimming on top of the previous parent peak, add the skimmed trapezoid
  // area back to the parent peak (since the parent tail runs underneath the rider).
  for (let idx = 1; idx < peaks.length; idx++) {
    const rider = peaks[idx];
    const parent = peaks[idx - 1];
    if (rider.integrationModeUsed === 'tangential-skimming' && rider.isOverlapping) {
      const underChordArea =
        0.5 * (rider.baselineStartY + rider.baselineEndY) * (rider.endTime - rider.startTime);
      parent.area += Math.max(0, underChordArea);
    }
  }

  // 10. Compute total area & area percentages
  const totalArea = peaks.reduce((acc, p) => acc + p.area, 0);
  for (const p of peaks) {
    p.areaPercent = totalArea > 1e-12 ? (p.area / totalArea) * 100 : 0;
  }

  // 11. Compute adjacent peak pair Resolution (Rs), Selectivity (alpha), and Overlap Ratio
  const resolutions: PeakPairResolution[] = [];
  const t0 = raw.voidTime ?? (raw.times[0] + (raw.times[n - 1] - raw.times[0]) * 0.05);

  for (let idx = 0; idx < peaks.length - 1; idx++) {
    const a = peaks[idx];
    const b = peaks[idx + 1];
    const denom = a.widthHalfHeight + b.widthHalfHeight;
    const rs = denom > 1e-9 ? (1.18 * (b.retentionTime - a.retentionTime)) / denom : 0;

    // Valley height between apex A and apex B
    let valleyVal = Infinity;
    for (let j = a.apexIndex; j <= b.apexIndex; j++) {
      if (corrected[j] < valleyVal) valleyVal = corrected[j];
    }
    const minPeakH = Math.max(Math.min(a.height, b.height), 1e-9);
    const overlapRatio = Math.max(0, Math.min(1, valleyVal / minPeakH));

    let status: ResolutionStatus = 'baseline-resolved';
    if (rs < 1.0) status = 'severe-overlap';
    else if (rs < 1.5) status = 'partial-overlap';
    else if (rs < 2.0) status = 'acceptable';

    const selectivityAlpha =
      a.retentionTime > t0 && b.retentionTime > a.retentionTime
        ? (b.retentionTime - t0) / (a.retentionTime - t0)
        : null;

    if (rs < 1.5) {
      a.isOverlapping = true;
      b.isOverlapping = true;
      if (!a.flags.includes('overlap')) a.flags.push('overlap');
      if (!b.flags.includes('overlap')) b.flags.push('overlap');
    }

    resolutions.push({
      peakAId: a.id,
      peakBId: b.id,
      rtA: a.retentionTime,
      rtB: b.retentionTime,
      resolution: rs,
      selectivityAlpha,
      overlapRatio,
      status,
    });
  }

  // 12. Scientific Quality Warnings
  const warnings: ScientificWarning[] = [];

  if (raw.isImageApproximate) {
    warnings.push({
      id: 'warn-image-approx',
      severity: 'warning',
      code: 'IMAGE_DIGITIZATION_APPROXIMATE',
      titleEn: 'Approximate Image-Extracted Signal',
      titleAr: 'إشارة تقريبية مستخرجة من صورة',
      messageEn:
        'This chromatogram was digitized from an image/PDF. Extracted peak areas and retention times are approximate and must not replace raw instrument data for regulated quantitative reporting.',
      messageAr:
        'تم استخراج هذا الكروماتوجرام من صورة/ملف PDF. مساحات القمم وأزمنة الاحتجاز تقريبية ولا تُعد بديلاً عن البيانات الخام الصادرة من الجهاز.',
    });
  }

  if (driftInfo.detected) {
    warnings.push({
      id: 'warn-baseline-drift',
      severity: 'warning',
      code: 'BASELINE_DRIFT',
      titleEn: `Baseline Drift Detected (${driftInfo.driftPercent.toFixed(1)}% of signal span)`,
      titleAr: `اكتشاف انحراف في خط الأساس (${driftInfo.driftPercent.toFixed(1)}% من مدى الإشارة)`,
      messageEn:
        'Significant baseline drift was observed in the raw signal. Verify column equilibration, temperature program bleed (GC), or mobile phase gradient composition (HPLC).',
      messageAr:
        'لوحظ انحراف ملحوظ في خط الأساس في الإشارة الخام. تحقق من توازن العمود أو نزف الطور الساكن في GC أو تدرج الطور المتحرك في HPLC.',
    });
  }

  for (const r of resolutions) {
    if (r.resolution < 1.5) {
      warnings.push({
        id: `warn-overlap-${r.peakAId}-${r.peakBId}`,
        severity: r.resolution < 1.0 ? 'critical' : 'warning',
        code: 'PEAK_OVERLAP',
        titleEn: `Incomplete Separation: ${r.peakAId} & ${r.peakBId} (Rs = ${r.resolution.toFixed(2)})`,
        titleAr: `فصل غير مكتمل بين ${r.peakAId} و ${r.peakBId} (Rs = ${r.resolution.toFixed(2)})`,
        messageEn: `Resolution Rs = ${r.resolution.toFixed(2)} is below the 1.50 baseline separation criterion. Integration area accuracy may be affected; consider valley-to-valley, tangential skimming, or method optimization.`,
        messageAr: `دقة الفصل Rs = ${r.resolution.toFixed(2)} أقل من معيار الفصل القاعدي 1.50، مما قد يؤثر على موثوقية حساب المساحة. راجع طريقة التكامل أو عدّل ظروف الفصل.`,
        relatedPeakIds: [r.peakAId, r.peakBId],
      });
    }
  }

  const saturatedPeaks = peaks.filter((p) => p.isSaturated);
  if (saturatedPeaks.length > 0) {
    warnings.push({
      id: 'warn-saturation',
      severity: 'critical',
      code: 'DETECTOR_SATURATION',
      titleEn: `Possible Detector Saturation (${saturatedPeaks.map((p) => p.id).join(', ')})`,
      titleAr: `احتمالية تشبع الكاشف (${saturatedPeaks.map((p) => p.id).join(', ')})`,
      messageEn:
        'Flat-top plateau detected at peak apex. Quantitative peak area will be underestimated; dilute the sample or reduce injection volume.',
      messageAr:
        'تم رصد تسطّح في قمة الإشارة يشير إلى احتمالية تشبع الكاشف. سيؤدي ذلك إلى تقدير أقل للمساحة؛ يُنصح بتخفيف العينة أو تقليل حجم الحقن.',
      relatedPeakIds: saturatedPeaks.map((p) => p.id),
    });
  }

  const tailingPeaks = peaks.filter((p) => p.tailingFactor > 1.5);
  if (tailingPeaks.length > 0) {
    warnings.push({
      id: 'warn-tailing',
      severity: 'info',
      code: 'PEAK_TAILING',
      titleEn: `Pronounced Peak Tailing (${tailingPeaks.map((p) => `${p.id}: Tf=${p.tailingFactor.toFixed(2)}`).join(', ')})`,
      titleAr: `ذيل ملحوظ في القمم (${tailingPeaks.map((p) => `${p.id}: Tf=${p.tailingFactor.toFixed(2)}`).join(', ')})`,
      messageEn:
        'USP Tailing Factor exceeds 1.50. Common causes include active silanol sites, dead volume, contaminated liner/inlet, or column aging.',
      messageAr:
        'يتجاوز معامل التذييل (USP Tf) القيمة 1.50. تشمل الأسباب الشائعة المواقع النشطة في العمود أو الحجم الميت أو تلوث بطانة الحقن أو تقادم العمود.',
      relatedPeakIds: tailingPeaks.map((p) => p.id),
    });
  }

  return {
    raw,
    params,
    smoothed,
    baseline,
    corrected,
    noiseRms,
    baselineDriftSlope: driftInfo.slope,
    baselineDriftPercent: driftInfo.driftPercent,
    baselineDriftDetected: driftInfo.detected,
    peaks,
    resolutions,
    totalArea,
    warnings,
  };
}
