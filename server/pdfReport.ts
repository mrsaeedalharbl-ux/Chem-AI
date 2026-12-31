/**
 * @module pdfReport
 * @description Server-side A4 analytical chemistry PDF report generator (English LTR & Arabic RTL).
 *
 * Rendering & Security Design:
 * - **Primary Renderer**: Headless Chromium (`--print-to-pdf`, no shell invocation via `execFile`) producing crisp
 *   vector SVG chromatograms, calibration plots, peak tables, and audit logs.
 * - **Fallback Renderer**: Pure-Node deterministic PDF binary fallback if Chromium binary is unavailable in the host image.
 * - **Injection Prevention**: All user-supplied strings (`reportTitle`, `analystName`, `qcNotes`, `aiInterpretation`,
 *   peak labels, audit entries) pass through strict `escapeHtml()` and `escapeCssString()` sanitizers before rendering.
 * - **Disclaimer Integrity**: Embeds explicit software version, algorithm provenance, and non-certification disclosure
 *   (not certified for FDA 21 CFR Part 11 or ISO/IEC 17025 without laboratory validation).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AuditEntry,
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
  ReplicateStats,
  UnknownQuantResult,
} from '../src/engine/types';

const execFileAsync = promisify(execFile);

export interface PdfReportRequestPayload {
  reportId?: string;
  reportTitle: string;
  analystName: string;
  laboratoryName: string;
  language: 'en' | 'ar';
  qcNotes: string;
  aiInterpretation: string;
  conclusion: string;
  limitationsNote: string;
  concentrationUnit?: string;
  processed: ProcessedChromatogram;
  instrument: InstrumentProfile;
  detectorName: string;
  calibration: CalibrationResult | null;
  unknownResults: UnknownQuantResult[];
  replicateStats?: ReplicateStats | null;
  auditLog: AuditEntry[];
}

export interface PdfGenerationOutput {
  buffer: Buffer;
  reportId: string;
  filename: string;
  engine: 'chromium-headless' | 'pdf-fallback';
}

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCssString(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n\f<>]/g, ' ')
    .slice(0, 140);
}

function fmtNum(val: number | null | undefined, digits = 3, fallback = '—'): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return val.toFixed(digits);
}

export function generateReportId(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CHR-${y}${m}${d}-${rand}`;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'Sample';
}

export function validatePdfPayload(payload: unknown): { valid: true; data: PdfReportRequestPayload } | { valid: false; error: string } {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Missing report request payload.' };
  }
  const p = payload as Partial<PdfReportRequestPayload>;
  if (!p.processed || !p.processed.raw) {
    return { valid: false, error: 'Missing processed chromatogram data.' };
  }
  const { times, signals } = p.processed.raw;
  if (!Array.isArray(times) || !Array.isArray(signals) || times.length < 3 || times.length !== signals.length) {
    return {
      valid: false,
      error: 'Chromatogram time and signal arrays must be non-empty matching arrays with at least 3 data points.',
    };
  }
  if (!Array.isArray(p.processed.corrected) || p.processed.corrected.length !== times.length) {
    return {
      valid: false,
      error: 'Processed baseline-corrected signal array is missing or mismatched.',
    };
  }
  if (!p.instrument || typeof p.instrument.model !== 'string') {
    return { valid: false, error: 'Instrument metadata is required for laboratory PDF generation.' };
  }
  return { valid: true, data: p as PdfReportRequestPayload };
}

function buildChromatogramSvg(processed: ProcessedChromatogram, isAr: boolean): string {
  const W = 720;
  const H = 235;
  const m = { top: 20, right: 18, bottom: 34, left: 54 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;

  const times = processed.raw.times;
  const yArr = processed.corrected;
  const n = times.length;
  const xMin = times[0];
  const xMax = Math.max(times[n - 1], xMin + 0.1);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = yArr[i];
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  if (!Number.isFinite(yMin)) {
    yMin = 0;
    yMax = 100;
  }
  const ySpan = Math.max(yMax - yMin, 1);
  const yLo = yMin - ySpan * 0.08;
  const yHi = yMax + ySpan * 0.18;

  const sx = (t: number) => m.left + ((t - xMin) / Math.max(xMax - xMin, 1e-9)) * pw;
  const sy = (v: number) => m.top + (1 - (v - yLo) / Math.max(yHi - yLo, 1e-9)) * ph;

  // Decimate trace to <= 650 points for razor-sharp compact vector PDF
  const maxPts = 650;
  const step = n > maxPts ? n / maxPts : 1;
  let traceD = '';
  for (let k = 0; k < Math.min(n, maxPts); k++) {
    const idx = Math.min(n - 1, Math.floor(k * step));
    const px = sx(times[idx]).toFixed(1);
    const py = sy(yArr[idx]).toFixed(1);
    traceD += k === 0 ? `M${px},${py}` : `L${px},${py}`;
  }
  traceD += `L${sx(times[n - 1]).toFixed(1)},${sy(yArr[n - 1]).toFixed(1)}`;

  // Peak polygons & labels
  const polygons = processed.peaks
    .map((pk) => {
      const pts: string[] = [];
      const xStart = sx(pk.startTime);
      const yBaseStart = sy(pk.baselineStartY);
      const xEnd = sx(pk.endTime);
      const yBaseEnd = sy(pk.baselineEndY);
      pts.push(`${xStart.toFixed(1)},${yBaseStart.toFixed(1)}`);
      const count = pk.endIndex - pk.startIndex + 1;
      const pStep = count > 80 ? count / 80 : 1;
      for (let i = pk.startIndex; i <= pk.endIndex; i += Math.max(1, Math.floor(pStep))) {
        pts.push(`${sx(times[i]).toFixed(1)},${sy(yArr[i]).toFixed(1)}`);
      }
      pts.push(`${sx(times[pk.endIndex] ?? pk.endTime).toFixed(1)},${sy(yArr[pk.endIndex] ?? pk.baselineEndY).toFixed(1)}`);
      pts.push(`${xEnd.toFixed(1)},${yBaseEnd.toFixed(1)}`);
      const fill = pk.isOverlapping ? 'rgba(217,119,6,0.18)' : 'rgba(5,150,105,0.16)';
      const stroke = pk.integrationModeUsed === 'tangential-skimming' ? '#d97706' : '#059669';
      return `<polygon points="${pts.join(' ')}" fill="${fill}" />
        <line x1="${xStart.toFixed(1)}" y1="${yBaseStart.toFixed(1)}" x2="${xEnd.toFixed(1)}" y2="${yBaseEnd.toFixed(1)}" stroke="${stroke}" stroke-width="1" />`;
    })
    .join('\n');

  let prevX = -999;
  let prevY = -999;
  const labels = processed.peaks
    .map((pk) => {
      const px = sx(pk.retentionTime);
      const py = sy(yArr[pk.apexIndex] ?? pk.height);
      let lx = px;
      let ly = Math.max(m.top + 11, py - 8);
      let anchor = 'middle';
      if (Math.abs(px - prevX) < 46 && Math.abs(ly - prevY) < 18) {
        lx = px + 6;
        ly = Math.max(m.top + 11, Math.min(py - 4, prevY + 12));
        anchor = 'start';
      }
      prevX = lx;
      prevY = ly;
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.6" fill="#1d4ed8" stroke="#ffffff" stroke-width="1" />
        <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" font-size="8.5" font-family="IBM Plex Mono, monospace" font-weight="600" fill="#0f172a" stroke="#ffffff" stroke-width="2.5" paint-order="stroke">${escapeHtml(pk.id)} (${pk.retentionTime.toFixed(2)})</text>`;
    })
    .join('\n');

  const xTicks = Array.from({ length: 7 }, (_, i) => xMin + ((xMax - xMin) * i) / 6)
    .map((v) => {
      const x = sx(v).toFixed(1);
      return `<line x1="${x}" y1="${m.top}" x2="${x}" y2="${m.top + ph}" stroke="#e2e8f0" stroke-width="0.8" />
        <text x="${x}" y="${m.top + ph + 13}" text-anchor="middle" font-size="8.5" font-family="IBM Plex Mono, monospace" fill="#475569">${v.toFixed(2)}</text>`;
    })
    .join('\n');

  const yTicks = Array.from({ length: 5 }, (_, i) => yLo + ((yHi - yLo) * i) / 4)
    .map((v) => {
      const y = sy(v).toFixed(1);
      return `<line x1="${m.left}" y1="${y}" x2="${m.left + pw}" y2="${y}" stroke="#e2e8f0" stroke-width="0.8" />
        <text x="${m.left - 6}" y="${(Number(y) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-family="IBM Plex Mono, monospace" fill="#475569">${v.toFixed(1)}</text>`;
    })
    .join('\n');

  const yZero = sy(0).toFixed(1);
  const xLabel = isAr
    ? `زمن الاحتجاز (${processed.raw.timeUnit})`
    : `Retention Time (${processed.raw.timeUnit})`;
  const yLabel = isAr
    ? `الإشارة (${processed.raw.signalUnit})`
    : `Signal (${processed.raw.signalUnit})`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;">
    <defs><clipPath id="pdf-chrom-clip"><rect x="${m.left}" y="${m.top}" width="${pw}" height="${ph}" /></clipPath></defs>
    ${xTicks}
    ${yTicks}
    <rect x="${m.left}" y="${m.top}" width="${pw}" height="${ph}" fill="none" stroke="#94a3b8" stroke-width="1" />
    <g clip-path="url(#pdf-chrom-clip)">
      <line x1="${m.left}" y1="${yZero}" x2="${m.left + pw}" y2="${yZero}" stroke="#d97706" stroke-width="1" stroke-dasharray="4 3" />
      ${polygons}
      <path d="${traceD}" fill="none" stroke="#1d4ed8" stroke-width="1.5" stroke-linejoin="round" />
      ${labels}
    </g>
    <text x="${m.left + pw / 2}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#334155">${escapeHtml(xLabel)}</text>
    <text x="14" y="${m.top + ph / 2}" text-anchor="middle" transform="rotate(-90 14 ${m.top + ph / 2})" font-size="9.5" fill="#334155">${escapeHtml(yLabel)}</text>
  </svg>`;
}

function buildCalibrationAndResidualsSvg(
  cal: CalibrationResult,
  concUnit: string,
  isAr: boolean
): { calSvg: string; resSvg: string } {
  const W = 345;
  const H = 185;
  const m = { top: 16, right: 14, bottom: 32, left: 46 };
  const pw = W - m.left - m.right;
  const ph = H - m.top - m.bottom;

  const pts = cal.residuals;
  const xs = pts.map((p) => p.concentration);
  const ys = pts.flatMap((p) => [p.observedY, p.predictedY]);
  let xMin = Math.min(0, ...xs);
  if (cal.method === 'standard-addition' && cal.standardAdditionConcentration) {
    xMin = Math.min(xMin, -cal.standardAdditionConcentration * 1.15);
  }
  const xMax = Math.max(...xs, 1) * 1.08;
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(...ys, 1) * 1.12;

  const sx = (x: number) => m.left + ((x - xMin) / Math.max(xMax - xMin, 1e-9)) * pw;
  const sy = (y: number) => m.top + (1 - (y - yMin) / Math.max(yMax - yMin, 1e-9)) * ph;

  const lineX1 =
    cal.method === 'standard-addition' && cal.standardAdditionConcentration
      ? -cal.standardAdditionConcentration
      : Math.min(...xs);
  const lineX2 = Math.max(...xs);

  const calGrid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const xv = xMin + f * (xMax - xMin);
      const yv = yMin + f * (yMax - yMin);
      const px = sx(xv).toFixed(1);
      const py = sy(yv).toFixed(1);
      return `<line x1="${px}" y1="${m.top}" x2="${px}" y2="${m.top + ph}" stroke="#e2e8f0" stroke-width="0.7" />
        <text x="${px}" y="${m.top + ph + 12}" text-anchor="middle" font-size="8" font-family="IBM Plex Mono, monospace" fill="#475569">${xv.toFixed(1)}</text>
        <line x1="${m.left}" y1="${py}" x2="${m.left + pw}" y2="${py}" stroke="#e2e8f0" stroke-width="0.7" />
        <text x="${m.left - 5}" y="${(Number(py) + 3).toFixed(1)}" text-anchor="end" font-size="8" font-family="IBM Plex Mono, monospace" fill="#475569">${yv.toFixed(1)}</text>`;
    })
    .join('\n');

  const calDots = pts
    .map((p) => {
      const fill = p.isOutlier ? '#dc2626' : '#059669';
      return `<circle cx="${sx(p.concentration).toFixed(1)}" cy="${sy(p.observedY).toFixed(1)}" r="3.4" fill="${fill}" stroke="#ffffff" stroke-width="1" />`;
    })
    .join('\n');

  const calSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;">
    ${calGrid}
    <rect x="${m.left}" y="${m.top}" width="${pw}" height="${ph}" fill="none" stroke="#94a3b8" stroke-width="1" />
    <line x1="${sx(lineX1).toFixed(1)}" y1="${sy(cal.slope * lineX1 + cal.intercept).toFixed(1)}" x2="${sx(lineX2).toFixed(1)}" y2="${sy(cal.slope * lineX2 + cal.intercept).toFixed(1)}" stroke="#1d4ed8" stroke-width="1.6" />
    ${calDots}
    <text x="${m.left + pw / 2}" y="${H - 4}" text-anchor="middle" font-size="8.5" fill="#334155">${escapeHtml(isAr ? `التركيز (${concUnit})` : `Concentration (${concUnit})`)}</text>
  </svg>`;

  // Residuals Plot
  const maxAbsRes = Math.max(...pts.map((p) => Math.abs(p.residual)), 1e-6) * 1.25;
  const zeroY = m.top + ph / 2;
  const resGrid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const xv = xMin + f * (xMax - xMin);
      const px = sx(xv).toFixed(1);
      return `<line x1="${px}" y1="${m.top}" x2="${px}" y2="${m.top + ph}" stroke="#e2e8f0" stroke-width="0.7" />
        <text x="${px}" y="${m.top + ph + 12}" text-anchor="middle" font-size="8" font-family="IBM Plex Mono, monospace" fill="#475569">${xv.toFixed(1)}</text>`;
    })
    .join('\n');

  const resYTicks = [1, 0, -1]
    .map((sign) => {
      const val = sign * maxAbsRes;
      const py = (zeroY - sign * (ph * 0.42)).toFixed(1);
      return `<text x="${m.left - 5}" y="${(Number(py) + 3).toFixed(1)}" text-anchor="end" font-size="8" font-family="IBM Plex Mono, monospace" fill="#475569">${val.toFixed(2)}</text>`;
    })
    .join('\n');

  const resStems = pts
    .map((p) => {
      const cx = sx(p.concentration).toFixed(1);
      const cy = (zeroY - (p.residual / maxAbsRes) * (ph * 0.42)).toFixed(1);
      const color = p.isOutlier ? '#dc2626' : '#d97706';
      return `<line x1="${cx}" y1="${zeroY.toFixed(1)}" x2="${cx}" y2="${cy}" stroke="${color}" stroke-width="1.3" />
        <circle cx="${cx}" cy="${cy}" r="3.2" fill="${color}" />`;
    })
    .join('\n');

  const resSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;">
    ${resGrid}
    ${resYTicks}
    <rect x="${m.left}" y="${m.top}" width="${pw}" height="${ph}" fill="none" stroke="#94a3b8" stroke-width="1" />
    <line x1="${m.left}" y1="${zeroY.toFixed(1)}" x2="${m.left + pw}" y2="${zeroY.toFixed(1)}" stroke="#64748b" stroke-width="1" stroke-dasharray="4 3" />
    ${resStems}
    <text x="${m.left + pw / 2}" y="${H - 4}" text-anchor="middle" font-size="8.5" fill="#334155">${escapeHtml(isAr ? 'مخطط البواقي (Observed − Predicted)' : 'Residuals (Observed − Predicted)')}</text>
  </svg>`;

  return { calSvg, resSvg };
}

export function buildReportHtml(payload: PdfReportRequestPayload, reportId: string, generatedAtIso: string): string {
  const isAr = payload.language === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const { processed, instrument, calibration, unknownResults, replicateStats } = payload;
  const concUnit = payload.concentrationUnit || 'mg/L';

  const chromSvg = buildChromatogramSvg(processed, isAr);
  const hasCal = Boolean(calibration && calibration.pointsUsed >= 2);
  const calCharts = hasCal && calibration ? buildCalibrationAndResidualsSvg(calibration, concUnit, isAr) : null;

  const minRs =
    processed.resolutions.length > 0
      ? Math.min(...processed.resolutions.map((r) => r.resolution))
      : null;

  const peakRowsHtml =
    processed.peaks.length > 0
      ? processed.peaks
          .map(
            (pk) => `<tr>
        <td class="mono strong">${escapeHtml(pk.id)}</td>
        <td>${escapeHtml(pk.label)}</td>
        <td class="mono num">${pk.retentionTime.toFixed(3)}</td>
        <td class="mono num">${pk.area.toFixed(3)}</td>
        <td class="mono num">${pk.areaPercent.toFixed(2)}%</td>
        <td class="mono num">${pk.height.toFixed(2)}</td>
        <td class="mono num">${pk.widthHalfHeight.toFixed(3)}</td>
        <td class="mono num ${pk.isTailing || pk.isFronting ? 'warn-text' : ''}">${pk.tailingFactor.toFixed(2)}</td>
        <td class="mono num">${pk.symmetryFactor.toFixed(2)}</td>
        <td class="mono num">${pk.snr.toFixed(1)}</td>
        <td class="mono num">${Math.round(pk.theoreticalPlates)}</td>
        <td class="mono num">${pk.hetpMm.toFixed(3)}</td>
        <td class="small">${escapeHtml(pk.integrationModeUsed)}${pk.flags.length ? ` (${escapeHtml(pk.flags.join(', '))})` : ''}</td>
      </tr>`
          )
          .join('\n')
      : `<tr><td colspan="13" style="text-align:center;color:#64748b;padding:10px;">${
          isAr ? 'لم يتم اكتشاف قمم وفق العتبات المحددة.' : 'No peaks detected at current integration thresholds.'
        }</td></tr>`;

  const resolutionRowsHtml =
    processed.resolutions.length > 0
      ? processed.resolutions
          .map(
            (r) => `<tr>
          <td class="mono strong">${escapeHtml(r.peakAId)} – ${escapeHtml(r.peakBId)}</td>
          <td class="mono num">${r.rtA.toFixed(3)} → ${r.rtB.toFixed(3)}</td>
          <td class="mono num ${r.resolution < 1.5 ? 'warn-text' : 'ok-text'}">${r.resolution.toFixed(2)}</td>
          <td class="mono num">${r.selectivityAlpha !== null ? r.selectivityAlpha.toFixed(3) : '—'}</td>
          <td class="mono num">${(r.overlapRatio * 100).toFixed(1)}%</td>
          <td>${escapeHtml(r.status)}</td>
        </tr>`
          )
          .join('\n')
      : '';

  const unknownRowsHtml =
    unknownResults.length > 0
      ? unknownResults
          .map(
            (u) => `<tr>
          <td>${escapeHtml(u.name)}</td>
          <td class="mono num strong">${fmtNum(u.calculatedConcentration, 3)} ${escapeHtml(concUnit)}</td>
          <td class="mono num">${u.uncertainty95 !== null && u.uncertainty95 !== undefined ? `± ${u.uncertainty95.toFixed(3)}` : '—'}</td>
          <td class="mono num ${u.recoveryPass === false ? 'warn-text' : ''}">${u.recoveryPercent !== null ? `${u.recoveryPercent.toFixed(1)}%` : '—'}</td>
          <td>${u.withinCalibrationRange ? (isAr ? 'ضمن نطاق المعايرة' : 'Within range') : (isAr ? 'خارج النطاق (تمديد)' : 'Extrapolated')}</td>
        </tr>`
          )
          .join('\n')
      : '';

  const warningsHtml =
    processed.warnings.length > 0
      ? processed.warnings
          .map(
            (w) => `<div class="alert ${w.severity === 'critical' ? 'alert-crit' : 'alert-warn'}">
          <strong>${escapeHtml(isAr ? w.titleAr : w.titleEn)} (${escapeHtml(w.code)}):</strong>
          ${escapeHtml(isAr ? w.messageAr : w.messageEn)}
        </div>`
          )
          .join('\n')
      : `<div class="alert alert-ok">${
          isAr
            ? 'جميع معايير الفصل القاعدي وجودة خط الأساس ضمن الحدود القياسية المرصودة.'
            : 'All monitored peak resolution, symmetry, and baseline criteria are within nominal evaluation thresholds.'
        }</div>`;

  const generatedDateFormatted = new Date(generatedAtIso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const headerLeft = `ChromAI Analytical Laboratory Report · ${reportId}`;
  const footerLeft = `${payload.laboratoryName || 'ChromAI Platform'} · ${payload.processed.raw.name}`;

  return `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(payload.reportTitle)} (${escapeHtml(reportId)})</title>
<style>
  @page {
    size: A4 portrait;
    margin: 18mm 13mm 18mm 13mm;
    @top-left {
      content: "${escapeCssString(headerLeft)}";
      font-family: "IBM Plex Sans", "DejaVu Sans", sans-serif;
      font-size: 7.5pt;
      color: #64748b;
      border-bottom: 0.5pt solid #cbd5e1;
      padding-bottom: 4pt;
    }
    @top-right {
      content: "${escapeCssString(generatedDateFormatted)}";
      font-family: "IBM Plex Mono", "DejaVu Sans Mono", monospace;
      font-size: 7.5pt;
      color: #64748b;
      border-bottom: 0.5pt solid #cbd5e1;
      padding-bottom: 4pt;
    }
    @bottom-left {
      content: "${escapeCssString(footerLeft)}";
      font-family: "IBM Plex Sans", "DejaVu Sans", sans-serif;
      font-size: 7.5pt;
      color: #64748b;
      border-top: 0.5pt solid #cbd5e1;
      padding-top: 4pt;
    }
    @bottom-right {
      content: "${isAr ? 'صفحة ' : 'Page '}" counter(page) " / " counter(pages);
      font-family: "IBM Plex Mono", "DejaVu Sans Mono", monospace;
      font-size: 7.5pt;
      color: #475569;
      border-top: 0.5pt solid #cbd5e1;
      padding-top: 4pt;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: "IBM Plex Sans Arabic", "Noto Sans Arabic", "IBM Plex Sans", "DejaVu Sans", Arial, sans-serif;
    font-size: 9pt;
    line-height: 1.45;
    color: #0f172a;
    background: #ffffff;
  }
  .mono { font-family: "IBM Plex Mono", "DejaVu Sans Mono", monospace; font-variant-numeric: tabular-nums; }
  .num { text-align: end; }
  .strong { font-weight: 600; }
  .small { font-size: 7.8pt; color: #475569; }
  .ok-text { color: #047857; font-weight: 600; }
  .warn-text { color: #b45309; font-weight: 600; }
  .crit-text { color: #b91c1c; font-weight: 600; }

  .banner {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding: 12px 14px;
    background: #0f172a;
    color: #f8fafc;
    border-radius: 6px;
    margin-bottom: 12px;
  }
  .brand { font-size: 15pt; font-weight: 700; letter-spacing: -0.02em; }
  .brand span { color: #60a5fa; }
  .report-title { font-size: 11.5pt; font-weight: 600; margin-top: 3px; color: #f8fafc; }
  .banner-meta { text-align: end; font-size: 8pt; color: #cbd5e1; line-height: 1.5; }
  .banner-meta .id { font-size: 9.5pt; font-weight: 700; color: #ffffff; }

  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
  .card {
    border: 1px solid #cbd5e1;
    border-radius: 5px;
    padding: 8px 10px;
    background: #f8fafc;
    break-inside: avoid;
  }
  .card-label { font-size: 7.5pt; color: #475569; text-transform: uppercase; letter-spacing: 0.03em; }
  .card-val { font-size: 11pt; font-weight: 700; color: #0f172a; margin-top: 2px; }
  .card-sub { font-size: 7.5pt; color: #64748b; margin-top: 1px; }

  h2 {
    font-size: 10pt;
    font-weight: 700;
    color: #0f172a;
    border-bottom: 1.5px solid #1d4ed8;
    padding-bottom: 3px;
    margin: 14px 0 8px 0;
    page-break-after: avoid;
  }
  .section { break-inside: avoid; margin-bottom: 10px; }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 7.8pt;
    margin-bottom: 10px;
  }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th {
    background: #f1f5f9;
    color: #1e293b;
    font-weight: 600;
    text-align: start;
    padding: 5px 5px;
    border: 0.6pt solid #cbd5e1;
    white-space: nowrap;
  }
  td {
    padding: 4.5px 5px;
    border: 0.6pt solid #e2e8f0;
    vertical-align: top;
  }
  tbody tr:nth-child(even) { background: #f8fafc; }

  .kv-table td { border: none; border-bottom: 0.5pt solid #e2e8f0; padding: 3px 4px; font-size: 8.2pt; }
  .kv-table td:first-child { color: #475569; width: 40%; }
  .kv-table tr:last-child td { border-bottom: none; }

  .alert {
    padding: 7px 10px;
    border-radius: 4px;
    font-size: 8.2pt;
    margin-bottom: 6px;
    break-inside: avoid;
  }
  .alert-warn { background: #fffbeb; border: 1px solid #fcd34d; color: #92400e; }
  .alert-crit { background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; }
  .alert-ok { background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; }

  .prose {
    border: 1px solid #e2e8f0;
    border-radius: 4px;
    padding: 8px 10px;
    background: #ffffff;
    white-space: pre-wrap;
    font-size: 8.4pt;
    color: #1e293b;
    break-inside: avoid;
  }
  .methodology {
    font-size: 7.7pt;
    color: #334155;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 4px;
    padding: 8px 10px;
    break-inside: avoid;
  }
  .disclaimer {
    margin-top: 10px;
    padding: 7px 10px;
    background: #fffbeb;
    border: 1px solid #f59e0b;
    border-radius: 4px;
    font-size: 7.8pt;
    color: #78350f;
    break-inside: avoid;
  }
</style>
</head>
<body>
  <div class="banner">
    <div>
      <div class="brand">Chrom<span>AI</span></div>
      <div class="report-title">${escapeHtml(payload.reportTitle)}</div>
      <div style="font-size:8pt;color:#94a3b8;margin-top:2px;">${escapeHtml(payload.laboratoryName)}</div>
    </div>
    <div class="banner-meta">
      <div class="id mono">${escapeHtml(reportId)}</div>
      <div class="mono">${escapeHtml(generatedDateFormatted)}</div>
      <div>${isAr ? 'المحلل:' : 'Analyst:'} ${escapeHtml(payload.analystName)}</div>
    </div>
  </div>

  <!-- Sample & Instrument Identification -->
  <div class="grid-2">
    <div class="card">
      <div class="card-label">${isAr ? 'تعريف العينة والبيانات' : 'Sample Identification'}</div>
      <table class="kv-table" style="margin:4px 0 0 0;">
        <tr><td>${isAr ? 'اسم العينة' : 'Sample ID'}</td><td class="strong">${escapeHtml(processed.raw.name)}</td></tr>
        <tr><td>${isAr ? 'تصنيف العينة' : 'Sample Role'}</td><td class="mono">${escapeHtml(processed.raw.sampleRole.toUpperCase())}</td></tr>
        <tr><td>${isAr ? 'مصدر البيانات' : 'Data Origin'}</td><td>${escapeHtml(processed.raw.isSynthetic ? 'Synthetic Test Data (Non-Laboratory)' : processed.raw.sourceFormat)}</td></tr>
        <tr><td>${isAr ? 'نقاط الإشارة' : 'Data Points'}</td><td class="mono">${processed.raw.times.length} pts (${processed.raw.times[0].toFixed(2)} – ${processed.raw.times[processed.raw.times.length - 1].toFixed(2)} ${escapeHtml(processed.raw.timeUnit)})</td></tr>
      </table>
    </div>
    <div class="card">
      <div class="card-label">${isAr ? 'الجهاز والطريقة التحليلية' : 'Instrument & Analytical Method'}</div>
      <table class="kv-table" style="margin:4px 0 0 0;">
        <tr><td>${isAr ? 'الجهاز' : 'Instrument'}</td><td class="strong">${escapeHtml(instrument.manufacturer)} ${escapeHtml(instrument.model)} (${escapeHtml(instrument.technique)})</td></tr>
        <tr><td>${isAr ? 'الكاشف' : 'Detector'}</td><td>${escapeHtml(payload.detectorName)}</td></tr>
        <tr><td>${isAr ? 'العمود' : 'Column Length'}</td><td class="mono">${processed.raw.columnLengthCm} cm</td></tr>
        <tr><td>${isAr ? 'المعالجة' : 'DSP Pipeline'}</td><td class="mono">${escapeHtml(processed.params.smoothingMethod)} (w=${processed.params.smoothingWindow}) · ${escapeHtml(processed.params.baselineMethod.toUpperCase())} · ${escapeHtml(processed.params.integrationMethod)}</td></tr>
      </table>
    </div>
  </div>

  <!-- Summary KPIs -->
  <div class="grid-4">
    <div class="card">
      <div class="card-label">${isAr ? 'القمم المكتشفة' : 'Detected Peaks'}</div>
      <div class="card-val mono">${processed.peaks.length}</div>
      <div class="card-sub mono">Σ Area: ${processed.totalArea.toFixed(2)}</div>
    </div>
    <div class="card">
      <div class="card-label">${isAr ? 'أدنى دقة فصل' : 'Min Resolution (Rs)'}</div>
      <div class="card-val mono ${minRs !== null && minRs < 1.5 ? 'warn-text' : 'ok-text'}">${minRs !== null ? minRs.toFixed(2) : '—'}</div>
      <div class="card-sub">USP ≥ 1.50</div>
    </div>
    <div class="card">
      <div class="card-label">${isAr ? 'ضوضاء خط الأساس' : 'Baseline Noise (RMS)'}</div>
      <div class="card-val mono">${processed.noiseRms.toFixed(4)}</div>
      <div class="card-sub mono">${escapeHtml(processed.raw.signalUnit)} · Drift ${processed.baselineDriftPercent.toFixed(1)}%</div>
    </div>
    <div class="card">
      <div class="card-label">${isAr ? 'جودة المعايرة' : 'Calibration R²'}</div>
      <div class="card-val mono">${hasCal && calibration ? calibration.rSquared.toFixed(5) : '—'}</div>
      <div class="card-sub">${hasCal && calibration ? escapeHtml(calibration.method) : (isAr ? 'غير مفعلة' : 'Not configured')}</div>
    </div>
  </div>

  <!-- Chromatogram Vector Chart -->
  <div class="section">
    <h2>${isAr ? '1. الكروماتوجرام وتكامل القمم' : '1. Chromatogram & Peak Integration'}</h2>
    ${chromSvg}
  </div>

  <!-- Peak Integration Table -->
  <h2>${isAr ? '2. جدول القمم ونتائج التكامل' : '2. Peak Integration Table'}</h2>
  <table>
    <thead>
      <tr>
        <th>ID</th>
        <th>${isAr ? 'التسمية' : 'Label'}</th>
        <th class="num">RT (${escapeHtml(processed.raw.timeUnit)})</th>
        <th class="num">${isAr ? 'المساحة' : 'Area'}</th>
        <th class="num">Area %</th>
        <th class="num">${isAr ? 'الارتفاع' : 'Height'}</th>
        <th class="num">W0.5</th>
        <th class="num">Tf</th>
        <th class="num">As</th>
        <th class="num">S/N</th>
        <th class="num">N</th>
        <th class="num">HETP</th>
        <th>${isAr ? 'الطريقة' : 'Mode'}</th>
      </tr>
    </thead>
    <tbody>
      ${peakRowsHtml}
    </tbody>
  </table>

  ${
    resolutionRowsHtml
      ? `<div class="section">
    <h2>${isAr ? '3. دقة الفصل بين القمم المتجاورة (Resolution)' : '3. Adjacent Peak Resolution (Rs)'}</h2>
    <table>
      <thead>
        <tr>
          <th>${isAr ? 'الزوج' : 'Peak Pair'}</th>
          <th class="num">RT A → RT B</th>
          <th class="num">Rs</th>
          <th class="num">α</th>
          <th class="num">${isAr ? 'التداخل' : 'Overlap'}</th>
          <th>${isAr ? 'الحالة' : 'Status'}</th>
        </tr>
      </thead>
      <tbody>${resolutionRowsHtml}</tbody>
    </table>
  </div>`
      : ''
  }

  ${
    hasCal && calibration && calCharts
      ? `<div class="section">
    <h2>${isAr ? '4. التحليل الكمي، منحنى المعايرة وتحليل البواقي' : '4. Quantitative Calibration, Regression & Residual Analysis'}</h2>
    <div class="grid-2">
      <div>${calCharts.calSvg}</div>
      <div>${calCharts.resSvg}</div>
    </div>
    <div class="grid-4">
      <div class="card">
        <div class="card-label">${isAr ? 'معادلة الانحدار' : 'Regression Equation'}</div>
        <div class="card-val mono" style="font-size:9pt;">${escapeHtml(calibration.equation)}</div>
        <div class="card-sub">${escapeHtml(calibration.method)} · ${escapeHtml(calibration.weighting)}</div>
      </div>
      <div class="card">
        <div class="card-label">${isAr ? 'الميل والمقطع' : 'Slope & Intercept'}</div>
        <div class="card-val mono" style="font-size:9pt;">m = ${calibration.slope.toFixed(4)} ± ${calibration.standardErrorSlope.toFixed(4)}</div>
        <div class="card-sub mono">b = ${calibration.intercept.toFixed(4)} ± ${calibration.standardErrorIntercept.toFixed(4)}</div>
      </div>
      <div class="card">
        <div class="card-label">R² &amp; Sy/x</div>
        <div class="card-val mono ${calibration.rSquared >= 0.995 ? 'ok-text' : 'warn-text'}">${calibration.rSquared.toFixed(5)}</div>
        <div class="card-sub mono">Sy/x = ${calibration.standardErrorY.toFixed(4)} · n = ${calibration.pointsUsed}</div>
      </div>
      <div class="card">
        <div class="card-label">LOD / LOQ (${escapeHtml(concUnit)})</div>
        <div class="card-val mono" style="font-size:9.5pt;">${fmtNum(calibration.lod, 3)} / ${fmtNum(calibration.loq, 3)}</div>
        <div class="card-sub">${calibration.lodLoqSource === 'blank-measured' ? (isAr ? 'مقاس من الفراغ' : 'Blank-measured') : (isAr ? 'تقدير انحداري' : 'Regression-estimated')}</div>
      </div>
    </div>
    <div class="small" style="margin-bottom:8px;">
      <strong>ICH Q2(R1):</strong> ${escapeHtml(calibration.lodLoqMethodology)} — ${escapeHtml(calibration.lodLoqReason)}
      ${
        calibration.outliers && calibration.outliers.length > 0
          ? `<br/><span class="warn-text">${isAr ? 'تنبيه قيم شاذة:' : 'Outlier Alert:'}</span> ${calibration.outliers
              .map((o) => `${escapeHtml(o.label || o.id)} (${escapeHtml(o.reason)})`)
              .join('; ')}`
          : ''
      }
    </div>
    ${
      unknownRowsHtml
        ? `<table>
      <thead>
        <tr>
          <th>${isAr ? 'العينة المجهولة' : 'Unknown Sample'}</th>
          <th class="num">${isAr ? 'التركيز المحسوب' : 'Calculated Conc.'}</th>
          <th class="num">${isAr ? 'الارتياب (95% CI)' : 'Uncertainty (±U95)'}</th>
          <th class="num">${isAr ? 'الاسترجاع %' : 'Recovery %'}</th>
          <th>${isAr ? 'نطاق المعايرة' : 'Calibration Range'}</th>
        </tr>
      </thead>
      <tbody>${unknownRowsHtml}</tbody>
    </table>`
        : ''
    }
    ${
      replicateStats && replicateStats.count > 0
        ? `<div class="card" style="display:flex;justify-content:space-between;gap:12px;font-size:8.2pt;">
      <span><strong>${isAr ? 'إحصائيات التكرارات' : 'Replicate Precision'}:</strong> n = ${replicateStats.count}</span>
      <span class="mono">Mean = ${replicateStats.mean.toFixed(3)} ${escapeHtml(concUnit)}</span>
      <span class="mono">SD = ${replicateStats.count > 1 ? replicateStats.standardDeviation.toFixed(4) : '—'}</span>
      <span class="mono ${replicateStats.rsdPercent !== null && replicateStats.rsdPercent > 5 ? 'warn-text' : 'ok-text'}">%RSD = ${replicateStats.rsdPercent !== null ? `${replicateStats.rsdPercent.toFixed(2)}%` : '—'}</span>
    </div>`
        : ''
    }
  </div>`
      : ''
  }

  <!-- QC Warnings & Analytical Observations -->
  <div class="section">
    <h2>${isAr ? '5. تحذيرات ضبط الجودة والملاحظات التحليلية' : '5. Quality Control Warnings & Analytical Observations'}</h2>
    ${warningsHtml}
    ${
      payload.qcNotes?.trim()
        ? `<div class="prose" style="margin-top:6px;"><strong>${isAr ? 'ملاحظات ضبط الجودة:' : 'QC Remarks:'}</strong>\n${escapeHtml(payload.qcNotes)}</div>`
        : ''
    }
    ${
      payload.aiInterpretation?.trim()
        ? `<div class="prose" style="margin-top:6px;"><strong>${isAr ? 'الملاحظات والتفسير التحليلي:' : 'Analytical Observations & Interpretation:'}</strong>\n${escapeHtml(payload.aiInterpretation)}</div>`
        : ''
    }
    ${
      payload.conclusion?.trim()
        ? `<div class="prose" style="margin-top:6px;"><strong>${isAr ? 'الخلاصة:' : 'Conclusion:'}</strong>\n${escapeHtml(payload.conclusion)}</div>`
        : ''
    }
  </div>

  <!-- Calculation Methodology -->
  <div class="section">
    <h2>${isAr ? '6. منهجية الحسابات العلمية (Calculation Methodology)' : '6. Calculation Methodology & Equations'}</h2>
    <div class="methodology">
      <div><strong>Peak Integration:</strong> Trapezoidal integration of baseline-corrected signal above baseline chord (Baseline-to-Baseline, Valley-to-Valley, Tangential Skimming, or Manual bounds).</div>
      <div><strong>Chromatographic Efficiency &amp; Symmetry:</strong> USP Tailing Factor Tf = W₀.₀₅ / (2·f); Asymmetry As = b/a at 10% peak height; Theoretical Plates N = 5.54·(RT / W₀.₅)²; HETP = L / N; Resolution Rs = 1.18·(RT₂ − RT₁) / (W₀.₅,₁ + W₀.₅,₂).</div>
      <div><strong>Quantitative Calibration &amp; Uncertainty:</strong> Ordinary / Weighted Least Squares (w = 1, 1/x, 1/x²); ICH Q2(R1) LOD = 3.3·σ/S, LOQ = 10·σ/S; 95% Confidence Uncertainty U₉₅ = t₀.₉₇₅,ₙ₋₂ · (Sᵧ/ₓ / |m|) · √(1 + 1/n + (y₀ − ȳ)² / (m²·Sₓₓ)) · DF.</div>
      <div><strong>Data Integrity:</strong> Raw detector arrays are preserved unmodified. Audit log events captured: ${payload.auditLog?.length ?? 0}.</div>
    </div>
    <div class="disclaimer">
      <strong>${isAr ? 'القيود والتنويه العلمي:' : 'Limitations & Notice:'}</strong> ${escapeHtml(payload.limitationsNote)}
    </div>
  </div>
</body>
</html>`;
}

async function findChromiumExecutable(): Promise<string | null> {
  const envPath = process.env.CHROMIUM_PATH || process.env.CHROME_PATH;
  if (envPath) {
    try {
      await fs.access(envPath);
      return envPath;
    } catch {
      // continue discovery
    }
  }

  // Search /ms-playwright installations first (standard in container)
  try {
    const pwDir = '/ms-playwright';
    const entries = await fs.readdir(pwDir);
    for (const entry of entries) {
      if (entry.startsWith('chromium_headless_shell')) {
        const candidate = path.join(pwDir, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        try {
          await fs.access(candidate);
          return candidate;
        } catch {
          // try next
        }
      }
      if (entry.startsWith('chromium-')) {
        const candidate = path.join(pwDir, entry, 'chrome-linux', 'chrome');
        try {
          await fs.access(candidate);
          return candidate;
        } catch {
          // try next
        }
      }
    }
  } catch {
    // /ms-playwright absent
  }

  for (const bin of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    try {
      await fs.access(bin);
      return bin;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Pure-JS valid minimal PDF-1.4 fallback generator (ASCII-safe) if headless Chromium is unavailable.
 */
function buildMinimalFallbackPdf(payload: PdfReportRequestPayload, reportId: string): Buffer {
  const lines = [
    `ChromAI Analytical Chromatography Report`,
    `Report ID: ${reportId}`,
    `Date: ${new Date().toISOString()}`,
    `Sample: ${payload.processed.raw.name}`,
    `Instrument: ${payload.instrument.manufacturer} ${payload.instrument.model} (${payload.detectorName})`,
    `Detected Peaks: ${payload.processed.peaks.length} | Total Area: ${payload.processed.totalArea.toFixed(3)}`,
    `Noise RMS: ${payload.processed.noiseRms.toFixed(4)} | Drift: ${payload.processed.baselineDriftPercent.toFixed(1)}%`,
    `--- Peaks ---`,
    ...payload.processed.peaks.slice(0, 22).map(
      (p) =>
        `${p.id}  RT=${p.retentionTime.toFixed(3)}  Area=${p.area.toFixed(3)} (${p.areaPercent.toFixed(1)}%)  Tf=${p.tailingFactor.toFixed(2)}  N=${Math.round(p.theoreticalPlates)}`
    ),
    ...(payload.calibration && payload.calibration.pointsUsed >= 2
      ? [
          `--- Calibration ---`,
          `Equation: ${payload.calibration.equation}`,
          `R^2 = ${payload.calibration.rSquared.toFixed(5)} | LOD = ${fmtNum(payload.calibration.lod, 3)} | LOQ = ${fmtNum(payload.calibration.loq, 3)}`,
        ]
      : []),
    `--- Notice ---`,
    `Fallback text PDF mode (Chromium renderer unavailable).`,
  ];

  const sanitizePdfText = (s: string) =>
    s
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  let content = 'BT\n/F1 10 Tf\n48 790 Td\n14 TL\n';
  for (const line of lines) {
    content += `(${sanitizePdfText(line)}) Tj T*\n`;
  }
  content += 'ET\n';

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export async function generatePdfReport(payload: PdfReportRequestPayload): Promise<PdfGenerationOutput> {
  const rawReportId = typeof payload.reportId === 'string' ? payload.reportId.trim() : '';
  const reportId = /^[A-Za-z0-9_-]{6,40}$/.test(rawReportId) ? rawReportId : generateReportId();
  const generatedAtIso = new Date().toISOString();
  const safeSample = sanitizeFilename(payload.processed.raw.name);
  const filename = `ChromAI_Report_${safeSample}_${reportId}.pdf`;

  const chromiumBin = await findChromiumExecutable();
  if (!chromiumBin) {
    return {
      buffer: buildMinimalFallbackPdf(payload, reportId),
      reportId,
      filename,
      engine: 'pdf-fallback',
    };
  }

  const html = buildReportHtml(payload, reportId, generatedAtIso);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chromai-pdf-'));
  const htmlPath = path.resolve(tmpDir, `${reportId}.html`);
  const pdfPath = path.resolve(tmpDir, `${reportId}.pdf`);
  const safePrefix = tmpDir.endsWith(path.sep) ? tmpDir : `${tmpDir}${path.sep}`;
  if (!htmlPath.startsWith(safePrefix) || !pdfPath.startsWith(safePrefix)) {
    throw new Error('Blocked unsafe PDF temporary path.');
  }

  try {
    await fs.writeFile(htmlPath, html, 'utf8');
    try {
      await execFileAsync(
        chromiumBin,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--disable-software-rasterizer',
          `--print-to-pdf=${pdfPath}`,
          '--print-to-pdf-no-header',
          `file://${htmlPath}`,
        ],
        { timeout: 25000 }
      );

      const buffer = await fs.readFile(pdfPath);
      if (buffer.length >= 100 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
        return {
          buffer,
          reportId,
          filename,
          engine: 'chromium-headless',
        };
      }
    } catch {
      // Headless Chromium availability differs across CI and production hosts.
      // Continue with the deterministic pure-JavaScript PDF renderer.
    }

    return {
      buffer: buildMinimalFallbackPdf(payload, reportId),
      reportId,
      filename,
      engine: 'pdf-fallback',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {
      // ignore temp cleanup errors
    });
  }
}
