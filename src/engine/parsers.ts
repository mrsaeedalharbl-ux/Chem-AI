import { readFirstXlsxSheet } from '../utils/safeXlsx';
import {
  DataValidationIssue,
  DataValidationReport,
  DuplicateTimestampStrategy,
} from './types';

export interface ParsedTabularPreview {
  detectedFormat:
    | 'Shimadzu LabSolutions ASCII/CSV'
    | 'CSV'
    | 'TSV'
    | 'TXT'
    | 'XLSX'
    | 'JCAMP-DX'
    | 'mzML (Uncompressed ASCII)'
    | 'Unsupported Binary';
  headers: string[];
  rows: string[][];
  suggestedTimeCol: number;
  suggestedSignalCol: number;
  metadata: Record<string, string>;
  timeUnitGuess: 'min' | 's';
  signalUnitGuess: string;
  warning?: string;
}

export interface ExtractedTrace {
  times: number[];
  signals: number[];
  originalRowIndices: number[];
  droppedRows: number;
  validation: DataValidationReport;
}

/**
 * Auto-detect delimiter from non-empty data lines.
 */
function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 25);
  const candidates = ['\t', ',', ';'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sample
      .map((l) => l.split(delim).length)
      .filter((c) => c >= 2);
    if (counts.length < 3) continue;
    const median = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    const consistent = counts.filter((c) => c === median).length;
    const score = consistent * median;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  if (bestScore <= 0) {
    return 'WHITESPACE';
  }
  return bestDelim;
}

function splitLine(line: string, delim: string): string[] {
  if (delim === 'WHITESPACE') {
    return line.trim().split(/\s+/);
  }
  return line.split(delim).map((cell) => cell.trim().replace(/^"|"$/g, ''));
}

function isNumericCell(val: string): boolean {
  if (!val) return false;
  const cleaned = val.trim();
  if (!cleaned) return false;
  return !Number.isNaN(Number(cleaned)) && Number.isFinite(Number(cleaned));
}

function guessColumns(headers: string[], rows: string[][]): {
  timeCol: number;
  signalCol: number;
  timeUnit: 'min' | 's';
  signalUnit: string;
} {
  let timeCol = -1;
  let signalCol = -1;
  let timeUnit: 'min' | 's' = 'min';
  let signalUnit = 'mAU';

  const lowerHeaders = headers.map((h) => h.toLowerCase());
  for (let i = 0; i < lowerHeaders.length; i++) {
    const h = lowerHeaders[i];
    if (timeCol === -1 && /(r\.?\s*time|ret.*time|time|min|sec|rt\b)/.test(h)) {
      timeCol = i;
      if (/\(s\)|\bsec\b|seconds/.test(h)) timeUnit = 's';
    } else if (
      signalCol === -1 &&
      /(intensity|signal|response|absorb|mau|pa|uv|mv|tic|counts|height|detector|ch1|fid|tcd)/.test(h)
    ) {
      signalCol = i;
      if (/\bpa\b/.test(h)) signalUnit = 'pA';
      else if (/\buv\b|µv/.test(h)) signalUnit = 'uV';
      else if (/\bmv\b/.test(h)) signalUnit = 'mV';
      else if (/count|tic/.test(h)) signalUnit = 'counts';
      else if (/mau/.test(h)) signalUnit = 'mAU';
    }
  }

  // Fallback: inspect first few rows for numeric columns (monotonic column = time)
  const numericCols: number[] = [];
  const sampleRows = rows.slice(0, 15);
  const maxCols = Math.max(headers.length, ...sampleRows.map((r) => r.length));
  for (let col = 0; col < maxCols; col++) {
    let numCount = 0;
    for (const r of sampleRows) {
      if (isNumericCell(r[col] ?? '')) numCount++;
    }
    if (numCount >= Math.max(2, Math.floor(sampleRows.length * 0.7))) {
      numericCols.push(col);
    }
  }

  if (timeCol === -1 && numericCols.length >= 1) {
    // Prefer strictly non-decreasing column as Time
    for (const col of numericCols) {
      const vals = sampleRows.map((r) => Number(r[col])).filter(Number.isFinite);
      let monotonic = vals.length >= 3;
      for (let i = 1; i < vals.length; i++) {
        if (vals[i] < vals[i - 1]) monotonic = false;
      }
      if (monotonic) {
        timeCol = col;
        break;
      }
    }
    if (timeCol === -1) timeCol = numericCols[0];
  }

  if (signalCol === -1) {
    signalCol = numericCols.find((c) => c !== timeCol) ?? (timeCol === 0 ? 1 : 0);
  }

  return {
    timeCol: Math.max(0, timeCol),
    signalCol: Math.max(0, signalCol),
    timeUnit,
    signalUnit,
  };
}

/**
 * Parse JCAMP-DX (.jdx / .dx) file text.
 */
function parseJcampDx(content: string): ParsedTabularPreview {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const metadata: Record<string, string> = {};
  let firstX = 0;
  let lastX = 10;
  let deltaX = 0;
  let nPoints = 0;
  let xFactor = 1;
  let yFactor = 1;
  let xUnits = 'min';
  let yUnits = 'mAU';
  let dataMode: 'none' | 'xydata' | 'xypoints' = 'none';
  const rows: string[][] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('##')) {
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(2, eqIdx).trim().toUpperCase();
      const val = line.slice(eqIdx + 1).trim();
      metadata[key] = val;

      if (key === 'FIRSTX') firstX = Number(val) || 0;
      else if (key === 'LASTX') lastX = Number(val) || 10;
      else if (key === 'DELTAX') deltaX = Number(val) || 0;
      else if (key === 'NPOINTS') nPoints = Number(val) || 0;
      else if (key === 'XFACTOR') xFactor = Number(val) || 1;
      else if (key === 'YFACTOR') yFactor = Number(val) || 1;
      else if (key === 'XUNITS') xUnits = val;
      else if (key === 'YUNITS') yUnits = val;
      else if (key === 'XYDATA') dataMode = 'xydata';
      else if (key === 'XYPOINTS') dataMode = 'xypoints';
      else if (key === 'END') dataMode = 'none';
      continue;
    }

    if (dataMode === 'xypoints') {
      const pairs = line.split(/[;\s]+/).filter(Boolean);
      for (const pair of pairs) {
        const parts = pair.split(',');
        if (parts.length === 2 && isNumericCell(parts[0]) && isNumericCell(parts[1])) {
          rows.push([
            String(Number(parts[0]) * xFactor),
            String(Number(parts[1]) * yFactor),
          ]);
        }
      }
    } else if (dataMode === 'xydata') {
      const tokens = line.split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
      if (tokens.length >= 2) {
        const step =
          deltaX > 0
            ? deltaX
            : nPoints > 1
            ? (lastX - firstX) / (nPoints - 1)
            : 0.01;
        const startX = tokens[0] * xFactor;
        for (let k = 1; k < tokens.length; k++) {
          const t = startX + (k - 1) * step;
          const y = tokens[k] * yFactor;
          rows.push([t.toFixed(5), y.toFixed(5)]);
        }
      }
    }
  }

  return {
    detectedFormat: 'JCAMP-DX',
    headers: [`Time (${xUnits})`, `Signal (${yUnits})`],
    rows,
    suggestedTimeCol: 0,
    suggestedSignalCol: 1,
    metadata,
    timeUnitGuess: /sec/i.test(xUnits) ? 's' : 'min',
    signalUnitGuess: yUnits || 'mAU',
    warning:
      rows.length === 0
        ? 'No uncompressed XYDATA or XYPOINTS records were found in this JCAMP-DX file.'
        : undefined,
  };
}

/**
 * Parse text-based formats: Shimadzu LabSolutions CSV/TXT, standard CSV, TSV, TXT, JCAMP-DX, or mzML notice.
 */
export function parseChromatogramText(
  rawContent: string,
  fileName: string = 'data.csv'
): ParsedTabularPreview {
  const content = rawContent.replace(/^\uFEFF/, '');
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith('.jdx') || lowerName.endsWith('.dx') || content.includes('##JCAMP-DX')) {
    return parseJcampDx(content);
  }

  if (lowerName.endsWith('.mzml') || lowerName.endsWith('.cdf') || lowerName.endsWith('.netcdf')) {
    return {
      detectedFormat: 'Unsupported Binary',
      headers: [],
      rows: [],
      suggestedTimeCol: 0,
      suggestedSignalCol: 1,
      metadata: { fileName },
      timeUnitGuess: 'min',
      signalUnitGuess: 'counts',
      warning:
        'Binary-encoded mzML / NetCDF (AIA/ANDI) files require a local converter (such as ProteoWizard msConvert or OpenChrom) to export Time/Intensity CSV or JCAMP-DX before direct browser parsing.',
    };
  }

  const allLines = content.split(/\r?\n/);
  const metadata: Record<string, string> = {};
  let isLabSolutions =
    /\[Header\]|\[Chromatogram|Shimadzu|LabSolutions|R\.Time/i.test(content.slice(0, 2500));

  // Extract metadata lines before numeric table starts (supports Shimadzu LabSolutions header blocks)
  let dataStartIndex = 0;
  let headerLineIndex = -1;

  for (let i = 0; i < Math.min(allLines.length, 250); i++) {
    const trimmed = allLines[i].trim();
    if (!trimmed) continue;

    if (/^\[Chromatogram/i.test(trimmed)) {
      isLabSolutions = true;
      continue;
    }

    // Check if this line is the column header like "R.Time (min),Intensity" or "Time,Signal"
    if (
      /(r\.?\s*time|ret.*time|time\b)/i.test(trimmed) &&
      /(intensity|signal|response|mau|pa|uv|mv|ch|detector|counts|absorb)/i.test(trimmed)
    ) {
      headerLineIndex = i;
      dataStartIndex = i + 1;
      break;
    }

    // Check if line already looks purely numeric with >=2 columns
    const probe = trimmed.split(/[\t,; ]+/).filter(Boolean);
    if (probe.length >= 2 && isNumericCell(probe[0]) && isNumericCell(probe[1])) {
      dataStartIndex = i;
      if (i > 0 && allLines[i - 1].trim() && !allLines[i - 1].trim().startsWith('[')) {
        const prevParts = allLines[i - 1].trim().split(/[\t,;]+/);
        if (prevParts.length >= 2 && !isNumericCell(prevParts[0])) {
          headerLineIndex = i - 1;
        }
      }
      break;
    }

    // Record key-value metadata lines (e.g. "Sample Name,BTEX_Std_01" or "Detector: FID")
    const kv = trimmed.split(/[\t,:]/);
    if (kv.length >= 2 && kv[0].length < 40) {
      metadata[kv[0].trim()] = kv.slice(1).join(':').trim();
    }
  }

  const dataLines = allLines
    .slice(dataStartIndex)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('['));

  const delim = detectDelimiter(dataLines);
  const rows: string[][] = [];
  for (const line of dataLines) {
    // Stop if another Shimadzu section starts (e.g. [Peak Table])
    if (line.startsWith('[') && rows.length > 10) break;
    const cols = splitLine(line, delim);
    if (cols.length >= 2 && cols.some(isNumericCell)) {
      rows.push(cols);
    }
  }

  let headers: string[] = [];
  if (headerLineIndex >= 0) {
    headers = splitLine(allLines[headerLineIndex].trim(), delim);
  } else if (rows.length > 0) {
    headers = rows[0].map((_, idx) => `Column ${idx + 1}`);
  }

  const guessed = guessColumns(headers, rows);

  let detectedFormat: ParsedTabularPreview['detectedFormat'] = 'CSV';
  if (isLabSolutions) detectedFormat = 'Shimadzu LabSolutions ASCII/CSV';
  else if (lowerName.endsWith('.tsv') || delim === '\t') detectedFormat = 'TSV';
  else if (lowerName.endsWith('.txt') || delim === 'WHITESPACE') detectedFormat = 'TXT';

  return {
    detectedFormat,
    headers,
    rows,
    suggestedTimeCol: guessed.timeCol,
    suggestedSignalCol: guessed.signalCol,
    metadata,
    timeUnitGuess: guessed.timeUnit,
    signalUnitGuess: guessed.signalUnit,
    ...(rows.length === 0
      ? { warning: 'No numeric chromatogram data rows were detected in the uploaded file.' }
      : {}),
  };
}

/**
 * Parse Excel (.xlsx) workbook ArrayBuffer using safe OOXML parser.
 */
export function parseChromatogramExcel(buffer: ArrayBuffer): ParsedTabularPreview {
  const { sheetName: firstSheetName, matrix } = readFirstXlsxSheet(buffer);

  const metadata: Record<string, string> = { sheetName: firstSheetName };
  let headerIdx = -1;
  let dataStart = 0;

  for (let i = 0; i < Math.min(matrix.length, 60); i++) {
    const row = matrix[i].map((c) => String(c ?? '').trim());
    const nonEmpty = row.filter(Boolean);
    if (nonEmpty.length < 2) continue;

    if (isNumericCell(row[0]) && isNumericCell(row[1])) {
      dataStart = i;
      if (i > 0) headerIdx = i - 1;
      break;
    }
    if (
      row.some((c) => /time|r\.?time|rt/i.test(c)) &&
      row.some((c) => /signal|intensity|response|mau|pa|uv|area/i.test(c))
    ) {
      headerIdx = i;
      dataStart = i + 1;
      break;
    }
    if (nonEmpty.length === 2) {
      metadata[nonEmpty[0]] = nonEmpty[1];
    }
  }

  const rows: string[][] = [];
  for (let i = dataStart; i < matrix.length; i++) {
    const row = matrix[i].map((c) => String(c ?? '').trim());
    if (row.length >= 2 && row.some(isNumericCell)) {
      rows.push(row);
    }
  }

  const headers =
    headerIdx >= 0
      ? matrix[headerIdx].map((c, idx) => String(c ?? '').trim() || `Column ${idx + 1}`)
      : rows[0]?.map((_, idx) => `Column ${idx + 1}`) ?? [];

  const guessed = guessColumns(headers, rows);

  return {
    detectedFormat: 'XLSX',
    headers,
    rows,
    suggestedTimeCol: guessed.timeCol,
    suggestedSignalCol: guessed.signalCol,
    metadata,
    timeUnitGuess: guessed.timeUnit,
    signalUnitGuess: guessed.signalUnit,
  };
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

/**
 * Validate numeric time/signal arrays directly (also used for programmatic / synthetic / stored traces).
 * Never mutates input arrays; returns a full DataValidationReport plus clean sorted arrays if needed.
 */
export function validateRawArrays(
  rawTimes: readonly number[],
  rawSignals: readonly number[],
  timeUnit: 'min' | 's' = 'min',
  duplicateStrategy: DuplicateTimestampStrategy = 'average'
): ExtractedTrace {
  const n = Math.min(rawTimes.length, rawSignals.length);
  let nanCount = 0;
  let infinityCount = 0;
  let nonNumericCount = 0;
  const validPairs: { t: number; y: number; rowIdx: number }[] = [];

  for (let i = 0; i < n; i++) {
    const t = rawTimes[i];
    const y = rawSignals[i];
    if (typeof t !== 'number' || typeof y !== 'number') {
      nonNumericCount++;
      continue;
    }
    if (Number.isNaN(t) || Number.isNaN(y)) {
      nanCount++;
      continue;
    }
    if (!Number.isFinite(t) || !Number.isFinite(y)) {
      infinityCount++;
      continue;
    }
    validPairs.push({ t, y, rowIdx: i });
  }

  let isMonotonicOriginal = true;
  for (let i = 1; i < validPairs.length; i++) {
    if (validPairs[i].t < validPairs[i - 1].t) {
      isMonotonicOriginal = false;
      break;
    }
  }

  let wasSortedByTime = false;
  if (!isMonotonicOriginal) {
    validPairs.sort((a, b) => a.t - b.t || a.rowIdx - b.rowIdx);
    wasSortedByTime = true;
  }

  // Documented duplicate-timestamp aggregation (never silently overwrites with exponential decay)
  const times: number[] = [];
  const signals: number[] = [];
  const originalRowIndices: number[] = [];
  let duplicateTimestampCount = 0;

  let idx = 0;
  while (idx < validPairs.length) {
    const groupStart = idx;
    const baseT = validPairs[idx].t;
    while (
      idx + 1 < validPairs.length &&
      Math.abs(validPairs[idx + 1].t - baseT) < 1e-9
    ) {
      idx++;
    }
    const groupLen = idx - groupStart + 1;
    if (groupLen === 1) {
      times.push(validPairs[groupStart].t);
      signals.push(validPairs[groupStart].y);
      originalRowIndices.push(validPairs[groupStart].rowIdx);
    } else {
      duplicateTimestampCount += groupLen - 1;
      const ys: number[] = [];
      let sum = 0;
      for (let k = groupStart; k <= idx; k++) {
        ys.push(validPairs[k].y);
        sum += validPairs[k].y;
      }
      let resolvedY = sum / groupLen;
      let resolvedRow = validPairs[groupStart].rowIdx;
      if (duplicateStrategy === 'keep-first') {
        resolvedY = ys[0];
        resolvedRow = validPairs[groupStart].rowIdx;
      } else if (duplicateStrategy === 'keep-last') {
        resolvedY = ys[ys.length - 1];
        resolvedRow = validPairs[idx].rowIdx;
      } else if (duplicateStrategy === 'median') {
        resolvedY = computeMedian(ys);
        resolvedRow = validPairs[groupStart].rowIdx;
      }
      times.push(baseT);
      signals.push(resolvedY);
      originalRowIndices.push(resolvedRow);
    }
    idx++;
  }

  // Sampling interval diagnostics (avoid full-array sort on huge datasets by strided sampling for median/CV)
  let minDt = Infinity;
  let maxDt = 0;
  let dtSum = 0;
  let dtCount = 0;
  const dtSampleStep = Math.max(1, Math.floor(times.length / 8000));
  const dtSamples: number[] = [];

  for (let i = 1; i < times.length; i++) {
    const dt = times[i] - times[i - 1];
    if (dt > 0) {
      if (dt < minDt) minDt = dt;
      if (dt > maxDt) maxDt = dt;
      dtSum += dt;
      dtCount++;
      if (i % dtSampleStep === 0) dtSamples.push(dt);
    }
  }
  if (!Number.isFinite(minDt)) minDt = 0;
  const meanDt = dtCount > 0 ? dtSum / dtCount : 0;
  const medianDt = dtSamples.length > 0 ? computeMedian(dtSamples) : meanDt;

  let dtVar = 0;
  for (const d of dtSamples) {
    const diff = d - meanDt;
    dtVar += diff * diff;
  }
  const dtStd = dtSamples.length > 1 ? Math.sqrt(dtVar / (dtSamples.length - 1)) : 0;
  const samplingCvPercent = meanDt > 1e-12 ? (dtStd / meanDt) * 100 : 0;
  const irregularSamplingDetected =
    dtCount >= 5 && (samplingCvPercent > 10 || (medianDt > 1e-12 && maxDt / medianDt > 2.5));

  const secondsPerUnit = timeUnit === 'min' ? 60 : 1;
  const samplingRateHzEstimate =
    medianDt > 1e-12 ? 1 / (medianDt * secondsPerUnit) : 0;

  // Signal range, negative values, and flat-top saturation plateau detection
  let minSignal = Infinity;
  let maxSignal = -Infinity;
  let negativeSignalCount = 0;
  for (let i = 0; i < signals.length; i++) {
    const v = signals[i];
    if (v < minSignal) minSignal = v;
    if (v > maxSignal) maxSignal = v;
    if (v < 0) negativeSignalCount++;
  }
  if (!Number.isFinite(minSignal)) {
    minSignal = 0;
    maxSignal = 0;
  }

  let saturationPlateauPoints = 0;
  const span = maxSignal - minSignal;
  if (span > 1e-9 && signals.length >= 10) {
    const ceilThreshold = minSignal + span * 0.985;
    const flatTol = Math.max(span * 1e-4, 1e-6);
    let runLen = 0;
    for (let i = 1; i < signals.length; i++) {
      if (signals[i] >= ceilThreshold && Math.abs(signals[i] - signals[i - 1]) <= flatTol) {
        runLen++;
      } else {
        if (runLen >= 4) saturationPlateauPoints += runLen + 1;
        runLen = 0;
      }
    }
    if (runLen >= 4) saturationPlateauPoints += runLen + 1;
  }

  const issues: DataValidationIssue[] = [];
  if (nanCount > 0) {
    issues.push({
      code: 'NAN_VALUES',
      severity: 'warning',
      count: nanCount,
      messageEn: `${nanCount} NaN/missing measurement(s) excluded from numeric array while preserving original row indices.`,
      messageAr: `تم استبعاد ${nanCount} قيمة مفقودة (NaN) مع الاحتفاظ بفهارس الصفوف الأصلية.`,
    });
  }
  if (infinityCount > 0) {
    issues.push({
      code: 'INFINITY_VALUES',
      severity: 'warning',
      count: infinityCount,
      messageEn: `${infinityCount} infinite value(s) detected and quarantined during validation.`,
      messageAr: `تم رصد وعزل ${infinityCount} قيمة غير منتهية (Infinity) أثناء التحقق.`,
    });
  }
  if (duplicateTimestampCount > 0) {
    issues.push({
      code: 'DUPLICATE_TIMESTAMPS',
      severity: 'warning',
      count: duplicateTimestampCount,
      messageEn: `${duplicateTimestampCount} duplicate timestamp(s) resolved using documented '${duplicateStrategy}' strategy.`,
      messageAr: `تمت معالجة ${duplicateTimestampCount} طابع زمني مكرر باستخدام إستراتيجية '${duplicateStrategy}' الموثقة.`,
    });
  }
  if (!isMonotonicOriginal) {
    issues.push({
      code: 'NON_MONOTONIC_TIME',
      severity: 'warning',
      messageEn: 'Time axis was not strictly monotonic ascending; sorted by timestamp while preserving original row indices.',
      messageAr: 'المحور الزمني لم يكن مرتباً تصاعدياً بشكل صارم؛ تم ترتيبه مع حفظ الفهارس الأصلية.',
    });
  }
  if (irregularSamplingDetected) {
    issues.push({
      code: 'IRREGULAR_SAMPLING',
      severity: 'info',
      messageEn: `Irregular sampling intervals detected (median Δt=${medianDt.toFixed(5)} ${timeUnit}, CV=${samplingCvPercent.toFixed(1)}%). Time-unit distance and variable-Δt trapezoidal integration applied.`,
      messageAr: `تم رصد فواصل أخذ عينات غير منتظمة (الوسيط Δt=${medianDt.toFixed(5)} ${timeUnit}، معامل التباين ${samplingCvPercent.toFixed(1)}%). يتم استخدام التكامل بالزمن الفعلي.`,
    });
  }
  if (negativeSignalCount > 0) {
    issues.push({
      code: 'NEGATIVE_SIGNALS',
      severity: 'info',
      count: negativeSignalCount,
      messageEn: `${negativeSignalCount} negative signal reading(s) detected (min=${minSignal.toFixed(3)}). Baseline correction will preserve true positive peaks above negative baseline.`,
      messageAr: `تم رصد ${negativeSignalCount} قراءة إشارة سالبة (الأدنى ${minSignal.toFixed(3)}). سيعالج تصحيح خط الأساس القمم الموجبة بدقة.`,
    });
  }
  if (saturationPlateauPoints > 0) {
    issues.push({
      code: 'DETECTOR_SATURATION_RAW',
      severity: 'critical',
      count: saturationPlateauPoints,
      messageEn: `Possible detector saturation plateau detected (${saturationPlateauPoints} clipped apex points near max=${maxSignal.toFixed(2)}).`,
      messageAr: `احتمالية تشبع الكاشف (${saturationPlateauPoints} نقطة مسطحة قرب الحد الأعلى ${maxSignal.toFixed(2)}).`,
    });
  }

  return {
    times,
    signals,
    originalRowIndices,
    droppedRows: nanCount + infinityCount + nonNumericCount,
    validation: {
      originalRowCount: n,
      validPointCount: times.length,
      nanCount,
      infinityCount,
      nonNumericCount,
      duplicateTimestampCount,
      duplicateStrategy,
      isMonotonicOriginal,
      wasSortedByTime,
      irregularSamplingDetected,
      medianDt,
      minDt,
      maxDt,
      samplingRateHzEstimate,
      samplingCvPercent,
      negativeSignalCount,
      minSignal,
      maxSignal,
      saturationPlateauPoints,
      originalRowIndices: originalRowIndices.length <= 25000 ? originalRowIndices : undefined,
      issues,
    },
  };
}

/**
 * Extract clean monotonic numeric (times, signals) arrays with full scientific validation report.
 */
export function extractTraceFromTable(
  rows: readonly string[][],
  timeCol: number,
  signalCol: number,
  duplicateStrategy: DuplicateTimestampStrategy = 'average',
  timeUnit: 'min' | 's' = 'min'
): ExtractedTrace {
  const rawTimes: number[] = new Array<number>(rows.length);
  const rawSignals: number[] = new Array<number>(rows.length);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const tStr = (r[timeCol] ?? '').trim();
    const yStr = (r[signalCol] ?? '').trim();
    const tVal = tStr === '' ? NaN : Number(tStr);
    const yVal = yStr === '' ? NaN : Number(yStr);
    rawTimes[i] = tVal;
    rawSignals[i] = yVal;
  }

  return validateRawArrays(rawTimes, rawSignals, timeUnit, duplicateStrategy);
}
