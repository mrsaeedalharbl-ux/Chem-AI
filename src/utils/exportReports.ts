import * as XLSX from 'xlsx';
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
      `RT (${processed.raw.timeUnit})`,
      `Area (${processed.raw.signalUnit}·${processed.raw.timeUnit})`,
      'Area %',
      `Height (${processed.raw.signalUnit})`,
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
        p.retentionTime.toFixed(4),
        p.area.toFixed(4),
        p.areaPercent.toFixed(2),
        p.height.toFixed(4),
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
 * Export multi-sheet scientific Excel (.xlsx) workbook using SheetJS.
 */
export function exportReportExcel(report: ScientificReportData) {
  const { processed, instrument, detectorName, calibration, unknownResults, auditLog } = report;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Summary & Parameters
  const summaryRows = [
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
    ['Baseline Drift (%)', Number(processed.baselineDriftPercent.toFixed(2))],
    ['Total Integrated Area', Number(processed.totalArea.toFixed(4))],
    [''],
    ['Processing Parameters'],
    ['Smoothing Method', processed.params.smoothingMethod],
    ['Smoothing Window', processed.params.smoothingWindow],
    ['Baseline Method', processed.params.baselineMethod],
    ['AsLS Lambda', processed.params.alsLambda],
    ['AsLS p', processed.params.alsP],
    ['Integration Mode', processed.params.integrationMethod],
    ['SNR Threshold', processed.params.snrThreshold],
    [''],
    ['QC Notes', report.qcNotes],
    ['AI Interpretation', report.aiInterpretation],
    ['Limitations & Warnings', report.limitationsNote],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Peak Table
  const peakRows = processed.peaks.map((p) => ({
    Peak_ID: p.id,
    Label: p.label,
    [`RT_${processed.raw.timeUnit}`]: Number(p.retentionTime.toFixed(4)),
    Area: Number(p.area.toFixed(4)),
    Area_Percent: Number(p.areaPercent.toFixed(2)),
    Height: Number(p.height.toFixed(4)),
    Start_Time: Number(p.startTime.toFixed(4)),
    End_Time: Number(p.endTime.toFixed(4)),
    Width: Number(p.width.toFixed(4)),
    FWHM: Number(p.widthHalfHeight.toFixed(4)),
    Symmetry_As: Number(p.symmetryFactor.toFixed(3)),
    Tailing_USP_Tf: Number(p.tailingFactor.toFixed(3)),
    SNR: Number(p.snr.toFixed(2)),
    Theoretical_Plates_N: Math.round(p.theoreticalPlates),
    HETP_mm: Number(p.hetpMm.toFixed(4)),
    Integration_Mode: p.integrationModeUsed,
    Flags: p.flags.join(', '),
  }));
  const wsPeaks = XLSX.utils.json_to_sheet(peakRows);
  XLSX.utils.book_append_sheet(wb, wsPeaks, 'Peaks');

  // Sheet 3: Resolution
  const resRows = processed.resolutions.map((r) => ({
    Pair: `${r.peakAId}-${r.peakBId}`,
    RT_A: Number(r.rtA.toFixed(4)),
    RT_B: Number(r.rtB.toFixed(4)),
    Resolution_Rs: Number(r.resolution.toFixed(3)),
    Selectivity_Alpha: r.selectivityAlpha !== null ? Number(r.selectivityAlpha.toFixed(3)) : 'N/A',
    Overlap_Percent: Number((r.overlapRatio * 100).toFixed(1)),
    Status: r.status,
  }));
  const wsRes = XLSX.utils.json_to_sheet(resRows);
  XLSX.utils.book_append_sheet(wb, wsRes, 'Resolution');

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
    const wsCal = XLSX.utils.aoa_to_sheet(calRows);
    XLSX.utils.book_append_sheet(wb, wsCal, 'Quantitative');
  }

  // Sheet 5: Audit Log
  const auditRows = auditLog.map((a) => ({
    Timestamp: a.timestamp,
    Action: a.action,
    Details: a.details,
  }));
  const wsAudit = XLSX.utils.json_to_sheet(auditRows);
  XLSX.utils.book_append_sheet(wb, wsAudit, 'AuditLog');

  const safeName = processed.raw.name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
  XLSX.writeFile(wb, `ChromAI_Report_${safeName}.xlsx`);
}
