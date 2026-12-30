import React, { useMemo, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Image as ImageIcon, Loader2, ShieldAlert, Upload } from 'lucide-react';
import {
  extractTraceFromTable,
  parseChromatogramExcel,
  parseChromatogramText,
  ParsedTabularPreview,
} from '../engine/parsers';
import { SAMPLE_LABSOLUTIONS_CSV } from '../engine/syntheticDatasets';
import {
  DuplicateTimestampStrategy,
  InstrumentProfile,
  RawChromatogram,
  SampleRole,
} from '../engine/types';
import { Language } from '../i18n/translations';

function generateNoisyStressCsv(): string {
  // Deterministic 15,000-point noisy chromatogram with curved baseline drift, 2 duplicate timestamps,
  // 1 electronic spike, and 6 true analytical peaks (produces ~5,000 raw local maxima without denoising)
  let seed = 202604;
  const rng = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randn = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());

  const peaks = [
    { rt: 2.6, amp: 95, sig: 0.09 },
    { rt: 5.5, amp: 175, sig: 0.11 },
    { rt: 8.7, amp: 130, sig: 0.1 },
    { rt: 11.8, amp: 225, sig: 0.12 },
    { rt: 14.6, amp: 88, sig: 0.095 },
    { rt: 17.5, amp: 155, sig: 0.13 },
  ];
  const n = 15000;
  const tMax = 20;
  const lines: string[] = [
    'Sample Name,Noisy_15k_Stress_Chromatogram',
    'Time (min),Intensity (pA)',
  ];
  for (let i = 0; i < n; i++) {
    const t = (i * tMax) / (n - 1);
    let y = 18 + 1.1 * t + 0.08 * t * t + 3.5 * Math.sin(t * 0.35);
    for (const p of peaks) {
      const z = (t - p.rt) / p.sig;
      if (Math.abs(z) < 7) y += p.amp * Math.exp(-0.5 * z * z);
    }
    y += randn() * 3.1;
    if (i === 5400) y += 260; // single-sample electronic glitch spike in baseline (RT=7.20 min)
    lines.push(`${t.toFixed(5)},${y.toFixed(4)}`);
    if (i === 100 || i === 5000) {
      // Intentional duplicate timestamp to demonstrate documented deduplication strategy
      lines.push(`${t.toFixed(5)},${(y + 1.4).toFixed(4)}`);
    }
  }
  return lines.join('\n');
}

interface ImportViewProps {
  language: Language;
  instruments: InstrumentProfile[];
  onImportChromatogram: (raw: RawChromatogram) => void;
}

export const ImportView: React.FC<ImportViewProps> = ({
  language,
  instruments,
  onImportChromatogram,
}) => {
  const [tab, setTab] = useState<'tabular' | 'vision'>('tabular');

  // Tabular state
  const [sampleName, setSampleName] = useState('');
  const [sampleRole, setSampleRole] = useState<SampleRole>('sample');
  const [instrumentId, setInstrumentId] = useState(instruments[0]?.id ?? 'shimadzu-gc-2030');
  const selectedInst = instruments.find((i) => i.id === instrumentId) ?? instruments[0];
  const [detectorId, setDetectorId] = useState(selectedInst?.detectors[0]?.id ?? 'fid');
  const [timeUnit, setTimeUnit] = useState<'min' | 's'>('min');
  const [signalUnit, setSignalUnit] = useState('pA');
  const [columnLengthCm, setColumnLengthCm] = useState<number>(selectedInst?.defaultColumnLengthCm ?? 3000);

  const [pastedText, setPastedText] = useState('');
  const [preview, setPreview] = useState<ParsedTabularPreview | null>(null);
  const [timeCol, setTimeCol] = useState(0);
  const [signalCol, setSignalCol] = useState(1);
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateTimestampStrategy>('average');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live Data Validation preview before committing import
  const liveExtraction = useMemo(() => {
    if (!preview || preview.rows.length < 2) return null;
    return extractTraceFromTable(preview.rows, timeCol, signalCol, duplicateStrategy, timeUnit);
  }, [preview, timeCol, signalCol, duplicateStrategy, timeUnit]);

  // Image/PDF OCR Vision digitization state
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionPreviewUrl, setVisionPreviewUrl] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<{
    detectedTitle: string;
    detectedInstrument: string;
    detectedDetector: string;
    timeUnit: 'min' | 's';
    signalUnit: string;
    ocrNotes: string;
    times: number[];
    signals: number[];
  } | null>(null);

  const applyParsedPreview = (parsed: ParsedTabularPreview, fallbackName: string) => {
    setPreview(parsed);
    setTimeCol(parsed.suggestedTimeCol);
    setSignalCol(parsed.suggestedSignalCol);
    setTimeUnit(parsed.timeUnitGuess);
    setSignalUnit(parsed.signalUnitGuess);
    if (!sampleName) {
      setSampleName(parsed.metadata['Sample Name'] || parsed.metadata['TITLE'] || fallbackName);
    }
    setErrorMsg(parsed.warning ?? null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const lower = file.name.toLowerCase();

    try {
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        const parsed = parseChromatogramExcel(buf);
        applyParsedPreview(parsed, file.name.replace(/\.[^.]+$/, ''));
      } else {
        const text = await file.text();
        const parsed = parseChromatogramText(text, file.name);
        applyParsedPreview(parsed, file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse file.');
    }
  };

  const handleParsePasted = () => {
    if (!pastedText.trim()) {
      setErrorMsg(
        language === 'ar' ? 'يرجى لصق بيانات الكروماتوجرام أولاً.' : 'Please paste chromatogram text data first.'
      );
      return;
    }
    setErrorMsg(null);
    const parsed = parseChromatogramText(pastedText, 'pasted_data.csv');
    applyParsedPreview(parsed, 'Pasted Chromatogram');
  };

  const handleLoadSampleLabSolutions = () => {
    setErrorMsg(null);
    setPastedText(SAMPLE_LABSOLUTIONS_CSV);
    const parsed = parseChromatogramText(SAMPLE_LABSOLUTIONS_CSV, 'LabSolutions_Sample.csv');
    setSampleName('[Synthetic] Shimadzu LabSolutions CSV Export');
    setInstrumentId('shimadzu-gc-2030');
    setDetectorId('fid');
    applyParsedPreview(parsed, 'LabSolutions_Sample');
  };

  const handleLoadNoisyStressCsv = () => {
    setErrorMsg(null);
    const csv = generateNoisyStressCsv();
    setPastedText(csv.slice(0, 2200) + '\n... (15,002 rows loaded in memory preview) ...');
    const parsed = parseChromatogramText(csv, 'Noisy_15000pt_Stress.csv');
    setSampleName('[Synthetic] High-Noise 15,000-pt Stress CSV');
    setInstrumentId('shimadzu-gc-2030');
    setDetectorId('fid');
    applyParsedPreview(parsed, 'Noisy_15000pt_Stress');
  };

  const handleConfirmTabularImport = () => {
    if (!preview || preview.rows.length < 5) {
      setErrorMsg(
        language === 'ar'
          ? 'يلزم وجود 5 نقاط بيانات رقمية على الأقل للاستيراد.'
          : 'At least 5 valid numeric data points are required to import.'
      );
      return;
    }
    const extracted =
      liveExtraction ??
      extractTraceFromTable(preview.rows, timeCol, signalCol, duplicateStrategy, timeUnit);
    if (extracted.times.length < 5) {
      setErrorMsg(
        language === 'ar'
          ? 'تعذر استخراج بيانات رقمية صالحة من الأعمدة المحددة. يرجى تصحيح تعيين الأعمدة.'
          : 'Could not extract valid numeric trace from the selected columns. Please adjust column mapping.'
      );
      return;
    }

    const inst = instruments.find((i) => i.id === instrumentId) ?? instruments[0];
    const isSyntheticSample = sampleName.toLowerCase().includes('[synthetic]');
    const raw: RawChromatogram = {
      id: `run-${Date.now()}`,
      name: sampleName.trim() || `Imported Run (${preview.detectedFormat})`,
      sampleRole,
      instrumentId: inst.id,
      detectorId,
      technique: inst.technique,
      timeUnit,
      signalUnit: signalUnit.trim() || 'mAU',
      times: extracted.times,
      signals: extracted.signals,
      sourceFormat: preview.detectedFormat,
      isSynthetic: isSyntheticSample,
      isImageApproximate: false,
      createdAt: new Date().toISOString(),
      columnLengthCm: Number.isFinite(columnLengthCm) && columnLengthCm > 0 ? columnLengthCm : inst.defaultColumnLengthCm,
      metadata: preview.metadata,
      validationReport: extracted.validation,
      originalRowIndices: extracted.originalRowIndices,
    };

    onImportChromatogram(raw);
  };

  const handleVisionUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVisionError(null);
    setVisionResult(null);

    if (file.size > 10 * 1024 * 1024) {
      setVisionError(
        language === 'ar' ? 'حجم الملف يتجاوز الحد المسموح (10 ميجابايت).' : 'File exceeds 10 MB limit.'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? '');
      if (file.type.startsWith('image/')) {
        setVisionPreviewUrl(dataUrl);
      } else {
        setVisionPreviewUrl(null);
      }
      const base64 = dataUrl.split(',')[1];
      if (!base64) {
        setVisionError('Failed to encode file.');
        return;
      }

      setVisionLoading(true);
      try {
        const resp = await apiFetch('/api/ai/digitize-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataBase64: base64,
            mimeType: file.type || 'image/png',
            fileName: file.name,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Digitization failed');
        }
        setVisionResult(data);
        setSampleName(data.detectedTitle || `Digitized: ${file.name}`);
      } catch (err) {
        setVisionError(err instanceof Error ? err.message : 'Vision digitization error');
      } finally {
        setVisionLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmVisionImport = () => {
    if (!visionResult) return;
    const inst = instruments.find((i) => i.id === instrumentId) ?? instruments[0];
    const raw: RawChromatogram = {
      id: `vision-${Date.now()}`,
      name: sampleName.trim() || visionResult.detectedTitle || 'Digitized Chromatogram',
      sampleRole,
      instrumentId: inst.id,
      detectorId,
      technique: inst.technique,
      timeUnit: visionResult.timeUnit,
      signalUnit: visionResult.signalUnit,
      times: visionResult.times,
      signals: visionResult.signals,
      sourceFormat: 'Image / PDF OCR Digitization',
      isSynthetic: false,
      isImageApproximate: true,
      createdAt: new Date().toISOString(),
      columnLengthCm: inst.defaultColumnLengthCm,
      metadata: {
        OCR_Instrument: visionResult.detectedInstrument || 'Unrecognized',
        OCR_Detector: visionResult.detectedDetector || 'Unrecognized',
        OCR_Notice: visionResult.ocrNotes,
      },
    };
    onImportChromatogram(raw);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
          {language === 'ar' ? 'استيراد بيانات كروماتوجرام جديدة' : 'New Analysis & Data Import'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {language === 'ar'
            ? 'يدعم صيغ Shimadzu LabSolutions CSV/TXT، CSV، TSV، TXT، Excel (XLSX)، JCAMP-DX، واستخراج المنحنيات التقريبي من صور PNG/JPG وملفات PDF.'
            : 'Import Shimadzu LabSolutions CSV/TXT, CSV, TSV, TXT, Excel (XLSX), JCAMP-DX, or digitize PNG/JPG/PDF chromatogram images via OCR & Vision.'}
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setTab('tabular')}
          className={`inline-flex items-center gap-2 px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            tab === 'tabular'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          {language === 'ar' ? 'ملفات البيانات (CSV / XLSX / LabSolutions / JCAMP-DX)' : 'Instrument Data Files'}
        </button>
        <button
          type="button"
          onClick={() => setTab('vision')}
          className={`inline-flex items-center gap-2 px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            tab === 'vision'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
          }`}
        >
          <ImageIcon className="w-4 h-4" />
          {language === 'ar' ? 'رقمنة صور الكروماتوجرام (PNG / JPG / PDF)' : 'Image / PDF OCR Digitizer'}
        </button>
      </div>

      {/* Shared Instrument & Sample Metadata Form */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 mb-4">
          {language === 'ar' ? 'بيانات الجهاز والعينة' : 'Instrument & Sample Metadata'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="import-sample-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {language === 'ar' ? 'اسم العينة' : 'Sample Name'}
            </label>
            <input
              id="import-sample-name"
              type="text"
              value={sampleName}
              onChange={(e) => setSampleName(e.target.value)}
              placeholder={language === 'ar' ? 'مثال: Sample_A_Run01' : 'e.g., Sample_A_Run01'}
              className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="import-role" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {language === 'ar' ? 'نوع العينة' : 'Sample Role'}
            </label>
            <select
              id="import-role"
              value={sampleRole}
              onChange={(e) => setSampleRole(e.target.value as SampleRole)}
              className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="sample">{language === 'ar' ? 'عينة (Sample)' : 'Sample'}</option>
              <option value="standard">{language === 'ar' ? 'معيار قياسي (Standard)' : 'Standard'}</option>
              <option value="blank">{language === 'ar' ? 'فراغ (Blank)' : 'Blank'}</option>
              <option value="qc">{language === 'ar' ? 'ضبط جودة (QC)' : 'QC Check'}</option>
            </select>
          </div>

          <div>
            <label htmlFor="import-inst" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {language === 'ar' ? 'الجهاز التحليلي' : 'Instrument'}
            </label>
            <select
              id="import-inst"
              value={instrumentId}
              onChange={(e) => {
                const next = instruments.find((i) => i.id === e.target.value) ?? instruments[0];
                setInstrumentId(next.id);
                setDetectorId(next.detectors[0]?.id ?? '');
                setSignalUnit(next.detectors[0]?.defaultUnit ?? 'mAU');
                setColumnLengthCm(next.defaultColumnLengthCm);
              }}
              className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              {instruments.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.manufacturer} {inst.model} ({inst.technique})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="import-det" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {language === 'ar' ? 'الكاشف' : 'Detector'}
            </label>
            <select
              id="import-det"
              value={detectorId}
              onChange={(e) => {
                setDetectorId(e.target.value);
                const d = selectedInst.detectors.find((x) => x.id === e.target.value);
                if (d) setSignalUnit(d.defaultUnit);
              }}
              className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              {selectedInst.detectors.map((det) => (
                <option key={det.id} value={det.id}>
                  {det.code} — {language === 'ar' ? det.nameAr : det.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="import-col-len" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {language === 'ar' ? 'طول العمود (cm)' : 'Column Length (cm)'}
            </label>
            <input
              id="import-col-len"
              type="number"
              min={1}
              value={columnLengthCm}
              onChange={(e) => setColumnLengthCm(Number(e.target.value))}
              className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
        </div>
      </div>

      {tab === 'tabular' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* File Upload & Paste Panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                {language === 'ar' ? 'رفع ملف أو لصق بيانات' : 'Upload File or Paste Data'}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleLoadSampleLabSolutions}
                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  {language === 'ar' ? 'مثال LabSolutions CSV' : 'Load LabSolutions CSV'}
                </button>
                <button
                  type="button"
                  onClick={handleLoadNoisyStressCsv}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                >
                  {language === 'ar' ? 'اختبار CSV صاخب (15,000 نقطة)' : 'Load Noisy 15k Stress CSV'}
                </button>
              </div>
            </div>

            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center cursor-pointer hover:border-blue-500 transition-colors">
              <Upload className="w-6 h-6 text-slate-400 mb-2" />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {language === 'ar'
                  ? 'اختر ملف CSV / TXT / TSV / XLSX / JCAMP-DX'
                  : 'Select CSV, TXT, TSV, XLSX, or JCAMP-DX (.jdx) file'}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {language === 'ar'
                  ? 'يدعم ملفات Shimadzu LabSolutions المصدّرة تلقائياً · لا يتم حذف القياسات الأصلية بصمت أبداً'
                  : 'Auto-detects Shimadzu LabSolutions headers · Preserves original row indices and never silently drops duplicates'}
              </span>
              <input
                type="file"
                accept=".csv,.txt,.tsv,.xlsx,.xls,.jdx,.dx,.mzml,.cdf"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>

            <div>
              <label htmlFor="paste-raw-data" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {language === 'ar' ? 'أو الصق البيانات مباشرة (Time, Signal)' : 'Or paste raw ASCII / CSV / LabSolutions text'}
              </label>
              <textarea
                id="paste-raw-data"
                rows={6}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={"R.Time (min),Intensity (pA)\n0.00,10.2\n0.05,10.5\n..."}
                className="w-full p-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <button
                type="button"
                onClick={handleParsePasted}
                className="mt-2 px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90"
              >
                {language === 'ar' ? 'تحليل البيانات واكتشاف الأعمدة' : 'Detect Format & Columns'}
              </button>
            </div>

            {errorMsg && (
              <div className="p-3 text-xs bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-md flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Column Auto-Detection, Data Validation & Mapping Override Panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'اكتشاف الأعمدة وفحص جودة البيانات قبل الاستيراد' : 'Auto-Detected Schema, Validation & Column Mapping'}
            </h2>

            {!preview ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-14 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                {language === 'ar'
                  ? 'قم برفع ملف أو تحميل مثال CSV لعرض الأعمدة المكتشفة وتقرير التحقق من جودة البيانات.'
                  : 'Upload a file or click "Load LabSolutions CSV" / "Load Noisy 15k Stress CSV" to inspect columns and data validation diagnostics.'}
              </div>
            ) : (
              <>
                <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap gap-3">
                  <span>
                    {language === 'ar' ? 'الصيغة المكتشفة:' : 'Detected Format:'}{' '}
                    <strong className="text-slate-900 dark:text-slate-100">{preview.detectedFormat}</strong>
                  </span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">{preview.rows.length.toLocaleString()} rows</span>
                  {liveExtraction && (
                    <>
                      <span>·</span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {liveExtraction.validation.validPointCount.toLocaleString()} valid pts (
                        {liveExtraction.validation.samplingRateHzEstimate.toFixed(2)} Hz)
                      </span>
                    </>
                  )}
                </div>

                {Object.keys(preview.metadata).length > 0 && (
                  <div className="text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2.5 grid grid-cols-2 gap-1.5">
                    {Object.entries(preview.metadata)
                      .slice(0, 6)
                      .map(([k, v]) => (
                        <div key={k} className="truncate">
                          <span className="text-slate-500">{k}:</span>{' '}
                          <span className="font-mono text-slate-800 dark:text-slate-200">{v}</span>
                        </div>
                      ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div>
                    <label htmlFor="map-time-col" className="block text-xs text-slate-500 mb-1">
                      {language === 'ar' ? 'عمود الزمن (X)' : 'Time Column (X)'}
                    </label>
                    <select
                      id="map-time-col"
                      value={timeCol}
                      onChange={(e) => setTimeCol(Number(e.target.value))}
                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Col ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="map-sig-col" className="block text-xs text-slate-500 mb-1">
                      {language === 'ar' ? 'عمود الإشارة (Y)' : 'Signal Column (Y)'}
                    </label>
                    <select
                      id="map-sig-col"
                      value={signalCol}
                      onChange={(e) => setSignalCol(Number(e.target.value))}
                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Col ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="map-t-unit" className="block text-xs text-slate-500 mb-1">
                      {language === 'ar' ? 'وحدة الزمن' : 'Time Unit'}
                    </label>
                    <select
                      id="map-t-unit"
                      value={timeUnit}
                      onChange={(e) => setTimeUnit(e.target.value as 'min' | 's')}
                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      <option value="min">min</option>
                      <option value="s">s</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="map-y-unit" className="block text-xs text-slate-500 mb-1">
                      {language === 'ar' ? 'وحدة الإشارة' : 'Signal Unit'}
                    </label>
                    <input
                      id="map-y-unit"
                      type="text"
                      value={signalUnit}
                      onChange={(e) => setSignalUnit(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label htmlFor="map-dup-strategy" className="block text-xs text-slate-500 mb-1">
                      {language === 'ar' ? 'الأزمنة المكررة' : 'Duplicate Times'}
                    </label>
                    <select
                      id="map-dup-strategy"
                      value={duplicateStrategy}
                      onChange={(e) => setDuplicateStrategy(e.target.value as DuplicateTimestampStrategy)}
                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      <option value="average">{language === 'ar' ? 'المتوسط الحسابي' : 'Average (mean)'}</option>
                      <option value="median">{language === 'ar' ? 'الوسيط' : 'Median'}</option>
                      <option value="keep-first">{language === 'ar' ? 'الأول فقط' : 'Keep First'}</option>
                      <option value="keep-last">{language === 'ar' ? 'الأخير فقط' : 'Keep Last'}</option>
                    </select>
                  </div>
                </div>

                {/* Live Data Validation Diagnostics Card */}
                {liveExtraction && (
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        {liveExtraction.validation.issues.length === 0 ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        )}
                        {language === 'ar' ? 'تقرير التحقق من سلامة البيانات' : 'Data Validation Diagnostics'}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        Δt med={liveExtraction.validation.medianDt.toFixed(5)} {timeUnit} · CV=
                        {liveExtraction.validation.samplingCvPercent.toFixed(1)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2 py-1">
                        <span className="text-slate-500">NaN/Inf:</span>{' '}
                        <strong>
                          {liveExtraction.validation.nanCount + liveExtraction.validation.infinityCount}
                        </strong>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2 py-1">
                        <span className="text-slate-500">Dup Times:</span>{' '}
                        <strong>{liveExtraction.validation.duplicateTimestampCount}</strong>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2 py-1">
                        <span className="text-slate-500">Monotonic:</span>{' '}
                        <strong>{liveExtraction.validation.isMonotonicOriginal ? 'Yes' : 'Sorted'}</strong>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2 py-1">
                        <span className="text-slate-500">Neg / Sat:</span>{' '}
                        <strong>
                          {liveExtraction.validation.negativeSignalCount} /{' '}
                          {liveExtraction.validation.saturationPlateauPoints}
                        </strong>
                      </div>
                    </div>
                    {liveExtraction.validation.issues.length > 0 && (
                      <ul className="space-y-1 pt-1 text-[11px]">
                        {liveExtraction.validation.issues.map((iss, idx) => (
                          <li
                            key={idx}
                            className={`flex items-start gap-1.5 ${
                              iss.severity === 'critical'
                                ? 'text-rose-700 dark:text-rose-400'
                                : iss.severity === 'warning'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span>•</span>
                            <span>{language === 'ar' ? iss.messageAr : iss.messageEn}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Preview Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                      <tr>
                        {preview.headers.map((h, i) => (
                          <th
                            key={i}
                            className={`px-2.5 py-1.5 text-start font-medium ${
                              i === timeCol
                                ? 'text-blue-700 dark:text-blue-400'
                                : i === signalCol
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ''
                            }`}
                          >
                            {h}
                            {i === timeCol ? ' [X]' : i === signalCol ? ' [Y]' : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {preview.rows.slice(0, 6).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {preview.headers.map((_, cIdx) => (
                            <td key={cIdx} className="px-2.5 py-1 text-slate-700 dark:text-slate-300">
                              {row[cIdx] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmTabularImport}
                  className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
                >
                  {language === 'ar' ? 'استيراد وتشغيل محرك التحليل' : 'Import & Analyze Chromatogram'}
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Image / PDF Vision OCR Digitizer */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>
                {language === 'ar' ? 'تنويه علمي مهم:' : 'Scientific Accuracy Notice:'}
              </strong>{' '}
              {language === 'ar'
                ? 'النتائج المستخرجة من صور الكروماتوجرام أو ملفات PDF باستخدام الرؤية الحاسوبية وOCR تقريبية فقط، وليست بديلاً عن البيانات الخام الرقمية الصادرة من الجهاز للتحليل الكمي المعتمد.'
                : 'Curves extracted from chromatogram images or PDFs via OCR & Computer Vision are approximate reconstructions and are NOT a substitute for raw digital instrument data.'}
            </div>
          </div>

          <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-8 text-center cursor-pointer hover:border-blue-500 transition-colors">
            {visionLoading ? (
              <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
            ) : (
              <ImageIcon className="w-7 h-7 text-slate-400 mb-2" />
            )}
            <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
              {visionLoading
                ? language === 'ar'
                  ? 'جارٍ اكتشاف المحاور وقراءة التدريج واستخراج المنحنى...'
                  : 'Detecting axes, reading scales via OCR, and tracing chromatogram curve...'
                : language === 'ar'
                ? 'ارفع صورة كروماتوجرام (PNG / JPG) أو تقرير PDF'
                : 'Upload Chromatogram Image (PNG / JPG) or PDF'}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={handleVisionUpload}
              disabled={visionLoading}
              className="sr-only"
            />
          </label>

          {visionError && (
            <div className="p-3 text-xs bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-md">
              {visionError}
            </div>
          )}

          {visionResult && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              {visionPreviewUrl && (
                <div className="border border-slate-200 dark:border-slate-800 rounded p-2 bg-slate-50 dark:bg-slate-950">
                  <img
                    src={visionPreviewUrl}
                    alt="Uploaded chromatogram preview"
                    className="max-h-64 mx-auto object-contain"
                  />
                </div>
              )}
              <div className="space-y-3 text-xs">
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {language === 'ar' ? 'نتائج الاستخراج الرقمي (تقريبي)' : 'Digitized Curve Summary (Approximate)'}
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 p-3 rounded border border-slate-200 dark:border-slate-800">
                  <div>Points: {visionResult.times.length}</div>
                  <div>
                    Range: {visionResult.times[0]?.toFixed(2)}–{visionResult.times[visionResult.times.length - 1]?.toFixed(2)}{' '}
                    {visionResult.timeUnit}
                  </div>
                  <div>Unit: {visionResult.signalUnit}</div>
                  <div>OCR Inst: {visionResult.detectedInstrument || '—'}</div>
                </div>
                <p className="text-slate-600 dark:text-slate-400">{visionResult.ocrNotes}</p>
                <button
                  type="button"
                  onClick={handleConfirmVisionImport}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                >
                  {language === 'ar' ? 'فتح المنحنى المستخرج للتحليل' : 'Load Digitized Curve into Viewer'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
