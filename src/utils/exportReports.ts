import { buildXlsxUint8Array, SimpleSheet } from './safeXlsx';
import {
  AuditEntry,
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
  UnknownQuantResult,
} from '../engine/types';

export interface ScientificReportData {
  reportTitle: string;
  analystName: string;
  laboratoryName: string;
  qcNotes: string;
  aiInterpretation: string;
  limitationsNote: string;
  processed: ProcessedChromatogram;
  instrument: InstrumentProfile;
  detectorName: string;
  calibration?: CalibrationResult | null;
  unknownResults?: UnknownQuantResult[];
  auditLog: AuditEntry[];
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export Peak Table, Resolution Pairs, Calibration Summary, and Algorithm Parameters to CSV.
 */
export function exportReportCsv(report: ScientificReportData) {
  const { processed, instrument, detectorName, calibration } = report;
  const lines: string[] = [];

  lines.push(`"ChromAI Analytical Chromatography Report"`);
  lines.push(`"Report Title","${report.reportTitle.replace(/"/g, '""')}"`);
  lines.push(`"Sample Name","${processed.raw.name.replace(/"/g, '""')}"`);
  lines.push(`"Instrument","${instrument.manufacturer} ${instrument.model} (${instrument.technique})"`);
  lines.push(`"Detector","${detectorName}"`);
  lines.push(`"Analysis Date","${new Date(processed.raw.createdAt).toISOString()}"`);
  lines.push(`"Data Origin","${processed.raw.isSynthetic ? 'Synthetic Test Data' : processed.raw.isImageApproximate ? 'Approximate Image Digitization' : 'Imported Instrument Data'}"`);
  lines.push('');

  lines.push(
    [
      'Peak ID',
      'Label',
      'Classification',
      `RT (${processed.raw.timeUnit})`,
      `Area (${processed.raw.signalUnit}·${processed.raw.timeUnit})`,
      'Area %',
      `Height (${processed.raw.signalUnit})`,
      `Baseline Height`,
      'Prominence',
      `Start (${processed.raw.timeUnit})`,
      `End (${processed.raw.timeUnit})`,
      `Width (${processed.raw.timeUnit})`,
      `FWHM (${processed.raw.timeUnit})`,
      'Symmetry (As)',
      'Tailing (USP Tf)',
      'SNR',
      'Plates (N)',
      'HETP (mm)',
      'Integration Mode',
      'Flags',
    ].join(',')
  );

  for (const p of processed.peaks) {
    lines.push(
      [
        p.id,
        `"${p.label.replace(/"/g, '""')}"`,
        p.classification ?? 'confirmed',
        p.retentionTime.toFixed(4),
        p.area.toFixed(4),
        p.areaPercent.toFixed(2),
        p.height.toFixed(4),
        (p.baselineHeight ?? 0).toFixed(4),
        (p.prominence ?? p.height).toFixed(4),
        p.startTime.toFixed(4),
        p.endTime.toFixed(4),
        p.width.toFixed(4),
        p.widthHalfHeight.toFixed(4),
        p.symmetryFactor.toFixed(3),
        p.tailingFactor.toFixed(3),
        p.snr.toFixed(1),
        Math.round(p.theoreticalPlates),
        p.hetpMm.toFixed(4),
        p.integrationModeUsed,
        `"${p.flags.join('; ')}"`,
      ].join(',')
    );
  }

  if (processed.resolutions.length > 0) {
    lines.push('');
    lines.push('Pair,RT A,RT B,Resolution (Rs),Selectivity (alpha),Overlap Ratio %,Status');
    for (const r of processed.resolutions) {
      lines.push(
        [
          `${r.peakAId}-${r.peakBId}`,
          r.rtA.toFixed(3),
          r.rtB.toFixed(3),
          r.resolution.toFixed(3),
          r.selectivityAlpha !== null ? r.selectivityAlpha.toFixed(3) : 'N/A',
          (r.overlapRatio * 100).toFixed(1),
          r.status,
        ].join(',')
      );
    }
  }

  if (calibration && calibration.pointsUsed >= 2) {
    lines.push('');
    lines.push('Quantitative Calibration Summary');
    lines.push(`Method,${calibration.method}`);
    lines.push(`Weighting,${calibration.weighting}`);
    lines.push(`Equation,"${calibration.equation}"`);
    lines.push(`R2,${calibration.rSquared.toFixed(6)}`);
    lines.push(`LOD,${calibration.lod !== null ? calibration.lod.toFixed(4) : 'Not Calculated'}`);
    lines.push(`LOQ,${calibration.loq !== null ? calibration.loq.toFixed(4) : 'Not Calculated'}`);
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const safeName = processed.raw.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
  triggerDownload(blob, `ChromAI_Report_${safeName}.csv`);
}

/**
 * Export multi-sheet scientific Excel (.xlsx) workbook using safe OOXML writer.
 */
export function exportReportExcel(report: ScientificReportData) {
  const { processed, instrument, detectorName, calibration, unknownResults, auditLog } = report;
  const sheets: SimpleSheet[] = [];

  // Sheet 1: Summary & Parameters
  const summaryRows: unknown[][] = [
    ['ChromAI — Analytical Chromatography Report'],
    ['Report Title', report.reportTitle],
    ['Laboratory', report.laboratoryName],
    ['Analyst', report.analystName],
    ['Sample Name', processed.raw.name],
    ['Sample Role', processed.raw.sampleRole],
    ['Instrument', `${instrument.manufacturer} ${instrument.model}`],
    ['Technique', instrument.techniqueLabel],
    ['Detector', detectorName],
    ['Column Length (cm)', processed.raw.columnLengthCm],
    ['Source Format', processed.raw.sourceFormat],
    ['Synthetic Test Data', processed.raw.isSynthetic ? 'YES (Non-Laboratory)' : 'NO'],
    ['Image Approximate', processed.raw.isImageApproximate ? 'YES (Approximate)' : 'NO'],
    ['Noise RMS', Number(processed.noiseRms.toFixed(5))],
    ['Noise Method', processed.params.noiseMethod ?? 'auto-robust'],
    ['Baseline Drift (%)', Number(processed.baselineDriftPercent.toFixed(2))],
    ['Accepted Peaks', processed.peaks.length],
    ['Uncertain Candidates', processed.totalUncertainCount ?? 0],
    ['Rejected Candidates', processed.totalRejectedCount ?? 0],
    ['Total Integrated Area', Number(processed.totalArea.toFixed(4))],
    ['Area % Denominator', processed.areaDenominatorNote ?? 'Accepted integrated peaks only'],
    [''],
    ['Processing Parameters'],
    ['Profile Preset', processed.params.profileId ?? 'custom'],
    ['Smoothing Method', processed.params.smoothingMethod],
    ['Smoothing Window', processed.params.smoothingWindow],
    ['Baseline Method', processed.params.baselineMethod],
    ['AsLS Lambda', processed.params.alsLambda],
    ['AsLS p', processed.params.alsP],
    ['Integration Mode', processed.params.integrationMethod],
    ['SNR Threshold', processed.params.snrThreshold],
    ['Min Peak Width', processed.params.minPeakWidth],
    ['Min Peak Distance', processed.params.minPeakDistance ?? 0],
    [''],
    ['QC Notes', report.qcNotes],
    ['AI Interpretation', report.aiInterpretation],
    ['Limitations & Warnings', report.limitationsNote],
  ];
  sheets.push({ name: 'Summary', rows: summaryRows });

  // Sheet 2: Peak Table
  const peakRows: unknown[][] = [
    [
      'Peak_ID',
      'Label',
      'Classification',
      `RT_${processed.raw.timeUnit}`,
      'Area',
      'Area_Percent',
      'Height',
      'Baseline_Height',
      'Prominence',
      'Start_Time',
      'End_Time',
      'Width',
      'FWHM',
      'Symmetry_As',
      'Tailing_USP_Tf',
      'SNR',
      'Theoretical_Plates_N',
      'HETP_mm',
      'Integration_Mode',
      'Flags',
    ],
    ...processed.peaks.map((p) => [
      p.id,
      p.label,
      p.classification ?? 'confirmed',
      Number(p.retentionTime.toFixed(4)),
      Number(p.area.toFixed(4)),
      Number(p.areaPercent.toFixed(2)),
      Number(p.height.toFixed(4)),
      Number((p.baselineHeight ?? 0).toFixed(4)),
      Number((p.prominence ?? p.height).toFixed(4)),
      Number(p.startTime.toFixed(4)),
      Number(p.endTime.toFixed(4)),
      Number(p.width.toFixed(4)),
      Number(p.widthHalfHeight.toFixed(4)),
      Number(p.symmetryFactor.toFixed(3)),
      Number(p.tailingFactor.toFixed(3)),
      Number(p.snr.toFixed(2)),
      Math.round(p.theoreticalPlates),
      Number(p.hetpMm.toFixed(4)),
      p.integrationModeUsed,
      p.flags.join(', '),
    ]),
  ];
  sheets.push({ name: 'Peaks', rows: peakRows });

  // Sheet 3: Resolution
  const resRows: unknown[][] = [
    ['Pair', 'RT_A', 'RT_B', 'Resolution_Rs', 'Selectivity_Alpha', 'Overlap_Percent', 'Status'],
    ...processed.resolutions.map((r) => [
      `${r.peakAId}-${r.peakBId}`,
      Number(r.rtA.toFixed(4)),
      Number(r.rtB.toFixed(4)),
      Number(r.resolution.toFixed(3)),
      r.selectivityAlpha !== null ? Number(r.selectivityAlpha.toFixed(3)) : 'N/A',
      Number((r.overlapRatio * 100).toFixed(1)),
      r.status,
    ]),
  ];
  sheets.push({ name: 'Resolution', rows: resRows });

  // Sheet 4: Quantitative Calibration
  if (calibration && calibration.pointsUsed >= 2) {
    const calRows: unknown[][] = [
      ['Method', calibration.method],
      ['Weighting', calibration.weighting],
      ['Equation', calibration.equation],
      ['Slope', calibration.slope],
      ['Intercept', calibration.intercept],
      ['R-Squared', calibration.rSquared],
      ['LOD', calibration.lod ?? 'Not Calculated'],
      ['LOQ', calibration.loq ?? 'Not Calculated'],
      ['LOD/LOQ Methodology', calibration.lodLoqMethodology],
      [''],
      ['Concentration', 'Observed Y', 'Predicted Y', 'Residual', '% Error'],
      ...calibration.residuals.map((r) => [
        r.concentration,
        r.observedY,
        r.predictedY,
        r.residual,
        r.percentError ?? '',
      ]),
    ];
    if (unknownResults && unknownResults.length > 0) {
      calRows.push([''], ['Unknown Sample', 'Calculated Concentration', 'Recovery %', 'In Range', 'Warning']);
      for (const u of unknownResults) {
        calRows.push([
          u.name,
          u.calculatedConcentration ?? 'N/A',
          u.recoveryPercent ?? 'N/A',
          u.withinCalibrationRange ? 'Yes' : 'No',
          u.warning ?? '',
        ]);
      }
    }
    sheets.push({ name: 'Quantitative', rows: calRows });
  }

  // Sheet 5: Audit Log
  const auditRows: unknown[][] = [
    ['Timestamp', 'Action', 'Details'],
    ...auditLog.map((a) => [a.timestamp, a.action, a.details]),
  ];
  sheets.push({ name: 'AuditLog', rows: auditRows });

  const bytes = buildXlsxUint8Array(sheets);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const safeName = processed.raw.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
  triggerDownload(blob, `ChromAI_Report_${safeName}.xlsx`);
}
