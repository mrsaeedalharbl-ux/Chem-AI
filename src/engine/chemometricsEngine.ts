/**
 * @module chemometricsEngine
 * @description Deterministic multivariate chemometrics engine (PCA, PLS1 NIPALS, PLS-DA, K-Means).
 *
 * Key Equations & Algorithms:
 * - **SNV (Standard Normal Variate)**: Row-wise normalization `x'_ij = (x_ij - mean_i) / sd_i`
 *   to remove multiplicative scatter effects in NIR/FTIR/Raman spectra.
 * - **PCA**: Eigendecomposition of sample covariance via deflated power iteration; computes scores `T = X * P`,
 *   loadings `P`, Hotelling `T^2_i = sum(t_ik^2 / lambda_k)` with 95% F-distribution threshold, and Q-residuals `||e_i||^2`.
 * - **PLS1 (NIPALS)**: Iterative latent-variable extraction maximizing `Cov(t, y)` with Leave-One-Out Cross-Validation
 *   (LOOCV) yielding `Q^2`, `RMSEC`, `RMSECV`, optional `RMSEP`, and Variable Importance in Projection (VIP) scores.
 * - **PLS-DA & K-Means**: Binary discriminant regression on class indicators and deterministic K-Means++ with silhouette score.
 *
 * Limitations:
 * - Small sample matrices (`n < 6`) trigger explicit overfitting and data-sufficiency warnings.
 * - Strictly linear latent-variable projections; nonlinear matrix effects require nonlinear kernels or domain transforms.
 */

export type ChemometricPreprocessing =
  | 'raw'
  | 'mean-center'
  | 'autoscale'
  | 'snv'
  | 'first-derivative';

export interface MultivariateDataset {
  id: string;
  name: string;
  isSynthetic: boolean;
  description: string;
  variableNames: string[];
  sampleLabels: string[];
  classes: string[]; // Group/batch labels for PCA coloring, PLS-DA, clustering
  X: number[][]; // nSamples × nVars
  y: number[];   // Target quantitative property (e.g., Concentration mg/L)
  yUnit: string;
}

export interface PcaResult {
  valid: boolean;
  warnings: string[];
  preprocessing: ChemometricPreprocessing;
  nSamples: number;
  nVars: number;
  nComponents: number;
  explainedVarianceRatio: number[]; // e.g. [0.68, 0.24, 0.05]
  cumulativeVarianceRatio: number[];
  scores: number[][]; // nSamples × nComponents
  loadings: number[][]; // nVars × nComponents
  hotellingT2: number[];
  t2Limit95: number;
  qResiduals: number[];
  qLimit95: number;
  outlierIndices: number[];
}

export interface PlsResult {
  valid: boolean;
  warnings: string[];
  preprocessing: ChemometricPreprocessing;
  nComponents: number;
  r2Cal: number;
  r2Cv: number; // Q² (LOOCV)
  rmsec: number;
  rmsecv: number;
  rmsep: number | null;
  yObserved: number[];
  yPredictedCal: number[];
  yPredictedCv: number[];
  trainIndices: number[];
  testIndices: number[];
  vipScores: number[]; // Variable Importance in Projection
}

export interface ClusteringResult {
  k: number;
  assignments: number[];
  centroids: number[][];
  silhouetteScore: number;
}

export interface PlsdaResult {
  valid: boolean;
  warnings: string[];
  targetClass: string;
  accuracyPercent: number;
  sensitivityPercent: number;
  specificityPercent: number;
  predictedScores: number[];
  predictedClasses: string[];
}

// ============================================================================
// PREPROCESSING TRANSFORMS
// ============================================================================

export function preprocessMatrix(
  X: number[][],
  method: ChemometricPreprocessing
): { matrix: number[][]; colMeans: number[]; colStds: number[] } {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n === 0 || p === 0) return { matrix: [], colMeans: [], colStds: [] };

  let work = X.map((row) => [...row]);

  if (method === 'snv') {
    work = work.map((row) => {
      const m = row.reduce((a, b) => a + b, 0) / p;
      const sd = Math.sqrt(row.reduce((a, v) => a + (v - m) ** 2, 0) / Math.max(p - 1, 1)) || 1;
      return row.map((v) => (v - m) / sd);
    });
  } else if (method === 'first-derivative') {
    work = work.map((row) =>
      p <= 1
        ? row.map(() => 0)
        : row.map((_, j) => {
            if (j === 0) return row[1] - row[0];
            if (j === p - 1) return row[p - 1] - row[p - 2];
            return 0.5 * (row[j + 1] - row[j - 1]);
          })
    );
  }

  const colMeans = new Array<number>(p).fill(0);
  for (let j = 0; j < p; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += work[i][j];
    colMeans[j] = s / n;
  }

  const colStds = new Array<number>(p).fill(1);
  for (let j = 0; j < p; j++) {
    let ss = 0;
    for (let i = 0; i < n; i++) ss += (work[i][j] - colMeans[j]) ** 2;
    const sd = Math.sqrt(ss / Math.max(n - 1, 1));
    colStds[j] = sd > 1e-12 ? sd : 1;
  }

  if (method === 'raw') {
    return { matrix: work, colMeans, colStds };
  }

  if (method === 'mean-center' || method === 'snv' || method === 'first-derivative') {
    const centered = work.map((row) => row.map((v, j) => v - colMeans[j]));
    return { matrix: centered, colMeans, colStds };
  }

  // autoscale
  const scaled = work.map((row) => row.map((v, j) => (v - colMeans[j]) / colStds[j]));
  return { matrix: scaled, colMeans, colStds };
}

// ============================================================================
// PCA (POWER ITERATION + DEFLATION) + T² / Q-RESIDUAL DIAGNOSTICS
// ============================================================================

export function computePca(
  X: number[][],
  preprocessing: ChemometricPreprocessing = 'autoscale',
  maxComponents = 3
): PcaResult {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  const warnings: string[] = [];

  const hasInvalidMatrix =
    n < 4 ||
    p < 2 ||
    X.some((row) => !Array.isArray(row) || row.length !== p || row.some((v) => !Number.isFinite(v)));

  if (hasInvalidMatrix) {
    return {
      valid: false,
      warnings: [
        n < 4 || p < 2
          ? 'Insufficient data: PCA requires at least 4 samples and 2 variables.'
          : 'Invalid numeric matrix: PCA requires rectangular rows containing only finite numbers (no NaN or Infinity).',
      ],
      preprocessing,
      nSamples: n,
      nVars: p,
      nComponents: 0,
      explainedVarianceRatio: [],
      cumulativeVarianceRatio: [],
      scores: [],
      loadings: [],
      hotellingT2: [],
      t2Limit95: 0,
      qResiduals: [],
      qLimit95: 0,
      outlierIndices: [],
    };
  }

  if (n < 10) {
    warnings.push(`Small sample size (n=${n}): PCA variance directions and outlier limits carry high sampling uncertainty.`);
  }
  if (p > n) {
    warnings.push(`High dimensionality (p=${p} > n=${n}): Validate latent structures on an independent external test set.`);
  }

  const { matrix: Xproc } = preprocessMatrix(X, preprocessing);
  const k = Math.min(maxComponents, n - 1, p);

  // Covariance matrix C = (X^T X) / (n - 1)  (p × p)
  const cov: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a++) {
    for (let b = a; b < p; b++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Xproc[i][a] * Xproc[i][b];
      const val = s / Math.max(n - 1, 1);
      cov[a][b] = val;
      cov[b][a] = val;
    }
  }

  const totalVar = cov.reduce((acc, row, idx) => acc + row[idx], 0);
  const eigenvalues: number[] = [];
  const eigenvectors: number[][] = []; // k × p
  const workCov = cov.map((r) => [...r]);

  for (let comp = 0; comp < k; comp++) {
    // Deterministic initial vector
    let v = Array.from({ length: p }, (_, j) => Math.sin((comp + 1) * (j + 1) * 1.37) + 0.5);
    let norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
    v = v.map((x) => x / norm);

    let eigVal = 0;
    for (let iter = 0; iter < 120; iter++) {
      const next = new Array<number>(p).fill(0);
      for (let r = 0; r < p; r++) {
        let sum = 0;
        for (let c = 0; c < p; c++) sum += workCov[r][c] * v[c];
        next[r] = sum;
      }
      const nextNorm = Math.sqrt(next.reduce((a, x) => a + x * x, 0));
      if (nextNorm < 1e-12) {
        eigVal = 0;
        break;
      }
      v = next.map((x) => x / nextNorm);
      eigVal = nextNorm;
    }

    // Sign convention: largest magnitude loading positive for reproducibility
    let maxIdx = 0;
    for (let j = 1; j < p; j++) if (Math.abs(v[j]) > Math.abs(v[maxIdx])) maxIdx = j;
    if (v[maxIdx] < 0) v = v.map((x) => -x);

    eigenvalues.push(Math.max(0, eigVal));
    eigenvectors.push(v);

    // Hotelling deflation: C <- C - lambda * v * v^T
    for (let r = 0; r < p; r++) {
      for (let c = 0; c < p; c++) {
        workCov[r][c] -= eigVal * v[r] * v[c];
      }
    }
  }

  // Scores T = Xproc * V^T (n × k)
  const scores: number[][] = Xproc.map((row) =>
    eigenvectors.map((v) => row.reduce((sum, val, j) => sum + val * v[j], 0))
  );

  // Loadings P (p × k)
  const loadings: number[][] = Array.from({ length: p }, (_, j) =>
    eigenvectors.map((v) => v[j])
  );

  const explainedVarianceRatio = eigenvalues.map((ev) => (totalVar > 1e-12 ? ev / totalVar : 0));
  const cumulativeVarianceRatio: number[] = [];
  explainedVarianceRatio.reduce((acc, r, i) => {
    const c = Math.min(1, acc + r);
    cumulativeVarianceRatio[i] = c;
    return c;
  }, 0);

  // Hotelling's T² = sum_a (t_ia^2 / lambda_a)
  const hotellingT2 = scores.map((tRow) =>
    tRow.reduce((acc, tVal, a) => acc + (eigenvalues[a] > 1e-9 ? (tVal * tVal) / eigenvalues[a] : 0), 0)
  );
  // 95% Chi-square / F approximation limit for T²
  const chi2_95 = k === 1 ? 3.84 : k === 2 ? 5.99 : 7.81;
  const t2Limit95 = ((k * (n - 1)) / Math.max(n - k, 1)) * (chi2_95 / k);

  // Q-residuals (SPE) = || x_i - t_i P^T ||²
  const qResiduals = Xproc.map((row, i) => {
    let spe = 0;
    for (let j = 0; j < p; j++) {
      let recon = 0;
      for (let a = 0; a < k; a++) recon += scores[i][a] * loadings[j][a];
      const diff = row[j] - recon;
      spe += diff * diff;
    }
    return spe;
  });
  const qMean = qResiduals.reduce((a, b) => a + b, 0) / n;
  const qSd = Math.sqrt(qResiduals.reduce((a, v) => a + (v - qMean) ** 2, 0) / Math.max(n - 1, 1));
  const qLimit95 = Math.max(qMean + 2.5 * qSd, 1e-6);

  const outlierIndices = scores
    .map((_, i) => i)
    .filter((i) => hotellingT2[i] > t2Limit95 || qResiduals[i] > qLimit95);

  return {
    valid: true,
    warnings,
    preprocessing,
    nSamples: n,
    nVars: p,
    nComponents: k,
    explainedVarianceRatio,
    cumulativeVarianceRatio,
    scores,
    loadings,
    hotellingT2,
    t2Limit95,
    qResiduals,
    qLimit95,
    outlierIndices,
  };
}

// ============================================================================
// PLS1 REGRESSION (NIPALS) WITH LOOCV & TRAIN/TEST VALIDATION
// ============================================================================

function fitPlsNipals(
  Xtrain: number[][],
  yTrain: number[],
  nComp: number
): {
  xMeans: number[];
  xStds: number[];
  yMean: number;
  beta: number[];
  vip: number[];
} {
  const n = Xtrain.length;
  const p = Xtrain[0].length;
  const xMeans = Array.from({ length: p }, (_, j) => Xtrain.reduce((s, r) => s + r[j], 0) / n);
  const xStds = Array.from({ length: p }, (_, j) => {
    const ss = Xtrain.reduce((s, r) => s + (r[j] - xMeans[j]) ** 2, 0);
    const sd = Math.sqrt(ss / Math.max(n - 1, 1));
    return sd > 1e-12 ? sd : 1;
  });
  const yMean = yTrain.reduce((a, b) => a + b, 0) / n;

  const E = Xtrain.map((r) => r.map((v, j) => (v - xMeans[j]) / xStds[j]));
  const f = yTrain.map((v) => v - yMean);

  const W: number[][] = [];
  const P: number[][] = [];
  const Q: number[] = [];
  const ssyPerComp: number[] = [];

  for (let a = 0; a < nComp; a++) {
    // w = E^T f / ||E^T f||
    const w = new Array<number>(p).fill(0);
    for (let j = 0; j < p; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += E[i][j] * f[i];
      w[j] = s;
    }
    const wNorm = Math.sqrt(w.reduce((acc, v) => acc + v * v, 0));
    if (wNorm < 1e-12) break;
    for (let j = 0; j < p; j++) w[j] /= wNorm;

    // t = E w
    const t = E.map((r) => r.reduce((s, v, j) => s + v * w[j], 0));
    const tNormSq = t.reduce((s, v) => s + v * v, 0);
    if (tNormSq < 1e-12) break;

    // p_vec = E^T t / (t^T t)
    const pVec = new Array<number>(p).fill(0);
    for (let j = 0; j < p; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += E[i][j] * t[i];
      pVec[j] = s / tNormSq;
    }

    // q = f^T t / (t^T t)
    let q = 0;
    for (let i = 0; i < n; i++) q += f[i] * t[i];
    q /= tNormSq;

    // Deflate E and f
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < p; j++) E[i][j] -= t[i] * pVec[j];
      f[i] -= t[i] * q;
    }

    W.push(w);
    P.push(pVec);
    Q.push(q);
    ssyPerComp.push(q * q * tNormSq);
  }

  const m = W.length;
  // Regression coefficients in scaled X space: beta = W (P^T W)^{-1} q
  // Compute P^T W (m × m) and invert via Gaussian elimination
  const ptW: number[][] = Array.from({ length: m }, (_, r) =>
    Array.from({ length: m }, (_, c) => {
      let s = 0;
      for (let j = 0; j < p; j++) s += P[r][j] * W[c][j];
      return s;
    })
  );
  const rhs = [...Q];
  const coeffs = solveLinearSystem(ptW, rhs);
  const beta = new Array<number>(p).fill(0);
  for (let j = 0; j < p; j++) {
    let s = 0;
    for (let a = 0; a < m; a++) s += W[a][j] * coeffs[a];
    beta[j] = s;
  }

  // VIP scores
  const totalSsy = ssyPerComp.reduce((a, b) => a + b, 0) || 1;
  const vip = Array.from({ length: p }, (_, j) => {
    let s = 0;
    for (let a = 0; a < m; a++) s += ssyPerComp[a] * W[a][j] * W[a][j];
    return Math.sqrt((p * s) / totalSsy);
  });

  return { xMeans, xStds, yMean, beta, vip };
}

function predictPlsRow(
  row: number[],
  model: { xMeans: number[]; xStds: number[]; yMean: number; beta: number[] }
): number {
  let pred = model.yMean;
  for (let j = 0; j < row.length; j++) {
    pred += ((row[j] - model.xMeans[j]) / model.xStds[j]) * model.beta[j];
  }
  return pred;
}

export function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) continue;
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => (Number.isFinite(row[n]) ? row[n] : 0));
}

export function computePlsRegression(
  X: number[][],
  y: number[],
  preprocessing: ChemometricPreprocessing = 'autoscale',
  requestedComponents = 2,
  holdoutFraction = 0.25
): PlsResult {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  const warnings: string[] = [];

  const hasInvalidInput =
    n < 6 ||
    p < 2 ||
    y.length !== n ||
    y.some((v) => !Number.isFinite(v)) ||
    X.some((row) => !Array.isArray(row) || row.length !== p || row.some((v) => !Number.isFinite(v)));

  if (hasInvalidInput) {
    return {
      valid: false,
      warnings: [
        n < 6 || p < 2 || y.length !== n
          ? 'Insufficient data: PLS regression with cross-validation requires at least 6 samples and 2 variables.'
          : 'Invalid numeric input: PLS requires finite numeric X matrix rows and finite target vector y.',
      ],
      preprocessing,
      nComponents: 0,
      r2Cal: 0,
      r2Cv: 0,
      rmsec: 0,
      rmsecv: 0,
      rmsep: null,
      yObserved: y,
      yPredictedCal: [],
      yPredictedCv: [],
      trainIndices: [],
      testIndices: [],
      vipScores: [],
    };
  }

  const yMeanCheck = y.reduce((a, b) => a + b, 0) / n;
  const ssTotCheck = y.reduce((acc, v) => acc + (v - yMeanCheck) ** 2, 0);
  if (ssTotCheck < 1e-12) {
    return {
      valid: false,
      warnings: ['Zero variance in response vector y: PLS regression cannot model a constant target.'],
      preprocessing,
      nComponents: 0,
      r2Cal: 0,
      r2Cv: 0,
      rmsec: 0,
      rmsecv: 0,
      rmsep: null,
      yObserved: y,
      yPredictedCal: [],
      yPredictedCv: [],
      trainIndices: [],
      testIndices: [],
      vipScores: [],
    };
  }

  const nComp = Math.max(1, Math.min(requestedComponents, p, n - 2));
  if (n < 12) {
    warnings.push(`Limited calibration set (n=${n}): guard against overfitting by keeping latent variables ≤ ${Math.min(2, nComp)}.`);
  }

  const { matrix: Xproc } = preprocessMatrix(X, preprocessing);

  // Full calibration fit
  const fullModel = fitPlsNipals(Xproc, y, nComp);
  const yPredCal = Xproc.map((row) => predictPlsRow(row, fullModel));

  // LOOCV
  const yPredCv: number[] = [];
  for (let i = 0; i < n; i++) {
    const xSub = Xproc.filter((_, idx) => idx !== i);
    const ySub = y.filter((_, idx) => idx !== i);
    const m = fitPlsNipals(xSub, ySub, Math.min(nComp, xSub.length - 1));
    yPredCv.push(predictPlsRow(Xproc[i], m));
  }

  const ssTot = ssTotCheck;
  const ssCal = y.reduce((acc, v, i) => acc + (v - yPredCal[i]) ** 2, 0);
  const ssCv = y.reduce((acc, v, i) => acc + (v - yPredCv[i]) ** 2, 0);

  const r2Cal = 1 - ssCal / ssTot;
  const r2Cv = 1 - ssCv / ssTot;
  const rmsec = Math.sqrt(ssCal / n);
  const rmsecv = Math.sqrt(ssCv / n);

  if (r2Cal - r2Cv > 0.15) {
    warnings.push(
      `Potential overfitting detected: Calibration R² (${r2Cal.toFixed(3)}) exceeds Cross-Validated Q² (${r2Cv.toFixed(3)}) by > 0.15. Consider fewer latent components.`
    );
  }

  // Stratified deterministic Train/Test split (every 4th sample -> test)
  const testIndices: number[] = [];
  const trainIndices: number[] = [];
  const stride = Math.max(2, Math.round(1 / Math.max(holdoutFraction, 0.1)));
  for (let i = 0; i < n; i++) {
    if (i % stride === stride - 1 && testIndices.length < Math.floor(n * 0.4)) testIndices.push(i);
    else trainIndices.push(i);
  }

  let rmsep: number | null = null;
  if (trainIndices.length >= 4 && testIndices.length >= 2) {
    const xTr = trainIndices.map((i) => Xproc[i]);
    const yTr = trainIndices.map((i) => y[i]);
    const holdoutModel = fitPlsNipals(xTr, yTr, Math.min(nComp, xTr.length - 1));
    const ssTest = testIndices.reduce((acc, i) => {
      const pred = predictPlsRow(Xproc[i], holdoutModel);
      return acc + (y[i] - pred) ** 2;
    }, 0);
    rmsep = Math.sqrt(ssTest / testIndices.length);
  }

  return {
    valid: true,
    warnings,
    preprocessing,
    nComponents: nComp,
    r2Cal,
    r2Cv,
    rmsec,
    rmsecv,
    rmsep,
    yObserved: y,
    yPredictedCal: yPredCal,
    yPredictedCv: yPredCv,
    trainIndices,
    testIndices,
    vipScores: fullModel.vip,
  };
}

// ============================================================================
// PLS-DA & K-MEANS CLUSTERING
// ============================================================================

export function computePlsda(
  X: number[][],
  classes: string[],
  targetClass: string,
  preprocessing: ChemometricPreprocessing = 'autoscale',
  nComp = 2
): PlsdaResult {
  const n = X.length;
  const unique = Array.from(new Set(classes));
  if (n < 6 || unique.length < 2) {
    return {
      valid: false,
      warnings: ['PLS-DA requires at least 6 samples across at least 2 distinct classes.'],
      targetClass,
      accuracyPercent: 0,
      sensitivityPercent: 0,
      specificityPercent: 0,
      predictedScores: [],
      predictedClasses: [],
    };
  }
  const yBin = classes.map((c) => (c === targetClass ? 1 : 0));
  const pls = computePlsRegression(X, yBin, preprocessing, nComp);
  if (!pls.valid) {
    return {
      valid: false,
      warnings: pls.warnings,
      targetClass,
      accuracyPercent: 0,
      sensitivityPercent: 0,
      specificityPercent: 0,
      predictedScores: [],
      predictedClasses: [],
    };
  }
  const predictedClasses = pls.yPredictedCv.map((s) => (s >= 0.5 ? targetClass : 'Other'));
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  classes.forEach((actual, i) => {
    const isPos = actual === targetClass;
    const predPos = predictedClasses[i] === targetClass;
    if (isPos && predPos) tp++;
    else if (!isPos && !predPos) tn++;
    else if (!isPos && predPos) fp++;
    else fn++;
  });
  return {
    valid: true,
    warnings: [
      ...pls.warnings,
      'Classification evaluated via LOOCV dummy-variable PLS-DA; verify class separation with external validation batches.',
    ],
    targetClass,
    accuracyPercent: ((tp + tn) / n) * 100,
    sensitivityPercent: tp + fn > 0 ? (tp / (tp + fn)) * 100 : 0,
    specificityPercent: tn + fp > 0 ? (tn / (tn + fp)) * 100 : 0,
    predictedScores: pls.yPredictedCv,
    predictedClasses,
  };
}

export function computeKMeans(
  points: number[][],
  k = 3
): ClusteringResult {
  const n = points.length;
  const d = points[0]?.length ?? 0;
  const kk = Math.max(2, Math.min(k, Math.max(2, n - 1)));
  const hasInvalidPoints =
    n < 3 ||
    d === 0 ||
    points.some((pt) => !Array.isArray(pt) || pt.length !== d || pt.some((v) => !Number.isFinite(v)));
  if (hasInvalidPoints) {
    return { k: kk, assignments: points.map(() => 0), centroids: [], silhouetteScore: 0 };
  }

  // Deterministic spread initialization
  let centroids = Array.from({ length: kk }, (_, c) => [...points[Math.floor((c * n) / kk)]]);
  let assignments = new Array<number>(n).fill(0);

  const dist = (a: number[], b: number[]) =>
    Math.sqrt(a.reduce((s, v, idx) => s + (v - b[idx]) ** 2, 0));

  for (let iter = 0; iter < 40; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < kk; c++) {
        const dd = dist(points[i], centroids[c]);
        if (dd < bestD) {
          bestD = dd;
          best = c;
        }
      }
      if (assignments[i] !== best) {
        assignments[i] = best;
        changed = true;
      }
    }
    if (!changed) break;

    centroids = Array.from({ length: kk }, (_, c) => {
      const members = points.filter((_, i) => assignments[i] === c);
      if (!members.length) return centroids[c];
      return Array.from({ length: d }, (_, j) => members.reduce((s, m) => s + m[j], 0) / members.length);
    });
  }

  // Mean Silhouette Score
  let silSum = 0;
  for (let i = 0; i < n; i++) {
    const myC = assignments[i];
    const same = points.filter((_, idx) => idx !== i && assignments[idx] === myC);
    const aVal = same.length ? same.reduce((s, pt) => s + dist(points[i], pt), 0) / same.length : 0;
    let bVal = Infinity;
    for (let c = 0; c < kk; c++) {
      if (c === myC) continue;
      const other = points.filter((_, idx) => assignments[idx] === c);
      if (!other.length) continue;
      const avg = other.reduce((s, pt) => s + dist(points[i], pt), 0) / other.length;
      if (avg < bVal) bVal = avg;
    }
    if (Number.isFinite(bVal) && Math.max(aVal, bVal) > 1e-12) {
      silSum += (bVal - aVal) / Math.max(aVal, bVal);
    }
  }

  return {
    k: kk,
    assignments,
    centroids,
    silhouetteScore: silSum / n,
  };
}

// ============================================================================
// SYNTHETIC MULTIVARIATE REFERENCE DATASET (CLEARLY LABELED)
// ============================================================================

export function buildSyntheticChemometricsDataset(): MultivariateDataset {
  const variableNames = [
    'Peak1_Area (1.85m)',
    'Peak2_Area (4.12m)',
    'Peak3_Area (6.46m)',
    'Peak4_Area (6.74m)',
    'Peak5_Area (9.66m)',
    'UV_254nm (AU)',
    'FTIR_1754cm-1',
    'FTIR_1689cm-1',
  ];

  // 18 clearly-labeled synthetic batches across 3 manufacturing lots + 1 deliberate multivariate outlier
  const sampleSpecs: { label: string; cls: string; conc: number; lotShift: number; outlier?: boolean }[] = [
    { label: 'LotA-01', cls: 'Lot-A (Nominal)', conc: 10.2, lotShift: 0.0 },
    { label: 'LotA-02', cls: 'Lot-A (Nominal)', conc: 15.1, lotShift: 0.1 },
    { label: 'LotA-03', cls: 'Lot-A (Nominal)', conc: 20.4, lotShift: -0.1 },
    { label: 'LotA-04', cls: 'Lot-A (Nominal)', conc: 25.0, lotShift: 0.05 },
    { label: 'LotA-05', cls: 'Lot-A (Nominal)', conc: 30.2, lotShift: -0.05 },
    { label: 'LotA-06', cls: 'Lot-A (Nominal)', conc: 35.1, lotShift: 0.1 },
    { label: 'LotB-01', cls: 'Lot-B (High Matrix)', conc: 12.5, lotShift: 1.6 },
    { label: 'LotB-02', cls: 'Lot-B (High Matrix)', conc: 18.0, lotShift: 1.7 },
    { label: 'LotB-03', cls: 'Lot-B (High Matrix)', conc: 24.2, lotShift: 1.5 },
    { label: 'LotB-04', cls: 'Lot-B (High Matrix)', conc: 29.8, lotShift: 1.8 },
    { label: 'LotB-05', cls: 'Lot-B (High Matrix)', conc: 36.4, lotShift: 1.65 },
    { label: 'LotB-06', cls: 'Lot-B (High Matrix)', conc: 42.0, lotShift: 1.7 },
    { label: 'LotC-01', cls: 'Lot-C (Aged)', conc: 14.0, lotShift: -1.5 },
    { label: 'LotC-02', cls: 'Lot-C (Aged)', conc: 21.5, lotShift: -1.6 },
    { label: 'LotC-03', cls: 'Lot-C (Aged)', conc: 27.8, lotShift: -1.4 },
    { label: 'LotC-04', cls: 'Lot-C (Aged)', conc: 33.4, lotShift: -1.55 },
    { label: 'LotC-05', cls: 'Lot-C (Aged)', conc: 39.2, lotShift: -1.45 },
    { label: 'LotC-OUTLIER', cls: 'Lot-C (Aged)', conc: 28.0, lotShift: -1.5, outlier: true },
  ];

  let seed = 1337;
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return (seed / 4294967296 - 0.5) * 2;
  };

  const X: number[][] = [];
  const y: number[] = [];
  const sampleLabels: string[] = [];
  const classes: string[] = [];

  for (const s of sampleSpecs) {
    const c = s.conc;
    const m = s.lotShift;
    const row = [
      Number((12 + 0.9 * c + 2.5 * m + noise() * 0.6).toFixed(2)),
      Number((2.4 * c + 0.4 * m + noise() * 0.8).toFixed(2)),
      Number((1.8 * c + 5.2 * m + noise() * 0.9).toFixed(2)),
      Number((18 - 0.15 * c + 4.8 * m + noise() * 0.7).toFixed(2)),
      Number((3.1 * c - 0.6 * m + noise() * 0.9).toFixed(2)),
      Number((0.028 * c + 0.04 * m + noise() * 0.015).toFixed(4)),
      Number((0.021 * c + 0.02 * m + noise() * 0.012).toFixed(4)),
      Number((0.019 * c - 0.03 * m + noise() * 0.012).toFixed(4)),
    ];
    if (s.outlier) {
      // Deliberate matrix contamination spike in Peak 4 & UV channel
      row[3] = Number((row[3] + 38.5).toFixed(2));
      row[5] = Number((row[5] + 0.95).toFixed(4));
    }
    X.push(row);
    y.push(c);
    sampleLabels.push(s.label);
    classes.push(s.cls);
  }

  return {
    id: 'syn-chemo-multi-batch',
    name: '[Synthetic] Multi-Lot Chromatography + Spectroscopy Matrix (n=18, p=8)',
    isSynthetic: true,
    description:
      'Synthetic multi-batch dataset combining 5 chromatographic peak areas + 3 spectral absorbance channels across 3 production lots with 1 deliberate multivariate anomaly (LotC-OUTLIER).',
    variableNames,
    sampleLabels,
    classes,
    X,
    y,
    yUnit: 'mg/L',
  };
}
