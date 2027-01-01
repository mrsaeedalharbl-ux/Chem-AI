/**
 * @module peakEngine
 * @description Chromatographic peak detection, candidate classification, USP/EP geometry metrics, and numerical integration.
 *
 * Key Equations & Metrics:
 * - **Signal-to-Noise Ratio (SNR)**: `SNR = H / sigma_noise`, where `H` is baseline-corrected apex height
 *   and `sigma_noise` is robust MAD/windowed baseline noise (units: detector counts).
 * - **Topographic Prominence**: Vertical height above the higher of the two lowest valleys bounding the apex.
 * - **USP Tailing Factor (`Tf`)**: `Tf = W_0.05 / (2 * f)`, measured at 5% peak height (`f` = front half-width).
 * - **Asymmetry Factor (`As`)**: `As = b / a` measured at 10% peak height.
 * - **Theoretical Plates (`N`)**: `N = 5.54 * (t_R / FWHM)^2` (USP half-height Gaussian approximation).
 * - **USP Resolution (`Rs`)**: `Rs = 1.18 * (t_R2 - t_R1) / (FWHM_1 + FWHM_2)`.
 * - **Area Integration**: Composite trapezoidal rule over `[t_start, t_end]` supporting perpendicular drop,
 *   valley-to-valley skim, and tangent-skim baseline modes (units: signal * timeUnit).
 *
 * Edge Cases & Limitations:
 * - Time-based defaults assume minutes and auto-scale by 60x when `timeUnit === 's'`.
 * - Severely co-eluted shoulders or detector-saturated flat tops are flagged (`overlapping`, `saturated`)
 *   for chemist manual bound inspection; raw data is preserved unmodified.
 */
import {
  IntegrationMethod,
  ManualPeakOverride,
  Peak,
  PeakCandidate,
  PeakClassification,
  PeakFlag,
  PeakPairResolution,
  ProcessedChromatogram,
  ProcessingParams,
  ProcessingProfileId,
  RawChromatogram,
  ResolutionStatus,
  ScientificWarning,
} from './types';
import {
  analyzeBaselineDrift,
  analyzeNoise,
  applySmoothing,
  estimateBaseline,
  linearDriftBaseline,
  normalizeSignal,
  savitzkyGolayDerivative,
  validateSmoothingParameters,
} from './signalProcessing';
import { DEFAULT_PROCESSING_PARAMS } from './instruments';
import { validateRawArrays } from './parsers';

export interface ProcessingProfilePreset {
  id: Exclude<ProcessingProfileId, 'custom'>;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  params: Partial<ProcessingParams>;
}

/**
 * Starting analytical processing presets (not universal validated methods).
 * Time-based parameters assume minutes and are automatically scaled by 60x when timeUnit === 's'.
 */
export const PROCESSING_PROFILES: Record<
  Exclude<ProcessingProfileId, 'custom'>,
  ProcessingProfilePreset
> = {
  sensitive: {
    id: 'sensitive',
    nameEn: 'Sensitive',
    nameAr: 'حساس (Sensitive)',
    descriptionEn: 'Detects trace/small peaks with lower SNR and prominence thresholds; higher false-positive risk.',
    descriptionAr: 'يكتشف القمم الصغيرة والأثرية بعتبات SNR وبروز منخفضة؛ مخاطرة أعلى للإيجابيات الكاذبة.',
    params: {
      profileId: 'sensitive',
      noiseMethod: 'auto-robust',
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 5,
      sgPolynomialOrder: 2,
      smoothingStrength: 0.85,
      baselineMethod: 'als',
      alsLambda: 1e6,
      alsP: 0.001,
      thresholdMode: 'hybrid',
      snrThreshold: 3.5,
      minPeakHeightPercent: 0.5,
      minPeakProminencePercent: 0.4,
      minPeakWidth: 0.02,
      minPeakDistance: 0.02,
      useDerivativeDetection: true,
      classificationSensitivity: 'sensitive',
    },
  },
  balanced: {
    id: 'balanced',
    nameEn: 'Balanced',
    nameAr: 'متوازن (Balanced)',
    descriptionEn: 'Balances analytical peak sensitivity against noise rejection for routine GC/HPLC runs.',
    descriptionAr: 'يوازن بين حساسية الاكتشاف ورفض الضوضاء للتحاليل الروتينية في GC وHPLC.',
    params: {
      profileId: 'balanced',
      noiseMethod: 'auto-robust',
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 7,
      sgPolynomialOrder: 2,
      smoothingStrength: 1.0,
      baselineMethod: 'als',
      alsLambda: 1e6,
      alsP: 0.001,
      thresholdMode: 'hybrid',
      snrThreshold: 6.0,
      minPeakHeightPercent: 1.5,
      minPeakProminencePercent: 1.2,
      minPeakWidth: 0.04,
      minPeakDistance: 0.05,
      useDerivativeDetection: false,
      classificationSensitivity: 'balanced',
    },
  },
  strict: {
    id: 'strict',
    nameEn: 'Strict',
    nameAr: 'صارم (Strict)',
    descriptionEn: 'Accepts only well-defined, high-prominence, high-SNR peaks; aggressively suppresses baseline ripples.',
    descriptionAr: 'يقبل فقط القمم الواضحة ذات البروز والـ SNR المرتفع، ويرفض تموجات خط الأساس بصرامة.',
    params: {
      profileId: 'strict',
      noiseMethod: 'auto-robust',
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 11,
      sgPolynomialOrder: 2,
      smoothingStrength: 1.2,
      baselineMethod: 'als',
      alsLambda: 1e6,
      alsP: 0.001,
      thresholdMode: 'hybrid',
      snrThreshold: 12.0,
      minPeakHeightPercent: 4.0,
      minPeakProminencePercent: 3.0,
      minPeakWidth: 0.06,
      minPeakDistance: 0.12,
      useDerivativeDetection: false,
      classificationSensitivity: 'strict',
    },
  },
};

export function buildProfileParams(
  profileId: Exclude<ProcessingProfileId, 'custom'>,
  currentParams: ProcessingParams,
  timeUnit: 'min' | 's' = 'min'
): ProcessingParams {
  const preset = PROCESSING_PROFILES[profileId];
  const scale = timeUnit === 's' ? 60 : 1;
  return {
    ...currentParams,
    ...preset.params,
    minPeakWidth: (preset.params.minPeakWidth ?? 0.04) * scale,
    minPeakDistance: (preset.params.minPeakDistance ?? 0.05) * scale,
    restoredCandidateIds: [],
    rejectedPeakIds: [],
  };
}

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
 * connecting (times[startIdx], baseStartY) and (times[endIdx], baseEndY),
 * using actual (possibly irregular) time coordinates.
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
 * Detect flat-top detector saturation near the apex on raw measurements.
 */
function detectSaturation(
  rawSignals: readonly number[],
  apexIdx: number,
  maxGlobalSignal: number,
  minGlobalSignal: number
): boolean {
  const n = rawSignals.length;
  const apexVal = rawSignals[apexIdx];
  const span = Math.max(maxGlobalSignal - minGlobalSignal, 1e-9);
  if (apexVal < minGlobalSignal + span * 0.85) return false;
  const tol = Math.max(span * 0.0015, 1e-5);
  let flatCount = 1;
  for (let i = apexIdx - 1; i >= Math.max(0, apexIdx - 20); i--) {
    if (Math.abs(rawSignals[i] - apexVal) <= tol) flatCount++;
    else break;
  }
  for (let i = apexIdx + 1; i <= Math.min(n - 1, apexIdx + 20); i++) {
    if (Math.abs(rawSignals[i] - apexVal) <= tol) flatCount++;
    else break;
  }
  return flatCount >= 5;
}

/**
 * Exact O(N + k) topographic prominence calculation for all local maxima using
 * segment minima + monotonic stacks. Avoids O(k * N) stalls on noisy 100k–1M point files.
 */
function computeTopographicProminences(
  y: readonly number[],
  maxima: readonly number[]
): {
  prominences: Float64Array;
  leftMinIdx: Int32Array;
  rightMinIdx: Int32Array;
} {
  const n = y.length;
  const k = maxima.length;
  const prominences = new Float64Array(k);
  const leftMinIdx = new Int32Array(k);
  const rightMinIdx = new Int32Array(k);
  if (k === 0) return { prominences, leftMinIdx, rightMinIdx };

  // Compute minimum (value & index) in each interval between adjacent maxima
  // segMinVal[r] covers [maxima[r], maxima[r+1]] for 0 <= r < k-1
  const segMinVal = new Float64Array(Math.max(0, k - 1));
  const segMinPos = new Int32Array(Math.max(0, k - 1));
  for (let r = 0; r < k - 1; r++) {
    const a = maxima[r];
    const b = maxima[r + 1];
    let mv = y[a];
    let mp = a;
    for (let j = a + 1; j <= b; j++) {
      if (y[j] < mv) {
        mv = y[j];
        mp = j;
      }
    }
    segMinVal[r] = mv;
    segMinPos[r] = mp;
  }

  let leftEdgeVal = y[0];
  let leftEdgePos = 0;
  for (let j = 1; j <= maxima[0]; j++) {
    if (y[j] < leftEdgeVal) {
      leftEdgeVal = y[j];
      leftEdgePos = j;
    }
  }

  let rightEdgeVal = y[maxima[k - 1]];
  let rightEdgePos = maxima[k - 1];
  for (let j = maxima[k - 1] + 1; j < n; j++) {
    if (y[j] < rightEdgeVal) {
      rightEdgeVal = y[j];
      rightEdgePos = j;
    }
  }

  // Left pass with monotonic stack storing { peakIdx, minValSincePrevInStack, minPosSincePrevInStack }
  const leftMinVal = new Float64Array(k);
  const stackIdx = new Int32Array(k);
  const stackMinVal = new Float64Array(k);
  const stackMinPos = new Int32Array(k);
  let top = 0;

  for (let r = 0; r < k; r++) {
    const h = y[maxima[r]];
    let curMinVal = r === 0 ? leftEdgeVal : segMinVal[r - 1];
    let curMinPos = r === 0 ? leftEdgePos : segMinPos[r - 1];

    while (top > 0 && y[maxima[stackIdx[top - 1]]] <= h) {
      top--;
      if (stackMinVal[top] < curMinVal) {
        curMinVal = stackMinVal[top];
        curMinPos = stackMinPos[top];
      }
    }
    // If stack is empty, no higher peak to left -> curMinVal already includes leftEdgeVal!
    leftMinVal[r] = curMinVal;
    leftMinIdx[r] = curMinPos;

    stackIdx[top] = r;
    stackMinVal[top] = curMinVal;
    stackMinPos[top] = curMinPos;
    top++;
  }

  // Right pass with monotonic stack
  const rightMinVal = new Float64Array(k);
  top = 0;
  for (let r = k - 1; r >= 0; r--) {
    const h = y[maxima[r]];
    let curMinVal = r === k - 1 ? rightEdgeVal : segMinVal[r];
    let curMinPos = r === k - 1 ? rightEdgePos : segMinPos[r];

    while (top > 0 && y[maxima[stackIdx[top - 1]]] <= h) {
      top--;
      if (stackMinVal[top] < curMinVal) {
        curMinVal = stackMinVal[top];
        curMinPos = stackMinPos[top];
      }
    }
    rightMinVal[r] = curMinVal;
    rightMinIdx[r] = curMinPos;

    stackIdx[top] = r;
    stackMinVal[top] = curMinVal;
    stackMinPos[top] = curMinPos;
    top++;
  }

  for (let r = 0; r < k; r++) {
    const h = y[maxima[r]];
    const refBase = Math.max(leftMinVal[r], rightMinVal[r]);
    prominences[r] = Math.max(0, h - refBase);
  }

  return { prominences, leftMinIdx, rightMinIdx };
}

interface InternalCandidate {
  id: string;
  apexIdx: number;
  startIdx: number;
  endIdx: number;
  prominence: number;
  height: number;
  snr: number;
  fwhm: number;
  width: number;
  isShoulder?: boolean;
  suppressedByRt?: number | null;
  leftValleyIdx: number | null;
  rightValleyIdx: number | null;
  classification: PeakClassification;
  status: 'accepted' | 'rejected' | 'uncertain';
  reasons: string[];
  qualityFlags: PeakFlag[];
  confidenceScore: number;
  restoredByUser: boolean;
}

/**
 * Core chromatographic signal processing, noise analysis, intelligent peak detection,
 * 7-class classification, integration, and resolution pipeline.
 * Preserves original raw arrays unmodified.
 */
export function processChromatogram(
  raw: RawChromatogram,
  params: ProcessingParams = DEFAULT_PROCESSING_PARAMS,
  manualOverrides: readonly ManualPeakOverride[] = []
): ProcessedChromatogram {
  const tPerfStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rawTimes = raw.times;
  const rawSignals = raw.signals;
  const nRaw = Math.min(rawTimes.length, rawSignals.length);

  // 0. Ensure clean numeric view (without mutating raw) & generate validation diagnostics if absent
  let times: readonly number[] = rawTimes;
  let signals: readonly number[] = rawSignals;
  let validation = raw.validationReport;

  // Fast scan to check if raw has any NaN/Inf/unsorted points
  let needsSanitize = !validation;
  if (!needsSanitize) {
    for (let i = 0; i < nRaw; i++) {
      if (!Number.isFinite(rawTimes[i]) || !Number.isFinite(rawSignals[i])) {
        needsSanitize = true;
        break;
      }
      if (i > 0 && rawTimes[i] < rawTimes[i - 1]) {
        needsSanitize = true;
        break;
      }
    }
  }
  if (needsSanitize) {
    const validated = validateRawArrays(rawTimes, rawSignals, raw.timeUnit, 'average');
    validation = validated.validation;
    if (
      validated.droppedRows > 0 ||
      validated.validation.duplicateTimestampCount > 0 ||
      validated.validation.wasSortedByTime
    ) {
      times = validated.times;
      signals = validated.signals;
    }
  }

  const n = times.length;
  if (n < 5) {
    return {
      raw,
      params,
      smoothed: [...signals],
      baseline: new Array<number>(n).fill(0),
      corrected: [...signals],
      noiseRms: 1e-6,
      validation,
      baselineDriftSlope: 0,
      baselineDriftPercent: 0,
      baselineDriftDetected: false,
      peaks: [],
      candidates: [],
      rejectedCandidates: [],
      uncertainCandidates: [],
      totalRawMaximaCount: 0,
      totalRejectedCount: 0,
      totalUncertainCount: 0,
      resolutions: [],
      totalArea: 0,
      areaDenominatorNote: 'No accepted peaks detected.',
      smoothingDistortionWarning: null,
      processingTimeMs: 0,
      warnings: [],
    };
  }

  const totalTimeSpan = Math.max(times[n - 1] - times[0], 1e-9);
  const medianDt =
    validation && validation.medianDt > 0 ? validation.medianDt : totalTimeSpan / Math.max(n - 1, 1);

  // 1. Validate & apply Signal Smoothing (never overwrites raw signals)
  const smoothCheck = validateSmoothingParameters(
    n,
    medianDt,
    totalTimeSpan,
    params.smoothingMethod,
    params.smoothingWindow,
    params.sgPolynomialOrder
  );
  const smoothed = applySmoothing(
    signals,
    params.smoothingMethod,
    smoothCheck.effectiveWindow,
    smoothCheck.effectivePolyOrder,
    params.smoothingStrength ?? 1.0
  );

  // 2. Baseline Estimation (AsLS, Adaptive Local, Polynomial, Linear Drift, or None)
  let baseline = estimateBaseline(
    times,
    smoothed,
    params.baselineMethod,
    params.alsLambda,
    params.alsP,
    params.polyDegree,
    params.adaptiveBaselineWindow ?? 0.14
  );

  // 3. Optional extra linear drift correction
  if (params.driftCorrection && params.baselineMethod !== 'linear-drift') {
    const residual = new Array<number>(n);
    for (let i = 0; i < n; i++) residual[i] = smoothed[i] - baseline[i];
    const extraDrift = linearDriftBaseline(times, residual);
    for (let i = 0; i < n; i++) baseline[i] += extraDrift[i];
  }

  // 4. Subtract baseline and center peak-free baseline noise floor (removes AsLS lower-envelope bias)
  const subtracted = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    subtracted[i] = smoothed[i] - baseline[i];
  }

  // Preliminary noise estimate on baseline-subtracted signal
  const driftInfoPre = analyzeBaselineDrift(times, baseline, signals);
  const noiseMethod = params.noiseMethod ?? 'auto-robust';
  const preNoise = analyzeNoise(signals, subtracted, noiseMethod, driftInfoPre.driftPercent);

  if (params.baselineMethod !== 'none' && params.normalization === 'none' && n >= 40) {
    // Compute median of quietest 30% windows to align baseline to true zero mean of noise
    const winCount = Math.min(60, Math.max(10, Math.floor(n / 25)));
    const winLen = Math.max(8, Math.floor(n / winCount));
    const winInfo: { spread: number; med: number }[] = [];
    for (let w = 0; w < winCount; w++) {
      const s = w * winLen;
      const e = w === winCount - 1 ? n : Math.min(n, s + winLen);
      const step = Math.max(1, Math.floor((e - s) / 48));
      const vals: number[] = [];
      for (let k = s; k < e; k += step) vals.push(subtracted[k]);
      vals.sort((a, b) => a - b);
      const med = vals[Math.floor(vals.length * 0.5)] ?? 0;
      const q75 = vals[Math.floor(vals.length * 0.75)] ?? med;
      const q25 = vals[Math.floor(vals.length * 0.25)] ?? med;
      winInfo.push({ spread: q75 - q25, med });
    }
    winInfo.sort((a, b) => a.spread - b.spread);
    const quietMeds = winInfo
      .slice(0, Math.max(3, Math.floor(winInfo.length * 0.3)))
      .map((w) => w.med)
      .sort((a, b) => a - b);
    const zeroBias = quietMeds[Math.floor(quietMeds.length * 0.5)] ?? 0;
    if (zeroBias > 0 && zeroBias <= preNoise.noiseRms * 4.5) {
      for (let i = 0; i < n; i++) {
        baseline[i] += zeroBias;
        subtracted[i] -= zeroBias;
      }
    }
  }

  const corrected = normalizeSignal(times, subtracted, params.normalization);

  // 5. Robust Multi-Method Noise Analysis & Baseline Drift Diagnostics
  const driftInfo = analyzeBaselineDrift(times, baseline, signals);
  const noiseAnalysis = analyzeNoise(signals, corrected, noiseMethod, driftInfo.driftPercent);
  const noiseRms = noiseAnalysis.noiseRms;

  let maxSignal = 0;
  let minSignal = Infinity;
  let maxRawSignal = -Infinity;
  let minRawSignal = Infinity;
  for (let i = 0; i < n; i++) {
    if (corrected[i] > maxSignal) maxSignal = corrected[i];
    if (corrected[i] < minSignal) minSignal = corrected[i];
    if (signals[i] > maxRawSignal) maxRawSignal = signals[i];
    if (signals[i] < minRawSignal) minRawSignal = signals[i];
  }

  // 6. Compute Multi-Criteria Thresholds (supporting relative, absolute, and hybrid modes)
  const thresholdMode = params.thresholdMode ?? 'hybrid';
  const sensitivity = params.classificationSensitivity ?? 'balanced';
  const userSnr = Math.max(1.5, params.snrThreshold);

  // Extreme-value guard for large N prevents pure-noise ripples from passing on flat baselines
  // (at 1M samples, 99.9th percentile of Gaussian noise reaches ~5.75*sigma)
  const extremeGuardSnr =
    sensitivity === 'sensitive'
      ? userSnr
      : sensitivity === 'strict'
      ? Math.max(userSnr, 1.32 * Math.sqrt(2 * Math.log(Math.max(n, 50))))
      : Math.max(userSnr, 1.16 * Math.sqrt(2 * Math.log(Math.max(n, 50))));

  const snrNoiseFloor = noiseRms * extremeGuardSnr;
  const relHeightFloor = (params.minPeakHeightPercent / 100) * maxSignal;
  const absHeightFloor = Math.max(0, params.minPeakHeightAbs ?? 0);

  let minHeightAbs = snrNoiseFloor;
  if (thresholdMode === 'relative') {
    minHeightAbs = Math.max(snrNoiseFloor, relHeightFloor);
  } else if (thresholdMode === 'absolute') {
    minHeightAbs = Math.max(snrNoiseFloor, absHeightFloor);
  } else {
    minHeightAbs = Math.max(snrNoiseFloor, relHeightFloor, absHeightFloor);
  }

  const promNoiseMult =
    sensitivity === 'strict'
      ? Math.max(4.5, extremeGuardSnr * 0.96)
      : sensitivity === 'sensitive'
      ? Math.max(2.2, userSnr * 0.65)
      : Math.max(3.8, extremeGuardSnr * 0.96);
  const promNoiseFloor = noiseRms * promNoiseMult;
  const relPromFloor = (params.minPeakProminencePercent / 100) * maxSignal;
  const absPromFloor = Math.max(0, params.minPeakProminenceAbs ?? 0);

  let minProminenceAbs = promNoiseFloor;
  if (thresholdMode === 'relative') {
    minProminenceAbs = Math.max(promNoiseFloor, relPromFloor);
  } else if (thresholdMode === 'absolute') {
    minProminenceAbs = Math.max(promNoiseFloor, absPromFloor);
  } else {
    minProminenceAbs = Math.max(promNoiseFloor, relPromFloor, absPromFloor);
  }

  const minPeakWidth = Math.max(0, params.minPeakWidth);
  const maxPeakWidth =
    params.maxPeakWidth && params.maxPeakWidth > minPeakWidth ? params.maxPeakWidth : null;
  const minPeakDistance = Math.max(0, params.minPeakDistance ?? 0);

  // 7. Find all local maxima (including flat-top saturation plateaus) in single O(N) pass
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
      if (isPeak && corrected[Math.floor((left + right) / 2)] > noiseRms * 1.5) {
        rawMaxima.push(Math.floor((left + right) / 2));
      }
      i = right + 1;
    } else {
      i++;
    }
  }

  // 8. Exact O(N + k) Topographic Prominence for ALL local maxima
  const { prominences } = computeTopographicProminences(corrected, rawMaxima);

  // 9. Greedy Time-Unit Minimum Peak Distance Suppression (highest prominence wins)
  // Handles irregular sampling intervals by using actual time coordinates times[idx].
  const suppressedByRt = new Map<number, number>(); // index in rawMaxima -> winning RT
  if (minPeakDistance > 0 && rawMaxima.length > 1) {
    const order = Array.from({ length: rawMaxima.length }, (_, idx) => idx);
    order.sort(
      (a, b) =>
        prominences[b] - prominences[a] || corrected[rawMaxima[b]] - corrected[rawMaxima[a]]
    );
    const keptTimes: number[] = [];
    for (const r of order) {
      const tCur = times[rawMaxima[r]];
      let blockingRt: number | null = null;
      for (let kIdx = 0; kIdx < keptTimes.length; kIdx++) {
        if (Math.abs(tCur - keptTimes[kIdx]) < minPeakDistance) {
          blockingRt = keptTimes[kIdx];
          break;
        }
      }
      if (blockingRt !== null) {
        suppressedByRt.set(r, blockingRt);
      } else if (
        corrected[rawMaxima[r]] >= Math.max(noiseRms * 3.0, minHeightAbs * 0.45) &&
        prominences[r] >= Math.max(noiseRms * 2.5, minProminenceAbs * 0.45)
      ) {
        keptTimes.push(tCur);
      }
    }
  }

  // Helper to estimate fast local bounds & FWHM for a single apex without getting trapped
  // by tiny noise wiggles riding on a genuine peak's flank.
  const baselineStop = Math.max(noiseRms * 1.5, maxSignal * 0.003);
  const estimateQuickBounds = (
    apexIdx: number,
    prominence: number
  ): { startIdx: number; endIdx: number; fwhm: number; promFwhm: number } => {
    const apexVal = corrected[apexIdx];
    const halfLevel = apexVal * 0.5;
    const valleyRiseTol = Math.max(noiseRms * 4.2, apexVal * 0.12);
    const maxScanSteps = Math.max(200, Math.floor(n * 0.25));
    const leftStopIdx = Math.max(0, apexIdx - maxScanSteps);
    const rightStopIdx = Math.min(n - 1, apexIdx + maxScanSteps);

    let startIdx = apexIdx;
    let minL = apexVal;
    let minLPos = apexIdx;
    for (let j = apexIdx - 1; j >= leftStopIdx; j--) {
      if (corrected[j] < minL) {
        minL = corrected[j];
        minLPos = j;
      }
      if (corrected[j] <= baselineStop) {
        startIdx = j;
        break;
      }
      // Stop only when signal rises significantly into a neighboring peak after a genuine valley
      if (j < apexIdx - 2 && corrected[j] > minL + valleyRiseTol) {
        startIdx = minLPos;
        break;
      }
      startIdx = minLPos;
    }

    let endIdx = apexIdx;
    let minR = apexVal;
    let minRPos = apexIdx;
    for (let j = apexIdx + 1; j <= rightStopIdx; j++) {
      if (corrected[j] < minR) {
        minR = corrected[j];
        minRPos = j;
      }
      if (corrected[j] <= baselineStop) {
        endIdx = j;
        break;
      }
      if (j > apexIdx + 2 && corrected[j] > minR + valleyRiseTol) {
        endIdx = minRPos;
        break;
      }
      endIdx = minRPos;
    }

    const tHalfL = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, halfLevel, 'left');
    const tHalfR = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, halfLevel, 'right');
    const fwhm = Math.max(tHalfR - tHalfL, medianDt);

    // Local feature width at prominence half-height (apex - 0.5 * prominence):
    // identical to FWHM for isolated peaks, while immediately exposing narrow noise ripples
    // sitting on top of a broader peak's flank (e.g., high-sampling-rate 1M-point traces).
    const promLevel = apexVal - 0.5 * Math.max(0, Math.min(apexVal, prominence));
    const tPromL = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, promLevel, 'left');
    const tPromR = findLevelCrossing(times, corrected, startIdx, endIdx, apexIdx, promLevel, 'right');
    const promFwhm = Math.max(tPromR - tPromL, medianDt);

    return { startIdx, endIdx, fwhm, promFwhm };
  };

  // 10. Classify EVERY raw local maximum into the 7 scientific categories
  const restoredSet = new Set(params.restoredCandidateIds ?? []);
  const rejectedUserSet = new Set(params.rejectedPeakIds ?? []);
  const allInternalCandidates: InternalCandidate[] = [];
  let totalRejectedCount = 0;
  let totalUncertainCount = 0;

  // Keep top non-accepted candidates bounded in memory for huge noisy traces (up to 250)
  const nonAcceptedPool: InternalCandidate[] = [];

  for (let r = 0; r < rawMaxima.length; r++) {
    const apexIdx = rawMaxima[r];
    const height = Math.max(0, corrected[apexIdx]);
    const prominence = prominences[r];
    const snr = height / Math.max(noiseRms, 1e-6);
    const candId = `C_${apexIdx}_${times[apexIdx].toFixed(3)}`;
    const rt = times[apexIdx];
    const blockerRt = suppressedByRt.get(r) ?? null;

    // Fast filter for tiny noise ripples below 2.2 * noiseRms unless explicitly restored
    const isRestored = restoredSet.has(candId);
    if (!isRestored && snr < 2.2 && prominence < noiseRms * 1.8) {
      totalRejectedCount++;
      continue;
    }

    const bounds = estimateQuickBounds(apexIdx, prominence);
    const width = Math.max(0, times[bounds.endIdx] - times[bounds.startIdx]);
    const isSaturated = detectSaturation(signals, apexIdx, maxRawSignal, minRawSignal);

    const reasons: string[] = [];
    const qualityFlags: PeakFlag[] = [];

    const passesHeight = height >= minHeightAbs;
    const passesProminence = prominence >= minProminenceAbs;
    const passesSnr = snr >= userSnr;
    const passesMinWidth =
      width >= minPeakWidth &&
      bounds.promFwhm >= minPeakWidth * 0.22 &&
      bounds.endIdx > bounds.startIdx + 1;
    const passesMaxWidth = maxPeakWidth === null || width <= maxPeakWidth;
    const passesDistance = blockerRt === null;

    let classification: PeakClassification = 'confirmed';
    let status: 'accepted' | 'rejected' | 'uncertain' = 'accepted';
    let confidenceScore = 0.95;

    if (rejectedUserSet.has(candId)) {
      classification = 'uncertain';
      status = 'rejected';
      reasons.push('Manually rejected by analyst.');
      confidenceScore = 0.2;
    } else if (!passesDistance) {
      classification = prominence >= minProminenceAbs * 0.7 ? 'shoulder' : 'noise';
      status = 'rejected';
      reasons.push(
        `Suppressed within minPeakDistance (${minPeakDistance.toFixed(3)} ${raw.timeUnit}) of higher-prominence peak at RT=${blockerRt!.toFixed(3)} ${raw.timeUnit}.`
      );
      confidenceScore = 0.25;
    } else if (!passesMinWidth) {
      classification = 'noise';
      status = 'rejected';
      reasons.push(
        `Peak width (${width.toFixed(4)} ${raw.timeUnit}) is narrower than minimum peak width (${minPeakWidth.toFixed(4)} ${raw.timeUnit}); likely noise spike or artifact.`
      );
      qualityFlags.push('narrow_peak');
      confidenceScore = 0.18;
    } else if (!passesSnr || !passesHeight || !passesProminence) {
      if (!passesSnr) {
        reasons.push(`SNR (${snr.toFixed(1)}) is below threshold (${userSnr.toFixed(1)}).`);
      }
      if (!passesHeight) {
        reasons.push(
          `Height (${height.toFixed(2)} ${raw.signalUnit}) is below minimum height floor (${minHeightAbs.toFixed(2)} ${raw.signalUnit}).`
        );
      }
      if (!passesProminence) {
        reasons.push(
          `Prominence (${prominence.toFixed(2)}) is below minimum prominence (${minProminenceAbs.toFixed(2)}).`
        );
      }

      if (snr >= 2.8 && prominence >= minProminenceAbs * 0.55) {
        classification = !passesSnr ? 'low-snr' : 'uncertain';
        status = 'uncertain';
        qualityFlags.push(!passesSnr ? 'low_snr' : 'uncertain');
        confidenceScore = Math.min(0.68, Math.max(0.32, snr / Math.max(userSnr * 1.4, 1)));
      } else {
        classification = 'noise';
        status = 'rejected';
        confidenceScore = Math.min(0.3, snr / Math.max(userSnr * 2, 1));
      }
    } else if (!passesMaxWidth) {
      classification = 'uncertain';
      status = 'uncertain';
      qualityFlags.push('broad_peak', 'uncertain');
      reasons.push(
        `Peak width (${width.toFixed(3)} ${raw.timeUnit}) exceeds maximum peak width (${maxPeakWidth!.toFixed(3)} ${raw.timeUnit}); check for broad drift or co-elution.`
      );
      confidenceScore = 0.55;
    } else if (isSaturated) {
      classification = 'saturated';
      status = 'accepted';
      qualityFlags.push('saturated');
      reasons.push('Flat-top detector saturation detected at apex; quantitative area may be underestimated.');
      confidenceScore = 0.72;
    } else {
      classification = 'confirmed';
      status = 'accepted';
      if (snr < 10) {
        qualityFlags.push('low_snr');
        confidenceScore = 0.82;
      } else {
        confidenceScore = Math.min(0.99, 0.85 + Math.min(0.14, Math.log10(Math.max(snr, 1)) * 0.06));
      }
    }

    if (isRestored && status !== 'accepted') {
      status = 'accepted';
      qualityFlags.push('restored');
      reasons.push('Restored to accepted peaks by analyst.');
    }

    const cand: InternalCandidate = {
      id: candId,
      apexIdx,
      startIdx: bounds.startIdx,
      endIdx: bounds.endIdx,
      prominence,
      height,
      snr,
      fwhm: bounds.fwhm,
      width,
      suppressedByRt: blockerRt,
      leftValleyIdx: null,
      rightValleyIdx: null,
      classification,
      status,
      reasons,
      qualityFlags,
      confidenceScore,
      restoredByUser: isRestored,
    };

    if (status === 'accepted') {
      allInternalCandidates.push(cand);
    } else {
      if (status === 'rejected') totalRejectedCount++;
      else totalUncertainCount++;
      nonAcceptedPool.push(cand);
    }
  }

  // Sort accepted candidates chronologically by apex index
  allInternalCandidates.sort((a, b) => a.apexIdx - b.apexIdx);

  // 11. Refine start/end boundaries for accepted peaks by descending to baseline or shared valley
  for (let cIdx = 0; cIdx < allInternalCandidates.length; cIdx++) {
    const c = allInternalCandidates[cIdx];
    const prevApex = cIdx > 0 ? allInternalCandidates[cIdx - 1].apexIdx : 0;
    const nextApex =
      cIdx < allInternalCandidates.length - 1 ? allInternalCandidates[cIdx + 1].apexIdx : n - 1;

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
    if (cIdx < allInternalCandidates.length - 1 && minRightVal > baselineStop * 2) {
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

  // 12. Optional Derivative-Based Shoulder Detection on flanks of accepted peaks
  if (params.useDerivativeDetection && allInternalCandidates.length > 0 && n <= 120000) {
    const derivWindow = Math.max(7, Math.min(21, smoothCheck.effectiveWindow + 2));
    const d2 = savitzkyGolayDerivative(corrected, derivWindow, 3, 2, medianDt);
    let maxNegD2 = 0;
    for (let j = 0; j < n; j++) {
      if (-d2[j] > maxNegD2) maxNegD2 = -d2[j];
    }
    const d2Thresh = maxNegD2 * 0.08;
    const minShoulderSep = Math.max(minPeakDistance * 0.5, medianDt * 4);

    for (const parent of allInternalCandidates) {
      const parentRt = times[parent.apexIdx];
      let bestShoulderIdx = -1;
      let bestShoulderScore = 0;
      for (let j = parent.startIdx + 2; j <= parent.endIdx - 2; j++) {
        if (Math.abs(times[j] - parentRt) < minShoulderSep) continue;
        if (corrected[j] < Math.max(minHeightAbs * 0.5, noiseRms * 4)) continue;
        // Local negative minimum of 2nd derivative (concave-down shoulder inflection)
        if (d2[j] < -d2Thresh && d2[j] <= d2[j - 1] && d2[j] <= d2[j + 1]) {
          // Ensure it's not already an accepted apex
          const nearApex = allInternalCandidates.some(
            (ac) => Math.abs(times[ac.apexIdx] - times[j]) < minShoulderSep
          );
          if (!nearApex && -d2[j] > bestShoulderScore) {
            bestShoulderScore = -d2[j];
            bestShoulderIdx = j;
          }
        }
      }
      if (bestShoulderIdx !== -1) {
        const shId = `SH_${bestShoulderIdx}_${times[bestShoulderIdx].toFixed(3)}`;
        const shH = Math.max(0, corrected[bestShoulderIdx]);
        const shCand: InternalCandidate = {
          id: shId,
          apexIdx: bestShoulderIdx,
          startIdx: Math.max(parent.startIdx, bestShoulderIdx - 4),
          endIdx: Math.min(parent.endIdx, bestShoulderIdx + 4),
          prominence: shH * 0.15,
          height: shH,
          snr: shH / Math.max(noiseRms, 1e-6),
          fwhm: parent.fwhm * 0.4,
          width:
            times[Math.min(parent.endIdx, bestShoulderIdx + 4)] -
            times[Math.max(parent.startIdx, bestShoulderIdx - 4)],
          isShoulder: true,
          leftValleyIdx: null,
          rightValleyIdx: null,
          classification: 'shoulder',
          status: 'uncertain',
          reasons: [
            `2nd-derivative concave inflection detected on flank of peak at RT=${parentRt.toFixed(3)} ${raw.timeUnit}; possible unresolved shoulder peak.`,
          ],
          qualityFlags: ['shoulder', 'overlap'],
          confidenceScore: 0.58,
          restoredByUser: false,
        };
        totalUncertainCount++;
        nonAcceptedPool.push(shCand);
      }
    }
  }

  // 13. Determine overlap groups, integrate accepted peaks, and apply manual overrides
  const overrideMap = new Map<string, ManualPeakOverride>();
  for (const ov of manualOverrides) {
    overrideMap.set(ov.peakId, ov);
  }

  let currentOverlapGroup = 0;
  const peaks: Peak[] = [];

  for (let idx = 0; idx < allInternalCandidates.length; idx++) {
    const c = allInternalCandidates[idx];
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

    const sharesLeftValley =
      idx > 0 &&
      Math.abs(startIdx - allInternalCandidates[idx - 1].endIdx) <= 2 &&
      corrected[startIdx] > baselineStop * 2;
    const sharesRightValley =
      idx < allInternalCandidates.length - 1 &&
      Math.abs(endIdx - allInternalCandidates[idx + 1].startIdx) <= 2 &&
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

    let baseStartY = 0;
    let baseEndY = 0;

    if (integrationModeUsed === 'automatic') {
      if (!isOverlapping) {
        integrationModeUsed = 'baseline-to-baseline';
        baseStartY = Math.max(0, Math.min(corrected[startIdx], baselineStop));
        baseEndY = Math.max(0, Math.min(corrected[endIdx], baselineStop));
      } else {
        const prevCand = idx > 0 ? allInternalCandidates[idx - 1] : null;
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
      baseStartY = 0;
      baseEndY = 0;
    } else if (integrationModeUsed === 'tangential-skimming') {
      baseStartY = corrected[startIdx];
      baseEndY = corrected[endIdx];
    } else if (integrationModeUsed === 'manual') {
      baseStartY = Math.max(0, corrected[startIdx]);
      baseEndY = Math.max(0, corrected[endIdx]);
    }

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
    const baselineHeight = baseline[apexIdx] + apexBaseY;
    const area = integrateRegion(times, corrected, startIdx, endIdx, baseStartY, baseEndY);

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
    const tailingFactor = (a05 + b05) / (2 * a05);

    const isTailing = tailingFactor > 1.25;
    const isFronting = tailingFactor < 0.82;
    const snr = height / Math.max(noiseRms, 1e-6);
    const theoreticalPlates = 5.545 * Math.pow(retentionTime / widthHalfHeight, 2);
    const columnLengthMm = (raw.columnLengthCm || 15) * 10;
    const hetpMm = theoreticalPlates > 0 ? columnLengthMm / theoreticalPlates : 0;
    const isSaturated = detectSaturation(signals, apexIdx, maxRawSignal, minRawSignal);

    const finalClassification: PeakClassification = isSaturated
      ? 'saturated'
      : isOverlapping
      ? 'overlapping'
      : c.classification;

    const flags: PeakFlag[] = [...c.qualityFlags];
    const addFlag = (f: PeakFlag) => {
      if (!flags.includes(f)) flags.push(f);
    };
    if (isTailing) addFlag('tailing');
    if (isFronting) addFlag('fronting');
    if (isOverlapping) {
      addFlag('overlap');
      addFlag('estimated_overlap');
    }
    if (snr < 10) addFlag('low_snr');
    if (isSaturated) addFlag('saturated');
    if (isManual) addFlag('manual');
    if (integrationModeUsed === 'tangential-skimming') addFlag('skimmed');

    peaks.push({
      id: peakId,
      index: idx + 1,
      label: override?.label?.trim() || `Peak ${idx + 1}`,
      retentionTime,
      area,
      areaPercent: 0,
      height,
      baselineHeight,
      prominence: c.prominence,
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
      classification: finalClassification,
      confidenceScore: c.confidenceScore,
      candidateId: c.id,
      deconvolutionEstimated: isOverlapping,
      flags,
    });
  }

  // Tangential skimming parent-area adjustment
  for (let idx = 1; idx < peaks.length; idx++) {
    const rider = peaks[idx];
    const parent = peaks[idx - 1];
    if (rider.integrationModeUsed === 'tangential-skimming' && rider.isOverlapping) {
      const underChordArea =
        0.5 * (rider.baselineStartY + rider.baselineEndY) * (rider.endTime - rider.startTime);
      parent.area += Math.max(0, underChordArea);
    }
  }

  // 14. Total area & area percentages (denominator explicitly = accepted peaks only)
  const totalArea = peaks.reduce((acc, p) => acc + p.area, 0);
  for (const p of peaks) {
    p.areaPercent = totalArea > 1e-12 ? (p.area / totalArea) * 100 : 0;
  }
  const restoredCount = peaks.filter((p) => p.flags.includes('restored')).length;
  const areaDenominatorNote =
    restoredCount > 0
      ? `Area % denominator = sum of ${peaks.length} accepted peaks (including ${restoredCount} analyst-restored peak(s); ${totalRejectedCount} rejected and ${totalUncertainCount} unaccepted uncertain candidates excluded).`
      : `Area % denominator = sum of ${peaks.length} accepted peaks (${totalRejectedCount} rejected and ${totalUncertainCount} unaccepted uncertain candidates excluded).`;

  // 15. Adjacent Peak Pair Resolution (Rs), Selectivity (alpha), and Overlap Ratio
  const resolutions: PeakPairResolution[] = [];
  const t0 = raw.voidTime ?? (times[0] + (times[n - 1] - times[0]) * 0.05);

  for (let idx = 0; idx < peaks.length - 1; idx++) {
    const a = peaks[idx];
    const b = peaks[idx + 1];
    const denom = a.widthHalfHeight + b.widthHalfHeight;
    const rs = denom > 1e-9 ? (1.18 * (b.retentionTime - a.retentionTime)) / denom : 0;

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
      a.deconvolutionEstimated = true;
      b.deconvolutionEstimated = true;
      if (a.classification === 'confirmed') a.classification = 'overlapping';
      if (b.classification === 'confirmed') b.classification = 'overlapping';
      if (!a.flags.includes('overlap')) a.flags.push('overlap');
      if (!b.flags.includes('overlap')) b.flags.push('overlap');
      if (!a.flags.includes('estimated_overlap')) a.flags.push('estimated_overlap');
      if (!b.flags.includes('estimated_overlap')) b.flags.push('estimated_overlap');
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

  // 16. Build Full Inspectable Candidate List (accepted + top 250 uncertain/rejected by prominence)
  nonAcceptedPool.sort((a, b) => b.prominence - a.prominence);
  const retainedNonAccepted = nonAcceptedPool.slice(0, 250);

  const acceptedCandidates: PeakCandidate[] = peaks.map((p) => ({
    id: p.candidateId || p.id,
    apexIndex: p.apexIndex,
    retentionTime: p.retentionTime,
    startIndex: p.startIndex,
    endIndex: p.endIndex,
    startTime: p.startTime,
    endTime: p.endTime,
    height: p.height,
    baselineHeight: p.baselineHeight ?? baseline[p.apexIndex] ?? 0,
    area: p.area,
    width: p.width,
    fwhm: p.widthHalfHeight,
    prominence: p.prominence ?? p.height,
    snr: p.snr,
    classification: p.classification ?? 'confirmed',
    status: 'accepted',
    reasons:
      p.classification === 'overlapping'
        ? ['Accepted overlapping peak; individual area estimated by perpendicular drop / skimming.']
        : p.classification === 'saturated'
        ? ['Accepted peak with flat-top detector saturation warning.']
        : ['Meets height, prominence, SNR, width, and peak-distance criteria.'],
    qualityFlags: p.flags,
    confidenceScore: p.confidenceScore ?? 0.9,
    acceptedPeakId: p.id,
    restoredByUser: p.flags.includes('restored'),
  }));

  const nonAcceptedCandidates: PeakCandidate[] = retainedNonAccepted.map((c) => ({
    id: c.id,
    apexIndex: c.apexIdx,
    retentionTime: times[c.apexIdx],
    startIndex: c.startIdx,
    endIndex: c.endIdx,
    startTime: times[c.startIdx],
    endTime: times[c.endIdx],
    height: c.height,
    baselineHeight: baseline[c.apexIdx] ?? 0,
    area: integrateRegion(times, corrected, c.startIdx, c.endIdx, 0, 0),
    width: c.width,
    fwhm: c.fwhm,
    prominence: c.prominence,
    snr: c.snr,
    classification: c.classification,
    status: c.status,
    reasons: c.reasons,
    qualityFlags: c.qualityFlags,
    confidenceScore: c.confidenceScore,
    acceptedPeakId: null,
    restoredByUser: c.restoredByUser,
  }));

  const candidates = [...acceptedCandidates, ...nonAcceptedCandidates].sort(
    (a, b) => a.retentionTime - b.retentionTime
  );
  const rejectedCandidates = nonAcceptedCandidates.filter((c) => c.status === 'rejected');
  const uncertainCandidates = nonAcceptedCandidates.filter((c) => c.status === 'uncertain');

  // 17. Excessive Smoothing Distortion Guard (compare smoothed vs raw-baseline area & apex height)
  let smoothingDistortionWarning: string | null = smoothCheck.warning;
  if (params.smoothingMethod !== 'none' && peaks.length > 0 && params.normalization === 'none') {
    let maxHeightDropPct = 0;
    let maxAreaShiftPct = 0;
    const samplePeaks = peaks.slice(0, 8);
    for (const pk of samplePeaks) {
      // Compare 3-point-median-filtered raw - baseline vs smoothed - baseline over the peak window
      // (3-point median ignores isolated 1-sample electronic spikes while preserving true peak apexes)
      let rawPeakApex = 0;
      let rawPeakArea = 0;
      for (let j = pk.startIndex; j <= pk.endIndex; j++) {
        const rv = Math.max(0, signals[j] - baseline[j]);
        const prevR = j > pk.startIndex ? Math.max(0, signals[j - 1] - baseline[j - 1]) : rv;
        const nextR = j < pk.endIndex ? Math.max(0, signals[j + 1] - baseline[j + 1]) : rv;
        const med3 = prevR + rv + nextR - Math.min(prevR, rv, nextR) - Math.max(prevR, rv, nextR);
        if (med3 > rawPeakApex) rawPeakApex = med3;
        if (j > pk.startIndex) {
          rawPeakArea += 0.5 * (prevR + rv) * Math.max(0, times[j] - times[j - 1]);
        }
      }
      if (rawPeakApex > noiseRms * 12 && rawPeakArea > 1e-6) {
        const hDrop = ((rawPeakApex - pk.height) / rawPeakApex) * 100;
        const aShift = (Math.abs(rawPeakArea - pk.area) / rawPeakArea) * 100;
        if (hDrop > maxHeightDropPct) maxHeightDropPct = hDrop;
        if (aShift > maxAreaShiftPct) maxAreaShiftPct = aShift;
      }
    }
    if (maxHeightDropPct > 18 || maxAreaShiftPct > 10) {
      smoothingDistortionWarning = `Possible over-smoothing detected (window=${smoothCheck.effectiveWindow}): peak height reduced by up to ${maxHeightDropPct.toFixed(1)}% / area shifted by ${maxAreaShiftPct.toFixed(1)}% relative to unsmoothed raw signal. Reduce smoothing window.`;
    }
  }

  // 18. Scientific Quality Warnings
  const warnings: ScientificWarning[] = [];

  if (smoothingDistortionWarning) {
    warnings.push({
      id: 'warn-smoothing-distortion',
      severity: 'warning',
      code: 'SMOOTHING_DISTORTION',
      titleEn: 'Smoothing Window May Distort Peak Shape or Area',
      titleAr: 'نافذة التنعيم قد تؤثر على ارتفاع أو مساحة القمم',
      messageEn: smoothingDistortionWarning,
      messageAr: `تحذير: نافذة التنعيم الحالية (${smoothCheck.effectiveWindow} نقطة) قد تُسطّح القمم الضيقة أو تغير المساحة مقارنة بالإشارة الخام؛ يُنصح بتقليل النافذة.`,
    });
  }

  if (validation && validation.issues.length > 0) {
    for (const iss of validation.issues) {
      if (iss.severity === 'critical' || iss.code === 'NAN_VALUES' || iss.code === 'DUPLICATE_TIMESTAMPS') {
        warnings.push({
          id: `warn-val-${iss.code.toLowerCase()}`,
          severity: iss.severity,
          code: iss.code,
          titleEn: `Data Validation: ${iss.code.replace(/_/g, ' ')}`,
          titleAr: `التحقق من البيانات: ${iss.code.replace(/_/g, ' ')}`,
          messageEn: iss.messageEn,
          messageAr: iss.messageAr,
        });
      }
    }
  }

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
        messageEn: `Resolution Rs = ${r.resolution.toFixed(2)} is below the 1.50 baseline separation criterion. Individual peak areas are estimated via drop/skimming rather than baseline-resolved integration.`,
        messageAr: `دقة الفصل Rs = ${r.resolution.toFixed(2)} أقل من معيار الفصل القاعدي 1.50، وتُعد المساحات الفردية تقديرية بطريقة الإسقاط أو الكشط.`,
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

  const tPerfEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    raw,
    params,
    smoothed,
    baseline,
    corrected,
    noiseRms,
    noiseAnalysis,
    validation,
    baselineDriftSlope: driftInfo.slope,
    baselineDriftPercent: driftInfo.driftPercent,
    baselineDriftDetected: driftInfo.detected,
    peaks,
    candidates,
    rejectedCandidates,
    uncertainCandidates,
    totalRawMaximaCount: rawMaxima.length,
    totalRejectedCount,
    totalUncertainCount,
    resolutions,
    totalArea,
    areaDenominatorNote,
    smoothingDistortionWarning,
    processingTimeMs: Number((tPerfEnd - tPerfStart).toFixed(2)),
    warnings,
  };
}
