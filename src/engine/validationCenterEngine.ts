/**
 * Method Validation Center Engine — Aligned with ICH Q2(R2) & ICH Q14 Concepts
 * Evaluates Selectivity, Linearity, Range, Accuracy, Repeatability, Intermediate Precision,
 * Detection Limit (LOD), Quantitation Limit (LOQ), Robustness, and Measurement Uncertainty.
 *
 * CRITICAL SCIENTIFIC RULES:
 * - Acceptance criteria are ALWAYS laboratory-configurable (never hardcoded single universal limits).
 * - Calculated validation status is strictly separated from formal QA approval status.
 */

export interface ValidationAcceptanceCriteria {
  maxBlankInterferencePercent: number; // e.g., ≤ 0.5% or ≤ 5% of LOQ
  minLinearityR2: number;              // e.g., ≥ 0.995 or 0.999
  accuracyRecoveryMinPercent: number;  // e.g., 98% (assay) or 85% (trace)
  accuracyRecoveryMaxPercent: number;  // e.g., 102% (assay) or 115% (trace)
  maxRepeatabilityRsdPercent: number;  // e.g., ≤ 2.0%
  maxIntermediateRsdPercent: number;   // e.g., ≤ 3.0%
  maxRobustnessShiftPercent: number;   // e.g., ≤ 2.0%
  maxExpandedUncertaintyPercent: number; // e.g., ≤ 5.0%
}

export interface ValidationInputData {
  methodName: string;
  methodVersion: string;
  framework: 'ICH Q2(R2)' | 'ICH Q14 + Q2(R2)' | 'USP <1225>' | 'Custom Lab Protocol';
  analyteName: string;
  concentrationUnit: string;
  qaReviewStatus: 'Draft (Unreviewed)' | 'Calculated — Pending QA Review' | 'QA Reviewed (Internal)';
  qaReviewerNotes: string;
  isSynthetic: boolean;
  // 1. Selectivity / Specificity
  blankResponseAtRt: number;
  loqStandardResponse: number;
  // 2. Linearity & Range (x = concentration, y = response)
  linearityPairs: { conc: number; response: number }[];
  // 3. Accuracy (Recoveries at Low, Mid, High levels)
  accuracyLevels: { level: string; nominal: number; measuredReplicates: number[] }[];
  // 4. Precision — Repeatability (same day/analyst) & Intermediate Precision (day 2 / analyst 2)
  repeatabilityValues: number[];
  intermediateDay2Values: number[];
  // 5. Robustness (nominal vs perturbed conditions)
  robustnessNominal: number;
  robustnessPerturbations: { condition: string; measured: number }[];
  // 6. Type B uncertainty components (% relative std uncertainty: balance, pipette, CRM)
  typeBRelativeUncertaintiesPercent: { source: string; relStdPercent: number }[];
}

export interface ValidationParameterResult {
  id: string;
  parameter: string;
  ichSection: string;
  calculatedValue: string;
  acceptanceCriterion: string;
  meetsCalculatedCriterion: boolean;
  warning?: string;
  details: string;
}

export interface MethodValidationReport {
  methodName: string;
  methodVersion: string;
  framework: string;
  evaluatedAt: string;
  qaReviewStatus: ValidationInputData['qaReviewStatus'];
  parameters: ValidationParameterResult[];
  passedCount: number;
  totalCount: number;
  calculatedSummaryStatus: 'All Calculated Criteria Met' | 'Attention Required — Criteria Deviations';
  linearitySlope: number;
  linearityIntercept: number;
  linearityR2: number;
  lod: number | null;
  loq: number | null;
  expandedUncertaintyPercent: number;
  disclaimer: string;
}

function mean(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function sampleSd(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1));
}

export function evaluateMethodValidation(
  data: ValidationInputData,
  criteria: ValidationAcceptanceCriteria
): MethodValidationReport {
  const params: ValidationParameterResult[] = [];

  // 1. Selectivity / Specificity
  const blankPct =
    data.loqStandardResponse > 1e-12
      ? (Math.abs(data.blankResponseAtRt) / data.loqStandardResponse) * 100
      : 100;
  const selPass = blankPct <= criteria.maxBlankInterferencePercent;
  params.push({
    id: 'selectivity',
    parameter: 'Selectivity / Specificity',
    ichSection: 'ICH Q2(R2) §3.1',
    calculatedValue: `${blankPct.toFixed(2)}% of LOQ response`,
    acceptanceCriterion: `≤ ${criteria.maxBlankInterferencePercent}% of LOQ`,
    meetsCalculatedCriterion: selPass,
    warning: selPass ? undefined : 'Blank matrix interference exceeds configured threshold at analyte RT.',
    details: `Blank signal = ${data.blankResponseAtRt}, LOQ response = ${data.loqStandardResponse}.`,
  });

  // 2. Linearity & Range + ICH Q2(R2) LOD/LOQ
  const pts = data.linearityPairs.filter((p) => Number.isFinite(p.conc) && Number.isFinite(p.response));
  const nLin = pts.length;
  const mx = mean(pts.map((p) => p.conc));
  const my = mean(pts.map((p) => p.response));
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pts) {
    sxx += (p.conc - mx) ** 2;
    sxy += (p.conc - mx) * (p.response - my);
    syy += (p.response - my) ** 2;
  }
  const slope = sxx > 1e-12 ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const r2 = sxx > 1e-12 && syy > 1e-12 ? (sxy * sxy) / (sxx * syy) : 0;
  const ssRes = pts.reduce((s, p) => s + (p.response - (slope * p.conc + intercept)) ** 2, 0);
  const syx = nLin > 2 ? Math.sqrt(ssRes / (nLin - 2)) : 0;
  const lod = nLin >= 3 && Math.abs(slope) > 1e-12 ? (3.3 * syx) / Math.abs(slope) : null;
  const loq = nLin >= 3 && Math.abs(slope) > 1e-12 ? (10.0 * syx) / Math.abs(slope) : null;

  const linPass = nLin >= 5 && r2 >= criteria.minLinearityR2;
  params.push({
    id: 'linearity',
    parameter: 'Linearity (Calibration Response)',
    ichSection: 'ICH Q2(R2) §3.2',
    calculatedValue: `R² = ${r2.toFixed(5)} (n = ${nLin})`,
    acceptanceCriterion: `R² ≥ ${criteria.minLinearityR2} (n ≥ 5)`,
    meetsCalculatedCriterion: linPass,
    warning:
      nLin < 5
        ? 'ICH Q2(R2) recommends a minimum of 5 concentration levels to establish linearity.'
        : !linPass
        ? 'Coefficient of determination falls below configured criterion.'
        : undefined,
    details: `y = ${slope.toFixed(4)}x + ${intercept.toFixed(4)} | S_y/x = ${syx.toFixed(4)}`,
  });

  const minC = pts.length ? Math.min(...pts.map((p) => p.conc)) : 0;
  const maxC = pts.length ? Math.max(...pts.map((p) => p.conc)) : 0;
  params.push({
    id: 'range',
    parameter: 'Analytical Range',
    ichSection: 'ICH Q2(R2) §3.2',
    calculatedValue: `${minC} – ${maxC} ${data.concentrationUnit}`,
    acceptanceCriterion: 'Verified linearity, accuracy & precision across range',
    meetsCalculatedCriterion: maxC > minC && nLin >= 5,
    details: `Span ratio = ${minC > 0 ? (maxC / minC).toFixed(1) : 'N/A'}× across ${nLin} calibration levels.`,
  });

  // 3. Detection Limit (LOD) & Quantitation Limit (LOQ)
  params.push({
    id: 'lod-loq',
    parameter: 'Detection & Quantitation Limits (LOD / LOQ)',
    ichSection: 'ICH Q2(R2) §3.2.2',
    calculatedValue:
      lod !== null && loq !== null
        ? `LOD = ${lod.toFixed(3)} / LOQ = ${loq.toFixed(3)} ${data.concentrationUnit}`
        : 'Insufficient data',
    acceptanceCriterion: `LOQ ≤ lowest standard (${minC} ${data.concentrationUnit})`,
    meetsCalculatedCriterion: loq !== null && loq <= minC * 1.05,
    warning:
      loq !== null && loq > minC
        ? 'Regression-estimated LOQ exceeds lowest tested standard; confirm experimentally via S/N or spiked replicates.'
        : 'Regression-estimated (3.3σ/S, 10σ/S); experimental precision/accuracy confirmation at LOQ is required.',
    details: 'Computed from residual standard deviation S_y/x and calibration slope S.',
  });

  // 4. Accuracy (Recovery %)
  const levelRecoveries = data.accuracyLevels.map((lv) => {
    const m = mean(lv.measuredReplicates);
    const rec = lv.nominal > 1e-12 ? (m / lv.nominal) * 100 : 0;
    return { level: lv.level, recovery: rec, n: lv.measuredReplicates.length };
  });
  const meanRec = mean(levelRecoveries.map((r) => r.recovery));
  const allLevelsInSpec =
    levelRecoveries.length > 0 &&
    levelRecoveries.every(
      (r) => r.recovery >= criteria.accuracyRecoveryMinPercent && r.recovery <= criteria.accuracyRecoveryMaxPercent
    );
  params.push({
    id: 'accuracy',
    parameter: 'Accuracy (Mean Recovery)',
    ichSection: 'ICH Q2(R2) §3.3',
    calculatedValue: `${meanRec.toFixed(2)}% (${levelRecoveries.map((l) => `${l.level}: ${l.recovery.toFixed(1)}%`).join(', ')})`,
    acceptanceCriterion: `${criteria.accuracyRecoveryMinPercent}% – ${criteria.accuracyRecoveryMaxPercent}%`,
    meetsCalculatedCriterion: allLevelsInSpec,
    warning: allLevelsInSpec ? undefined : 'One or more concentration levels fell outside configured recovery limits.',
    details: `Evaluated across ${levelRecoveries.length} concentration levels.`,
  });

  // 5. Repeatability (Intra-day Precision)
  const repMean = mean(data.repeatabilityValues);
  const repSd = sampleSd(data.repeatabilityValues);
  const repRsd = Math.abs(repMean) > 1e-12 ? (repSd / Math.abs(repMean)) * 100 : 0;
  const repPass = data.repeatabilityValues.length >= 6 && repRsd <= criteria.maxRepeatabilityRsdPercent;
  params.push({
    id: 'repeatability',
    parameter: 'Precision — Repeatability',
    ichSection: 'ICH Q2(R2) §3.4.1',
    calculatedValue: `%RSD = ${repRsd.toFixed(2)}% (n = ${data.repeatabilityValues.length})`,
    acceptanceCriterion: `≤ ${criteria.maxRepeatabilityRsdPercent}% (n ≥ 6)`,
    meetsCalculatedCriterion: repPass,
    warning:
      data.repeatabilityValues.length < 6
        ? 'ICH Q2(R2) recommends ≥ 6 replicates at 100% test concentration.'
        : !repPass
        ? 'Repeatability %RSD exceeds configured limit.'
        : undefined,
    details: `Mean = ${repMean.toFixed(3)} ${data.concentrationUnit}, SD = ${repSd.toFixed(4)}.`,
  });

  // 6. Intermediate Precision (Inter-day / Inter-analyst)
  const combinedPrec = [...data.repeatabilityValues, ...data.intermediateDay2Values];
  const intMean = mean(combinedPrec);
  const intSd = sampleSd(combinedPrec);
  const intRsd = Math.abs(intMean) > 1e-12 ? (intSd / Math.abs(intMean)) * 100 : 0;
  const intPass = data.intermediateDay2Values.length >= 3 && intRsd <= criteria.maxIntermediateRsdPercent;
  params.push({
    id: 'intermediate-precision',
    parameter: 'Precision — Intermediate Precision',
    ichSection: 'ICH Q2(R2) §3.4.2',
    calculatedValue: `Pooled %RSD = ${intRsd.toFixed(2)}% (n = ${combinedPrec.length})`,
    acceptanceCriterion: `≤ ${criteria.maxIntermediateRsdPercent}%`,
    meetsCalculatedCriterion: intPass,
    warning: intPass ? undefined : 'Inter-day/analyst pooled %RSD exceeds configured criterion.',
    details: `Day 1 Mean = ${repMean.toFixed(3)}, Day 2 Mean = ${mean(data.intermediateDay2Values).toFixed(3)} ${data.concentrationUnit}.`,
  });

  // 7. Robustness (ICH Q14 / Q2(R2))
  const shifts = data.robustnessPerturbations.map((p) => {
    const pct =
      Math.abs(data.robustnessNominal) > 1e-12
        ? ((p.measured - data.robustnessNominal) / data.robustnessNominal) * 100
        : 0;
    return { condition: p.condition, pct };
  });
  const maxAbsShift = shifts.length ? Math.max(...shifts.map((s) => Math.abs(s.pct))) : 0;
  const robPass = shifts.length > 0 && maxAbsShift <= criteria.maxRobustnessShiftPercent;
  params.push({
    id: 'robustness',
    parameter: 'Robustness (Deliberate Perturbations)',
    ichSection: 'ICH Q14 / Q2(R2)',
    calculatedValue: `Max |Δ| = ${maxAbsShift.toFixed(2)}% (${shifts.length} perturbations)`,
    acceptanceCriterion: `|Δ| ≤ ${criteria.maxRobustnessShiftPercent}%`,
    meetsCalculatedCriterion: robPass,
    warning: robPass ? undefined : 'Method shows sensitivity beyond configured robustness tolerance; tighten system suitability controls.',
    details: shifts.map((s) => `${s.condition}: ${s.pct >= 0 ? '+' : ''}${s.pct.toFixed(2)}%`).join(' | '),
  });

  // 8. Combined Measurement Uncertainty (GUM k=2)
  const uTypeAPct = combinedPrec.length > 0 ? intRsd / Math.sqrt(combinedPrec.length) : 0;
  const uTypeBSq = data.typeBRelativeUncertaintiesPercent.reduce((s, c) => s + c.relStdPercent ** 2, 0);
  const uCombinedPct = Math.sqrt(uTypeAPct ** 2 + uTypeBSq);
  const expandedU95Pct = 2 * uCombinedPct;
  const uPass = expandedU95Pct <= criteria.maxExpandedUncertaintyPercent;
  params.push({
    id: 'uncertainty',
    parameter: 'Expanded Measurement Uncertainty (U95, k=2)',
    ichSection: 'EURACHEM / GUM',
    calculatedValue: `±${expandedU95Pct.toFixed(2)}% (u_c = ${uCombinedPct.toFixed(2)}%)`,
    acceptanceCriterion: `≤ ±${criteria.maxExpandedUncertaintyPercent}%`,
    meetsCalculatedCriterion: uPass,
    details: `Type A (precision) = ${uTypeAPct.toFixed(2)}% | Type B sources = ${data.typeBRelativeUncertaintiesPercent.length}.`,
  });

  const passedCount = params.filter((p) => p.meetsCalculatedCriterion).length;

  return {
    methodName: data.methodName,
    methodVersion: data.methodVersion,
    framework: data.framework,
    evaluatedAt: new Date().toISOString(),
    qaReviewStatus: data.qaReviewStatus,
    parameters: params,
    passedCount,
    totalCount: params.length,
    calculatedSummaryStatus:
      passedCount === params.length
        ? 'All Calculated Criteria Met'
        : 'Attention Required — Criteria Deviations',
    linearitySlope: slope,
    linearityIntercept: intercept,
    linearityR2: r2,
    lod,
    loq,
    expandedUncertaintyPercent: expandedU95Pct,
    disclaimer:
      'Calculated validation statistics support scientific method evaluation only and do not constitute formal regulatory validation, GMP/GLP approval, or ISO/IEC 17025 accreditation without independent QA sign-off.',
  };
}

export function buildDefaultValidationState(): {
  data: ValidationInputData;
  criteria: ValidationAcceptanceCriteria;
} {
  return {
    criteria: {
      maxBlankInterferencePercent: 1.0,
      minLinearityR2: 0.995,
      accuracyRecoveryMinPercent: 95.0,
      accuracyRecoveryMaxPercent: 105.0,
      maxRepeatabilityRsdPercent: 2.0,
      maxIntermediateRsdPercent: 3.0,
      maxRobustnessShiftPercent: 2.5,
      maxExpandedUncertaintyPercent: 5.0,
    },
    data: {
      methodName: '[Synthetic] RP-HPLC Assay Method — Active Compound A',
      methodVersion: 'v1.3',
      framework: 'ICH Q14 + Q2(R2)',
      analyteName: 'Target Analyte A (Synthetic Validation Set)',
      concentrationUnit: 'mg/L',
      qaReviewStatus: 'Calculated — Pending QA Review',
      qaReviewerNotes: 'Awaiting independent QA chemist verification of raw chromatographic integration records.',
      isSynthetic: true,
      blankResponseAtRt: 12,
      loqStandardResponse: 2450,
      linearityPairs: [
        { conc: 5, response: 2480 },
        { conc: 10, response: 5015 },
        { conc: 25, response: 12490 },
        { conc: 50, response: 25040 },
        { conc: 100, response: 49920 },
      ],
      accuracyLevels: [
        { level: 'Low (10 mg/L)', nominal: 10, measuredReplicates: [9.88, 10.04, 9.95] },
        { level: 'Mid (25 mg/L)', nominal: 25, measuredReplicates: [24.85, 25.12, 24.94] },
        { level: 'High (80 mg/L)', nominal: 80, measuredReplicates: [79.4, 80.3, 79.9] },
      ],
      repeatabilityValues: [25.02, 24.89, 25.14, 24.95, 25.08, 24.91],
      intermediateDay2Values: [24.78, 25.22, 24.84, 25.19, 24.92, 25.11],
      robustnessNominal: 25.0,
      robustnessPerturbations: [
        { condition: 'Column Temp +2 °C', measured: 24.82 },
        { condition: 'Column Temp -2 °C', measured: 25.21 },
        { condition: 'Mobile Phase +2% B', measured: 24.65 },
        { condition: 'Flow Rate +0.05 mL/min', measured: 24.94 },
      ],
      typeBRelativeUncertaintiesPercent: [
        { source: 'Analytical Balance Calibration', relStdPercent: 0.15 },
        { source: 'Class A Volumetric Flask / Pipette', relStdPercent: 0.45 },
        { source: 'Reference Standard CRM Purity', relStdPercent: 0.35 },
      ],
    },
  };
}
