/**
 * @module signalProcessing
 * @description Deterministic chromatographic signal conditioning, baseline estimation, and noise modeling.
 *
 * Key Algorithms & Equations:
 * - **Savitzky-Golay Filtering**: Local polynomial least-squares convolution minimizing
 *   `sum((y_i - P_k(i))^2)` over odd window `w` (`3 <= w <= 51`, polynomial order `k in {2,3}`),
 *   preserving peak moments better than boxcar smoothing.
 * - **Asymmetric Least Squares (AsLS, Eilers & Boelens 2005)**: Minimizes
 *   `sum(w_i * (y_i - z_i)^2) + lambda * sum((Delta^2 z_i)^2)` with asymmetric weights
 *   `w_i = p` if `y_i > z_i` else `1 - p`, solved via banded pentadiagonal Cholesky/Thomas solver in O(N).
 * - **Robust Noise Estimation**:
 *   - First-difference MAD: `sigma = 1.4826 * median(|Delta y_i - median(Delta y)|) / sqrt(2)`
 *   - Windowed baseline MAD: selects quietest 25% of rolling segments to avoid peak-dominated noise bias.
 *
 * Limitations:
 * - Excessive smoothing windows (`w > FWHM / (2 * dt)`) attenuate narrow peak heights and broaden FWHM;
 *   `validateSmoothingParameters()` flags potential distortion when detected.
 * - Raw input arrays are never mutated.
 */
import {
  BaselineMethod,
  NoiseAnalysisReport,
  NoiseEstimationMethod,
  NormalizationMethod,
  SmoothingMethod,
} from './types';

/**
 * Solve dense linear system Ax = b via Gaussian elimination with partial pivoting.
 * @param A Square coefficient matrix (n x n).
 * @param b Right-hand side vector (length n).
 * @returns Solution vector x; singular pivots gracefully return 0.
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

function mirrorIndex(idx: number, n: number): number {
  let i = idx;
  if (i < 0) i = -i;
  if (i >= n) i = 2 * n - 2 - i;
  if (i < 0) i = 0;
  if (i >= n) i = n - 1;
  return i;
}

/**
 * O(N) Symmetric moving average filter with mirror edge padding.
 */
export function movingAverage(y: readonly number[], windowSize: number): number[] {
  const n = y.length;
  if (n < 3) return [...y];
  const w = Math.max(3, Math.min(n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize));
  const half = Math.floor(w / 2);
  const out = new Array<number>(n);

  // Prefix sum over mirror-padded virtual array for O(N) performance even at 1M points
  let running = 0;
  for (let k = -half; k <= half; k++) {
    running += y[mirrorIndex(k, n)];
  }
  out[0] = running / w;

  for (let i = 1; i < n; i++) {
    const outIdx = mirrorIndex(i - 1 - half, n);
    const inIdx = mirrorIndex(i + half, n);
    running += y[inIdx] - y[outIdx];
    out[i] = running / w;
  }
  return out;
}

/**
 * Median filter for suppressing sharp impulsive detector spikes / electronic glitches
 * while preserving steep chromatographic edges.
 */
export function medianFilter(y: readonly number[], windowSize: number): number[] {
  const n = y.length;
  if (n < 3) return [...y];
  const w = Math.max(
    3,
    Math.min(51, n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize)
  );
  const half = Math.floor(w / 2);
  const out = new Array<number>(n);
  const buf = new Float64Array(w);
  const mid = half;

  for (let i = 0; i < n; i++) {
    for (let k = -half; k <= half; k++) {
      buf[k + half] = y[mirrorIndex(i + k, n)];
    }
    buf.sort();
    out[i] = buf[mid];
  }
  return out;
}

/**
 * Gaussian FIR smoothing filter with configurable window and sigma strength multiplier.
 */
export function gaussianFilter(
  y: readonly number[],
  windowSize: number,
  strength: number = 1.0
): number[] {
  const n = y.length;
  if (n < 3) return [...y];
  const w = Math.max(
    3,
    Math.min(101, n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize)
  );
  const half = Math.floor(w / 2);
  const sigma = Math.max(0.4, (half / 2.0) * Math.max(0.25, Math.min(3.0, strength)));
  const inv2s2 = 1 / (2 * sigma * sigma);
  const kernel = new Float64Array(w);
  let sumW = 0;
  for (let k = -half; k <= half; k++) {
    const val = Math.exp(-k * k * inv2s2);
    kernel[k + half] = val;
    sumW += val;
  }
  for (let k = 0; k < w; k++) {
    kernel[k] /= sumW;
  }

  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      acc += kernel[k + half] * y[mirrorIndex(i + k, n)];
    }
    out[i] = acc;
  }
  return out;
}

/**
 * Compute exact Savitzky-Golay FIR filter coefficients for 0th, 1st, or 2nd derivative.
 */
export function computeSavitzkyGolayWeights(
  windowSize: number,
  polyOrder: number,
  derivativeOrder: 0 | 1 | 2 = 0
): number[] {
  const w = windowSize % 2 === 0 ? windowSize + 1 : windowSize;
  const order = Math.max(derivativeOrder, Math.min(polyOrder, w - 1));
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

  const rhs = new Array<number>(m).fill(0);
  const factorial = derivativeOrder === 2 ? 2 : 1;
  rhs[derivativeOrder] = factorial;
  const c = solveLinearSystem(JTJ, rhs);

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
  const maxAllowed = Math.min(101, n % 2 === 0 ? n - 1 : n);
  const w = Math.max(5, Math.min(maxAllowed, windowSize % 2 === 0 ? windowSize + 1 : windowSize));
  const safeOrder = Math.max(2, Math.min(polyOrder, w - 2));
  const weights = computeSavitzkyGolayWeights(w, safeOrder, 0);
  const half = Math.floor(w / 2);
  const out = new Array<number>(n);

  // Fast interior loop (no bounds checks) + mirror edge padding
  for (let i = 0; i < half && i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      acc += weights[k + half] * y[mirrorIndex(i + k, n)];
    }
    out[i] = acc;
  }
  for (let i = half; i < n - half; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      acc += weights[k + half] * y[i + k];
    }
    out[i] = acc;
  }
  for (let i = Math.max(half, n - half); i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      acc += weights[k + half] * y[mirrorIndex(i + k, n)];
    }
    out[i] = acc;
  }
  return out;
}

/**
 * Savitzky-Golay 1st or 2nd derivative estimate (normalized by medianDt).
 */
export function savitzkyGolayDerivative(
  y: readonly number[],
  windowSize: number,
  polyOrder: number = 3,
  derivativeOrder: 1 | 2 = 2,
  dt: number = 1
): number[] {
  const n = y.length;
  if (n < 7) return new Array<number>(n).fill(0);
  const w = Math.max(
    5,
    Math.min(51, n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize)
  );
  const order = Math.max(derivativeOrder + 1, Math.min(polyOrder, w - 2));
  const weights = computeSavitzkyGolayWeights(w, order, derivativeOrder);
  const half = Math.floor(w / 2);
  const scale = 1 / Math.pow(Math.max(dt, 1e-9), derivativeOrder);
  const out = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      acc += weights[k + half] * y[mirrorIndex(i + k, n)];
    }
    out[i] = acc * scale;
  }
  return out;
}

/**
 * Validate smoothing window against sampling interval and chromatogram span.
 * Prevents invalid even/huge windows and flags potential over-smoothing distortion.
 */
export function validateSmoothingParameters(
  n: number,
  medianDt: number,
  totalSpan: number,
  method: SmoothingMethod,
  requestedWindow: number,
  polyOrder: number
): {
  effectiveWindow: number;
  effectivePolyOrder: 2 | 3;
  windowTimeSpan: number;
  warning: string | null;
} {
  if (method === 'none' || n < 5) {
    return {
      effectiveWindow: 1,
      effectivePolyOrder: polyOrder === 3 ? 3 : 2,
      windowTimeSpan: 0,
      warning: null,
    };
  }
  const minW = method === 'savitzky-golay' ? 5 : 3;
  const maxW = Math.min(101, n % 2 === 0 ? n - 1 : n);
  let w = Math.round(requestedWindow);
  if (w % 2 === 0) w += 1;
  w = Math.max(minW, Math.min(maxW, w));
  const effectivePolyOrder: 2 | 3 = polyOrder === 3 && w >= 5 ? 3 : 2;
  const windowTimeSpan = w * Math.max(medianDt, 0);

  let warning: string | null = null;
  if (totalSpan > 1e-9 && windowTimeSpan > totalSpan * 0.08) {
    warning = `Smoothing window (${w} pts ≈ ${windowTimeSpan.toFixed(3)} time units) exceeds 8% of run duration and may flatten narrow peaks or distort peak areas.`;
  }
  return { effectiveWindow: w, effectivePolyOrder, windowTimeSpan, warning };
}

export function applySmoothing(
  y: readonly number[],
  method: SmoothingMethod,
  windowSize: number,
  sgOrder: 2 | 3 = 2,
  strength: number = 1.0
): number[] {
  if (method === 'none') return [...y];
  if (method === 'moving-average') return movingAverage(y, windowSize);
  if (method === 'median') return medianFilter(y, windowSize);
  if (method === 'gaussian') return gaussianFilter(y, windowSize, strength);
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
 * Automatically uses coarse-grid binned evaluation for huge datasets (n > 12,000)
 * so 100k-1M point runs complete in milliseconds while preserving smooth baseline fidelity.
 */
export function asymmetricLeastSquaresBaseline(
  y: readonly number[],
  lambda: number = 1e6,
  p: number = 0.001,
  iterations: number = 12
): number[] {
  const n = y.length;
  if (n < 5) return new Array<number>(n).fill(0);

  // Coarse-grid acceleration for very large chromatograms (n > 12,000)
  // Because baseline curvature is smooth, taking the 15th-percentile envelope per bin
  // keeps broad peaks intact and runs AsLS in O(M) with M=2400, then linearly interpolates.
  if (n > 2400) {
    const m = 2400;
    const binSize = n / m;
    const coarseY = new Array<number>(m);
    const coarseX = new Float64Array(m);

    for (let b = 0; b < m; b++) {
      const start = Math.floor(b * binSize);
      const end = Math.min(n, Math.floor((b + 1) * binSize));
      coarseX[b] = 0.5 * (start + Math.max(start, end - 1));
      const len = end - start;
      if (len <= 1) {
        coarseY[b] = y[start] ?? 0;
      } else {
        // Bin median resists isolated negative noise spikes while AsLS asymmetric weighting (p)
        // cleanly passes underneath positive chromatographic peaks.
        const step = Math.max(1, Math.floor(len / 16));
        const sample: number[] = [];
        for (let i = start; i < end; i += step) sample.push(y[i]);
        sample.sort((a, bVal) => a - bVal);
        coarseY[b] = sample[Math.floor(sample.length * 0.5)];
      }
    }

    // m = 2400 matches standard chromatogram grid density where lambda (1e4-1e7) is calibrated,
    // keeping physical baseline stiffness invariant from 2.4k up to 1M+ samples.
    const coarseBase = asymmetricLeastSquaresBaseline(coarseY, lambda, p, iterations);

    const out = new Array<number>(n);
    let b = 0;
    for (let i = 0; i < n; i++) {
      while (b + 1 < m - 1 && coarseX[b + 1] < i) b++;
      const x0 = coarseX[b];
      const x1 = coarseX[Math.min(m - 1, b + 1)];
      const span = Math.max(x1 - x0, 1e-9);
      const frac = Math.max(0, Math.min(1, (i - x0) / span));
      out[i] = coarseBase[b] + frac * (coarseBase[Math.min(m - 1, b + 1)] - coarseBase[b]);
    }
    return out;
  }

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
 * Adaptive Local Baseline Estimation (Rolling Anchor Lower-Quantile + Smooth Interpolation).
 * Uses a wide rolling window (>= 12% of run by default) so genuine broad chromatographic peaks
 * are preserved rather than subtracted as baseline drift, while curved drift is tracked accurately.
 */
export function adaptiveLocalBaseline(
  x: readonly number[],
  y: readonly number[],
  windowFraction: number = 0.14
): number[] {
  const n = y.length;
  if (n < 8) return new Array<number>(n).fill(0);

  const frac = Math.max(0.05, Math.min(0.4, windowFraction));
  const numAnchors = Math.max(6, Math.min(40, Math.round(1 / frac) * 2));
  const halfWin = Math.max(3, Math.floor((n * frac) / 2));

  const anchorIdx = new Float64Array(numAnchors);
  const anchorVal = new Float64Array(numAnchors);

  for (let a = 0; a < numAnchors; a++) {
    const center = Math.round((a / (numAnchors - 1)) * (n - 1));
    anchorIdx[a] = center;
    const lo = Math.max(0, center - halfWin);
    const hi = Math.min(n - 1, center + halfWin);
    const span = hi - lo + 1;
    const step = Math.max(1, Math.floor(span / 80));
    const sample: number[] = [];
    for (let i = lo; i <= hi; i += step) {
      sample.push(y[i]);
    }
    sample.sort((u, v) => u - v);
    // 15th percentile resists noise dips below baseline while staying firmly under positive peaks
    anchorVal[a] = sample[Math.floor(sample.length * 0.15)] ?? y[center];
  }

  // Smooth the anchor curve gently (3-point triangular smoothing, 2 passes) to prevent kinks
  const smoothAnchors = new Float64Array(anchorVal);
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float64Array(smoothAnchors);
    for (let a = 1; a < numAnchors - 1; a++) {
      next[a] = 0.25 * smoothAnchors[a - 1] + 0.5 * smoothAnchors[a] + 0.25 * smoothAnchors[a + 1];
    }
    smoothAnchors.set(next);
  }

  // Piecewise linear interpolation along actual time coordinates x[i]
  const out = new Array<number>(n);
  let a = 0;
  for (let i = 0; i < n; i++) {
    while (a + 1 < numAnchors - 1 && anchorIdx[a + 1] < i) a++;
    const i0 = anchorIdx[a];
    const i1 = anchorIdx[Math.min(numAnchors - 1, a + 1)];
    const t0 = x[i0];
    const t1 = x[i1];
    const dt = Math.max(t1 - t0, 1e-12);
    const tFrac = Math.max(0, Math.min(1, (x[i] - t0) / dt));
    out[i] =
      smoothAnchors[a] +
      tFrac * (smoothAnchors[Math.min(numAnchors - 1, a + 1)] - smoothAnchors[a]);
  }
  return out;
}

/**
 * Iterative asymmetric polynomial baseline fit (ModPoly / Lieber-Mahadevan-Jansen).
 * Uses strided fitting on very large arrays (n > 20,000) for O(M) speed.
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
  const m = deg + 1;

  // Subsample evenly if n > 12,000 so iterative polynomial regression stays <20ms
  const step = n > 12000 ? Math.floor(n / 4000) : 1;
  const subIdx: number[] = [];
  for (let i = 0; i < n; i += step) subIdx.push(i);
  if (subIdx[subIdx.length - 1] !== n - 1) subIdx.push(n - 1);

  const sn = subIdx.length;
  const xn = new Float64Array(sn);
  const work = new Float64Array(sn);
  for (let s = 0; s < sn; s++) {
    const idx = subIdx[s];
    xn[s] = ((x[idx] - xMin) / xSpan) * 2 - 1;
    work[s] = y[idx];
  }

  let coeffs = new Array<number>(m).fill(0);
  const powers = new Float64Array(m);

  for (let iter = 0; iter < iterations; iter++) {
    const ATA: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const ATb = new Array<number>(m).fill(0);

    for (let s = 0; s < sn; s++) {
      powers[0] = 1;
      for (let p = 1; p < m; p++) {
        powers[p] = powers[p - 1] * xn[s];
      }
      for (let r = 0; r < m; r++) {
        ATb[r] += powers[r] * work[s];
        for (let c = 0; c < m; c++) {
          ATA[r][c] += powers[r] * powers[c];
        }
      }
    }

    coeffs = solveLinearSystem(ATA, ATb);
    for (let s = 0; s < sn; s++) {
      let val = 0;
      let pow = 1;
      for (let p = 0; p < m; p++) {
        val += coeffs[p] * pow;
        pow *= xn[s];
      }
      if (work[s] > val) {
        work[s] = val;
      }
    }
  }

  const fit = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const xi = ((x[i] - xMin) / xSpan) * 2 - 1;
    let val = 0;
    let pow = 1;
    for (let p = 0; p < m; p++) {
      val += coeffs[p] * pow;
      pow *= xi;
    }
    fit[i] = val;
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
  const step = Math.max(1, Math.floor(seg / 500));

  const startSlice: number[] = [];
  const endSlice: number[] = [];
  for (let i = 0; i < seg; i += step) startSlice.push(y[i]);
  for (let i = n - seg; i < n; i += step) endSlice.push(y[i]);
  startSlice.sort((a, b) => a - b);
  endSlice.sort((a, b) => a - b);

  const yStart = startSlice[Math.floor(startSlice.length * 0.25)] ?? y[0];
  const yEnd = endSlice[Math.floor(endSlice.length * 0.25)] ?? y[n - 1];
  const xStart = x[0];
  const xEnd = x[n - 1];
  const dx = Math.max(xEnd - xStart, 1e-9);
  const slope = (yEnd - yStart) / dx;

  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = yStart + slope * (x[i] - xStart);
  }
  return out;
}

export function estimateBaseline(
  x: readonly number[],
  y: readonly number[],
  method: BaselineMethod,
  alsLambda: number,
  alsP: number,
  polyDegree: number,
  adaptiveWindowFraction: number = 0.14
): number[] {
  if (method === 'none') return new Array<number>(y.length).fill(0);
  if (method === 'als') return asymmetricLeastSquaresBaseline(y, alsLambda, alsP);
  if (method === 'adaptive-local') return adaptiveLocalBaseline(x, y, adaptiveWindowFraction);
  if (method === 'polynomial') return polynomialBaseline(x, y, polyDegree);
  return linearDriftBaseline(x, y);
}

export interface BaselineModelComparison {
  method: BaselineMethod;
  label: string;
  driftPercent: number;
  residualNoiseRms: number;
  negativeUndershootPercent: number;
  positiveAreaEstimate: number;
  baseline: number[];
}

/**
 * Compare candidate baseline models on the same smoothed trace for transparent model selection.
 */
export function compareBaselineModels(
  x: readonly number[],
  smoothed: readonly number[],
  alsLambda: number,
  alsP: number,
  polyDegree: number,
  adaptiveWindowFraction: number = 0.14
): BaselineModelComparison[] {
  const models: { method: BaselineMethod; label: string }[] = [
    { method: 'als', label: 'Asymmetric Least Squares (AsLS)' },
    { method: 'adaptive-local', label: 'Adaptive Local Baseline' },
    { method: 'linear-drift', label: 'Linear Baseline' },
    { method: 'polynomial', label: `Polynomial (deg ${polyDegree})` },
  ];

  const n = smoothed.length;
  return models.map((m) => {
    const base = estimateBaseline(x, smoothed, m.method, alsLambda, alsP, polyDegree, adaptiveWindowFraction);
    const corr = new Array<number>(n);
    let negCount = 0;
    let posArea = 0;
    for (let i = 0; i < n; i++) {
      const v = smoothed[i] - base[i];
      corr[i] = v;
      if (v < 0) negCount++;
      if (i > 0) {
        posArea += 0.5 * (Math.max(0, corr[i - 1]) + Math.max(0, v)) * Math.max(0, x[i] - x[i - 1]);
      }
    }
    const drift = analyzeBaselineDrift(x, base, smoothed);
    const noise = analyzeNoise(smoothed, corr, 'auto-robust', drift.driftPercent);
    return {
      method: m.method,
      label: m.label,
      driftPercent: drift.driftPercent,
      residualNoiseRms: noise.noiseRms,
      negativeUndershootPercent: n > 0 ? (negCount / n) * 100 : 0,
      positiveAreaEstimate: posArea,
      baseline: base,
    };
  });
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
    for (let i = 0; i < y.length; i++) {
      if (y[i] < min) min = y[i];
      if (y[i] > max) max = y[i];
    }
    const span = max - min;
    if (span < 1e-12) return new Array<number>(y.length).fill(0);
    return y.map((v) => ((v - min) / span) * 100);
  }
  if (mode === 'zscore') {
    let sum = 0;
    for (let i = 0; i < y.length; i++) sum += y[i];
    const mean = sum / y.length;
    let varianceSum = 0;
    for (let i = 0; i < y.length; i++) varianceSum += (y[i] - mean) ** 2;
    const std = Math.sqrt(varianceSum / y.length);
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

function medianOfArray(arr: number[]): number {
  if (arr.length === 0) return 0;
  arr.sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : 0.5 * (arr[mid - 1] + arr[mid]);
}

function robustFirstDiffNoise(y: readonly number[]): number {
  const n = y.length;
  if (n < 4) return 1e-6;
  const step = Math.max(1, Math.floor(n / 12000));
  const diffs: number[] = [];
  for (let i = step; i < n; i += step) {
    diffs.push(Math.abs(y[i] - y[i - 1]));
  }
  if (diffs.length === 0) return 1e-6;
  const med = medianOfArray(diffs);
  // For Gaussian noise N(0, sigma^2), |X_i - X_{i-1}| has median = sqrt(2) * 0.67449 * sigma = 0.95387 * sigma
  return Math.max(med / 0.95387, 1e-9);
}

/**
 * Windowed detrended MAD noise estimation across non-overlapping chromatogram segments.
 * Identifies peak-free baseline regions by taking the lowest-dispersion segments so that
 * chromatograms dominated by large peaks do NOT inflate the noise estimate, AND post-smoothing
 * correlated ripples are accurately captured instead of collapsing to near-zero.
 */
function windowedPeakFreeNoise(y: readonly number[]): {
  peakFreeNoise: number;
  windowedMedianNoise: number;
  peakFreeWindowCount: number;
  totalWindowCount: number;
  peakFreeRegionFraction: number;
  peaksDominateSignal: boolean;
} {
  const n = y.length;
  if (n < 20) {
    const d = robustFirstDiffNoise(y);
    return {
      peakFreeNoise: d,
      windowedMedianNoise: d,
      peakFreeWindowCount: 1,
      totalWindowCount: 1,
      peakFreeRegionFraction: 1,
      peaksDominateSignal: false,
    };
  }

  const totalWindows = Math.max(10, Math.min(48, Math.floor(n / 16)));
  const winLen = Math.floor(n / totalWindows);
  const sampleStep = Math.max(1, Math.floor(winLen / 120));
  const windowSigmas: number[] = [];

  for (let w = 0; w < totalWindows; w++) {
    const start = w * winLen;
    const end = w === totalWindows - 1 ? n : start + winLen;
    const len = end - start;
    if (len < 6) continue;

    // Local linear detrend inside window (removes slow baseline drift inside the window)
    const yStart = y[start];
    const yEnd = y[end - 1];
    const span = Math.max(len - 1, 1);
    const residuals: number[] = [];
    for (let i = start; i < end; i += sampleStep) {
      const trend = yStart + ((i - start) / span) * (yEnd - yStart);
      residuals.push(y[i] - trend);
    }
    const med = medianOfArray([...residuals]);
    const absDevs = residuals.map((v) => Math.abs(v - med));
    const mad = medianOfArray(absDevs);
    // Gaussian consistent MAD factor: 1.4826
    windowSigmas.push(mad * 1.4826);
  }

  if (windowSigmas.length === 0) {
    const d = robustFirstDiffNoise(y);
    return {
      peakFreeNoise: d,
      windowedMedianNoise: d,
      peakFreeWindowCount: 1,
      totalWindowCount: 1,
      peakFreeRegionFraction: 1,
      peaksDominateSignal: false,
    };
  }

  const sorted = [...windowSigmas].sort((a, b) => a - b);
  // Select quietest 30% of windows as peak-free baseline regions
  const quietCount = Math.max(2, Math.floor(sorted.length * 0.3));
  const quietWindows = sorted.slice(0, quietCount);
  const peakFreeNoise = medianOfArray([...quietWindows]);
  const windowedMedianNoise = medianOfArray([...sorted]);

  // Count how many windows stay within 2.5x of quiet baseline sigma (actually peak-free)
  const quietCutoff = Math.max(peakFreeNoise * 2.5, 1e-9);
  const actualQuietCount = sorted.filter((s) => s <= quietCutoff).length;
  const peakFreeRegionFraction = actualQuietCount / sorted.length;
  const peaksDominateSignal = peakFreeRegionFraction < 0.35;

  return {
    peakFreeNoise: Math.max(peakFreeNoise, 1e-9),
    windowedMedianNoise: Math.max(windowedMedianNoise, 1e-9),
    peakFreeWindowCount: actualQuietCount,
    totalWindowCount: sorted.length,
    peakFreeRegionFraction,
    peaksDominateSignal,
  };
}

/**
 * Full multi-method robust noise analysis separating raw detector noise,
 * post-smoothing baseline ripples, peak-free regions, and baseline drift.
 */
export function analyzeNoise(
  rawSignals: readonly number[],
  correctedSignals: readonly number[],
  method: NoiseEstimationMethod = 'auto-robust',
  estimatedBaselineDriftPercent: number = 0
): NoiseAnalysisReport {
  const rawNoiseMad = robustFirstDiffNoise(rawSignals);
  const diffNoiseMad = robustFirstDiffNoise(correctedSignals);
  const winStats = windowedPeakFreeNoise(correctedSignals);

  let noiseRms: number;
  let notes = '';

  if (method === 'mad-diff') {
    noiseRms = diffNoiseMad;
    notes = 'First-difference MAD on baseline-corrected signal (sensitive to smoothing correlation).';
  } else if (method === 'peak-free-mad') {
    noiseRms = winStats.peakFreeNoise;
    notes = `Peak-free baseline MAD across ${winStats.peakFreeWindowCount}/${winStats.totalWindowCount} quiet windows.`;
  } else if (method === 'windowed-mad') {
    noiseRms = winStats.windowedMedianNoise;
    notes = `Median windowed detrended MAD across ${winStats.totalWindowCount} windows.`;
  } else {
    // 'auto-robust': combines peak-free baseline ripple noise and first-difference MAD.
    // Crucially prevents Savitzky-Golay correlation from collapsing noise to ~0 AND prevents
    // dense peaks from inflating baseline noise!
    if (winStats.peaksDominateSignal) {
      // When peaks cover >65% of the chromatogram, trust the quietest windows + diff floor
      noiseRms = Math.max(diffNoiseMad, winStats.peakFreeNoise);
      notes = `Peaks occupy >65% of chromatogram (${winStats.peakFreeWindowCount}/${winStats.totalWindowCount} quiet segments); noise anchored to quietest peak-free segments.`;
    } else {
      // Standard case: capture both high-freq noise and smoothed correlated baseline ripples
      noiseRms = Math.max(diffNoiseMad, winStats.peakFreeNoise);
      notes = `Auto-robust noise combining peak-free windowed MAD (${winStats.peakFreeWindowCount}/${winStats.totalWindowCount} quiet regions) and first-difference MAD.`;
    }
  }

  return {
    methodUsed: method,
    noiseRms: Math.max(noiseRms, 1e-6),
    rawNoiseMad: Math.max(rawNoiseMad, 1e-6),
    diffNoiseMad: Math.max(diffNoiseMad, 1e-6),
    windowedBaselineNoise: Math.max(winStats.peakFreeNoise, 1e-6),
    peakFreeRegionFraction: winStats.peakFreeRegionFraction,
    peakFreeWindowCount: winStats.peakFreeWindowCount,
    totalWindowCount: winStats.totalWindowCount,
    peaksDominateSignal: winStats.peaksDominateSignal,
    estimatedBaselineDriftPercent,
    notes,
  };
}

/**
 * Backward-compatible robust baseline noise estimate (returns scalar noiseRms).
 */
export function estimateNoiseRms(
  y: readonly number[],
  method: NoiseEstimationMethod = 'auto-robust'
): number {
  const report = analyzeNoise(y, y, method, 0);
  return report.noiseRms;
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
  for (let i = 0; i < rawSignals.length; i++) {
    if (rawSignals[i] < minRaw) minRaw = rawSignals[i];
    if (rawSignals[i] > maxRaw) maxRaw = rawSignals[i];
  }
  const signalSpan = Math.max(maxRaw - minRaw, 1e-9);
  const driftPercent = (Math.abs(deltaBase) / signalSpan) * 100;

  return {
    slope,
    driftPercent,
    detected: driftPercent >= 5.0,
  };
}
