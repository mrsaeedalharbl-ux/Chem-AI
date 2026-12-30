import {
  QcEvaluatedPoint,
  QcEvaluationResult,
  QcMeasurement,
  QcRuleViolation,
  QcWestgardRuleCode,
} from './types';

/**
 * Pure Quality Control evaluation engine implementing Shewhart & Levey-Jennings
 * control limits (±1σ, ±2σ, ±3σ) and Westgard Multi-Rules (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10-x).
 */
export function evaluateQcSeries(
  measurements: readonly QcMeasurement[],
  targetMeanOverride?: number | null,
  targetSdOverride?: number | null
): QcEvaluationResult {
  const valid = measurements.filter((m) => Number.isFinite(m.value));
  const n = valid.length;

  const measuredMean = n > 0 ? valid.reduce((acc, m) => acc + m.value, 0) / n : 0;
  const measuredSd =
    n > 1
      ? Math.sqrt(valid.reduce((acc, m) => acc + (m.value - measuredMean) ** 2, 0) / (n - 1))
      : 0;

  const targetMean =
    typeof targetMeanOverride === 'number' && Number.isFinite(targetMeanOverride)
      ? targetMeanOverride
      : measuredMean;
  const targetSd =
    typeof targetSdOverride === 'number' && Number.isFinite(targetSdOverride) && targetSdOverride > 0
      ? targetSdOverride
      : measuredSd > 1e-12
      ? measuredSd
      : 1;

  const cvPercent =
    Math.abs(measuredMean) > 1e-12 && n > 1 ? (measuredSd / Math.abs(measuredMean)) * 100 : null;

  const violations: QcRuleViolation[] = [];
  const zScores = valid.map((m) => (m.value - targetMean) / targetSd);

  const points: QcEvaluatedPoint[] = valid.map((m, idx) => {
    const z = zScores[idx];
    const triggered: QcWestgardRuleCode[] = [];
    let isReject = false;
    let isWarning = false;

    const pushViolation = (
      rule: QcWestgardRuleCode,
      severity: 'warning' | 'reject',
      messageEn: string,
      messageAr: string
    ) => {
      triggered.push(rule);
      if (severity === 'reject') isReject = true;
      else isWarning = true;
      violations.push({
        measurementId: m.id,
        runLabel: m.runLabel,
        rule,
        severity,
        zScore: z,
        messageEn,
        messageAr,
      });
    };

    // 1-3s: Single control measurement exceeds ±3σ (Random/gross error -> Reject)
    if (Math.abs(z) > 3) {
      pushViolation(
        '1-3s',
        'reject',
        `${m.runLabel}: Exceeded ±3σ control limit (z = ${z.toFixed(2)}). Out-of-control rejection.`,
        `${m.runLabel}: تجاوز حد الضبط ±3σ (z = ${z.toFixed(2)}). حالة خارج السيطرة (رفض).`
      );
    } else if (Math.abs(z) > 2) {
      // 1-2s: Single control exceeds ±2σ (Warning rule)
      pushViolation(
        '1-2s',
        'warning',
        `${m.runLabel}: Exceeded ±2σ warning limit (z = ${z.toFixed(2)}). Inspect subsequent runs.`,
        `${m.runLabel}: تجاوز حد التحذير ±2σ (z = ${z.toFixed(2)}). تحقق من التشغيلات اللاحقة.`
      );
    }

    // 2-2s: Two consecutive measurements exceed +2σ or both exceed -2σ (Systematic shift -> Reject)
    if (idx >= 1) {
      const prevZ = zScores[idx - 1];
      if ((z > 2 && prevZ > 2) || (z < -2 && prevZ < -2)) {
        pushViolation(
          '2-2s',
          'reject',
          `${m.runLabel}: Two consecutive QC points exceeded ±2σ on the same side (systematic bias).`,
          `${m.runLabel}: نقطتا ضبط متتاليتان تجاوزتا ±2σ في نفس الاتجاه (انحياز منهجي).`
        );
      }

      // R-4s: Consecutive range exceeds 4σ across mean (+2σ to -2σ) (Random error -> Reject)
      if ((z > 2 && prevZ < -2) || (z < -2 && prevZ > 2) || Math.abs(z - prevZ) > 4) {
        pushViolation(
          'R-4s',
          'reject',
          `${m.runLabel}: Within-sequence spread exceeded 4σ (Δz = ${Math.abs(z - prevZ).toFixed(2)}). Random imprecision.`,
          `${m.runLabel}: تباين متتالٍ تجاوز 4σ (Δz = ${Math.abs(z - prevZ).toFixed(2)}). خطأ عشوائي في الدقة.`
        );
      }
    }

    // 4-1s: Four consecutive points exceed +1σ or -1σ on the same side (Systematic trend -> Reject)
    if (idx >= 3) {
      const slice4 = zScores.slice(idx - 3, idx + 1);
      if (slice4.every((v) => v > 1) || slice4.every((v) => v < -1)) {
        pushViolation(
          '4-1s',
          'reject',
          `${m.runLabel}: Four consecutive QC runs exceeded ±1σ on the same side (calibration drift).`,
          `${m.runLabel}: أربع تشغيلات متتالية تجاوزت ±1σ في نفس الجانب (انزياح معايرة).`
        );
      }
    }

    // 10-x: Ten consecutive points fall on the same side of the target mean (Systematic bias -> Reject)
    if (idx >= 9) {
      const slice10 = zScores.slice(idx - 9, idx + 1);
      if (slice10.every((v) => v > 0) || slice10.every((v) => v < 0)) {
        pushViolation(
          '10-x',
          'reject',
          `${m.runLabel}: Ten consecutive QC runs fell on the same side of the mean (persistent shift).`,
          `${m.runLabel}: عشر تشغيلات متتالية على نفس جانب المتوسط (انزياح مستمر).`
        );
      }
    }

    return {
      ...m,
      zScore: z,
      status: isReject ? 'out-of-control' : isWarning ? 'warning' : 'in-control',
      triggeredRules: triggered,
    };
  });

  const hasReject = points.some((p) => p.status === 'out-of-control');
  const hasWarn = points.some((p) => p.status === 'warning');

  return {
    targetMean,
    targetSd,
    measuredMean,
    measuredSd,
    cvPercent,
    ucl3: targetMean + 3 * targetSd,
    ucl2: targetMean + 2 * targetSd,
    ucl1: targetMean + targetSd,
    lcl1: targetMean - targetSd,
    lcl2: targetMean - 2 * targetSd,
    lcl3: targetMean - 3 * targetSd,
    points,
    violations,
    overallStatus: hasReject ? 'out-of-control' : hasWarn ? 'warning' : 'in-control',
  };
}

/**
 * Deterministic clearly-labeled synthetic QC Check Standard series (Target = 100.0% Recovery, SD = 2.0%)
 * so Levey-Jennings and Shewhart charts demonstrate real Westgard rule evaluation immediately.
 */
export function buildInitialSyntheticQcSeries(): QcMeasurement[] {
  const baseDate = new Date('2026-12-18T08:00:00Z').getTime();
  const dayMs = 86400000;
  const values = [99.4, 100.8, 98.9, 101.2, 99.7, 102.6, 100.3, 97.6, 104.5, 99.1, 101.4, 106.4];
  return values.map((val, idx) => ({
    id: `qc-syn-${idx + 1}`,
    runLabel: `QC-${String(idx + 1).padStart(2, '0')}`,
    timestamp: new Date(baseDate + idx * dayMs).toISOString(),
    parameterName: '[Synthetic] Check Standard Recovery (GC-2030 FID)',
    value: val,
    unit: '%',
    analyst: 'Lab QC Analyst',
    isSynthetic: true,
    notes:
      idx === 8
        ? 'Synthetic 1-2s warning event (+2.25σ)'
        : idx === 11
        ? 'Synthetic 1-3s out-of-control event (+3.20σ)'
        : 'Routine synthetic QC verification check',
  }));
}
