import { BaselineMethod, NormalizationMethod, SmoothingMethod } from './types';

/**
 * Solve linear system Ax = b via Gaussian elimination with partial pivoting.
 */
export function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-15) {
      continue;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (Math.abs(factor) < 1e-18) continue;
      for (let k = col; k <= n; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = M[row][n];
    for (let col = row + 1; col < n; col++) {
      sum -= M[row][col] * x[col];
    }
    const diag = M[row][row];
    x[row] = Math.abs(diag) > 1e-15 ? sum / diag : 0;
  }
  return x;
}

/**
 * Symmetric moving average filter with mirror edge padding.
 */
export function movingAverage(y: readonly number[], windowSize: number): number[] {
  const n = y.length;
  if (n < 3) return [...y];
  const w = Math.max(3, Math.min(n, windowSize % 2 === 0 ? windowSize + 1 : windowSize));
  const half = Math.floor(w / 2);
  const out = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = 2 * n - 2 - idx;
      idx = Math.max(0, Math.min(n - 1, idx));
      sum += y[idx];
    }
    out[i] = sum / w;
  }
  return out;
}

/**
 * Compute exact Savitzky-Golay FIR filter coefficients for smoothing (0th derivative).
 */
export function computeSavitzkyGolayWeights(windowSize: number, polyOrder: number): number[] {
  const w = windowSize % 2 === 0 ? windowSize + 1 : windowSize;
  const order = Math.min(polyOrder, w - 1);
  const half = Math.floor(w / 2);
  const m = order + 1;

  // Normal matrix J^T J (size m x m)
  const JTJ: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  for (let p = 0; p < m; p++) {
    for (let q = 0; q < m; q++) {
      let sum = 0;
      for (let k = -half; k <= half; k++) {
        sum += Math.pow(k, p + q);
      }
      JTJ[p][q] = sum;
    }
  }

  // Solve (J^T J) c = e_0 (first column of inverse)
  const e0 = new Array<number>(m).fill(0);
  e0[0] = 1;
  const c = solveLinearSystem(JTJ, e0);

  // weights[j] = sum_p c[p] * k^p
  const weights = new Array<number>(w);
  for (let k = -half; k <= half; k++) {
    let val = 0;
    for (let p = 0; p < m; p++) {
      val += c[p] * Math.pow(k, p);
    }
    weights[k + half] = val;
  }
  return weights;
}

/**
 * Savitzky-Golay polynomial smoothing filter preserving peak heights and widths.
 */
export function savitzkyGolay(
  y: readonly number[],
  windowSize: number,
  polyOrder: number = 2
): number[] {
  const n = y.length;
  if (n < 5) return [...y];
  const w = Math.max(5, Math.min(n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize));
  const weights = computeSavitzkyGolayWeights(w, polyOrder);
  const half = Math.floor(w / 2);
  const out = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = 2 * n - 2 - idx;
      idx = Math.max(0, Math.min(n - 1, idx));
      acc += weights[k + half] * y[idx];
    }
    out[i] = acc;
  }
  return out;
}

export function applySmoothing(
  y: readonly number[],
  method: SmoothingMethod,
  windowSize: number,
  sgOrder: 2 | 3 = 2
): number[] {
  if (method === 'none') return [...y];
  if (method === 'moving-average') return movingAverage(y, windowSize);
  return savitzkyGolay(y, windowSize, sgOrder);
}

/**
 * Solve symmetric positive-definite pentadiagonal system (W + lambda * D^T D) z = W y
 * in O(n) time using banded Cholesky factorization (L D L^T).
 */
function solvePentadiagonalSPD(
  d0: Float64Array,
  d1: Float64Array,
  d2: Float64Array,
  rhs: Float64Array
): Float64Array {
  const n = d0.length;
  const diag = new Float64Array(n);
  const l1 = new Float64Array(n);
  const l2 = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    let sum = d0[i];
    if (i >= 1) sum -= l1[i - 1] * l1[i - 1] * diag[i - 1];
    if (i >= 2) sum -= l2[i - 2] * l2[i - 2] * diag[i - 2];
    diag[i] = Math.max(sum, 1e-12);

    if (i + 1 < n) {
      let s1 = d1[i];
      if (i >= 1) s1 -= l1[i - 1] * l2[i - 1] * diag[i - 1];
      l1[i] = s1 / diag[i];
    }
    if (i + 2 < n) {
      l2[i] = d2[i] / diag[i];
    }
  }

  // Forward substitution L y = rhs
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = rhs[i];
    if (i >= 1) sum -= l1[i - 1] * y[i - 1];
    if (i >= 2) sum -= l2[i - 2] * y[i - 2];
    y[i] = sum;
  }

  // Backward substitution D L^T x = y
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i] / diag[i];
    if (i + 1 < n) sum -= l1[i] * x[i + 1];
    if (i + 2 < n) sum -= l2[i] * x[i + 2];
    x[i] = sum;
  }
  return x;
}

/**
 * Asymmetric Least Squares (AsLS) Baseline Estimation (Eilers & Boelens, 2005).
 * Minimizes sum(w_i * (y_i - z_i)^2) + lambda * sum((Delta^2 z_i)^2).
 */
export function asymmetricLeastSquaresBaseline(
  y: readonly number[],
  lambda: number = 1e6,
  p: number = 0.001,
  iterations: number = 12
): number[] {
  const n = y.length;
  if (n < 5) return new Array<number>(n).fill(0);

  // Precompute D2^T D2 diagonals (2nd-order finite difference penalty)
  const pen0 = new Float64Array(n);
  const pen1 = new Float64Array(n);
  const pen2 = new Float64Array(n);

  for (let i = 0; i < n - 2; i++) {
    pen0[i] += lambda;
    pen0[i + 1] += 4 * lambda;
    pen0[i + 2] += lambda;

    pen1[i] += -2 * lambda;
    pen1[i + 1] += -2 * lambda;

    pen2[i] += lambda;
  }

  const w = new Float64Array(n).fill(1);
  const d0 = new Float64Array(n);
  const rhs = new Float64Array(n);
  let z: Float64Array<ArrayBufferLike> = new Float64Array(n);

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < n; i++) {
      d0[i] = w[i] + pen0[i];
      rhs[i] = w[i] * y[i];
    }
    z = solvePentadiagonalSPD(d0, pen1, pen2, rhs);

    for (let i = 0; i < n; i++) {
      w[i] = y[i] > z[i] ? p : 1 - p;
    }
  }

  return Array.from(z);
}

/**
 * Iterative asymmetric polynomial baseline fit (ModPoly / Lieber-Mahadevan-Jansen).
 */
export function polynomialBaseline(
  x: readonly number[],
  y: readonly number[],
  degree: number = 3,
  iterations: number = 18
): number[] {
  const n = y.length;
  if (n < degree + 2) return new Array<number>(n).fill(0);

  const deg = Math.max(1, Math.min(5, degree));
  const xMin = x[0];
  const xSpan = Math.max(x[n - 1] - xMin, 1e-9);
  const xn = x.map((v) => ((v - xMin) / xSpan) * 2 - 1); // normalize to [-1, 1] for stability

  let work = [...y];
  let fit = new Array<number>(n).fill(0);
  const m = deg + 1;

  for (let iter = 0; iter < iterations; iter++) {
    const ATA: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const ATb = new Array<number>(m).fill(0);

    for (let i = 0; i < n; i++) {
      const powers = new Array<number>(m);
      powers[0] = 1;
      for (let p = 1; p < m; p++) {
        powers[p] = powers[p - 1] * xn[i];
      }
      for (let r = 0; r < m; r++) {
        ATb[r] += powers[r] * work[i];
        for (let c = 0; c < m; c++) {
          ATA[r][c] += powers[r] * powers[c];
        }
      }
    }

    const coeffs = solveLinearSystem(ATA, ATb);
    for (let i = 0; i < n; i++) {
      let val = 0;
      let pow = 1;
      for (let p = 0; p < m; p++) {
        val += coeffs[p] * pow;
        pow *= xn[i];
      }
      fit[i] = val;
      if (work[i] > val) {
        work[i] = val;
      }
    }
  }

  return fit;
}

/**
 * Linear drift baseline connecting robust lower quantiles of leading & trailing regions.
 */
export function linearDriftBaseline(x: readonly number[], y: readonly number[]): number[] {
  const n = y.length;
  if (n < 4) return new Array<number>(n).fill(0);
  const seg = Math.max(2, Math.floor(n * 0.08));

  const startSlice = [...y.slice(0, seg)].sort((a, b) => a - b);
  const endSlice = [...y.slice(n - seg)].sort((a, b) => a - b);

  const yStart = startSlice[Math.floor(startSlice.length * 0.25)];
  const yEnd = endSlice[Math.floor(endSlice.length * 0.25)];
  const xStart = x[0];
  const xEnd = x[n - 1];
  const dx = Math.max(xEnd - xStart, 1e-9);
  const slope = (yEnd - yStart) / dx;

  return x.map((t) => yStart + slope * (t - xStart));
}

export function estimateBaseline(
  x: readonly number[],
  y: readonly number[],
  method: BaselineMethod,
  alsLambda: number,
  alsP: number,
  polyDegree: number
): number[] {
  if (method === 'none') return new Array<number>(y.length).fill(0);
  if (method === 'als') return asymmetricLeastSquaresBaseline(y, alsLambda, alsP);
  if (method === 'polynomial') return polynomialBaseline(x, y, polyDegree);
  return linearDriftBaseline(x, y);
}

/**
 * Signal normalization options.
 */
export function normalizeSignal(
  x: readonly number[],
  y: readonly number[],
  mode: NormalizationMethod
): number[] {
  if (mode === 'none' || y.length === 0) return [...y];
  if (mode === 'minmax') {
    let min = Infinity;
    let max = -Infinity;
    for (const v of y) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const span = max - min;
    if (span < 1e-12) return new Array<number>(y.length).fill(0);
    return y.map((v) => ((v - min) / span) * 100);
  }
  if (mode === 'zscore') {
    const mean = y.reduce((a, b) => a + b, 0) / y.length;
    const variance = y.reduce((acc, v) => acc + (v - mean) ** 2, 0) / y.length;
    const std = Math.sqrt(variance);
    if (std < 1e-12) return new Array<number>(y.length).fill(0);
    return y.map((v) => (v - mean) / std);
  }
  // area normalization
  let totalArea = 0;
  for (let i = 1; i < y.length; i++) {
    const posA = Math.max(0, y[i - 1]);
    const posB = Math.max(0, y[i]);
    totalArea += 0.5 * (posA + posB) * Math.abs(x[i] - x[i - 1]);
  }
  if (totalArea < 1e-12) return [...y];
  return y.map((v) => (v / totalArea) * 100);
}

/**
 * Robust baseline noise estimation combining first-difference MAD (for high-frequency white noise)
 * and quiet-baseline MAD (for low-frequency correlated ripples after smoothing).
 */
export function estimateNoiseRms(y: readonly number[]): number {
  const n = y.length;
  if (n < 5) return 1e-6;

  // 1. First-difference MAD (immune to slow baseline drift and peaks)
  const diffs: number[] = [];
  for (let i = 1; i < n; i++) {
    diffs.push(Math.abs(y[i] - y[i - 1]));
  }
  diffs.sort((a, b) => a - b);
  const medianDiff = diffs[Math.floor(diffs.length / 2)];
  const diffNoise = medianDiff / 0.95387;

  // 2. Quiet-region MAD around baseline median (captures correlated ripples after Savitzky-Golay/MA smoothing)
  const absSorted = y.map((v) => Math.abs(v)).sort((a, b) => a - b);
  const quietCount = Math.max(5, Math.floor(n * 0.55));
  const quietSlice = y
    .filter((v) => Math.abs(v) <= absSorted[quietCount - 1])
    .sort((a, b) => a - b);
  const quietMedian = quietSlice[Math.floor(quietSlice.length / 2)] ?? 0;
  const quietDevs = quietSlice.map((v) => Math.abs(v - quietMedian)).sort((a, b) => a - b);
  const quietMad = quietDevs[Math.floor(quietDevs.length / 2)] ?? 0;
  // Since we truncated to the lower 55% of |y|, compensate slightly (truncated normal factor ~0.46)
  const quietNoise = quietMad / 0.46;

  // Guard against pure non-zero constant baseline offset (when baseline wasn't subtracted)
  const noiseEstimate = quietMedian > diffNoise * 10 ? diffNoise : Math.max(diffNoise, quietNoise);
  return Math.max(noiseEstimate, 1e-6);
}

/**
 * Measure overall baseline drift across the run.
 */
export function analyzeBaselineDrift(
  x: readonly number[],
  baseline: readonly number[],
  rawSignals: readonly number[]
): { slope: number; driftPercent: number; detected: boolean } {
  const n = baseline.length;
  if (n < 4) return { slope: 0, driftPercent: 0, detected: false };

  const dx = Math.max(x[n - 1] - x[0], 1e-9);
  const deltaBase = baseline[n - 1] - baseline[0];
  const slope = deltaBase / dx;

  let minRaw = Infinity;
  let maxRaw = -Infinity;
  for (const v of rawSignals) {
    if (v < minRaw) minRaw = v;
    if (v > maxRaw) maxRaw = v;
  }
  const signalSpan = Math.max(maxRaw - minRaw, 1e-9);
  const driftPercent = (Math.abs(deltaBase) / signalSpan) * 100;

  return {
    slope,
    driftPercent,
    detected: driftPercent >= 5.0,
  };
}
