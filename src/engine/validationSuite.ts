import { DEFAULT_PROCESSING_PARAMS } from './instruments';
import { processChromatogram } from './peakEngine';
import { computeCalibration, quantifyUnknowns } from './quantitation';
import { generateSyntheticTrace } from './syntheticDatasets';
import { RawChromatogram, ValidationTestResult } from './types';

function makeRaw(
  id: string,
  times: number[],
  signals: number[],
  columnLengthCm = 15
): RawChromatogram {
  return {
    id,
    name: id,
    sampleRole: 'qc',
    instrumentId: 'shimadzu-gc-2030',
    detectorId: 'fid',
    technique: 'GC',
    timeUnit: 'min',
    signalUnit: 'pA',
    times,
    signals,
    sourceFormat: 'Synthetic Verification',
    isSynthetic: true,
    isImageApproximate: false,
    createdAt: new Date().toISOString(),
    columnLengthCm,
  };
}

/**
 * Run deterministic scientific validation tests against known analytical ground truths.
 * Note: Passing software self-tests verifies numerical implementation only and does NOT
 * confer ISO/IEC 17025 accreditation or regulatory validation.
 */
export function runScientificValidationSuite(): ValidationTestResult[] {
  const results: ValidationTestResult[] = [];

  // Test 1: Peak Detection RT Accuracy on Pure Gaussian Peaks
  {
    const trueRts = [2.5, 5.5, 8.5];
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 11,
      points: 1101, // dt = 0.01 min
      noiseSigma: 0,
      peaks: [
        { mu: 2.5, height: 100, sigmaLeft: 0.1, sigmaRight: 0.1 },
        { mu: 5.5, height: 200, sigmaLeft: 0.12, sigmaRight: 0.12 },
        { mu: 8.5, height: 150, sigmaLeft: 0.15, sigmaRight: 0.15 },
      ],
    });
    const proc = processChromatogram(makeRaw('val-rt', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'none',
    });
    const maxRtErr =
      proc.peaks.length === 3
        ? Math.max(...proc.peaks.map((p, i) => Math.abs(p.retentionTime - trueRts[i])))
        : 999;
    const relErr = (maxRtErr / 5.5) * 100;
    results.push({
      id: 'val-peak-detection',
      category: 'Peak Detection',
      nameEn: 'Retention Time Accuracy (3 Gaussian Peaks)',
      nameAr: 'دقة تحديد زمن الاحتجاز (3 قمم غاوسية)',
      passed: proc.peaks.length === 3 && maxRtErr <= 0.015,
      expectedSummary: '3 peaks at RT 2.50, 5.50, 8.50 min',
      measuredSummary:
        proc.peaks.length > 0
          ? `${proc.peaks.length} peaks (${proc.peaks.map((p) => p.retentionTime.toFixed(2)).join(', ')} min)`
          : '0 peaks',
      relativeErrorPercent: Number(relErr.toFixed(4)),
      details: `Maximum absolute RT error: ${maxRtErr.toFixed(4)} min (tolerance ≤ 0.015 min).`,
    });
  }

  // Test 2: Peak Area Integration Accuracy vs Analytical Integral (h * sigma * sqrt(2*pi))
  {
    const h = 250;
    const sigma = 0.15;
    const exactArea = h * sigma * Math.sqrt(2 * Math.PI); // 93.99856...
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 10,
      points: 2001, // dt = 0.005 min
      noiseSigma: 0,
      peaks: [{ mu: 5.0, height: h, sigmaLeft: sigma, sigmaRight: sigma }],
    });
    const proc = processChromatogram(makeRaw('val-area', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'none',
      integrationMethod: 'baseline-to-baseline',
    });
    const measuredArea = proc.peaks[0]?.area ?? 0;
    const relErr = (Math.abs(measuredArea - exactArea) / exactArea) * 100;
    results.push({
      id: 'val-integration',
      category: 'Peak Integration',
      nameEn: 'Analytical Gaussian Area Integration',
      nameAr: 'دقة تكامل المساحة مقارنة بالقيمة التحليلية',
      passed: proc.peaks.length === 1 && relErr < 1.5,
      expectedSummary: `Area = ${exactArea.toFixed(3)} pA·min`,
      measuredSummary: `Area = ${measuredArea.toFixed(3)} pA·min`,
      relativeErrorPercent: Number(relErr.toFixed(3)),
      details: `Exact integral A = h·σ·√(2π) = ${exactArea.toFixed(3)}. Trapezoidal error = ${relErr.toFixed(3)}% (tolerance < 1.5%).`,
    });
  }

  // Test 3: Asymmetric Least Squares Baseline Correction on Drifting Curved Baseline
  {
    const h = 200;
    const sigma = 0.12;
    const exactArea = h * sigma * Math.sqrt(2 * Math.PI);
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 12,
      points: 1201,
      noiseSigma: 0.1,
      baselineFn: (t) => 20 + 2.5 * t + 0.18 * t * t,
      peaks: [{ mu: 6.0, height: h, sigmaLeft: sigma, sigmaRight: sigma }],
    });
    const proc = processChromatogram(makeRaw('val-baseline', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 7,
      baselineMethod: 'als',
      alsLambda: 1e5,
      alsP: 0.003,
    });
    const measuredArea = proc.peaks[0]?.area ?? 0;
    const relErr = (Math.abs(measuredArea - exactArea) / exactArea) * 100;
    results.push({
      id: 'val-baseline',
      category: 'Baseline Correction',
      nameEn: 'AsLS Baseline Subtraction on Quadratic Drift',
      nameAr: 'تصحيح خط الأساس المنحني بخوارزمية AsLS',
      passed: proc.peaks.length === 1 && proc.baselineDriftDetected && relErr < 5.0,
      expectedSummary: `Area ≈ ${exactArea.toFixed(2)}, Drift Detected = true`,
      measuredSummary: `Area = ${measuredArea.toFixed(2)}, Drift = ${proc.baselineDriftDetected}`,
      relativeErrorPercent: Number(relErr.toFixed(2)),
      details: `Quadratic baseline (20 + 2.5t + 0.18t²) subtracted with ${relErr.toFixed(2)}% area recovery error (tolerance < 5%).`,
    });
  }

  // Test 4: Resolution (Rs) & Theoretical Plates (N) Formula Verification
  {
    // Two equal Gaussians: mu1=4.0, mu2=4.8, sigma=0.1 -> FWHM = 0.235482 -> Rs = 1.18*(0.8)/(0.470964) = 2.0044
    const sigma = 0.1;
    const fwhm = 2.35482 * sigma;
    const expectedRs = (1.18 * (4.8 - 4.0)) / (2 * fwhm);
    const expectedN = 5.545 * Math.pow(4.0 / fwhm, 2);
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 9,
      points: 1801,
      noiseSigma: 0,
      peaks: [
        { mu: 4.0, height: 180, sigmaLeft: sigma, sigmaRight: sigma },
        { mu: 4.8, height: 180, sigmaLeft: sigma, sigmaRight: sigma },
      ],
    });
    const proc = processChromatogram(makeRaw('val-res', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'none',
    });
    const measuredRs = proc.resolutions[0]?.resolution ?? 0;
    const measuredN = proc.peaks[0]?.theoreticalPlates ?? 0;
    const relErrRs = (Math.abs(measuredRs - expectedRs) / expectedRs) * 100;
    const relErrN = (Math.abs(measuredN - expectedN) / expectedN) * 100;
    results.push({
      id: 'val-resolution',
      category: 'Resolution & Efficiency',
      nameEn: 'USP Resolution (Rs) & Theoretical Plates (N)',
      nameAr: 'دقة حساب الفصل (Rs) وعدد الأطباق النظرية (N)',
      passed: proc.resolutions.length === 1 && relErrRs < 2.0 && relErrN < 3.0,
      expectedSummary: `Rs = ${expectedRs.toFixed(2)}, N = ${Math.round(expectedN)}`,
      measuredSummary: `Rs = ${measuredRs.toFixed(2)}, N = ${Math.round(measuredN)}`,
      relativeErrorPercent: Number(Math.max(relErrRs, relErrN).toFixed(2)),
      details: `Rs error = ${relErrRs.toFixed(2)}%, N error = ${relErrN.toFixed(2)}% (tolerance < 3%).`,
    });
  }

  // Test 5: Quantitative Calibration Curve & Unknown Recovery
  {
    const cal = computeCalibration(
      [
        { id: '1', label: '10', concentration: 10, response: 25.5, enabled: true },
        { id: '2', label: '20', concentration: 20, response: 50.5, enabled: true },
        { id: '3', label: '40', concentration: 40, response: 100.5, enabled: true },
        { id: '4', label: '80', concentration: 80, response: 200.5, enabled: true },
      ],
      'external-standard',
      'none'
    );
    const unk = quantifyUnknowns(
      cal,
      [
        { id: '1', label: '10', concentration: 10, response: 25.5, enabled: true },
        { id: '4', label: '80', concentration: 80, response: 200.5, enabled: true },
      ],
      [{ id: 'u1', name: 'Test Unknown', response: 75.5, dilutionFactor: 2 }]
    );
    // True y = 2.5x + 0.5 -> for y=75.5, x=30 -> * dilution 2 = 60.0
    const conc = unk[0]?.calculatedConcentration ?? 0;
    const relErr = (Math.abs(conc - 60) / 60) * 100;
    results.push({
      id: 'val-calibration',
      category: 'Quantitative Analysis',
      nameEn: 'Linear Calibration Regression & Unknown Dilution',
      nameAr: 'دقة الانحدار الخطي للمعايرة وحساب التركيز المجهول',
      passed:
        Math.abs(cal.slope - 2.5) < 1e-6 &&
        Math.abs(cal.intercept - 0.5) < 1e-6 &&
        cal.rSquared > 0.99999 &&
        relErr < 0.01,
      expectedSummary: 'Slope = 2.5000, Intercept = 0.5000, Conc = 60.00',
      measuredSummary: `Slope = ${cal.slope.toFixed(4)}, Intercept = ${cal.intercept.toFixed(4)}, Conc = ${conc.toFixed(2)}`,
      relativeErrorPercent: Number(relErr.toFixed(4)),
      details: `R² = ${cal.rSquared.toFixed(6)}, unknown sample with 2× dilution recovered at ${conc.toFixed(4)}.`,
    });
  }

  // Test 6: Noise Robustness (Savitzky-Golay SNR Enhancement)
  {
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 10,
      points: 1001,
      noiseSigma: 2.5,
      seed: 99,
      peaks: [{ mu: 5.0, height: 80, sigmaLeft: 0.14, sigmaRight: 0.14 }],
    });
    const rawProc = processChromatogram(makeRaw('val-noise-raw', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'none',
    });
    const sgProc = processChromatogram(makeRaw('val-noise-sg', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 11,
      baselineMethod: 'none',
    });
    const snrImproved =
      (sgProc.peaks[0]?.snr ?? 0) > (rawProc.peaks[0]?.snr ?? 0) * 1.4 &&
      sgProc.peaks.length === 1;
    const rtErr = Math.abs((sgProc.peaks[0]?.retentionTime ?? 0) - 5.0);
    results.push({
      id: 'val-noise',
      category: 'Noise Handling',
      nameEn: 'Savitzky-Golay SNR Improvement Under High Noise',
      nameAr: 'تحسين نسبة الإشارة للضوضاء (SNR) بمرشح Savitzky-Golay',
      passed: snrImproved && rtErr < 0.05,
      expectedSummary: '1 peak at 5.00 min, SNR improved > 1.4×',
      measuredSummary: `SNR ${(rawProc.peaks[0]?.snr ?? 0).toFixed(1)} → ${(sgProc.peaks[0]?.snr ?? 0).toFixed(1)} (RT ${(sgProc.peaks[0]?.retentionTime ?? 0).toFixed(2)})`,
      relativeErrorPercent: Number(((rtErr / 5.0) * 100).toFixed(2)),
      details: `Noise RMS reduced from ${rawProc.noiseRms.toFixed(2)} to ${sgProc.noiseRms.toFixed(2)} while preserving peak position.`,
    });
  }

  // Test 7: Overlapping Peaks Detection & Reliability Warning
  {
    const trace = generateSyntheticTrace({
      tStart: 0,
      tEnd: 10,
      points: 1001,
      noiseSigma: 0.1,
      seed: 77,
      peaks: [
        { mu: 4.5, height: 150, sigmaLeft: 0.12, sigmaRight: 0.12 },
        { mu: 4.82, height: 130, sigmaLeft: 0.12, sigmaRight: 0.12 }, // Rs ~ 1.13
      ],
    });
    const proc = processChromatogram(makeRaw('val-overlap', trace.times, trace.signals), {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'savitzky-golay',
      smoothingWindow: 7,
      baselineMethod: 'als',
    });
    const hasOverlapWarning = proc.warnings.some((w) => w.code === 'PEAK_OVERLAP');
    const rs = proc.resolutions[0]?.resolution ?? 99;
    results.push({
      id: 'val-overlap',
      category: 'Overlapping Peaks',
      nameEn: 'Partial Overlap Detection & Warning Trigger (Rs < 1.5)',
      nameAr: 'اكتشاف القمم المتداخلة وإصدار تنبيه الموثوقية',
      passed: proc.peaks.length === 2 && rs < 1.5 && hasOverlapWarning,
      expectedSummary: '2 peaks resolved with Rs < 1.50 and PEAK_OVERLAP alert',
      measuredSummary: `${proc.peaks.length} peaks, Rs = ${rs.toFixed(2)}, Alert = ${hasOverlapWarning}`,
      relativeErrorPercent: Number((Math.abs(rs - 1.13) / 1.13 * 100).toFixed(2)),
      details: `Both co-eluting peaks detected with overlap ratio ${((proc.resolutions[0]?.overlapRatio ?? 0) * 100).toFixed(1)}% and reliability warning emitted.`,
    });
  }

  return results;
}
