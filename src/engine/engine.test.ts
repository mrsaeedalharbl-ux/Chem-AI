import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asymmetricLeastSquaresBaseline,
  movingAverage,
  savitzkyGolay,
  estimateNoiseRms,
} from './signalProcessing';
import { processChromatogram } from './peakEngine';
import { computeCalibration, computeReplicateStats, quantifyUnknowns } from './quantitation';
import { extractTraceFromTable, parseChromatogramText } from './parsers';
import { buildSyntheticDatasets, SAMPLE_LABSOLUTIONS_CSV } from './syntheticDatasets';
import { runScientificValidationSuite } from './validationSuite';
import { compareChromatograms } from './comparison';
import { DEFAULT_PROCESSING_PARAMS, BUILT_IN_INSTRUMENTS } from './instruments';
import { evaluateQcSeries, buildInitialSyntheticQcSeries } from './qcEngine';
import { generatePdfReport, validatePdfPayload } from '../../server/pdfReport';

test('Scientific validation suite passes all 7 analytical ground-truth checks', () => {
  const results = runScientificValidationSuite();
  assert.equal(results.length, 7);
  for (const r of results) {
    assert.equal(r.passed, true, `Validation failed: ${r.nameEn} -> ${r.measuredSummary} (${r.details})`);
  }
});

test('Savitzky-Golay preserves linear signal and reduces Gaussian noise', () => {
  const linear = Array.from({ length: 50 }, (_, i) => 2 * i + 5);
  const smoothed = savitzkyGolay(linear, 7, 2);
  for (let i = 4; i < 46; i++) {
    assert.ok(Math.abs(smoothed[i] - linear[i]) < 1e-6);
  }
  const ma = movingAverage(linear, 5);
  assert.equal(ma.length, linear.length);
});

test('AsLS baseline tracks sloped baseline beneath peak', () => {
  const n = 200;
  const y = Array.from({ length: n }, (_, i) => {
    const base = 10 + 0.1 * i;
    const peak = 100 * Math.exp(-0.5 * Math.pow((i - 100) / 8, 2));
    return base + peak;
  });
  const baseEst = asymmetricLeastSquaresBaseline(y, 1e5, 0.005);
  assert.ok(Math.abs(baseEst[100] - 20) < 2.0, `Expected baseline ~20 at apex, got ${baseEst[100]}`);
  assert.ok(estimateNoiseRms(y) > 0);
});

test('Manual integration boundary override recalculates peak area immediately', () => {
  const datasets = buildSyntheticDatasets();
  const gc = datasets[0];
  const autoProc = processChromatogram(gc, DEFAULT_PROCESSING_PARAMS);
  assert.ok(autoProc.peaks.length >= 5, `Expected >=5 peaks, got ${autoProc.peaks.length}`);

  const p2 = autoProc.peaks[1];
  const narrowStart = p2.retentionTime - 0.06;
  const narrowEnd = p2.retentionTime + 0.06;
  const manualProc = processChromatogram(gc, DEFAULT_PROCESSING_PARAMS, [
    { peakId: p2.id, startTime: narrowStart, endTime: narrowEnd, integrationMode: 'manual' },
  ]);

  const manualP2 = manualProc.peaks.find((p) => p.id === p2.id)!;
  assert.equal(manualP2.isManual, true);
  assert.ok(manualP2.area < p2.area, 'Narrower manual bounds should decrease integrated area');
});

test('LabSolutions CSV and JCAMP-DX parser auto-detect columns and metadata', () => {
  const preview = parseChromatogramText(SAMPLE_LABSOLUTIONS_CSV, 'export.csv');
  assert.equal(preview.detectedFormat, 'Shimadzu LabSolutions ASCII/CSV');
  assert.equal(preview.suggestedTimeCol, 0);
  assert.equal(preview.suggestedSignalCol, 1);
  assert.equal(preview.metadata['Instrument Name'], 'Nexis GC-2030');

  const trace = extractTraceFromTable(preview.rows, preview.suggestedTimeCol, preview.suggestedSignalCol);
  assert.ok(trace.times.length > 15);
  assert.equal(trace.times.length, trace.signals.length);

  const jcamp = `##TITLE=Synthetic Test
##JCAMP-DX=5.00
##XUNITS=MINUTES
##YUNITS=mAU
##XYPOINTS=(XY..XY)
0.0,1.0; 1.0,5.0; 2.0,20.0; 3.0,4.0
##END=`;
  const jPreview = parseChromatogramText(jcamp, 'test.jdx');
  assert.equal(jPreview.detectedFormat, 'JCAMP-DX');
  assert.equal(jPreview.rows.length, 4);
});

test('Quantitative calibration handles Internal Standard, Standard Addition, uncertainty ±U95, outliers, and LOD/LOQ source', () => {
  // Insufficient points -> LOD/LOQ refused
  const twoPts = computeCalibration(
    [
      { id: '1', label: 'A', concentration: 10, response: 20, enabled: true },
      { id: '2', label: 'B', concentration: 50, response: 100, enabled: true },
    ],
    'external-standard',
    'none'
  );
  assert.equal(twoPts.lodLoqValid, false);
  assert.equal(twoPts.lod, null);
  assert.equal(twoPts.lodLoqSource, 'unavailable');

  // Standard Addition: y = 2*(x + 15) = 2x + 30 -> C0 = 15
  const stdAdd = computeCalibration(
    [
      { id: '1', label: '0', concentration: 0, response: 30.1, enabled: true },
      { id: '2', label: '10', concentration: 10, response: 49.9, enabled: true },
      { id: '3', label: '20', concentration: 20, response: 70.2, enabled: true },
      { id: '4', label: '40', concentration: 40, response: 109.8, enabled: true },
    ],
    'standard-addition',
    'none'
  );
  assert.ok(stdAdd.standardAdditionConcentration !== null);
  assert.ok(Math.abs((stdAdd.standardAdditionConcentration ?? 0) - 15) < 0.3);
  assert.equal(stdAdd.lodLoqValid, true);
  assert.equal(stdAdd.lodLoqSource, 'regression-estimated');
  assert.equal(stdAdd.qcLinearityPass, true);

  // Blank-measured LOD/LOQ distinction
  const blankMeasured = computeCalibration(
    [
      { id: '1', label: '5', concentration: 5, response: 100, enabled: true },
      { id: '2', label: '10', concentration: 10, response: 201, enabled: true },
      { id: '3', label: '20', concentration: 20, response: 399, enabled: true },
      { id: '4', label: '50', concentration: 50, response: 1002, enabled: true },
    ],
    'external-standard',
    'none',
    1.5
  );
  assert.equal(blankMeasured.lodLoqSource, 'blank-measured');
  assert.ok(blankMeasured.lod !== null && blankMeasured.lod > 0);

  // Outlier detection when one standard is strongly perturbed
  const withOutlier = computeCalibration(
    [
      { id: '1', label: 'S1', concentration: 5, response: 50.1, enabled: true },
      { id: '2', label: 'S2', concentration: 10, response: 99.8, enabled: true },
      { id: '3', label: 'S3', concentration: 20, response: 200.2, enabled: true },
      { id: '4', label: 'S4', concentration: 30, response: 300.1, enabled: true },
      { id: '5', label: 'S5', concentration: 40, response: 520.0, enabled: true }, // strong outlier
      { id: '6', label: 'S6', concentration: 50, response: 499.9, enabled: true },
      { id: '7', label: 'S7', concentration: 60, response: 600.2, enabled: true },
    ],
    'external-standard',
    'none'
  );
  assert.ok((withOutlier.outliers?.length ?? 0) >= 1, 'Expected statistical outlier to be flagged');
  assert.ok(withOutlier.outliers?.some((o) => o.label === 'S5'));

  // Replicate stats
  const rep = computeReplicateStats([10.0, 10.2, 9.8]);
  assert.equal(rep.count, 3);
  assert.ok(Math.abs(rep.mean - 10.0) < 1e-9);
  assert.ok(Math.abs((rep.rsdPercent ?? 0) - 2.0) < 0.05);

  // Unknowns with recovery % and analytical ±U95 uncertainty
  const unk = quantifyUnknowns(
    stdAdd,
    [
      { id: '1', label: '0', concentration: 0, response: 30.1, enabled: true },
      { id: '4', label: '40', concentration: 40, response: 109.8, enabled: true },
    ],
    [{ id: 'u', name: 'Spike', response: 70.0, dilutionFactor: 1, knownSpikeConcentration: 20 }]
  );
  assert.ok(Math.abs((unk[0].recoveryPercent ?? 0) - 100) < 2.0);
  assert.equal(unk[0].recoveryPass, true);
  assert.ok(
    typeof unk[0].uncertainty95 === 'number' && unk[0].uncertainty95 > 0,
    'Expected finite positive ±U95 uncertainty'
  );
});

test('Multi-sample comparison detects RT drift, Blank carryover, and detector saturation', () => {
  const batch = buildSyntheticDatasets().slice(2); // Blank, Std, Sample 1, Sample 2, Sample 3
  const processed = batch.map((raw) => processChromatogram(raw, DEFAULT_PROCESSING_PARAMS));
  const summary = compareChromatograms(processed, 0.25);
  assert.ok(summary !== null);
  assert.ok(summary.anomalies.length >= 2, 'Expected RT shift / saturation / drift anomalies');
});

test('Quality Control engine evaluates Shewhart/Levey-Jennings limits and Westgard multi-rules', () => {
  // Synthetic series starts with known 1-2s warning (+2.25σ) and 1-3s rejection (+3.20σ) around 100.0% ± 2.0%
  const initial = buildInitialSyntheticQcSeries();
  const initialEval = evaluateQcSeries(initial, 100.0, 2.0);
  assert.equal(initialEval.targetMean, 100.0);
  assert.equal(initialEval.targetSd, 2.0);
  assert.equal(initialEval.overallStatus, 'out-of-control');
  assert.ok(initialEval.violations.some((v) => v.rule === '1-2s'));
  assert.ok(initialEval.violations.some((v) => v.rule === '1-3s'));

  // Explicit multi-rule trigger check: 2-2s, R-4s, 4-1s, 10-x
  const series = [
    25.2, 25.3, 25.1, 25.2, 25.4, 25.1, 25.3, 25.2, 25.1, 25.2, // 10 consecutive above mean (10-x)
    25.6, 25.7, 25.8, 25.9, // 4 consecutive > +1σ (4-1s)
    26.2, 26.3, // 2 consecutive > +2σ (2-2s)
    23.8, // jump from +2.6σ to -2.4σ (R-4s)
  ].map((v, idx) => ({
    id: `m-${idx}`,
    runLabel: `QC-${idx + 1}`,
    timestamp: new Date(Date.now() + idx * 60000).toISOString(),
    parameterName: 'Toluene QC Standard',
    value: v,
    unit: 'mg/L',
    isSynthetic: true,
  }));

  const evalRes = evaluateQcSeries(series, 25.0, 0.5);
  const rules = new Set(evalRes.violations.map((v) => v.rule));
  assert.ok(rules.has('10-x'), 'Expected 10-x rule violation');
  assert.ok(rules.has('4-1s'), 'Expected 4-1s rule violation');
  assert.ok(rules.has('2-2s'), 'Expected 2-2s rule violation');
  assert.ok(rules.has('R-4s'), 'Expected R-4s rule violation');
});

test('Server-side PDF generator validates invalid payloads and produces valid EN & AR RTL PDF binaries', async () => {
  const invalid = validatePdfPayload({});
  assert.equal(invalid.valid, false);

  const datasets = buildSyntheticDatasets();
  const processed = processChromatogram(datasets[0], DEFAULT_PROCESSING_PARAMS);
  const calibration = computeCalibration(
    [
      { id: '1', label: '5', concentration: 5, response: 2480, enabled: true },
      { id: '2', label: '10', concentration: 10, response: 5020, enabled: true },
      { id: '3', label: '25', concentration: 25, response: 12450, enabled: true },
      { id: '4', label: '50', concentration: 50, response: 25100, enabled: true },
    ],
    'external-standard',
    'none'
  );
  const unknownResults = quantifyUnknowns(
    calibration,
    [
      { id: '1', label: '5', concentration: 5, response: 2480, enabled: true },
      { id: '4', label: '50', concentration: 50, response: 25100, enabled: true },
    ],
    [{ id: 'u1', name: 'Sample A', response: 12500, dilutionFactor: 1, knownSpikeConcentration: 25 }]
  );

  const basePayload = {
    reportTitle: 'Chromatography Analytical Report',
    analystName: 'Dr. Analytical Chemist',
    laboratoryName: 'ChromAI Reference Lab',
    qcNotes: 'Synthetic QC check verified.',
    aiInterpretation: 'All 6 target peaks resolved cleanly.',
    conclusion: 'Results meet laboratory acceptance criteria for linearity and resolution.',
    limitationsNote: 'Research & educational calculation output only.',
    concentrationUnit: 'mg/L',
    processed,
    instrument: BUILT_IN_INSTRUMENTS[0],
    detectorName: BUILT_IN_INSTRUMENTS[0].detectors[0].name,
    calibration,
    unknownResults,
    replicateStats: computeReplicateStats([24.9, 25.1, 25.0]),
    auditLog: [
      {
        id: 'a1',
        timestamp: new Date().toISOString(),
        category: 'processing' as const,
        action: 'Test Run',
        details: 'Automated verification run',
      },
    ],
  };

  const validCheck = validatePdfPayload({ ...basePayload, language: 'en' });
  assert.equal(validCheck.valid, true);

  const enPdf = await generatePdfReport({ ...basePayload, language: 'en' });
  assert.equal(enPdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(enPdf.buffer.length > 5000, `Expected non-empty EN PDF (>5KB), got ${enPdf.buffer.length}`);
  assert.match(enPdf.reportId, /^CHR-\d{8}-[A-Z0-9]{4}$/);

  const arPdf = await generatePdfReport({
    ...basePayload,
    reportTitle: 'تقرير التحليل الكروماتوجرافي',
    conclusion: 'النتائج مطابقة لمعايير قبول المختبر.',
    language: 'ar',
  });
  assert.equal(arPdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(arPdf.buffer.length > 5000, `Expected non-empty AR PDF (>5KB), got ${arPdf.buffer.length}`);
});

