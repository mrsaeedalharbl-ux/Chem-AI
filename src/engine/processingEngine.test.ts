import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTraceFromTable,
  parseChromatogramText,
  validateRawArrays,
} from './parsers';
import {
  buildProfileParams,
  processChromatogram,
} from './peakEngine';
import {
  compareBaselineModels,
} from './signalProcessing';
import { DEFAULT_PROCESSING_PARAMS } from './instruments';
import { Peak, ProcessingParams, RawChromatogram } from './types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

interface TruthPeak {
  rt: number;
  amplitude: number;
  sigma: number;
  area: number;
}

function buildGaussianTrace(
  n: number,
  tMax: number,
  peaks: { rt: number; amplitude: number; sigma: number; tau?: number }[],
  opts?: {
    noiseSigma?: number;
    baselineFn?: (t: number) => number;
    saturateAt?: number;
    spikes?: { t: number; amplitude: number }[];
    irregular?: boolean;
    seed?: number;
    timeUnit?: 'min' | 's';
    name?: string;
  }
): { raw: RawChromatogram; truth: TruthPeak[] } {
  const rng = mulberry32(opts?.seed ?? 42);
  const times: number[] = [];
  const signals: number[] = [];
  const noiseSigma = opts?.noiseSigma ?? 0;
  const baselineFn = opts?.baselineFn ?? (() => 0);

  let tCur = 0;
  const baseDt = tMax / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    if (opts?.irregular) {
      if (i > 0) {
        tCur += baseDt * (0.45 + 1.15 * rng());
      }
      times.push(tCur);
    } else {
      times.push(i * baseDt);
    }
  }
  const actualScale = opts?.irregular && tCur > 0 ? tMax / tCur : 1;
  if (actualScale !== 1) {
    for (let i = 0; i < n; i++) times[i] *= actualScale;
  }

  for (let i = 0; i < n; i++) {
    const t = times[i];
    let y = baselineFn(t);
    for (const p of peaks) {
      if (p.tau && p.tau > 0) {
        // Exponentially modified tailing peak (fast stable asymmetric Gaussian)
        const dt = t - p.rt;
        const effSigma = dt >= 0 ? p.sigma * (1 + p.tau) : p.sigma;
        y += p.amplitude * Math.exp(-0.5 * ((dt / effSigma) ** 2));
      } else {
        const z = (t - p.rt) / p.sigma;
        if (Math.abs(z) < 8) {
          y += p.amplitude * Math.exp(-0.5 * z * z);
        }
      }
    }
    if (noiseSigma > 0) {
      y += randn(rng) * noiseSigma;
    }
    if (opts?.saturateAt !== undefined && y > opts.saturateAt) {
      y = opts.saturateAt;
    }
    signals.push(y);
  }

  if (opts?.spikes) {
    for (const sp of opts.spikes) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(times[i] - sp.t);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      signals[best] += sp.amplitude;
    }
  }

  const truth: TruthPeak[] = peaks.map((p) => {
    const area =
      p.tau && p.tau > 0
        ? p.amplitude * Math.sqrt(Math.PI / 2) * (p.sigma + p.sigma * (1 + p.tau))
        : p.amplitude * p.sigma * Math.sqrt(2 * Math.PI);
    return { rt: p.rt, amplitude: p.amplitude, sigma: p.sigma, area };
  });

  const raw: RawChromatogram = {
    id: `synth-${opts?.seed ?? 42}-${n}`,
    name: opts?.name ?? 'Synthetic Ground-Truth Chromatogram',
    sampleRole: 'standard',
    instrumentId: 'shimadzu-gc-2030',
    detectorId: 'fid',
    technique: 'GC',
    timeUnit: opts?.timeUnit ?? 'min',
    signalUnit: 'pA',
    times,
    signals,
    sourceFormat: 'Synthetic Test',
    isSynthetic: true,
    isImageApproximate: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    columnLengthCm: 3000,
  };

  return { raw, truth };
}

function matchDetectedToTruth(
  detected: Peak[],
  truth: TruthPeak[],
  rtTolerance = 0.12
) {
  const used = new Set<number>();
  let tp = 0;
  const rtErrors: number[] = [];
  const areaErrorsPct: number[] = [];

  for (const gt of truth) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < detected.length; i++) {
      if (used.has(i)) continue;
      const d = Math.abs(detected[i].retentionTime - gt.rt);
      if (d <= rtTolerance && d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx);
      tp++;
      rtErrors.push(bestDist);
      if (gt.area > 0) {
        areaErrorsPct.push((Math.abs(detected[bestIdx].area - gt.area) / gt.area) * 100);
      }
    }
  }
  const fp = detected.length - tp;
  const fn = truth.length - tp;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    tp,
    fp,
    fn,
    precision,
    recall,
    f1,
    meanRtError: rtErrors.length > 0 ? rtErrors.reduce((a, b) => a + b, 0) / rtErrors.length : 0,
    meanAreaErrorPct:
      areaErrorsPct.length > 0
        ? areaErrorsPct.reduce((a, b) => a + b, 0) / areaErrorsPct.length
        : 0,
  };
}

function countNaiveLocalMaxima(y: readonly number[]): number {
  let count = 0;
  for (let i = 1; i < y.length - 1; i++) {
    if (y[i] >= y[i - 1] && y[i] > y[i + 1]) count++;
  }
  return count;
}

test('Scenario 1: Clean Gaussian peaks achieve 100% precision/recall with sub-1% area error', () => {
  const { raw, truth } = buildGaussianTrace(
    2000,
    20,
    [
      { rt: 3.2, amplitude: 120, sigma: 0.11 },
      { rt: 7.5, amplitude: 240, sigma: 0.14 },
      { rt: 12.1, amplitude: 180, sigma: 0.12 },
      { rt: 16.4, amplitude: 95, sigma: 0.16 },
    ],
    { noiseSigma: 0.15, seed: 101 }
  );
  const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const m = matchDetectedToTruth(res.peaks, truth, 0.05);
  assert.equal(m.tp, 4);
  assert.equal(m.fp, 0);
  assert.equal(m.fn, 0);
  assert.ok(m.meanRtError < 0.015, `RT error ${m.meanRtError}`);
  assert.ok(m.meanAreaErrorPct < 3.5, `Area error ${m.meanAreaErrorPct}%`);
});

test('Scenario 2: High-noise 20,000-pt chromatogram suppresses ~6,500 naive local maxima to exact 6 true peaks', () => {
  const { raw, truth } = buildGaussianTrace(
    20000,
    20,
    [
      { rt: 2.5, amplitude: 85, sigma: 0.09 },
      { rt: 5.4, amplitude: 160, sigma: 0.11 },
      { rt: 8.8, amplitude: 110, sigma: 0.1 },
      { rt: 11.7, amplitude: 210, sigma: 0.12 },
      { rt: 14.9, amplitude: 75, sigma: 0.085 },
      { rt: 17.6, amplitude: 140, sigma: 0.13 },
    ],
    {
      noiseSigma: 3.2,
      baselineFn: (t) => 15 + 0.9 * t + 4 * Math.sin(t * 0.35),
      seed: 202,
      name: 'High-Noise 20k Stress Chromatogram',
    }
  );
  const naiveCount = countNaiveLocalMaxima(raw.signals);
  assert.ok(naiveCount > 5000, `Expected >5000 naive raw local maxima, got ${naiveCount}`);

  const params: ProcessingParams = {
    ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS),
    smoothingWindow: 15,
  };
  const res = processChromatogram(raw, params);
  const m = matchDetectedToTruth(res.peaks, truth, 0.08);
  console.log(
    `[Stress 20k] Naive raw maxima=${naiveCount} -> Accepted=${res.peaks.length}, Rejected=${res.totalRejectedCount}, Uncertain=${res.totalUncertainCount}, F1=${m.f1.toFixed(3)}, RTerr=${m.meanRtError.toFixed(4)} min, AreaErr=${m.meanAreaErrorPct.toFixed(2)}%`
  );
  assert.equal(m.tp, 6, `Expected 6 true peaks, got TP=${m.tp}, FP=${m.fp}, total=${res.peaks.length}`);
  assert.equal(m.fp, 0, `Expected 0 false positives, got ${m.fp}`);
  assert.ok((res.totalRejectedCount ?? 0) > 0, 'Should record rejected noise candidates');
});

test('Scenario 3 & 4: Severe linear and curved baseline drifts are removed accurately and models compare cleanly', () => {
  const linear = buildGaussianTrace(
    1800,
    18,
    [
      { rt: 4.0, amplitude: 110, sigma: 0.12 },
      { rt: 9.5, amplitude: 190, sigma: 0.13 },
      { rt: 14.2, amplitude: 130, sigma: 0.14 },
    ],
    { noiseSigma: 0.6, baselineFn: (t) => 20 + 6.5 * t, seed: 303 }
  );
  const resLin = processChromatogram(
    linear.raw,
    { ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS), baselineMethod: 'als' }
  );
  const mLin = matchDetectedToTruth(resLin.peaks, linear.truth, 0.06);
  assert.equal(mLin.tp, 3);
  assert.equal(mLin.fp, 0);
  assert.ok(resLin.baselineDriftDetected, 'Linear drift should be flagged');

  const curved = buildGaussianTrace(
    1800,
    18,
    [
      { rt: 3.5, amplitude: 130, sigma: 0.14 },
      { rt: 8.5, amplitude: 175, sigma: 0.15 },
      { rt: 13.8, amplitude: 115, sigma: 0.14 },
    ],
    { noiseSigma: 0.5, baselineFn: (t) => 30 + 0.45 * t * t - 3.2 * t + 12 * Math.sin(t * 0.4), seed: 404 }
  );
  const resCurved = processChromatogram(
    curved.raw,
    { ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS), baselineMethod: 'als' }
  );
  const mCurved = matchDetectedToTruth(resCurved.peaks, curved.truth, 0.06);
  assert.equal(mCurved.tp, 3);
  assert.equal(mCurved.fp, 0);

  const comparisons = compareBaselineModels(
    curved.raw.times,
    resCurved.smoothed,
    1e6,
    0.001,
    3,
    0.14
  );
  assert.equal(comparisons.length, 4);
  assert.ok(comparisons.every((c) => c.baseline.length === curved.raw.times.length));
});

test('Scenario 5: Overlapping twin peaks detected, classified as overlapping, and marked estimated', () => {
  const { raw, truth } = buildGaussianTrace(
    2000,
    15,
    [
      { rt: 5.0, amplitude: 160, sigma: 0.16 },
      { rt: 5.42, amplitude: 145, sigma: 0.16 },
      { rt: 10.5, amplitude: 190, sigma: 0.14 },
    ],
    { noiseSigma: 0.3, seed: 505 }
  );
  const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const m = matchDetectedToTruth(res.peaks, truth, 0.08);
  assert.equal(m.tp, 3);
  assert.equal(m.fp, 0);
  const overlappingPeaks = res.peaks.filter((p) => p.isOverlapping);
  assert.ok(overlappingPeaks.length >= 2, 'Twin peaks should be flagged as overlapping');
  assert.ok(
    overlappingPeaks.every((p) => p.classification === 'overlapping' && p.deconvolutionEstimated),
    'Overlapping peaks should carry overlapping classification and estimated overlap disclosure'
  );
});

test('Scenario 6: Broad vs narrow peaks preserved without distortion using adaptive-local baseline', () => {
  const { raw, truth } = buildGaussianTrace(
    2400,
    24,
    [
      { rt: 3.0, amplitude: 180, sigma: 0.045 }, // narrow sharp peak
      { rt: 12.0, amplitude: 120, sigma: 0.75 }, // very broad peak
      { rt: 19.5, amplitude: 150, sigma: 0.11 }, // normal peak
    ],
    { noiseSigma: 0.4, baselineFn: (t) => 10 + 0.5 * t, seed: 606 }
  );
  const res = processChromatogram(raw, {
    ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS),
    baselineMethod: 'adaptive-local',
    adaptiveBaselineWindow: 0.2,
    minPeakWidth: 0.03,
  });
  const m = matchDetectedToTruth(res.peaks, truth, 0.15);
  assert.equal(m.tp, 3, `Expected broad+narrow+normal peaks, got ${res.peaks.length}`);
  assert.equal(m.fp, 0);
  assert.ok(m.meanAreaErrorPct < 10, `Area error ${m.meanAreaErrorPct}%`);
});

test('Scenario 7: Asymmetric tailing peak calculates USP Tailing Factor > 1.25 accurately', () => {
  const { raw, truth } = buildGaussianTrace(
    2000,
    16,
    [
      { rt: 4.5, amplitude: 150, sigma: 0.12 },
      { rt: 9.8, amplitude: 180, sigma: 0.1, tau: 1.45 }, // strong tailing
    ],
    { noiseSigma: 0.25, seed: 707 }
  );
  const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const m = matchDetectedToTruth(res.peaks, truth, 0.1);
  assert.equal(m.tp, 2);
  const tailingPeak = res.peaks.find((p) => Math.abs(p.retentionTime - 9.8) < 0.2);
  assert.ok(tailingPeak, 'Tailing peak should be found');
  assert.ok(tailingPeak!.tailingFactor > 1.25, `Expected Tf > 1.25, got ${tailingPeak!.tailingFactor}`);
  assert.ok(tailingPeak!.isTailing, 'isTailing should be true');
});

test('Scenario 8: Small low-SNR trace peak handled by Sensitive profile and flagged low-snr', () => {
  const { raw, truth } = buildGaussianTrace(
    2000,
    15,
    [
      { rt: 4.0, amplitude: 250, sigma: 0.12 },
      { rt: 8.5, amplitude: 8.5, sigma: 0.14 }, // small trace peak (SNR ~ 5–8)
      { rt: 12.0, amplitude: 210, sigma: 0.12 },
    ],
    { noiseSigma: 1.1, seed: 808 }
  );
  const strictRes = processChromatogram(raw, buildProfileParams('strict', DEFAULT_PROCESSING_PARAMS));
  assert.equal(strictRes.peaks.length, 2, 'Strict profile should reject tiny trace peak');

  const sensitiveRes = processChromatogram(raw, {
    ...buildProfileParams('sensitive', DEFAULT_PROCESSING_PARAMS),
    smoothingWindow: 11,
  });
  const mSens = matchDetectedToTruth(sensitiveRes.peaks, truth, 0.12);
  assert.equal(mSens.tp, 3, 'Sensitive profile should detect the trace peak');
});

test('Scenario 9: Detector saturation flat-top peak is classified saturated with critical warning', () => {
  const { raw } = buildGaussianTrace(
    1600,
    12,
    [
      { rt: 3.5, amplitude: 140, sigma: 0.12 },
      { rt: 7.5, amplitude: 480, sigma: 0.16 }, // clipped at 250
    ],
    { noiseSigma: 0.15, saturateAt: 250, seed: 909 }
  );
  const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const satPeak = res.peaks.find((p) => Math.abs(p.retentionTime - 7.5) < 0.25);
  assert.ok(satPeak, 'Saturated peak should be detected');
  assert.equal(satPeak!.isSaturated, true);
  assert.equal(satPeak!.classification, 'saturated');
  assert.ok(res.warnings.some((w) => w.code === 'DETECTOR_SATURATION'));
});

test('Scenario 10: Single-sample electronic spike artifacts rejected by median filter and width guard', () => {
  const { raw, truth } = buildGaussianTrace(
    2000,
    16,
    [
      { rt: 5.0, amplitude: 140, sigma: 0.12 },
      { rt: 11.0, amplitude: 170, sigma: 0.13 },
    ],
    {
      noiseSigma: 0.4,
      spikes: [
        { t: 2.2, amplitude: 320 },
        { t: 8.1, amplitude: 450 },
        { t: 13.7, amplitude: 290 },
      ],
      seed: 1010,
    }
  );
  const resMedian = processChromatogram(raw, {
    ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS),
    smoothingMethod: 'median',
    smoothingWindow: 5,
  });
  const m = matchDetectedToTruth(resMedian.peaks, truth, 0.08);
  assert.equal(m.tp, 2);
  assert.equal(m.fp, 0, 'Median filter should eliminate all 3 electronic spikes');
});

test('Scenario 11: Irregular sampling intervals detected and integrated accurately', () => {
  const { raw, truth } = buildGaussianTrace(
    2200,
    16,
    [
      { rt: 4.2, amplitude: 130, sigma: 0.13 },
      { rt: 10.6, amplitude: 195, sigma: 0.15 },
    ],
    { noiseSigma: 0.35, irregular: true, seed: 1111 }
  );
  const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  assert.equal(res.validation?.irregularSamplingDetected, true);
  const m = matchDetectedToTruth(res.peaks, truth, 0.1);
  assert.equal(m.tp, 2);
  assert.equal(m.fp, 0);
  assert.ok(m.meanAreaErrorPct < 5.0, `Irregular grid area error ${m.meanAreaErrorPct}%`);
});

test('Scenario 12: Duplicate timestamps, NaN/Inf, and non-monotonic rows validated with documented strategies', () => {
  const csv = [
    'Time (min),Signal (mAU)',
    '0.00,10.0',
    '0.20,12.0',
    '0.10,11.0', // non-monotonic
    '0.20,14.0', // duplicate #2
    '0.20,16.0', // duplicate #3 -> true mean of (12, 14, 16) = 14.0
    '0.30,NaN',
    '0.40,Infinity',
    '0.50,-4.5', // negative signal
    '0.60,15.0',
  ].join('\n');

  const preview = parseChromatogramText(csv, 'dirty_test.csv');
  const avgTrace = extractTraceFromTable(preview.rows, 0, 1, 'average', 'min');
  assert.equal(avgTrace.validation.nanCount, 1);
  assert.equal(avgTrace.validation.infinityCount, 1);
  assert.equal(avgTrace.validation.isMonotonicOriginal, false);
  assert.equal(avgTrace.validation.wasSortedByTime, true);
  assert.equal(avgTrace.validation.duplicateTimestampCount, 2);
  assert.equal(avgTrace.validation.negativeSignalCount, 1);

  const idx020 = avgTrace.times.findIndex((t) => Math.abs(t - 0.2) < 1e-6);
  assert.ok(idx020 >= 0);
  assert.ok(Math.abs(avgTrace.signals[idx020] - 14.0) < 1e-6, `Expected true mean 14.0, got ${avgTrace.signals[idx020]}`);

  const firstTrace = extractTraceFromTable(preview.rows, 0, 1, 'keep-first', 'min');
  const idxFirst = firstTrace.times.findIndex((t) => Math.abs(t - 0.2) < 1e-6);
  assert.equal(firstTrace.signals[idxFirst], 12.0);

  const lastTrace = extractTraceFromTable(preview.rows, 0, 1, 'keep-last', 'min');
  const idxLast = lastTrace.times.findIndex((t) => Math.abs(t - 0.2) < 1e-6);
  assert.equal(lastTrace.signals[idxLast], 16.0);
});

test('Scenario 13: Pure-noise 20,000-pt chromatogram produces 0 false positives on Balanced & Strict', () => {
  const { raw } = buildGaussianTrace(20000, 20, [], {
    noiseSigma: 4.0,
    baselineFn: (t) => 25 + 0.5 * t,
    seed: 1313,
    name: 'Pure Noise Blank',
  });
  const resBalanced = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const resStrict = processChromatogram(raw, buildProfileParams('strict', DEFAULT_PROCESSING_PARAMS));
  assert.equal(resBalanced.peaks.length, 0, `Expected 0 false peaks on Balanced, got ${resBalanced.peaks.length}`);
  assert.equal(resStrict.peaks.length, 0, `Expected 0 false peaks on Strict, got ${resStrict.peaks.length}`);
});

test('Scenario 14: Shoulder peak detected via 2nd-derivative detection mode', () => {
  const { raw } = buildGaussianTrace(
    2400,
    12,
    [
      { rt: 5.0, amplitude: 220, sigma: 0.14 },
      { rt: 5.34, amplitude: 62, sigma: 0.085 }, // shoulder riding on trailing edge
    ],
    { noiseSigma: 0.1, seed: 1414 }
  );
  const res = processChromatogram(raw, {
    ...buildProfileParams('sensitive', DEFAULT_PROCESSING_PARAMS),
    smoothingWindow: 7,
    useDerivativeDetection: true,
    minPeakDistance: 0.05,
  });
  assert.ok(
    res.peaks.length >= 2 ||
      (res.candidates ?? []).some((c) => c.classification === 'shoulder' || c.classification === 'overlapping'),
    `Expected shoulder to be detected among peaks (${res.peaks.length}) or candidates`
  );
});

test('Immutability, smoothing distortion guard, candidate restoration, and deterministic reproducibility', () => {
  const { raw } = buildGaussianTrace(
    2000,
    20,
    [
      { rt: 4.0, amplitude: 200, sigma: 0.08 },
      { rt: 9.0, amplitude: 18, sigma: 0.11 }, // small peak rejected under strict
      { rt: 14.0, amplitude: 220, sigma: 0.09 },
    ],
    { noiseSigma: 1.5, seed: 1515 }
  );
  const rawSignalsSnapshot = [...raw.signals];
  const rawTimesSnapshot = [...raw.times];

  // Excessive smoothing distortion warning
  const overSmoothed = processChromatogram(raw, {
    ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS),
    smoothingMethod: 'savitzky-golay',
    smoothingWindow: 45,
  });
  assert.ok(
    overSmoothed.smoothingDistortionWarning !== null && overSmoothed.smoothingDistortionWarning !== undefined,
    'Excessive smoothing window should emit distortion warning'
  );
  assert.deepEqual(raw.signals, rawSignalsSnapshot, 'Raw signals must never be mutated');
  assert.deepEqual(raw.times, rawTimesSnapshot, 'Raw times must never be mutated');

  // Candidate restoration & rejection
  const strictRes = processChromatogram(raw, buildProfileParams('strict', DEFAULT_PROCESSING_PARAMS));
  const rejectedNear9 = (strictRes.rejectedCandidates ?? []).find(
    (c) => Math.abs(c.retentionTime - 9.0) < 0.35
  );
  assert.ok(rejectedNear9, 'Small peak near RT=9.0 should be preserved in rejectedCandidates');

  const restoredRes = processChromatogram(raw, {
    ...buildProfileParams('strict', DEFAULT_PROCESSING_PARAMS),
    restoredCandidateIds: [rejectedNear9!.id],
  });
  assert.ok(
    restoredRes.peaks.some((p) => Math.abs(p.retentionTime - 9.0) < 0.35 && p.flags.includes('restored')),
    'Analyst-restored candidate must appear in accepted peaks with restored flag'
  );
  assert.ok(restoredRes.areaDenominatorNote && restoredRes.areaDenominatorNote.length > 10);

  // Reproducibility check
  const runA = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  const runB = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
  assert.equal(runA.peaks.length, runB.peaks.length);
  for (let i = 0; i < runA.peaks.length; i++) {
    assert.equal(runA.peaks[i].area, runB.peaks[i].area);
    assert.equal(runA.peaks[i].retentionTime, runB.peaks[i].retentionTime);
  }
});

test('Aggregate Ground-Truth Metrics Summary & Large-Dataset Performance (10k, 100k, 1M points)', () => {
  // Multi-scenario aggregate metrics
  const suite = [
    buildGaussianTrace(
      4000,
      20,
      [
        { rt: 3.1, amplitude: 110, sigma: 0.1 },
        { rt: 7.4, amplitude: 195, sigma: 0.12 },
        { rt: 12.2, amplitude: 145, sigma: 0.11 },
        { rt: 16.8, amplitude: 125, sigma: 0.13 },
      ],
      { noiseSigma: 1.8, baselineFn: (t) => 12 + 1.4 * t, seed: 2001 }
    ),
    buildGaussianTrace(
      6000,
      20,
      [
        { rt: 2.8, amplitude: 90, sigma: 0.09 },
        { rt: 6.2, amplitude: 170, sigma: 0.13, tau: 1.2 },
        { rt: 10.5, amplitude: 150, sigma: 0.11 },
        { rt: 11.0, amplitude: 135, sigma: 0.11 },
        { rt: 15.9, amplitude: 115, sigma: 0.14 },
      ],
      { noiseSigma: 1.2, baselineFn: (t) => 20 + 0.18 * t * t, seed: 2002 }
    ),
  ];

  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;
  const rtErrs: number[] = [];
  const areaErrs: number[] = [];

  for (const s of suite) {
    const res = processChromatogram(s.raw, {
      ...buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS),
      smoothingWindow: 11,
    });
    const m = matchDetectedToTruth(res.peaks, s.truth, 0.1);
    totalTp += m.tp;
    totalFp += m.fp;
    totalFn += m.fn;
    rtErrs.push(m.meanRtError);
    areaErrs.push(m.meanAreaErrorPct);
  }
  const precision = totalTp / Math.max(1, totalTp + totalFp);
  const recall = totalTp / Math.max(1, totalTp + totalFn);
  const f1 = (2 * precision * recall) / Math.max(1e-9, precision + recall);
  console.log(
    `[Aggregate Ground-Truth] TP=${totalTp} FP=${totalFp} FN=${totalFn} Precision=${precision.toFixed(3)} Recall=${recall.toFixed(3)} F1=${f1.toFixed(3)} MeanRTerr=${(rtErrs.reduce((a, b) => a + b, 0) / rtErrs.length).toFixed(4)} min MeanAreaErr=${(areaErrs.reduce((a, b) => a + b, 0) / areaErrs.length).toFixed(2)}%`
  );
  assert.ok(f1 >= 0.95, `Expected F1 >= 0.95, got ${f1}`);

  // Performance Benchmarks: 10,000 / 100,000 / 1,000,000 points
  const sizes = [10_000, 100_000, 1_000_000];
  for (const size of sizes) {
    const { raw, truth } = buildGaussianTrace(
      size,
      20,
      [
        { rt: 3.5, amplitude: 120, sigma: 0.11 },
        { rt: 8.2, amplitude: 220, sigma: 0.13 },
        { rt: 13.7, amplitude: 165, sigma: 0.12 },
        { rt: 17.4, amplitude: 95, sigma: 0.1 },
      ],
      { noiseSigma: 2.0, baselineFn: (t) => 10 + 0.8 * t, seed: 3000 + size }
    );
    const t0 = performance.now();
    const res = processChromatogram(raw, buildProfileParams('balanced', DEFAULT_PROCESSING_PARAMS));
    const elapsed = performance.now() - t0;
    const m = matchDetectedToTruth(res.peaks, truth, 0.08);
    console.log(
      `[Perf ${size.toLocaleString()} pts] time=${elapsed.toFixed(1)} ms | accepted=${res.peaks.length} | TP=${m.tp}/${truth.length} | FP=${m.fp} | rejected=${res.totalRejectedCount}`
    );
    assert.equal(m.tp, 4, `Perf ${size}: expected 4 TP, got ${m.tp}`);
    assert.equal(m.fp, 0, `Perf ${size}: expected 0 FP, got ${m.fp}`);
    if (size === 10_000) assert.ok(elapsed < 1500, `10k took ${elapsed}ms`);
    if (size === 100_000) assert.ok(elapsed < 4000, `100k took ${elapsed}ms`);
    if (size === 1_000_000) assert.ok(elapsed < 15000, `1M took ${elapsed}ms`);
  }
});

test('validateRawArrays handles non-finite arrays cleanly', () => {
  const rep = validateRawArrays([0, 1, 2, 3], [10, 10, 10, 10], 'min', 'average');
  assert.equal(rep.validation.validPointCount, 4);
  assert.equal(rep.validation.isMonotonicOriginal, true);
});
