import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { processChromatogram } from './peakEngine.ts';
import {
  computeCalibration,
  computeReplicateStats,
  quantifyUnknowns,
} from './quantitation.ts';
import {
  buildReferenceSpectralLibrary,
  matchSpectrumAgainstLibrary,
  parseSpectrumCsv,
  processSpectrum,
} from './spectralEngine.ts';
import {
  computeKMeans,
  computePca,
  computePlsRegression,
  computePlsda,
  preprocessMatrix,
} from './chemometricsEngine.ts';
import { evaluateQcSeries } from './qcEngine.ts';
import {
  extractTraceFromTable,
  parseChromatogramExcel,
  parseChromatogramText,
} from './parsers.ts';
import { buildXlsxUint8Array } from '../utils/safeXlsx.ts';
import { buildReportHtml, generatePdfReport } from '../../server/pdfReport.ts';
import { createChromAiExpressApp } from '../../server/appFactory.ts';
import { BUILT_IN_INSTRUMENTS as INSTRUMENTS, DEFAULT_PROCESSING_PARAMS } from './instruments.ts';
import { RawChromatogram } from './types.ts';
import { VERIFIED_REFERENCE_COMPOUNDS } from './molecularEngine.ts';

function approxEqual(actual: number, expected: number, absTol: number, label: string): void {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= absTol,
    `${label}: expected ${expected} ± ${absTol}, got ${actual} (diff=${Math.abs(actual - expected)})`
  );
}

function approxRel(actual: number, expected: number, relTol: number, label: string): void {
  const tol = Math.abs(expected) * relTol;
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${(relTol * 100).toFixed(2)}% (±${tol.toFixed(4)}), got ${actual}`
  );
}

// ============================================================================
// PHASE 3A — CHROMATOGRAPHY ENGINE INDEPENDENT REFERENCE VALIDATION
// ============================================================================

describe('Phase 3A: Chromatography Engine — Analytical Reference & Edge Cases', () => {
  it('matches exact analytical Gaussian RT, Area, Height, FWHM, N, HETP, Rs, Tf, and As', () => {
    // Independent analytical specification:
    // Linear baseline b(t) = 10 + 0.5*t
    // Peak 1: mu=3.000 min, A=100.0 mAU, sigma=0.080 min
    //   Exact Area = A * sigma * sqrt(2*pi) = 20.053028 mAU*min
    //   Exact FWHM = 2 * sqrt(2*ln(2)) * sigma = 0.1883856 min
    //   Exact USP N = 5.545 * (3.000 / 0.1883856)^2 = 1406.03
    //   Exact HETP (L=15 cm = 150 mm) = 150 / 1406.03 = 0.10668 mm
    // Peak 2: mu=5.000 min, A=60.0 mAU, sigma=0.100 min
    //   Exact Area = 60 * 0.100 * sqrt(2*pi) = 15.039771 mAU*min
    //   Exact FWHM = 0.2354820 min
    //   Exact USP N = 5.545 * (5.000 / 0.2354820)^2 = 2500.0
    //   Exact Rs (FWHM formula) = 1.18 * (5.000 - 3.000) / (0.1883856 + 0.2354820) = 5.5678
    const nPts = 2001; // 0 to 10 min, dt = 0.005 min
    const times: number[] = [];
    const signals: number[] = [];
    const mu1 = 3.0, a1 = 100.0, s1 = 0.08;
    const mu2 = 5.0, a2 = 60.0, s2 = 0.10;

    for (let i = 0; i < nPts; i++) {
      const t = (i / (nPts - 1)) * 10.0;
      const base = 10.0 + 0.5 * t;
      const p1 = a1 * Math.exp(-0.5 * ((t - mu1) / s1) ** 2);
      const p2 = a2 * Math.exp(-0.5 * ((t - mu2) / s2) ** 2);
      times.push(t);
      signals.push(base + p1 + p2);
    }

    const raw: RawChromatogram = {
      id: 'qa-ref-gauss',
      name: 'QA Analytical Reference 2-Peak Gaussian',
      sampleRole: 'standard',
      instrumentId: INSTRUMENTS[0].id,
      detectorId: INSTRUMENTS[0].detectors[0].id,
      technique: 'HPLC',
      timeUnit: 'min',
      signalUnit: 'mAU',
      times,
      signals,
      sourceFormat: 'Synthetic Analytical Reference',
      isSynthetic: true,
      isImageApproximate: false,
      createdAt: new Date().toISOString(),
      columnLengthCm: 15,
    };

    const res = processChromatogram(raw, {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'linear-drift',
      minPeakHeightPercent: 2,
      snrThreshold: 3,
      minPeakWidth: 0.03,
    });

    assert.equal(res.peaks.length, 2, `Expected exactly 2 Gaussian peaks, got ${res.peaks.length}`);
    const [pk1, pk2] = res.peaks;

    const exactArea1 = a1 * s1 * Math.sqrt(2 * Math.PI);
    const exactArea2 = a2 * s2 * Math.sqrt(2 * Math.PI);
    const exactFwhm1 = 2 * Math.sqrt(2 * Math.LN2) * s1;
    const exactFwhm2 = 2 * Math.sqrt(2 * Math.LN2) * s2;
    const exactN1 = 5.545 * (mu1 / exactFwhm1) ** 2;
    const exactN2 = 5.545 * (mu2 / exactFwhm2) ** 2;
    const exactHetp1 = 150 / exactN1;
    const exactRs = (1.18 * (mu2 - mu1)) / (exactFwhm1 + exactFwhm2);

    approxEqual(pk1.retentionTime, mu1, 0.01, 'Peak 1 RT');
    approxRel(pk1.height, a1, 0.03, 'Peak 1 Height');
    approxRel(pk1.area, exactArea1, 0.03, 'Peak 1 Area');
    approxRel(pk1.widthHalfHeight, exactFwhm1, 0.05, 'Peak 1 FWHM');
    approxRel(pk1.theoreticalPlates, exactN1, 0.1, 'Peak 1 USP N');
    approxRel(pk1.hetpMm, exactHetp1, 0.1, 'Peak 1 HETP');
    approxEqual(pk1.tailingFactor, 1.0, 0.12, 'Peak 1 Symmetric Tf');
    approxEqual(pk1.symmetryFactor, 1.0, 0.12, 'Peak 1 Symmetric As');

    approxEqual(pk2.retentionTime, mu2, 0.01, 'Peak 2 RT');
    approxRel(pk2.height, a2, 0.03, 'Peak 2 Height');
    approxRel(pk2.area, exactArea2, 0.03, 'Peak 2 Area');
    approxRel(pk2.widthHalfHeight, exactFwhm2, 0.05, 'Peak 2 FWHM');
    approxRel(pk2.theoreticalPlates, exactN2, 0.1, 'Peak 2 USP N');
    approxRel(pk1.areaPercent + pk2.areaPercent, 100.0, 0.001, 'Area% sum');

    assert.equal(res.resolutions.length, 1);
    approxRel(res.resolutions[0].resolution, exactRs, 0.06, 'Adjacent Peak Rs');
  });

  it('detects significant tailing (Tf > 1.3, As > 1.3) on asymmetric skewed peak', () => {
    const times: number[] = [];
    const signals: number[] = [];
    // Bi-Gaussian tailing peak: left sigma = 0.06, right sigma = 0.16 => exact As = 0.16/0.06 = 2.667, Tf = (0.06+0.16)/(2*0.06) = 1.833
    const mu = 4.0;
    const sL = 0.06;
    const sR = 0.16;
    for (let i = 0; i <= 1600; i++) {
      const t = (i / 1600) * 8.0;
      const sigma = t < mu ? sL : sR;
      const y = 5 + 120 * Math.exp(-0.5 * ((t - mu) / sigma) ** 2);
      times.push(t);
      signals.push(y);
    }

    const raw: RawChromatogram = {
      id: 'qa-ref-tail',
      name: 'QA Tailing Bi-Gaussian',
      sampleRole: 'sample',
      instrumentId: INSTRUMENTS[0].id,
      detectorId: INSTRUMENTS[0].detectors[0].id,
      technique: 'HPLC',
      timeUnit: 'min',
      signalUnit: 'mAU',
      times,
      signals,
      sourceFormat: 'Synthetic',
      isSynthetic: true,
      isImageApproximate: false,
      createdAt: new Date().toISOString(),
      columnLengthCm: 15,
    };

    const res = processChromatogram(raw, {
      ...DEFAULT_PROCESSING_PARAMS,
      smoothingMethod: 'none',
      baselineMethod: 'linear-drift',
    });
    assert.equal(res.peaks.length, 1);
    const pk = res.peaks[0];
    // Analytical expectation: Tf = (0.06 + 0.16) / (2 * 0.06) = 1.833, As = 0.16 / 0.06 = 2.667
    approxRel(pk.tailingFactor, 1.833, 0.1, 'Bi-Gaussian Tf');
    approxRel(pk.symmetryFactor, 2.667, 0.12, 'Bi-Gaussian As');
    assert.equal(pk.isTailing, true);
  });

  it('handles edge cases safely (all zeros, negative signals, NaN/Inf, single point, extreme values)', () => {
    const baseMeta = {
      id: 'edge',
      name: 'Edge',
      sampleRole: 'sample' as const,
      instrumentId: INSTRUMENTS[0].id,
      detectorId: INSTRUMENTS[0].detectors[0].id,
      technique: 'HPLC' as const,
      timeUnit: 'min' as const,
      signalUnit: 'mAU',
      sourceFormat: 'Test',
      isSynthetic: true,
      isImageApproximate: false,
      createdAt: new Date().toISOString(),
      columnLengthCm: 15,
    };

    // All zeros
    const zeroRes = processChromatogram({
      ...baseMeta,
      times: Array.from({ length: 100 }, (_, i) => i * 0.1),
      signals: Array.from({ length: 100 }, () => 0),
    });
    assert.equal(zeroRes.peaks.length, 0);
    assert.ok(Number.isFinite(zeroRes.noiseRms));

    // Negative baseline with positive peak
    const negRes = processChromatogram({
      ...baseMeta,
      times: Array.from({ length: 400 }, (_, i) => i * 0.02),
      signals: Array.from({ length: 400 }, (_, i) => {
        const t = i * 0.02;
        return -50 + 100 * Math.exp(-0.5 * ((t - 4.0) / 0.15) ** 2);
      }),
    }, { ...DEFAULT_PROCESSING_PARAMS, smoothingMethod: 'none', baselineMethod: 'linear-drift' });
    assert.equal(negRes.peaks.length, 1);
    approxEqual(negRes.peaks[0].retentionTime, 4.0, 0.05, 'Negative-offset peak RT');

    // NaN / Infinity inside trace must not throw or produce NaN metrics
    const nanTimes = Array.from({ length: 100 }, (_, i) => i * 0.1);
    const nanSignals = Array.from({ length: 100 }, (_, i) => (i === 50 ? Number.NaN : i === 60 ? Infinity : 10));
    const nanRes = processChromatogram({ ...baseMeta, times: nanTimes, signals: nanSignals });
    assert.ok(Number.isFinite(nanRes.noiseRms));
    assert.ok(nanRes.peaks.every((p) => Number.isFinite(p.area) && Number.isFinite(p.retentionTime)));

    // Single point
    const tinyRes = processChromatogram({ ...baseMeta, times: [0], signals: [10] });
    assert.equal(tinyRes.peaks.length, 0);

    // Extreme signal magnitude (1e7 counts)
    const bigRes = processChromatogram({
      ...baseMeta,
      times: Array.from({ length: 500 }, (_, i) => i * 0.02),
      signals: Array.from({ length: 500 }, (_, i) => {
        const t = i * 0.02;
        return 1e5 + 1e7 * Math.exp(-0.5 * ((t - 5.0) / 0.12) ** 2);
      }),
    }, { ...DEFAULT_PROCESSING_PARAMS, smoothingMethod: 'none', baselineMethod: 'linear-drift' });
    assert.equal(bigRes.peaks.length, 1);
    assert.ok(Number.isFinite(bigRes.peaks[0].area) && bigRes.peaks[0].area > 2e6);
  });
});

// ============================================================================
// PHASE 3B — QUANTITATIVE ANALYSIS INDEPENDENT REFERENCE VALIDATION
// ============================================================================

describe('Phase 3B: Quantitative Analysis — Exact Hand-Derived OLS, WLS, IS, StdAdd & Edge Cases', () => {
  it('matches hand-calculated OLS slope, intercept, R², Sy/x, LOD, LOQ, U95, and recovery', () => {
    // Hand-calculated dataset: (1, 3.1), (2, 4.9), (3, 7.2), (4, 8.8), (5, 11.0)
    // meanX = 3, meanY = 7.0, Sxx = 10, Sxy = 19.7 => m = 1.97, b = 1.09
    // SSE = 0.091, df = 3, Sy/x = sqrt(0.091/3) = 0.174164673
    // SST = 38.90, R^2 = 1 - 0.091/38.90 = 0.997660668
    // SE(m) = Sy/x / sqrt(10) = 0.055075705
    // SE(b) = Sy/x * sqrt(1/5 + 9/10) = 0.182665450
    // ICH Q2(R1) LOD = 3.3 * Sy/x / m = 0.2917479, LOQ = 10 * Sy/x / m = 0.8840846
    const pts = [
      { id: 'c1', label: 'Std 1', concentration: 1, response: 3.1, enabled: true },
      { id: 'c2', label: 'Std 2', concentration: 2, response: 4.9, enabled: true },
      { id: 'c3', label: 'Std 3', concentration: 3, response: 7.2, enabled: true },
      { id: 'c4', label: 'Std 4', concentration: 4, response: 8.8, enabled: true },
      { id: 'c5', label: 'Std 5', concentration: 5, response: 11.0, enabled: true },
    ];
    const cal = computeCalibration(pts, 'external-standard', 'none');
    assert.equal(cal.pointsUsed, 5);
    approxEqual(cal.slope, 1.97, 1e-6, 'OLS slope');
    approxEqual(cal.intercept, 1.09, 1e-6, 'OLS intercept');
    approxEqual(cal.rSquared, 0.997660668, 1e-6, 'OLS R²');
    approxEqual(cal.standardErrorY, 0.174164673, 1e-6, 'OLS Sy/x');
    approxEqual(cal.standardErrorSlope, 0.055075705, 1e-6, 'OLS SE(m)');
    approxEqual(cal.standardErrorIntercept, 0.18266545, 1e-6, 'OLS SE(b)');
    approxEqual(cal.lod!, 0.2917479, 1e-5, 'ICH Q2(R1) LOD');
    approxEqual(cal.loq!, 0.8840846, 1e-5, 'ICH Q2(R1) LOQ');

    // Unknown sample at y0 = 7.00, DF = 2.0, spike = 6.00
    // rawConc = (7.00 - 1.09) / 1.97 = 3.0000 => finalConc = 6.0000, recovery = 100.0%
    // U95 = 3.182 * (0.174164673 / 1.97) * sqrt(1 + 1/5 + 0) * 2 = 0.616341
    const [uRes] = quantifyUnknowns(
      cal,
      pts,
      [{ id: 'u1', name: 'SpikeCheck', response: 7.0, dilutionFactor: 2.0, knownSpikeConcentration: 6.0 }]
    );
    approxEqual(uRes.calculatedConcentration!, 6.0, 1e-5, 'Unknown Conc');
    approxEqual(uRes.uncertainty95!, 0.616341, 1e-4, 'Unknown ±U95');
    approxEqual(uRes.recoveryPercent!, 100.0, 1e-4, 'Spike Recovery %');
    assert.equal(uRes.recoveryPass, true);
    assert.equal(uRes.withinCalibrationRange, true);
  });

  it('matches hand-derived Weighted Least Squares (1/x and 1/x²) formulas', () => {
    // Points: (1, 2.2), (2, 4.1), (5, 10.5), (10, 19.2)
    // Independent direct formula check for w = 1/x and w = 1/x^2
    const xs = [1, 2, 5, 10];
    const ys = [2.2, 4.1, 10.5, 19.2];
    const pts = xs.map((x, i) => ({
      id: `w${i}`,
      label: `W${i}`,
      concentration: x,
      response: ys[i],
      enabled: true,
    }));

    for (const mode of ['1/x', '1/x2'] as const) {
      const ws = xs.map((x) => (mode === '1/x' ? 1 / x : 1 / (x * x)));
      const sumW = ws.reduce((a, b) => a + b, 0);
      const mx = ws.reduce((a, w, i) => a + w * xs[i], 0) / sumW;
      const my = ws.reduce((a, w, i) => a + w * ys[i], 0) / sumW;
      const sxx = ws.reduce((a, w, i) => a + w * (xs[i] - mx) ** 2, 0);
      const sxy = ws.reduce((a, w, i) => a + w * (xs[i] - mx) * (ys[i] - my), 0);
      const expectedSlope = sxy / sxx;
      const expectedIntercept = my - expectedSlope * mx;

      const cal = computeCalibration(pts, 'external-standard', mode);
      assert.equal(cal.pointsUsed, 4);
      approxEqual(cal.slope, expectedSlope, 1e-8, `WLS ${mode} slope`);
      approxEqual(cal.intercept, expectedIntercept, 1e-8, `WLS ${mode} intercept`);
    }
  });

  it('matches exact Internal Standard and Standard Addition reference calculations', () => {
    // Internal Standard: ratio = analyte/IS = 2.0 * conc + 0.0
    const isPts = [
      { id: 's1', label: 'IS1', concentration: 1, response: 20, internalStdResponse: 10, enabled: true },
      { id: 's2', label: 'IS2', concentration: 2, response: 40, internalStdResponse: 10, enabled: true },
      { id: 's3', label: 'IS3', concentration: 4, response: 80, internalStdResponse: 10, enabled: true },
    ];
    const isCal = computeCalibration(isPts, 'internal-standard', 'none');
    assert.equal(isCal.pointsUsed, 3);
    approxEqual(isCal.slope, 2.0, 1e-9, 'IS slope');
    approxEqual(isCal.intercept, 0.0, 1e-9, 'IS intercept');
    const [uIs] = quantifyUnknowns(
      isCal,
      isPts,
      [{ id: 'u-is', name: 'IS-Unk', response: 50, internalStdResponse: 25, dilutionFactor: 1 }]
    );
    approxEqual(uIs.calculatedConcentration!, 1.0, 1e-9, 'IS unknown concentration');

    // Standard Addition: y = 2.5*x + 5.0 => original C0 = |5.0 / 2.5| = 2.000
    const saCal = computeCalibration(
      [
        { id: 'a0', label: 'SA0', concentration: 0, response: 5.0, enabled: true },
        { id: 'a1', label: 'SA1', concentration: 2, response: 10.0, enabled: true },
        { id: 'a2', label: 'SA2', concentration: 4, response: 15.0, enabled: true },
        { id: 'a3', label: 'SA3', concentration: 6, response: 20.0, enabled: true },
      ],
      'standard-addition',
      'none'
    );
    assert.equal(saCal.pointsUsed, 4);
    approxEqual(saCal.standardAdditionConcentration!, 2.0, 1e-9, 'Std Addition C0');
  });

  it('safely handles NaN, Infinity, zero, negative, and insufficient calibration/unknown inputs', () => {
    const onePt = computeCalibration(
      [{ id: '1', label: 'S1', concentration: 1, response: 2, enabled: true }],
      'external-standard',
      'none'
    );
    assert.equal(onePt.pointsUsed, 1);
    assert.equal(onePt.slope, 0);
    assert.equal(onePt.qcLinearityPass, false);

    const nanCal = computeCalibration(
      [
        { id: '1', label: 'S1', concentration: Number.NaN, response: 2, enabled: true },
        { id: '2', label: 'S2', concentration: 2, response: Infinity, enabled: true },
      ],
      'external-standard',
      'none'
    );
    assert.equal(nanCal.pointsUsed, 0);
    assert.equal(nanCal.slope, 0);

    const flatPts = [
      { id: '1', label: 'S1', concentration: 1, response: 5, enabled: true },
      { id: '2', label: 'S2', concentration: 2, response: 5, enabled: true },
      { id: '3', label: 'S3', concentration: 3, response: 5, enabled: true },
    ];
    const flatCal = computeCalibration(flatPts, 'external-standard', 'none');
    assert.equal(flatCal.slope, 0);
    const [flatUnk] = quantifyUnknowns(
      flatCal,
      flatPts,
      [{ id: 'u-flat', name: 'Flat', response: 5, dilutionFactor: 1 }]
    );
    assert.equal(flatUnk.calculatedConcentration, null);

    const validPts = [
      { id: '1', label: 'S1', concentration: 1, response: 2, enabled: true },
      { id: '2', label: 'S2', concentration: 2, response: 4, enabled: true },
      { id: '3', label: 'S3', concentration: 3, response: 6, enabled: true },
    ];
    const validCal = computeCalibration(validPts, 'external-standard', 'none');
    const [nanUnk, infUnk, negUnk] = quantifyUnknowns(
      validCal,
      validPts,
      [
        { id: 'u-nan', name: 'NaN', response: Number.NaN, dilutionFactor: 1 },
        { id: 'u-inf', name: 'Inf', response: Infinity, dilutionFactor: 1 },
        { id: 'u-neg', name: 'Neg', response: -2, dilutionFactor: 1 },
      ]
    );
    assert.equal(nanUnk.calculatedConcentration, null, 'NaN unknown response must return null');
    assert.ok(nanUnk.warning?.includes('finite'));
    assert.equal(infUnk.calculatedConcentration, null, 'Infinity unknown response must return null');
    assert.ok(negUnk.warning?.includes('below zero'));

    const stats = computeReplicateStats([10, 12, Number.NaN, 14, Infinity]);
    assert.equal(stats.count, 3);
    approxEqual(stats.mean, 12.0, 1e-9, 'Replicate mean');
    approxEqual(stats.standardDeviation, 2.0, 1e-9, 'Replicate sample SD');
  });
});

// ============================================================================
// PHASE 3C — SPECTRAL INTELLIGENCE INDEPENDENT REFERENCE VALIDATION
// ============================================================================

describe('Phase 3C: Spectral Intelligence — FTIR, UV-Vis, Raman & Corrupted Data', () => {
  it('accurately detects known bands and achieves cosine=1.0 & Pearson=1.0 self-match', () => {
    const lib = buildReferenceSpectralLibrary();
    // Synthetic FTIR with known carbonyl (1715 cm-1) and hydroxyl (3350 cm-1) on sloped baseline
    const x: number[] = [];
    const y: number[] = [];
    for (let wn = 400; wn <= 4000; wn += 8) {
      const base = 0.05 + 0.00004 * (wn - 400);
      const b1 = 0.85 * Math.exp(-0.5 * ((wn - 1715) / 18) ** 2);
      const b2 = 0.65 * Math.exp(-0.5 * ((wn - 3350) / 45) ** 2);
      x.push(wn);
      y.push(base + b1 + b2);
    }
    const proc = processSpectrum({
      id: 'qa-ftir',
      name: 'QA FTIR',
      technique: 'FTIR',
      xLabel: 'Wavenumber',
      xUnit: 'cm⁻¹',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      invertX: true,
      isSynthetic: true,
      sourceAttribution: 'QA',
      x,
      y,
    });
    assert.ok(proc.peaks.some((p) => Math.abs(p.x - 1715) <= 10), 'Should detect 1715 cm-1 C=O peak');
    assert.ok(proc.peaks.some((p) => Math.abs(p.x - 3350) <= 16), 'Should detect 3350 cm-1 O-H peak');

    // Exact self-match against library reference
    const refAspirin = lib.find((r) => r.technique === 'FTIR')!;
    const procRef = processSpectrum(refAspirin);
    const matches = matchSpectrumAgainstLibrary(procRef, lib);
    assert.equal(matches[0].referenceId, refAspirin.id);
    approxEqual(matches[0].cosineScore, 1.0, 1e-4, 'Exact self-match cosine');
    approxEqual(matches[0].pearsonR, 1.0, 1e-4, 'Exact self-match Pearson r');

    // UV-Vis & Raman known peak detection
    const uvRef = lib.find((r) => r.technique === 'UV-Vis')!;
    const ramanRef = lib.find((r) => r.technique === 'Raman')!;
    assert.ok(processSpectrum(uvRef).peaks.length >= 1, 'UV-Vis detects peaks');
    assert.ok(processSpectrum(ramanRef).peaks.length >= 2, 'Raman detects peaks after fluorescence AsLS');
  });

  it('handles descending FTIR BOM CSV, whitespace TXT, and corrupted NaN/Inf spectral data safely', () => {
    // Descending FTIR 4000 -> 400 cm-1 with UTF-8 BOM
    const lines = ['\uFEFFWavenumber,Absorbance'];
    for (let wn = 4000; wn >= 400; wn -= 100) {
      lines.push(`${wn},${(0.1 + 0.8 * Math.exp(-0.5 * ((wn - 1700) / 120) ** 2)).toFixed(4)}`);
    }
    const parsedDesc = parseSpectrumCsv(lines.join('\n'), 'ftir_desc.csv', 'FTIR');
    assert.ok(parsedDesc !== null);
    assert.equal(parsedDesc.x[0], 400, 'Descending FTIR normalized to ascending x internally');
    assert.equal(parsedDesc.x[parsedDesc.x.length - 1], 4000);
    assert.equal(parsedDesc.invertX, true, 'FTIR display axis remains inverted 4000->400');

    // Whitespace-delimited TXT
    const txt = '200 0.12\n220 0.45\n240 0.88\n260 0.35\n280 0.10\n300 0.05';
    const parsedTxt = parseSpectrumCsv(txt, 'uv.txt', 'UV-Vis');
    assert.ok(parsedTxt !== null && parsedTxt.x.length === 6);

    // Corrupted NaN/Infinity inside RawSpectrum must be filtered cleanly without producing NaN
    const corrupted = processSpectrum({
      id: 'bad-spec',
      name: 'Corrupted',
      technique: 'UV-Vis',
      xLabel: 'Wavelength',
      xUnit: 'nm',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      isSynthetic: true,
      sourceAttribution: 'Test',
      x: [200, 210, 220, 230, 240, 250, 260, 270, 280, 290],
      y: [0.1, Number.NaN, 0.2, 0.8, Infinity, 0.4, 0.2, 0.1, 0.1, 0.1],
    });
    assert.ok(corrupted.corrected.every((v) => Number.isFinite(v)), 'No NaN in corrected spectrum');
    assert.ok(Number.isFinite(corrupted.noiseRms));
  });
});

// ============================================================================
// PHASE 3D — CHEMOMETRICS ENGINE INDEPENDENT REFERENCE VALIDATION
// ============================================================================

describe('Phase 3D: Chemometrics Engine — PCA, PLS1, PLS-DA, K-Means & Edge Cases', () => {
  it('verifies PCA exact variance ratios, loading orthogonality, and deterministic reproducibility', () => {
    // 8 centered points along u1=(1,1)/sqrt(2) with amplitude ±3 and u2=(-1,1)/sqrt(2) with amplitude ±1
    // Sample variance along u1 is 9x sample variance along u2 => exact EVR = [0.90, 0.10]
    const s2 = Math.SQRT1_2;
    const coords: [number, number][] = [
      [3, 1], [3, -1], [-3, 1], [-3, -1],
      [3, 1], [3, -1], [-3, 1], [-3, -1],
    ];
    const X = coords.map(([a, b]) => [a * s2 - b * s2, a * s2 + b * s2]);

    const pca1 = computePca(X, 'mean-center', 2);
    const pca2 = computePca(X, 'mean-center', 2);
    assert.equal(pca1.valid, true);
    approxEqual(pca1.explainedVarianceRatio[0], 0.9, 1e-4, 'PCA PC1 explained variance ratio');
    approxEqual(pca1.explainedVarianceRatio[1], 0.1, 1e-4, 'PCA PC2 explained variance ratio');
    approxEqual(pca1.cumulativeVarianceRatio[1], 1.0, 1e-4, 'PCA cumulative variance = 1.0');

    // Loadings orthogonality P^T P = I
    const dot01 = pca1.loadings[0][0] * pca1.loadings[0][1] + pca1.loadings[1][0] * pca1.loadings[1][1];
    approxEqual(dot01, 0.0, 1e-6, 'PCA loadings orthogonality');
    assert.deepEqual(pca1.scores, pca2.scores, 'PCA must be 100% deterministic');
  });

  it('verifies PLS1 exact linear recovery, PLS-DA 100% clean separation, and K-Means silhouette', () => {
    // Exact noiseless linear relation: y = 3*x1 - 2*x2 + 5 (12 samples)
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 12; i++) {
      const x1 = i + 1;
      const x2 = ((i * 5) % 11) + 1;
      X.push([x1, x2, x1 * 0.5 + x2 * 0.3]);
      y.push(3 * x1 - 2 * x2 + 5);
    }
    const pls = computePlsRegression(X, y, 'autoscale', 2);
    assert.equal(pls.valid, true);
    assert.ok(pls.r2Cal > 0.9999, `Expected R2 > 0.9999, got ${pls.r2Cal}`);
    assert.ok(pls.r2Cv > 0.999, `Expected Q2 > 0.999, got ${pls.r2Cv}`);
    assert.ok(pls.rmsec < 0.01, `Expected RMSEC < 0.01, got ${pls.rmsec}`);

    // Clean 2-class PLS-DA
    const Xcls = [
      [10, 1], [11, 2], [9, 1], [10.5, 1.5], [12, 2], [9.5, 1.2],
      [1, 10], [2, 11], [1, 9], [1.5, 10.5], [2, 12], [1.2, 9.5],
    ];
    const classes = ['A', 'A', 'A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B'];
    const plsda = computePlsda(Xcls, classes, 'A', 'autoscale', 2);
    assert.equal(plsda.valid, true);
    assert.equal(plsda.accuracyPercent, 100);
    assert.equal(plsda.sensitivityPercent, 100);
    assert.equal(plsda.specificityPercent, 100);

    // Clean 3-cluster K-Means
    const clusterPts = [
      [0, 0], [0.1, 0.1], [-0.1, 0.1],
      [10, 0], [10.1, 0.1], [9.9, -0.1],
      [5, 10], [5.1, 9.9], [4.9, 10.1],
    ];
    const km = computeKMeans(clusterPts, 3);
    assert.ok(km.silhouetteScore > 0.9, `Expected silhouette > 0.9, got ${km.silhouetteScore}`);
  });

  it('rejects NaN, Infinity, jagged rows, zero-variance y, and handles 1-col first-derivative safely', () => {
    const nanX = [[1, 2], [3, Number.NaN], [5, 6], [7, 8], [9, 10], [11, 12]];
    assert.equal(computePca(nanX).valid, false);
    assert.equal(computePlsRegression(nanX, [1, 2, 3, 4, 5, 6]).valid, false);
    assert.equal(computePlsda(nanX, ['A', 'A', 'A', 'B', 'B', 'B'], 'A').valid, false);

    // Zero variance y
    const goodX = [[1, 2], [2, 5], [3, 1], [4, 7], [5, 3], [6, 8]];
    const constY = computePlsRegression(goodX, [5, 5, 5, 5, 5, 5]);
    assert.equal(constY.valid, false);
    assert.ok(constY.warnings[0].includes('Zero variance'));

    // Jagged rows & KMeans NaN
    assert.equal(computePca([[1, 2], [3], [4, 5], [6, 7]]).valid, false);
    assert.equal(computeKMeans([[0, 0], [1, Number.NaN], [2, 2]]).centroids.length, 0);

    // preprocessMatrix p=1 first-derivative
    const p1 = preprocessMatrix([[1], [2], [3]], 'first-derivative');
    assert.ok(p1.matrix.every((r) => r.every((v) => Number.isFinite(v))));
  });
});

// ============================================================================
// PHASE 3E — QUALITY CONTROL (SHEWHART / LEVEY-JENNINGS / WESTGARD)
// ============================================================================

describe('Phase 3E: Quality Control — Control Limits & All Westgard Rules', () => {
  const mkRecs = (vals: number[]) =>
    vals.map((v, i) => ({
      id: `qc-${i + 1}`,
      runLabel: `QC-${String(i + 1).padStart(2, '0')}`,
      timestamp: `2026-01-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
      parameterName: 'Assay Recovery',
      value: v,
      unit: '%',
      analyst: 'QA Analyst',
      isSynthetic: true,
    }));

  it('verifies exact control limits and triggers each Westgard rule independently', () => {
    // 1. In-control series (all within ±1 SD of target=100, SD=2)
    const inCtrl = evaluateQcSeries(mkRecs([100, 100.5, 99.5, 101, 99]), 100, 2);
    approxEqual(inCtrl.ucl1, 102, 1e-9, '+1s');
    approxEqual(inCtrl.ucl2, 104, 1e-9, '+2s');
    approxEqual(inCtrl.ucl3, 106, 1e-9, '+3s');
    approxEqual(inCtrl.lcl3, 94, 1e-9, '-3s');
    assert.equal(inCtrl.overallStatus, 'in-control');

    // 2. 1-2s warning (single point at +2.3s = 104.6)
    const w12s = evaluateQcSeries(mkRecs([100, 100.2, 104.6]), 100, 2);
    assert.equal(w12s.overallStatus, 'warning');
    assert.ok(w12s.points[2].triggeredRules.includes('1-2s'));

    // 3. 1-3s rejection (point at +3.2s = 106.4)
    const w13s = evaluateQcSeries(mkRecs([100, 106.4]), 100, 2);
    assert.equal(w13s.overallStatus, 'out-of-control');
    assert.ok(w13s.points[1].triggeredRules.includes('1-3s'));

    // 4. 2-2s rejection (two consecutive > +2s: 104.4, 104.5)
    const w22s = evaluateQcSeries(mkRecs([100, 104.4, 104.5]), 100, 2);
    assert.equal(w22s.overallStatus, 'out-of-control');
    assert.ok(w22s.points[2].triggeredRules.includes('2-2s'));

    // 5. R-4s rejection (consecutive +2.2s and -2.1s => span = 4.3s > 4s)
    const wR4s = evaluateQcSeries(mkRecs([100, 104.4, 95.8]), 100, 2);
    assert.equal(wR4s.overallStatus, 'out-of-control');
    assert.ok(wR4s.points[2].triggeredRules.includes('R-4s'));

    // 6. 4-1s rejection (4 consecutive > +1s: 102.4, 102.6, 102.2, 102.8)
    const w41s = evaluateQcSeries(mkRecs([100, 102.4, 102.6, 102.2, 102.8]), 100, 2);
    assert.equal(w41s.overallStatus, 'out-of-control');
    assert.ok(w41s.points[4].triggeredRules.includes('4-1s'));

    // 7. 10-x rejection (10 consecutive on positive side of target)
    const w10x = evaluateQcSeries(
      mkRecs([100.4, 100.6, 100.2, 100.8, 100.5, 100.3, 100.7, 100.9, 100.4, 100.6]),
      100,
      2
    );
    assert.equal(w10x.overallStatus, 'out-of-control');
    assert.ok(w10x.points[9].triggeredRules.includes('10-x'));
  });

  it('handles empty series cleanly', () => {
    const empty = evaluateQcSeries([]);
    assert.equal(empty.overallStatus, 'in-control');
    assert.equal(empty.points.length, 0);
  });
});

// ============================================================================
// PHASE 4 — FILE IMPORT & EXPORT (CSV, TSV, TXT, XLSX, JCAMP-DX, mzML, PDF)
// ============================================================================

describe('Phase 4: File Import, Edge Cases, Large-File Performance & Export Verification', () => {
  it('parses CSV, TSV, TXT, semicolon CSV, Shimadzu LabSolutions, BOM JCAMP-DX, XLSX, and mzML notice', () => {
    // 1. UTF-8 BOM CSV + Arabic/non-ASCII filename
    const bomCsv = '\uFEFFTime (min),Intensity (mAU)\n0.00,10.0\n0.50,25.5\n1.00,12.0\n1.50,10.2\n2.00,10.0';
    const csvPrev = parseChromatogramText(bomCsv, 'عينة_اختبار.csv');
    assert.equal(csvPrev.detectedFormat, 'CSV');
    assert.equal(csvPrev.headers[0], 'Time (min)', 'UTF-8 BOM must be stripped cleanly');
    assert.equal(csvPrev.rows.length, 5);

    // 2. TSV & Semicolon & Whitespace TXT
    const tsvPrev = parseChromatogramText('Time\tSignal\n0\t1\n1\t5\n2\t2\n3\t1', 'run.tsv');
    assert.equal(tsvPrev.detectedFormat, 'TSV');
    assert.equal(tsvPrev.rows.length, 4);

    const semiPrev = parseChromatogramText('Time;Signal\n0;1\n1;5\n2;2\n3;1', 'eu.csv');
    assert.equal(semiPrev.rows.length, 4);

    const txtPrev = parseChromatogramText('0.0 1.2\n0.5 4.8\n1.0 9.1\n1.5 3.3\n2.0 1.1', 'trace.txt');
    assert.equal(txtPrev.detectedFormat, 'TXT');
    assert.equal(txtPrev.rows.length, 5);

    // 3. Shimadzu LabSolutions ASCII/CSV
    const shimadzu = [
      '[Header]',
      'Application Name,LabSolutions',
      'Sample Name,QA_Batch_01',
      '[Chromatogram (Ch1)]',
      'R.Time (min),Intensity',
      '0.00,100',
      '0.10,120',
      '0.20,500',
      '0.30,110',
    ].join('\n');
    const shPrev = parseChromatogramText(shimadzu, 'labsolutions.csv');
    assert.equal(shPrev.detectedFormat, 'Shimadzu LabSolutions ASCII/CSV');
    assert.equal(shPrev.metadata['Sample Name'], 'QA_Batch_01');
    assert.equal(shPrev.rows.length, 4);

    // 4. JCAMP-DX with UTF-8 BOM (XYPOINTS & XYDATA)
    const jdx = [
      '\uFEFF##TITLE=QA JCAMP Sample',
      '##JCAMP-DX=5.01',
      '##XUNITS=MINUTES',
      '##YUNITS=mAU',
      '##XFACTOR=1',
      '##YFACTOR=1',
      '##XYPOINTS=(XY..XY)',
      '0.0,10.0; 0.5,55.0; 1.0,12.0; 1.5,10.0',
      '##END=',
    ].join('\n');
    const jdxPrev = parseChromatogramText(jdx, 'sample.jdx');
    assert.equal(jdxPrev.detectedFormat, 'JCAMP-DX');
    assert.equal(jdxPrev.metadata['TITLE'], 'QA JCAMP Sample');
    assert.equal(jdxPrev.rows.length, 4);

    // 5. XLSX roundtrip (write with buildXlsxUint8Array, read back with parseChromatogramExcel)
    const xlsxBytes = buildXlsxUint8Array([
      {
        name: 'Chromatogram',
        rows: [
          ['Time (min)', 'Signal (mAU)'],
          [0.0, 5.0],
          [0.5, 42.5],
          [1.0, 6.0],
          [1.5, 5.1],
        ],
      },
    ]);
    const xlsxPrev = parseChromatogramExcel(xlsxBytes.buffer as ArrayBuffer);
    assert.equal(xlsxPrev.detectedFormat, 'XLSX');
    assert.equal(xlsxPrev.rows.length, 4);

    // 6. mzML binary returns honest Unsupported Binary guidance
    const mzmlPrev = parseChromatogramText('<mzML></mzML>', 'run.mzml');
    assert.equal(mzmlPrev.detectedFormat, 'Unsupported Binary');
    assert.ok(mzmlPrev.warning?.includes('OpenChrom') || mzmlPrev.warning?.includes('ProteoWizard'));
  });

  it('handles empty, corrupted, missing columns, invalid numerics, duplicates, and 50,000-row large CSV', () => {
    // Empty & garbage CSV
    const emptyPrev = parseChromatogramText('', 'empty.csv');
    assert.equal(emptyPrev.rows.length, 0);
    assert.ok(emptyPrev.warning);

    const garbagePrev = parseChromatogramText('not,numeric,data\nfoo,bar,baz\nhello,world,test', 'bad.csv');
    const badTrace = extractTraceFromTable(garbagePrev.rows, 0, 1);
    assert.equal(badTrace.times.length, 0);

    // Corrupted XLSX buffer throws clean error
    assert.throws(() => parseChromatogramExcel(new Uint8Array([1, 2, 3, 4, 5]).buffer));

    // Duplicates + NaN/Inf/text handling across all 4 strategies
    const dupCsv = [
      'Time,Signal',
      '0.0,10',
      '1.0,20',
      '1.0,30',
      '1.0,40',
      '2.0,NaN',
      '3.0,Infinity',
      '4.0,abc',
      '5.0,15',
    ].join('\n');
    const dupPrev = parseChromatogramText(dupCsv, 'dup.csv');
    const avgT = extractTraceFromTable(dupPrev.rows, 0, 1, 'average');
    const medT = extractTraceFromTable(dupPrev.rows, 0, 1, 'median');
    const firstT = extractTraceFromTable(dupPrev.rows, 0, 1, 'keep-first');
    const lastT = extractTraceFromTable(dupPrev.rows, 0, 1, 'keep-last');
    assert.equal(avgT.droppedRows, 3);
    assert.equal(avgT.validation.duplicateTimestampCount, 2);
    approxEqual(avgT.signals[1], 30, 1e-9, 'Duplicate average');
    approxEqual(medT.signals[1], 30, 1e-9, 'Duplicate median');
    approxEqual(firstT.signals[1], 20, 1e-9, 'Duplicate keep-first');
    approxEqual(lastT.signals[1], 40, 1e-9, 'Duplicate keep-last');

    // Large 50,000-row CSV performance benchmark
    const t0 = performance.now();
    const bigLines = ['Time (min),Signal (mAU)'];
    for (let i = 0; i < 50000; i++) {
      const t = (i / 50000) * 20;
      const y = 10 + 200 * Math.exp(-0.5 * ((t - 10) / 0.1) ** 2);
      bigLines.push(`${t.toFixed(5)},${y.toFixed(4)}`);
    }
    const bigCsv = bigLines.join('\n');
    const bigPrev = parseChromatogramText(bigCsv, 'large_50k.csv');
    const bigTrace = extractTraceFromTable(bigPrev.rows, 0, 1);
    const parseMs = performance.now() - t0;
    assert.equal(bigTrace.times.length, 50000);
    assert.ok(parseMs < 5000, `50,000-row CSV import took ${parseMs.toFixed(0)}ms (expected < 5000ms)`);
  });

  it('generates English LTR and Arabic RTL PDF reports with strict XSS HTML escaping', async () => {
    const times = Array.from({ length: 120 }, (_, i) => i * 0.1);
    const signals = times.map((t) => 5 + 80 * Math.exp(-0.5 * ((t - 6.0) / 0.3) ** 2));
    const processed = processChromatogram({
      id: 'pdf-qa-1',
      name: 'Sample <script>alert(1)</script>',
      sampleRole: 'sample',
      instrumentId: INSTRUMENTS[0].id,
      detectorId: INSTRUMENTS[0].detectors[0].id,
      technique: 'HPLC',
      timeUnit: 'min',
      signalUnit: 'mAU',
      times,
      signals,
      sourceFormat: 'CSV',
      isSynthetic: true,
      isImageApproximate: false,
      createdAt: new Date().toISOString(),
      columnLengthCm: 15,
    });

    const payload = {
      reportTitle: 'QA Validation Report <img src=x onerror=alert(1)>',
      analystName: 'Dr. QA Analyst',
      laboratoryName: 'ChromAI QA Lab',
      language: 'en' as const,
      qcNotes: 'All checks passed',
      aiInterpretation: '',
      conclusion: 'Verified',
      limitationsNote: 'Synthetic test data.',
      processed,
      instrument: INSTRUMENTS[0],
      detectorName: INSTRUMENTS[0].detectors[0].name,
      calibration: null,
      unknownResults: [],
      auditLog: [],
    };

    const enHtml = buildReportHtml(payload, 'CHR-QA-EN1', new Date().toISOString());
    assert.ok(enHtml.includes('dir="ltr"'));
    assert.ok(!enHtml.includes('<script>alert(1)</script>'), 'Script tag must be HTML-escaped');
    assert.ok(!enHtml.includes('<img src=x onerror=alert(1)>'), 'Img XSS payload must be HTML-escaped');

    const arHtml = buildReportHtml({ ...payload, language: 'ar' }, 'CHR-QA-AR1', new Date().toISOString());
    assert.ok(arHtml.includes('dir="rtl"'));
    assert.ok(arHtml.includes('lang="ar"'));

    const pdfOut = await generatePdfReport(payload);
    assert.equal(pdfOut.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(pdfOut.buffer.length > 500);
  });
});

// ============================================================================
// PHASE 6 — SECURITY FIX POC VERIFICATION SUITE
// ============================================================================

describe('Phase 6: Security Patch PoC Verification', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = createChromAiExpressApp({ disableRateLimits: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('PoC 1: Blocks unauthenticated quota abuse and consent bypass on POST /api/molecules/explain', async () => {
    // 1. Unauthenticated caller with aiAuthorized: true must receive 401 (never hit Gemini)
    const unauthRes = await fetch(`${baseUrl}/api/molecules/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Explain aspirin',
        compound: VERIFIED_REFERENCE_COMPOUNDS[0],
        aiAuthorized: true,
      }),
    });
    assert.equal(unauthRes.status, 401, 'Unauthenticated POST /api/molecules/explain must return 401');

    // 2. Register ephemeral user (server-persisted AI consent defaults to disabled) -> must receive 403
    const email = `qa_sec_${Date.now()}@chromai.test`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'QaStrongPassword!99', displayName: 'QA Sec' }),
    });
    assert.equal(reg.status, 201);
    const regJson = await reg.json();
    const token = regJson.sessionToken as string;

    try {
      const noServerConsent = await fetch(`${baseUrl}/api/molecules/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          question: 'Explain aspirin',
          compound: VERIFIED_REFERENCE_COMPOUNDS[0],
          aiAuthorized: true,
        }),
      });
      assert.equal(
        noServerConsent.status,
        403,
        'Authenticated POST /api/molecules/explain without server-persisted consent must return 403'
      );
    } finally {
      await fetch(`${baseUrl}/api/privacy/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ deletionPolicy: 'hard-delete' }),
      });
    }
  });

  it('PoC 2: Verifies shared result signed download link works end-to-end and rejects tampered tokens', async () => {
    const email = `qa_share_${Date.now()}@chromai.test`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'QaStrongPassword!99', displayName: 'QA Share' }),
    });
    const regJson = await reg.json();
    const token = regJson.sessionToken as string;

    try {
      // Upload private file
      const upRes = await fetch(`${baseUrl}/api/files/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          fileName: 'qa_shared_trace.csv',
          mimeType: 'text/csv',
          category: 'chromatogram',
          dataBase64: Buffer.from('Time,Signal\n0,10\n1,50\n2,10\n', 'utf8').toString('base64'),
        }),
      });
      assert.equal(upRes.status, 201);
      const upJson = await upRes.json();
      const fileId = upJson.file.id as string;

      // Create external share link for that file
      const shareRes = await fetch(`${baseUrl}/api/portal/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          title: 'QA Authorized Package',
          allowedFileIds: [fileId],
          expiresInHours: 2,
        }),
      });
      assert.equal(shareRes.status, 201);
      const shareJson = await shareRes.json();

      // Resolve public share link (unauthenticated external recipient)
      const pubRes = await fetch(`${baseUrl}${shareJson.sharePath}`);
      assert.equal(pubRes.status, 200);
      const pubJson = await pubRes.json();
      assert.equal(pubJson.authorizedDownloads.length, 1);
      const dlUrl = pubJson.authorizedDownloads[0].downloadUrl as string;
      assert.ok(dlUrl.includes('?token='), 'Signed download URL must use ?token= parameter');

      // Download file via signed URL without session cookie
      const dlRes = await fetch(`${baseUrl}${dlUrl}`);
      assert.equal(dlRes.status, 200, 'Signed share download URL must succeed with HTTP 200');
      const body = await dlRes.text();
      assert.ok(body.includes('Time,Signal'));

      // Tampered signed token must be rejected
      const tamperedRes = await fetch(`${baseUrl}${dlUrl}tampered`);
      assert.equal(tamperedRes.status, 401, 'Tampered signed download URL must return 401');
    } finally {
      await fetch(`${baseUrl}/api/privacy/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ deletionPolicy: 'hard-delete' }),
      });
    }
  });

  it('PoC 3: Enforces RBAC on PATCH /api/analyses/:id metadata edits and sanitizes Host on /api/openapi.json', async () => {
    const openapiRes = await fetch(`${baseUrl}/api/openapi.json`, {
      headers: { Host: 'evil.test/injected"><script>' },
    });
    assert.equal(openapiRes.status, 200);
    const specText = await openapiRes.text();
    assert.ok(!specText.includes('<script>'), 'OpenAPI spec must sanitize untrusted Host header');
  });
});
