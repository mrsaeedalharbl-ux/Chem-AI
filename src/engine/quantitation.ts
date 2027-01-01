/**
 * @module quantitation
 * @description Quantitative calibration regression, ICH Q2(R1)/Q2(R2) LOD/LOQ, and inverse prediction uncertainty.
 *
 * Key Equations:
 * - **Weighted Least Squares (WLS)**: Minimizes `sum(w_i * (y_i - (a + b * x_i))^2)` with weights
 *   `w_i in {1, 1/x_i, 1/x_i^2}` (guards `x = 0` for standard addition).
 * - **Internal Standard Mode**: Uses response ratio `y_i = A_analyte / A_IS`.
 * - **Standard Addition**: Unspiked concentration `C_0 = |intercept / slope|`.
 * - **ICH Q2(R1) Detection/Quantitation Limits**: `LOD = 3.3 * sigma / S`, `LOQ = 10 * sigma / S`,
 *   using explicit blank standard deviation when supplied or residual standard error `s_y/x` when `n >= 4`.
 * - **Inverse Prediction Uncertainty (`±U95`)**:
 *   `U95 = t_(0.975, n-2) * (s_y/x / |b|) * sqrt(1/m + 1/n + (y_0 - y_bar)^2 / (b^2 * S_xx))`.
 *
 * Limitations:
 * - Assumes linear detector response over the calibrated range; extrapolated unknowns are explicitly flagged.
 * - Requires at least 2 active calibration points for regression and >= 4 points (or blank SD) for LOD/LOQ.
 */
import {
  CalibrationPoint,
  CalibrationResult,
  QuantitativeMethod,
  ReplicateStats,
  UnknownQuantResult,
  UnknownSampleEntry,
  WeightingScheme,
} from './types';

function computeWeight(x: number, scheme: WeightingScheme): number {
  if (scheme === 'none') return 1;
  const safeX = Math.max(Math.abs(x), 1e-6);
  if (scheme === '1/x') return 1 / safeX;
  return 1 / (safeX * safeX);
}

// Two-tailed Student's t critical values at alpha = 0.05 (95% confidence) for df = 1..30
const STUDENT_T_95: Record<number, number> = {
  1: 12.706,
  2: 4.303,
  3: 3.182,
  4: 2.776,
  5: 2.571,
  6: 2.447,
  7: 2.365,
  8: 2.306,
  9: 2.262,
  10: 2.228,
  11: 2.201,
  12: 2.179,
  13: 2.16,
  14: 2.145,
  15: 2.131,
  16: 2.12,
  17: 2.11,
  18: 2.101,
  19: 2.093,
  20: 2.086,
  25: 2.06,
  30: 2.042,
};

export function getStudentT95(df: number): number {
  if (df <= 0) return 1.96;
  if (STUDENT_T_95[df]) return STUDENT_T_95[df];
  if (df > 30) return 1.96;
  const keys = Object.keys(STUDENT_T_95)
    .map(Number)
    .sort((a, b) => a - b);
  for (let i = keys.length - 1; i >= 0; i--) {
    if (keys[i] <= df) return STUDENT_T_95[keys[i]];
  }
  return 1.96;
}

/**
 * Compute linear or weighted linear regression for External Standard,
 * Internal Standard (response ratio A_analyte / A_IS), or Standard Addition.
 */
export function computeCalibration(
  points: readonly CalibrationPoint[],
  method: QuantitativeMethod,
  weighting: WeightingScheme = 'none',
  blankStdDev?: number | null
): CalibrationResult {
  const active = points.filter((p) => {
    if (!p.enabled) return false;
    if (!Number.isFinite(p.concentration) || !Number.isFinite(p.response)) return false;
    if (method === 'internal-standard') {
      return Number.isFinite(p.internalStdResponse) && (p.internalStdResponse ?? 0) > 0;
    }
    return true;
  });

  if (active.length < 2) {
    return {
      method,
      weighting,
      slope: 0,
      intercept: 0,
      rSquared: 0,
      correlationR: 0,
      standardErrorY: 0,
      standardErrorSlope: 0,
      standardErrorIntercept: 0,
      equation: 'Insufficient calibration points (minimum 2 required)',
      pointsUsed: active.length,
      meanX: 0,
      meanY: 0,
      sxx: 0,
      residuals: [],
      outliers: [],
      qcLinearityPass: false,
      lod: null,
      loq: null,
      lodLoqMethodology: 'Not calculated',
      lodLoqSource: 'unavailable',
      lodLoqValid: false,
      lodLoqReason: 'At least 4 valid calibration levels (or blank noise + >=3 levels) are required for ICH Q2(R1) LOD/LOQ estimation.',
      standardAdditionConcentration: null,
    };
  }

  const data = active.map((p) => {
    const y =
      method === 'internal-standard'
        ? p.response / (p.internalStdResponse as number)
        : p.response;
    const x = p.concentration;
    // For standard addition where x can be 0 (unspiked sample), guard weighting at x=0
    const effectiveWeight =
      weighting !== 'none' && Math.abs(x) < 1e-9 ? 1 : computeWeight(x, weighting);
    return { id: p.id, label: p.label, x, y, w: effectiveWeight };
  });

  let sumW = 0;
  let sumWX = 0;
  let sumWY = 0;
  for (const d of data) {
    sumW += d.w;
    sumWX += d.w * d.x;
    sumWY += d.w * d.y;
  }

  const meanX = sumWX / sumW;
  const meanY = sumWY / sumW;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const d of data) {
    const dx = d.x - meanX;
    const dy = d.y - meanY;
    sxx += d.w * dx * dx;
    syy += d.w * dy * dy;
    sxy += d.w * dx * dy;
  }

  const slope = sxx > 1e-18 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;
  const correlationR = sxx > 1e-18 && syy > 1e-18 ? sxy / Math.sqrt(sxx * syy) : 0;
  const rSquared = Math.max(0, Math.min(1, correlationR * correlationR));

  let sumWResSq = 0;
  let sumUnweightedResSq = 0;
  const rawResiduals = data.map((d) => {
    const predictedY = slope * d.x + intercept;
    const residual = d.y - predictedY;
    sumWResSq += d.w * residual * residual;
    sumUnweightedResSq += residual * residual;
    const percentError = Math.abs(d.y) > 1e-12 ? (residual / d.y) * 100 : null;
    return {
      id: d.id,
      label: d.label,
      concentration: d.x,
      observedY: d.y,
      predictedY,
      residual,
      percentError,
    };
  });

  const df = data.length - 2;
  const standardErrorY = df > 0 ? Math.sqrt(sumUnweightedResSq / df) : 0;
  const weightedSyx = df > 0 ? Math.sqrt(sumWResSq / df) : 0;
  const standardErrorSlope = df > 0 && sxx > 1e-18 ? weightedSyx / Math.sqrt(sxx) : 0;
  const standardErrorIntercept =
    df > 0 && sxx > 1e-18
      ? weightedSyx * Math.sqrt(1 / sumW + (meanX * meanX) / sxx)
      : 0;

  // Compute standardized residuals and statistical outlier flags (|z_res| > 2.0 when n >= 4, or > 15% back-calc error)
  const outliers: CalibrationResult['outliers'] = [];
  const residuals = rawResiduals.map((r, idx) => {
    // Weighted leverage h_i = w_i * (1 / sumW + (x_i - meanX)^2 / Sxx)
    const wi = data[idx]?.w ?? 1;
    const h =
      data.length > 2 && sxx > 1e-18 && sumW > 1e-18
        ? wi * (1 / sumW + ((r.concentration - meanX) ** 2) / sxx)
        : 0;
    const denom = standardErrorY * Math.sqrt(Math.max(1 - Math.min(h, 0.92), 0.08));
    const standardizedResidual = denom > 1e-12 ? r.residual / denom : 0;
    const highStdRes = data.length >= 4 && Math.abs(standardizedResidual) > 2.2;
    const highPctErr =
      data.length >= 4 &&
      r.percentError !== null &&
      Math.abs(r.percentError) > 15 &&
      Math.abs(r.concentration) > 0;
    const isOutlier = highStdRes || highPctErr;

    if (isOutlier) {
      outliers.push({
        id: r.id,
        label: r.label,
        concentration: r.concentration,
        standardizedResidual,
        reason: highStdRes
          ? `Studentized residual |t| = ${Math.abs(standardizedResidual).toFixed(2)} exceeds 2.2 threshold`
          : `Relative error ${Math.abs(r.percentError ?? 0).toFixed(1)}% exceeds ±15% analytical tolerance`,
      });
    }

    return {
      id: r.id,
      concentration: r.concentration,
      observedY: r.observedY,
      predictedY: r.predictedY,
      residual: r.residual,
      standardizedResidual,
      percentError: r.percentError,
      isOutlier,
    };
  });

  const sign = intercept >= 0 ? '+' : '-';
  const yLabel = method === 'internal-standard' ? 'A/A_IS' : 'y';
  const equation = `${yLabel} = ${slope.toFixed(4)}x ${sign} ${Math.abs(intercept).toFixed(4)}`;

  // Standard Addition concentration from x-intercept: C_sample = intercept / slope
  const standardAdditionConcentration =
    method === 'standard-addition' && slope > 1e-12 && intercept > 0
      ? intercept / slope
      : null;

  // Strict ICH Q2(R1) LOD & LOQ determination with explicit eligibility guard
  let lod: number | null = null;
  let loq: number | null = null;
  let lodLoqValid = false;
  let lodLoqMethodology = 'Not calculated';
  let lodLoqSource: 'blank-measured' | 'regression-estimated' | 'unavailable' = 'unavailable';
  let lodLoqReason = '';

  if (slope <= 1e-12) {
    lodLoqReason = 'Calibration slope must be positive to compute LOD/LOQ.';
  } else if (rSquared < 0.98) {
    lodLoqReason = `Regression linearity (R² = ${rSquared.toFixed(4)}) is below 0.98; LOD/LOQ cannot be reliably estimated from this curve.`;
  } else if (typeof blankStdDev === 'number' && Number.isFinite(blankStdDev) && blankStdDev > 0 && data.length >= 3) {
    lod = (3.3 * blankStdDev) / slope;
    loq = (10 * blankStdDev) / slope;
    lodLoqValid = true;
    lodLoqSource = 'blank-measured';
    lodLoqMethodology = 'ICH Q2(R1) Blank Response SD: LOD = 3.3·σ_blank / S, LOQ = 10·σ_blank / S';
    lodLoqReason = 'Calculated from user-supplied experimental blank standard deviation and calibration slope.';
  } else if (data.length >= 4 && standardErrorY > 0) {
    lod = (3.3 * standardErrorY) / slope;
    loq = (10 * standardErrorY) / slope;
    lodLoqValid = true;
    lodLoqSource = 'regression-estimated';
    lodLoqMethodology = 'ICH Q2(R1) Residual SD of Regression Line: LOD = 3.3·S_y/x / S, LOQ = 10·S_y/x / S';
    lodLoqReason = 'Estimated mathematically from regression residual standard error (not experimentally verified — confirm with low-level spiked blanks).';
  } else {
    lodLoqReason =
      'Provide at least 4 calibration points with non-zero residual scatter or supply a measured blank standard deviation (σ_blank) to calculate LOD/LOQ.';
  }

  return {
    method,
    weighting,
    slope,
    intercept,
    rSquared,
    correlationR,
    standardErrorY,
    standardErrorSlope,
    standardErrorIntercept,
    equation,
    pointsUsed: data.length,
    meanX,
    meanY,
    sxx,
    residuals,
    outliers,
    qcLinearityPass: rSquared >= 0.995,
    lod,
    loq,
    lodLoqMethodology,
    lodLoqSource,
    lodLoqValid,
    lodLoqReason,
    standardAdditionConcentration,
  };
}

/**
 * Quantify unknown samples from an established calibration curve, including
 * inverse-regression 95% confidence analytical uncertainty (±U95) and recovery QC pass/fail.
 */
export function quantifyUnknowns(
  calibration: CalibrationResult,
  calibrationPoints: readonly CalibrationPoint[],
  unknowns: readonly UnknownSampleEntry[]
): UnknownQuantResult[] {
  const enabledConcs = calibrationPoints
    .filter((p) => p.enabled && Number.isFinite(p.concentration))
    .map((p) => p.concentration);
  const minCal = enabledConcs.length > 0 ? Math.min(...enabledConcs) : 0;
  const maxCal = enabledConcs.length > 0 ? Math.max(...enabledConcs) : 0;

  const df = calibration.pointsUsed - 2;
  const tCrit = getStudentT95(df);
  const sxx = calibration.sxx ?? 0;
  const meanY = calibration.meanY ?? 0;

  return unknowns.map((u) => {
    if (calibration.pointsUsed < 2 || Math.abs(calibration.slope) < 1e-12) {
      return {
        id: u.id,
        name: u.name,
        calculatedConcentration: null,
        uncertainty95: null,
        recoveryPercent: null,
        recoveryPass: null,
        withinCalibrationRange: false,
        warning: 'Valid calibration curve required before computing concentration.',
      };
    }

    if (!Number.isFinite(u.response)) {
      return {
        id: u.id,
        name: u.name,
        calculatedConcentration: null,
        uncertainty95: null,
        recoveryPercent: null,
        recoveryPass: null,
        withinCalibrationRange: false,
        warning: 'Unknown sample response must be a finite numeric value.',
      };
    }

    if (
      calibration.method === 'internal-standard' &&
      (!u.internalStdResponse || !Number.isFinite(u.internalStdResponse) || u.internalStdResponse <= 0)
    ) {
      return {
        id: u.id,
        name: u.name,
        calculatedConcentration: null,
        uncertainty95: null,
        recoveryPercent: null,
        recoveryPass: null,
        withinCalibrationRange: false,
        warning: 'Internal standard peak area must be > 0.',
      };
    }

    const effectiveY =
      calibration.method === 'internal-standard'
        ? u.response / (u.internalStdResponse as number)
        : u.response;

    const rawConc = (effectiveY - calibration.intercept) / calibration.slope;
    const dilution = Number.isFinite(u.dilutionFactor) && u.dilutionFactor > 0 ? u.dilutionFactor : 1;
    const finalConc = rawConc * dilution;

    // Standard analytical inverse-regression confidence uncertainty (Miller & Miller)
    let uncertainty95: number | null = null;
    if (df >= 1 && calibration.standardErrorY > 0 && sxx > 1e-18) {
      const m2 = calibration.slope * calibration.slope;
      const sx0 =
        (calibration.standardErrorY / Math.abs(calibration.slope)) *
        Math.sqrt(1 + 1 / calibration.pointsUsed + ((effectiveY - meanY) ** 2) / (m2 * sxx));
      uncertainty95 = tCrit * sx0 * dilution;
    }

    const withinRange = rawConc >= minCal && rawConc <= maxCal;
    const recoveryPercent =
      typeof u.knownSpikeConcentration === 'number' && u.knownSpikeConcentration > 0
        ? (finalConc / u.knownSpikeConcentration) * 100
        : null;
    const recoveryPass =
      recoveryPercent !== null ? recoveryPercent >= 85 && recoveryPercent <= 115 : null;

    let warning: string | undefined;
    if (rawConc < 0) {
      warning = 'Calculated concentration is below zero (response below calibration intercept).';
    } else if (!withinRange) {
      warning = `Extrapolated outside calibrated range (${minCal.toFixed(2)} – ${maxCal.toFixed(2)}).`;
    } else if (recoveryPass === false) {
      warning = `Spike recovery (${recoveryPercent?.toFixed(1)}%) outside 85%–115% QC acceptance window.`;
    }

    return {
      id: u.id,
      name: u.name,
      calculatedConcentration: finalConc,
      uncertainty95,
      recoveryPercent,
      recoveryPass,
      withinCalibrationRange: withinRange,
      warning,
    };
  });
}

/**
 * Compute Mean, Sample Standard Deviation (n-1), and %RSD for replicate measurements.
 */
export function computeReplicateStats(values: readonly number[]): ReplicateStats {
  const valid = values.filter((v) => Number.isFinite(v));
  const count = valid.length;
  if (count === 0) {
    return { count: 0, mean: 0, standardDeviation: 0, rsdPercent: null };
  }
  const mean = valid.reduce((a, b) => a + b, 0) / count;
  if (count === 1) {
    return { count: 1, mean, standardDeviation: 0, rsdPercent: null };
  }
  const sumSq = valid.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const standardDeviation = Math.sqrt(sumSq / (count - 1));
  const rsdPercent = Math.abs(mean) > 1e-12 ? (standardDeviation / Math.abs(mean)) * 100 : null;
  return { count, mean, standardDeviation, rsdPercent };
}
