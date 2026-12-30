/**
 * Analytical Method Development & Design of Experiments (DoE) Engine
 * Supports HPLC, UHPLC, GC, GC-MS, and LC-MS method configuration tracking,
 * 2^k Full Factorial & Central Composite Design (CCD) generation,
 * Quadratic Response Surface Methodology (RSM) OLS regression, ANOVA diagnostics,
 * and constrained optimization with suggested experimental validation runs.
 * NOTE: Strictly offline planning & statistical modeling — never controls physical instruments.
 */

import { solveLinearSystem } from './chemometricsEngine';

export type MethodTechnique = 'HPLC' | 'UHPLC' | 'GC' | 'GC-MS' | 'LC-MS';

export interface GradientStep {
  timeMin: number;
  percentB: number;
  flowRateMlMin?: number;
}

export interface AnalyticalMethodConfig {
  id: string;
  name: string;
  version: string;
  technique: MethodTechnique;
  columnInfo: string;
  mobilePhaseOrCarrier: string;
  flowRate: string;
  temperatureProgram: string;
  injectionVolume: string;
  detectorSettings: string;
  gradientSteps: GradientStep[];
  observedMetrics: {
    criticalPairRs: number;
    maxTailingTf: number;
    runTimeMin: number;
    targetRtMin: number;
  };
  notes: string;
  updatedAt: string;
  isSynthetic?: boolean;
}

export interface DoeFactor {
  id: string;
  name: string;
  unit: string;
  low: number;
  high: number;
}

export type DoeDesignType = 'full-factorial-2k' | 'ccd-rotatable';

export interface DoeRun {
  runOrder: number;
  pointType: 'factorial' | 'center' | 'axial';
  coded: number[]; // [-1..+1] or ±alpha
  actual: number[];
  responses: {
    resolution: number | null;
    runTimeMin: number | null;
    tailingFactor: number | null;
  };
}

export interface RsmModelResult {
  valid: boolean;
  error?: string;
  responseName: string;
  terms: string[];
  coefficients: number[];
  r2: number;
  adjR2: number;
  rmse: number;
  residuals: number[];
  predicted: number[];
  observed: number[];
  contourGrid: { x1: number; x2: number; yPred: number }[][]; // 15×15 grid for Factor 1 vs Factor 2
  optimum: {
    coded: number[];
    actual: number[];
    predictedValue: number;
  };
  suggestedNextExperiments: {
    label: string;
    actual: number[];
    expectedResponse: number;
    rationale: string;
  }[];
}

export function generateDoeDesign(
  factors: DoeFactor[],
  designType: DoeDesignType,
  centerPoints = 3
): DoeRun[] {
  const k = Math.max(2, Math.min(factors.length, 3));
  const usedFactors = factors.slice(0, k);
  const runs: DoeRun[] = [];
  let order = 1;

  const toActual = (coded: number[]) =>
    coded.map((c, idx) => {
      const f = usedFactors[idx];
      const mid = 0.5 * (f.low + f.high);
      const half = 0.5 * (f.high - f.low);
      return Number((mid + c * half).toFixed(3));
    });

  // 2^k factorial corners
  const numCorners = Math.pow(2, k);
  for (let mask = 0; mask < numCorners; mask++) {
    const coded = Array.from({ length: k }, (_, bit) => ((mask >> bit) & 1 ? 1 : -1));
    runs.push({
      runOrder: order++,
      pointType: 'factorial',
      coded,
      actual: toActual(coded),
      responses: { resolution: null, runTimeMin: null, tailingFactor: null },
    });
  }

  // Axial (star) points for rotatable Central Composite Design (CCD)
  if (designType === 'ccd-rotatable') {
    const alpha = Number(Math.pow(numCorners, 0.25).toFixed(3)); // 1.414 for k=2, 1.682 for k=3
    for (let idx = 0; idx < k; idx++) {
      for (const sign of [-1, 1]) {
        const coded = new Array<number>(k).fill(0);
        coded[idx] = Number((sign * alpha).toFixed(3));
        runs.push({
          runOrder: order++,
          pointType: 'axial',
          coded,
          actual: toActual(coded),
          responses: { resolution: null, runTimeMin: null, tailingFactor: null },
        });
      }
    }
  }

  // Center points (replicate error & curvature estimation)
  for (let c = 0; c < Math.max(1, centerPoints); c++) {
    const coded = new Array<number>(k).fill(0);
    runs.push({
      runOrder: order++,
      pointType: 'center',
      coded,
      actual: toActual(coded),
      responses: { resolution: null, runTimeMin: null, tailingFactor: null },
    });
  }

  return runs;
}

/**
 * Fits a linear + interaction (+ quadratic when axial/CCD points are present)
 * Response Surface Model Y = b0 + sum(bi xi) + sum(bij xi xj) [+ sum(bii xi^2)]
 */
export function fitResponseSurfaceModel(
  factors: DoeFactor[],
  runs: DoeRun[],
  responseKey: 'resolution' | 'runTimeMin' | 'tailingFactor',
  objective: 'maximize' | 'minimize' | 'target' = 'maximize',
  targetValue = 2.0
): RsmModelResult {
  const k = Math.min(factors.length, 2); // 2D RSM surface for primary 2 factors
  const validRuns = runs.filter(
    (r) => typeof r.responses[responseKey] === 'number' && Number.isFinite(r.responses[responseKey])
  );
  const hasAxial = validRuns.some((r) => r.pointType === 'axial');
  const includeQuadratic = hasAxial && validRuns.length >= 8;

  const terms = includeQuadratic
    ? ['Intercept', factors[0].name, factors[1].name, `${factors[0].name}×${factors[1].name}`, `${factors[0].name}²`, `${factors[1].name}²`]
    : ['Intercept', factors[0].name, factors[1].name, `${factors[0].name}×${factors[1].name}`];

  const p = terms.length;
  if (validRuns.length < p + 1) {
    return {
      valid: false,
      error: `At least ${p + 1} completed experimental runs are required to fit the ${includeQuadratic ? 'quadratic RSM' : 'factorial interaction'} model (currently ${validRuns.length}).`,
      responseName: responseKey,
      terms,
      coefficients: [],
      r2: 0,
      adjR2: 0,
      rmse: 0,
      residuals: [],
      predicted: [],
      observed: [],
      contourGrid: [],
      optimum: { coded: [0, 0], actual: [0, 0], predictedValue: 0 },
      suggestedNextExperiments: [],
    };
  }

  const basis = (x1: number, x2: number) =>
    includeQuadratic ? [1, x1, x2, x1 * x2, x1 * x1, x2 * x2] : [1, x1, x2, x1 * x2];

  const Xmat = validRuns.map((r) => basis(r.coded[0], r.coded[1]));
  const yVec = validRuns.map((r) => r.responses[responseKey] as number);
  const n = validRuns.length;

  // Normal equations (X^T X) beta = X^T y (with tiny ridge 1e-8 for stability)
  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < p; b++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Xmat[i][a] * Xmat[i][b];
      xtx[a][b] = s + (a === b ? 1e-8 : 0);
    }
    let sy = 0;
    for (let i = 0; i < n; i++) sy += Xmat[i][a] * yVec[i];
    xty[a] = sy;
  }

  const coeffs = solveLinearSystem(xtx, xty);
  const evalY = (x1: number, x2: number) => {
    const b = basis(x1, x2);
    return b.reduce((s, v, idx) => s + v * coeffs[idx], 0);
  };

  const predicted = validRuns.map((r) => evalY(r.coded[0], r.coded[1]));
  const residuals = yVec.map((obs, i) => obs - predicted[i]);
  const yMean = yVec.reduce((a, b) => a + b, 0) / n;
  const ssTot = yVec.reduce((s, v) => s + (v - yMean) ** 2, 0) || 1;
  const ssRes = residuals.reduce((s, r) => s + r * r, 0);
  const r2 = Math.max(0, 1 - ssRes / ssTot);
  const adjR2 = n > p ? 1 - ((1 - r2) * (n - 1)) / (n - p) : r2;
  const rmse = Math.sqrt(ssRes / Math.max(n - p, 1));

  // Build 15×15 contour grid over [-1.2, +1.2] coded space & find grid optimum
  const gridN = 15;
  const contourGrid: { x1: number; x2: number; yPred: number }[][] = [];
  let bestScore = -Infinity;
  let bestCoded = [0, 0];
  let bestPred = evalY(0, 0);

  const scoreObj = (val: number) => {
    if (objective === 'maximize') return val;
    if (objective === 'minimize') return -val;
    return -Math.abs(val - targetValue);
  };

  for (let iy = 0; iy < gridN; iy++) {
    const x2 = -1.2 + (iy / (gridN - 1)) * 2.4;
    const row: { x1: number; x2: number; yPred: number }[] = [];
    for (let ix = 0; ix < gridN; ix++) {
      const x1 = -1.2 + (ix / (gridN - 1)) * 2.4;
      const yPred = evalY(x1, x2);
      row.push({ x1, x2, yPred });
      // Search optimum inside experimental box [-1, +1] to avoid reckless extrapolation
      if (Math.abs(x1) <= 1.0 && Math.abs(x2) <= 1.0) {
        const sc = scoreObj(yPred);
        if (sc > bestScore) {
          bestScore = sc;
          bestCoded = [Number(x1.toFixed(2)), Number(x2.toFixed(2))];
          bestPred = yPred;
        }
      }
    }
    contourGrid.push(row);
  }

  const toActual2 = (c: number[]) =>
    c.slice(0, k).map((v, idx) => {
      const f = factors[idx];
      return Number((0.5 * (f.low + f.high) + v * 0.5 * (f.high - f.low)).toFixed(2));
    });

  const bestActual = toActual2(bestCoded);
  const robustPlus = toActual2([
    Math.max(-1, Math.min(1, bestCoded[0] + 0.15)),
    Math.max(-1, Math.min(1, bestCoded[1] - 0.15)),
  ]);
  const robustMinus = toActual2([
    Math.max(-1, Math.min(1, bestCoded[0] - 0.15)),
    Math.max(-1, Math.min(1, bestCoded[1] + 0.15)),
  ]);

  const suggestedNextExperiments = [
    {
      label: 'Confirmation Run (Predicted Optimum)',
      actual: bestActual,
      expectedResponse: Number(bestPred.toFixed(3)),
      rationale:
        'Experimental confirmation point at the constrained RSM optimum inside the tested design space (requires wet-lab verification before adoption).',
    },
    {
      label: 'Robustness Verification (+ΔF1 / -ΔF2)',
      actual: robustPlus,
      expectedResponse: Number(
        evalY(
          Math.max(-1, Math.min(1, bestCoded[0] + 0.15)),
          Math.max(-1, Math.min(1, bestCoded[1] - 0.15))
        ).toFixed(3)
      ),
      rationale: 'Tests sensitivity to small deliberate method perturbations around the candidate operating point (ICH Q14 MODR verification).',
    },
    {
      label: 'Robustness Verification (-ΔF1 / +ΔF2)',
      actual: robustMinus,
      expectedResponse: Number(
        evalY(
          Math.max(-1, Math.min(1, bestCoded[0] - 0.15)),
          Math.max(-1, Math.min(1, bestCoded[1] + 0.15))
        ).toFixed(3)
      ),
      rationale: 'Brackets the opposite edge of the Method Operable Design Region (MODR) to confirm resolution stability.',
    },
  ];

  return {
    valid: true,
    responseName: responseKey,
    terms,
    coefficients: coeffs,
    r2,
    adjR2,
    rmse,
    residuals,
    predicted,
    observed: yVec,
    contourGrid,
    optimum: {
      coded: bestCoded,
      actual: bestActual,
      predictedValue: Number(bestPred.toFixed(3)),
    },
    suggestedNextExperiments,
  };
}

// ============================================================================
// INITIAL SYNTHETIC METHODS & POPULATED CCD EXPERIMENT TABLE
// ============================================================================

export function buildInitialMethods(): AnalyticalMethodConfig[] {
  return [
    {
      id: 'meth-hplc-c18-v1',
      name: '[Synthetic] RP-HPLC C18 — Gradient Baseline Method',
      version: 'v1.2',
      technique: 'HPLC',
      columnInfo: 'C18 150 × 4.6 mm, 5 µm (100 Å)',
      mobilePhaseOrCarrier: 'A: 0.1% Formic Acid in H₂O | B: Acetonitrile',
      flowRate: '1.00 mL/min',
      temperatureProgram: '35 °C Isothermal',
      injectionVolume: '10 µL',
      detectorSettings: 'UV-DAD 254 nm (4 nm bandwidth)',
      gradientSteps: [
        { timeMin: 0, percentB: 20, flowRateMlMin: 1.0 },
        { timeMin: 8, percentB: 75, flowRateMlMin: 1.0 },
        { timeMin: 10, percentB: 75, flowRateMlMin: 1.0 },
        { timeMin: 10.5, percentB: 20, flowRateMlMin: 1.0 },
        { timeMin: 14, percentB: 20, flowRateMlMin: 1.0 },
      ],
      observedMetrics: { criticalPairRs: 1.84, maxTailingTf: 1.28, runTimeMin: 14.0, targetRtMin: 6.42 },
      notes: 'Synthetic starting method for critical-pair resolution optimization.',
      updatedAt: '2026-12-26T09:00:00Z',
      isSynthetic: true,
    },
    {
      id: 'meth-uhplc-sub2-v1',
      name: '[Synthetic] UHPLC Sub-2µm — Fast Separation Candidate',
      version: 'v2.0-dev',
      technique: 'UHPLC',
      columnInfo: 'BEH C18 100 × 2.1 mm, 1.7 µm',
      mobilePhaseOrCarrier: 'A: 10 mM Ammonium Formate (pH 3.2) | B: ACN',
      flowRate: '0.45 mL/min',
      temperatureProgram: '42 °C Isothermal',
      injectionVolume: '2 µL',
      detectorSettings: 'PDA 254 nm (40 Hz)',
      gradientSteps: [
        { timeMin: 0, percentB: 22, flowRateMlMin: 0.45 },
        { timeMin: 4.5, percentB: 78, flowRateMlMin: 0.45 },
        { timeMin: 5.5, percentB: 22, flowRateMlMin: 0.45 },
        { timeMin: 7.0, percentB: 22, flowRateMlMin: 0.45 },
      ],
      observedMetrics: { criticalPairRs: 2.31, maxTailingTf: 1.14, runTimeMin: 7.0, targetRtMin: 3.18 },
      notes: 'Scaled geometric transfer candidate; requires experimental backpressure & robustness check.',
      updatedAt: '2026-12-28T11:30:00Z',
      isSynthetic: true,
    },
    {
      id: 'meth-gc-2030-fid',
      name: '[Synthetic] Nexis GC-2030 FID — Capillary Ramp',
      version: 'v1.0',
      technique: 'GC',
      columnInfo: 'DB-5ms 30 m × 0.25 mm × 0.25 µm',
      mobilePhaseOrCarrier: 'Helium (Constant Linear Velocity 35 cm/s)',
      flowRate: '1.20 mL/min (Split 20:1)',
      temperatureProgram: '50 °C (1 min) → 12 °C/min → 240 °C (2 min)',
      injectionVolume: '1.0 µL',
      detectorSettings: 'FID 280 °C (H₂ 32 mL/min, Air 200 mL/min)',
      gradientSteps: [
        { timeMin: 0, percentB: 50 },
        { timeMin: 1, percentB: 50 },
        { timeMin: 16.8, percentB: 240 },
      ],
      observedMetrics: { criticalPairRs: 1.57, maxTailingTf: 1.59, runTimeMin: 15.0, targetRtMin: 6.74 },
      notes: 'Matches synthetic GC-2030 FID test dataset.',
      updatedAt: '2026-12-27T14:00:00Z',
      isSynthetic: true,
    },
  ];
}

export function buildInitialDoeState(): { factors: DoeFactor[]; runs: DoeRun[] } {
  const factors: DoeFactor[] = [
    { id: 'f1', name: 'Organic %B (Start)', unit: '%', low: 20, high: 40 },
    { id: 'f2', name: 'Column Temp', unit: '°C', low: 25, high: 45 },
  ];
  const runs = generateDoeDesign(factors, 'ccd-rotatable', 3);
  // Populate realistic synthetic CCD responses around a quadratic peak at x1≈-0.25, x2≈0.3
  const populated = runs.map((r, idx) => {
    const [x1, x2] = r.coded;
    const noise = ((idx % 3) - 1) * 0.03;
    const rs = 2.45 - 0.18 * x1 + 0.14 * x2 - 0.28 * x1 * x1 - 0.22 * x2 * x2 + 0.09 * x1 * x2 + noise;
    const rt = 11.2 - 2.4 * x1 - 0.9 * x2 + 0.35 * x1 * x1 + noise * 2;
    const tf = 1.12 + 0.06 * x1 - 0.08 * x2 + 0.09 * x1 * x1 + 0.05 * x2 * x2 + Math.abs(noise) * 0.5;
    return {
      ...r,
      responses: {
        resolution: Number(Math.max(0.6, rs).toFixed(2)),
        runTimeMin: Number(Math.max(4.0, rt).toFixed(2)),
        tailingFactor: Number(Math.max(0.95, tf).toFixed(2)),
      },
    };
  });
  return { factors, runs: populated };
}
