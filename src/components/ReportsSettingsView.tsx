import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertTriangle,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  Printer,
} from 'lucide-react';
import {
  AuditEntry,
  CalibrationResult,
  GeneratedReportRecord,
  InstrumentProfile,
  ProcessedChromatogram,
  ReplicateStats,
  UnknownQuantResult,
} from '../engine/types';
import { findDetector, findInstrument } from '../engine/instruments';
import { Language, TRANSLATIONS } from '../i18n/translations';
import { exportReportCsv, exportReportExcel } from '../utils/exportReports';
import { ChromatogramChart } from './ChromatogramChart';

interface ReportsViewProps {
  language: Language;
  processed: ProcessedChromatogram;
  instruments: InstrumentProfile[];
  calibration: CalibrationResult | null;
  unknownResults: UnknownQuantResult[];
  replicateStats: ReplicateStats;
  concentrationUnit: string;
  auditLog: AuditEntry[];
  aiInterpretation: string;
  recentReports: GeneratedReportRecord[];
  onReportGenerated: (record: GeneratedReportRecord) => void;
  onNotify: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  language,
  processed,
  instruments,
  calibration,
  unknownResults,
  replicateStats,
  concentrationUnit,
  auditLog,
  aiInterpretation,
  recentReports,
  onReportGenerated,
  onNotify,
}) => {
  const t = TRANSLATIONS[language];
  const inst = findInstrument(instruments, processed.raw.instrumentId);
  const det = findDetector(inst, processed.raw.detectorId);

  const [reportTitle, setReportTitle] = useState(
    language === 'ar'
      ? `تقرير التحليل الكروماتوغرافي — ${processed.raw.name}`
      : `Analytical Chromatography Report — ${processed.raw.name}`
  );
  const [laboratoryName, setLaboratoryName] = useState('Analytical Separation Laboratory');
  const [analystName, setAnalystName] = useState('Analytical Chemist');
  const [qcNotes, setQcNotes] = useState(
    processed.warnings.length > 0
      ? processed.warnings.map((w) => `${w.code}: ${w.messageEn}`).join('\n')
      : 'All monitored peak resolution and baseline criteria were within nominal evaluation thresholds.'
  );
  const [editableAi, setEditableAi] = useState(
    aiInterpretation ||
      (language === 'ar'
        ? 'لم يتم توليد تفسير من المحلل الذكي بعد — يمكنك تشغيل المحلل الذكي أو كتابة ملاحظات التفسير هنا.'
        : 'No AI Analyst narrative captured yet — run the AI Analyst or enter interpretation remarks here.')
  );
  const [conclusion, setConclusion] = useState(
    language === 'ar'
      ? `تم اكتشاف وتكامل ${processed.peaks.length} قمة بنجاح (المساحة الكلية ${processed.totalArea.toFixed(2)}). راجع تحذيرات الفصل والتأكيد المعياري قبل الاعتماد الكمي النهائي.`
      : `Successfully processed and integrated ${processed.peaks.length} chromatographic peaks (total area ${processed.totalArea.toFixed(2)}). Review resolution warnings and authentic standard confirmation prior to final quantitative reporting.`
  );
  const [limitationsNote, setLimitationsNote] = useState(
    `${t.badges.notCertified}${
      processed.raw.isSynthetic
        ? ' Dataset is synthetic test data.'
        : processed.raw.isImageApproximate
        ? ' Signal digitized approximately from image/PDF.'
        : ''
    }`
  );

  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [lastReportId, setLastReportId] = useState<string | null>(null);

  // Keep default title synced when active chromatogram switches
  useEffect(() => {
    setReportTitle(
      language === 'ar'
        ? `تقرير التحليل الكروماتوغرافي — ${processed.raw.name}`
        : `Analytical Chromatography Report — ${processed.raw.name}`
    );
  }, [processed.raw.id, processed.raw.name, language]);

  const reportPayload = {
    reportTitle,
    analystName,
    laboratoryName,
    qcNotes,
    aiInterpretation: editableAi,
    limitationsNote,
    processed,
    instrument: inst,
    detectorName: `${det.code} — ${det.name}`,
    calibration,
    unknownResults,
    auditLog,
  };

  const handleDownloadServerPdf = async () => {
    setIsGeneratingPdf(true);
    setPdfError(null);
    try {
      const response = await apiFetch('/api/reports/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...reportPayload,
          language,
          conclusion,
          concentrationUnit,
          replicateStats,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('application/pdf')) {
        let errMsg = `PDF generation failed (HTTP ${response.status}).`;
        try {
          const errJson = await response.json();
          if (errJson?.error) errMsg = errJson.error;
        } catch {
          // non-JSON response
        }
        throw new Error(errMsg);
      }

      const blob = await response.blob();
      if (blob.size < 100) {
        throw new Error('Server returned an empty or invalid PDF binary.');
      }

      const reportId = response.headers.get('x-report-id') || `CHR-${Date.now()}`;
      const disposition = response.headers.get('content-disposition') || '';
      const fnMatch = disposition.match(/filename="?([^"]+)"?/i);
      const filename = fnMatch?.[1] || `ChromAI_Report_${reportId}.pdf`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      setLastReportId(reportId);
      onReportGenerated({
        reportId,
        title: reportTitle,
        sampleName: processed.raw.name,
        instrumentLabel: `${inst.manufacturer} ${inst.model}`,
        language,
        generatedAt: new Date().toISOString(),
        peakCount: processed.peaks.length,
        fileSizeBytes: blob.size,
      });

      onNotify(
        'success',
        language === 'ar' ? 'تم توليد وتحميل تقرير PDF بنجاح' : 'PDF Report Downloaded',
        `${filename} (${(blob.size / 1024).toFixed(1)} KB)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF report generation failed.';
      setPdfError(msg);
      onNotify(
        'error',
        language === 'ar' ? 'فشل توليد تقرير PDF' : 'PDF Generation Failed',
        msg
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4 no-print">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar' ? 'التقارير العلمية القابلة للتعديل والتصدير' : 'Scientific Report Builder & Export'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {language === 'ar'
              ? 'توليد تقارير مخبرية A4 حقيقية بصيغة PDF عبر الخادم مع رسوم متجهة ودعم كامل للعربية RTL، بالإضافة إلى Excel (XLSX) وCSV.'
              : 'Generate publication-grade A4 PDF laboratory reports on the server with vector charts and Arabic RTL / English LTR typography, or export Excel (.xlsx) and CSV.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/public/platform-guide.pdf"
            download="ChromAI-5.0-Platform-Guide-AR.pdf"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 text-slate-800 dark:text-slate-100"
          >
            <FileText className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            {language === 'ar' ? 'دليل المنصة الشامل (PDF)' : 'Platform Guide (PDF)'}
          </a>
          <button
            type="button"
            onClick={() => {
              exportReportCsv(reportPayload);
              onNotify('success', language === 'ar' ? 'تم تصدير CSV' : 'CSV Report Exported');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {t.actions.exportCsv}
          </button>
          <button
            type="button"
            onClick={() => {
              exportReportExcel(reportPayload);
              onNotify('success', language === 'ar' ? 'تم تصدير Excel (.xlsx)' : 'Excel Workbook Exported');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {t.actions.exportExcel}
          </button>
          <button
            type="button"
            disabled={isGeneratingPdf}
            onClick={handleDownloadServerPdf}
            data-testid="download-pdf-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md whitespace-nowrap shrink-0"
          >
            {isGeneratingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            {isGeneratingPdf
              ? language === 'ar'
                ? 'جارٍ توليد PDF...'
                : 'Generating PDF...'
              : t.actions.printPdf}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            title={language === 'ar' ? 'معاينة طباعة المتصفح' : 'Browser Print Preview'}
            aria-label="Browser Print Preview"
            className="p-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {pdfError && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 no-print">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>{language === 'ar' ? 'خطأ في توليد PDF:' : 'PDF Generation Error:'}</strong> {pdfError}
          </div>
        </div>
      )}

      {/* Editable Report Metadata Form */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label htmlFor="rep-title" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'عنوان التقرير' : 'Report Title'}
            </label>
            <input
              id="rep-title"
              type="text"
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <div>
            <label htmlFor="rep-lab" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'اسم المختبر' : 'Laboratory'}
            </label>
            <input
              id="rep-lab"
              type="text"
              value={laboratoryName}
              onChange={(e) => setLaboratoryName(e.target.value)}
              className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <div>
            <label htmlFor="rep-analyst" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'اسم المحلل' : 'Analyst'}
            </label>
            <input
              id="rep-analyst"
              type="text"
              value={analystName}
              onChange={(e) => setAnalystName(e.target.value)}
              className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label htmlFor="rep-qc" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'ملاحظات الجودة (QC Notes)' : 'Quality Control Notes'}
            </label>
            <textarea
              id="rep-qc"
              rows={3}
              value={qcNotes}
              onChange={(e) => setQcNotes(e.target.value)}
              className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <div>
            <label htmlFor="rep-ai" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'تفسير الذكاء الاصطناعي / الملاحظات العلمية' : 'AI Interpretation & Analytical Remarks'}
            </label>
            <textarea
              id="rep-ai"
              rows={3}
              value={editableAi}
              onChange={(e) => setEditableAi(e.target.value)}
              className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <div>
            <label htmlFor="rep-conclusion" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'الخلاصة العلمية' : 'Analytical Conclusion'}
            </label>
            <textarea
              id="rep-conclusion"
              rows={3}
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
        </div>
        <div className="text-xs">
          <label htmlFor="rep-lim" className="block text-slate-500 mb-1">
            {language === 'ar' ? 'القيود والتحذيرات' : 'Limitations & Disclaimers'}
          </label>
          <input
            id="rep-lim"
            type="text"
            value={limitationsNote}
            onChange={(e) => setLimitationsNote(e.target.value)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
          />
        </div>
      </div>

      {/* Live Printable Scientific Report Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <div className="text-xs font-mono text-slate-500">
              ChromAI · {laboratoryName}
              {lastReportId ? ` · ${lastReportId}` : ''}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50 mt-0.5">
              {reportTitle}
            </h2>
            <div className="text-xs text-slate-500 mt-1">
              {inst.manufacturer} {inst.model} ({inst.technique}) · {det.code} · {analystName} ·{' '}
              {new Date(processed.raw.createdAt).toLocaleString()}
            </div>
          </div>
          <div className="text-xs font-mono text-end text-slate-600 dark:text-slate-400">
            <div>Sample: {processed.raw.name}</div>
            <div>Origin: {processed.raw.isSynthetic ? 'Synthetic Test Data' : processed.raw.sourceFormat}</div>
          </div>
        </div>

        <ChromatogramChart
          processed={processed}
          language={language}
          selectedPeakId={null}
          height={290}
          compact
          chartId="report-preview-chart"
        />

        {/* Peak & Integration Table */}
        <div className="overflow-x-auto">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
            {language === 'ar' ? 'جدول القمم ونتائج التكامل' : 'Peak Integration Results'}
          </h3>
          <table className="w-full text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-800">
            <thead className="bg-slate-50 dark:bg-slate-800/70">
              <tr>
                <th className="px-2.5 py-1.5 text-start">Peak</th>
                <th className="px-2.5 py-1.5 text-end">RT ({processed.raw.timeUnit})</th>
                <th className="px-2.5 py-1.5 text-end">Area</th>
                <th className="px-2.5 py-1.5 text-end">Area %</th>
                <th className="px-2.5 py-1.5 text-end">Height</th>
                <th className="px-2.5 py-1.5 text-end">W0.5</th>
                <th className="px-2.5 py-1.5 text-end">Tf</th>
                <th className="px-2.5 py-1.5 text-end">S/N</th>
                <th className="px-2.5 py-1.5 text-end">N</th>
                <th className="px-2.5 py-1.5 text-start">Mode</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {processed.peaks.map((p) => (
                <tr key={p.id}>
                  <td className="px-2.5 py-1.5">{p.id} ({p.label})</td>
                  <td className="px-2.5 py-1.5 text-end">{p.retentionTime.toFixed(3)}</td>
                  <td className="px-2.5 py-1.5 text-end">{p.area.toFixed(3)}</td>
                  <td className="px-2.5 py-1.5 text-end">{p.areaPercent.toFixed(2)}%</td>
                  <td className="px-2.5 py-1.5 text-end">{p.height.toFixed(2)}</td>
                  <td className="px-2.5 py-1.5 text-end">{p.widthHalfHeight.toFixed(3)}</td>
                  <td className="px-2.5 py-1.5 text-end">{p.tailingFactor.toFixed(2)}</td>
                  <td className="px-2.5 py-1.5 text-end">{p.snr.toFixed(1)}</td>
                  <td className="px-2.5 py-1.5 text-end">{Math.round(p.theoreticalPlates)}</td>
                  <td className="px-2.5 py-1.5">{p.integrationModeUsed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Calibration Summary & Method Parameters */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-200 dark:border-slate-800 rounded p-3.5 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'إعدادات الخوارزميات والمعالجة' : 'Algorithm & Processing Settings'}
            </div>
            <div className="font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
              <div>Smoothing: {processed.params.smoothingMethod} (window={processed.params.smoothingWindow})</div>
              <div>Baseline: {processed.params.baselineMethod} (λ={processed.params.alsLambda}, p={processed.params.alsP})</div>
              <div>Integration: {processed.params.integrationMethod}</div>
              <div>Noise RMS: {processed.noiseRms.toFixed(4)} {processed.raw.signalUnit} · Drift: {processed.baselineDriftPercent.toFixed(1)}%</div>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded p-3.5 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'ملخص التحليل الكمي والمعايرة' : 'Quantitative Calibration Summary'}
            </div>
            {calibration && calibration.pointsUsed >= 2 ? (
              <div className="font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
                <div>Method: {calibration.method} ({calibration.weighting})</div>
                <div>Equation: {calibration.equation}</div>
                <div>R² = {calibration.rSquared.toFixed(5)} · Sy/x = {calibration.standardErrorY.toFixed(4)} · n = {calibration.pointsUsed}</div>
                <div>
                  LOD: {calibration.lod !== null ? calibration.lod.toFixed(3) : 'N/A'} · LOQ:{' '}
                  {calibration.loq !== null ? calibration.loq.toFixed(3) : 'N/A'} {concentrationUnit}
                </div>
                {replicateStats.count > 0 && (
                  <div>
                    Replicates (n={replicateStats.count}): Mean {replicateStats.mean.toFixed(3)} · %RSD{' '}
                    {replicateStats.rsdPercent !== null ? `${replicateStats.rsdPercent.toFixed(2)}%` : '—'}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-slate-500">No active calibration curve applied.</div>
            )}
          </div>
        </div>

        <div className="space-y-3 text-xs border-t border-slate-200 dark:border-slate-800 pt-4">
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'ملاحظات الجودة:' : 'QC Notes:'}
            </div>
            <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap mt-0.5">{qcNotes}</p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'تفسير المحلل الذكي:' : 'AI Interpretation:'}
            </div>
            <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap mt-0.5">{editableAi}</p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'الخلاصة:' : 'Conclusion:'}
            </div>
            <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap mt-0.5">{conclusion}</p>
          </div>
          <div className="text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded p-2.5">
            <strong>{language === 'ar' ? 'القيود والتحذيرات:' : 'Limitations & Warnings:'}</strong>{' '}
            {limitationsNote}
          </div>
        </div>
      </div>

      {/* Recently Generated PDF Reports Log */}
      {recentReports.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden no-print">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {language === 'ar' ? 'التقارير المولّدة مؤخراً' : 'Recently Generated PDF Reports'}
            </h2>
            <span className="text-xs font-mono text-slate-500">{recentReports.length} reports</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">Report ID</th>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'العينة' : 'Sample'}</th>
                  <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'الجهاز' : 'Instrument'}</th>
                  <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'القمم' : 'Peaks'}</th>
                  <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'الحجم' : 'Size'}</th>
                  <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'التاريخ' : 'Generated'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {recentReports.slice(0, 10).map((rep) => (
                  <tr key={`${rep.reportId}-${rep.generatedAt}`}>
                    <td className="px-3 py-2 font-semibold text-blue-700 dark:text-blue-400">{rep.reportId}</td>
                    <td className="px-3 py-2 font-sans text-slate-800 dark:text-slate-200">{rep.sampleName}</td>
                    <td className="px-3 py-2 font-sans text-slate-600 dark:text-slate-400">{rep.instrumentLabel}</td>
                    <td className="px-3 py-2 text-end">{rep.peakCount}</td>
                    <td className="px-3 py-2 text-end">{(rep.fileSizeBytes / 1024).toFixed(1)} KB</td>
                    <td className="px-3 py-2 text-end text-slate-500">
                      {new Date(rep.generatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface SettingsViewProps {
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  instruments: InstrumentProfile[];
  onAddInstrument: (profile: InstrumentProfile) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  language,
  onChangeLanguage,
  darkMode,
  onToggleDarkMode,
  instruments,
  onAddInstrument,
}) => {
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [technique, setTechnique] = useState('HPLC');
  const [detectorCode, setDetectorCode] = useState('UV');
  const [detectorName, setDetectorName] = useState('');
  const [defaultUnit, setDefaultUnit] = useState('mAU');
  const [colLength, setColLength] = useState(15);

  const handleRegisterInstrument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manufacturer.trim() || !model.trim() || !detectorCode.trim()) return;
    const newInst: InstrumentProfile = {
      id: `custom-${Date.now()}`,
      manufacturer: manufacturer.trim(),
      model: model.trim(),
      technique: technique.trim().toUpperCase(),
      techniqueLabel: `${technique.trim().toUpperCase()} Custom System`,
      techniqueLabelAr: `نظام ${technique.trim().toUpperCase()} مخصص`,
      defaultColumnLengthCm: Number(colLength) || 15,
      defaultTimeUnit: 'min',
      supportedImportFormats: ['CSV', 'TXT', 'TSV', 'XLSX', 'JCAMP-DX', 'Image/PDF (OCR)'],
      isCustom: true,
      detectors: [
        {
          id: `det-${Date.now()}`,
          code: detectorCode.trim().toUpperCase(),
          name: detectorName.trim() || `${detectorCode.trim().toUpperCase()} Detector`,
          nameAr: detectorName.trim() || `كاشف ${detectorCode.trim().toUpperCase()}`,
          defaultUnit: defaultUnit.trim() || 'mAU',
          description: 'Custom registered laboratory detector.',
          descriptionAr: 'كاشف مخبري مضاف عبر سجل الأجهزة القابل للتوسع.',
        },
      ],
    };
    onAddInstrument(newInst);
    setManufacturer('');
    setModel('');
    setDetectorName('');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
          {language === 'ar' ? 'إعدادات المنصة وسجل الأجهزة التحليلية' : 'Platform Settings & Extensible Instrument Registry'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {language === 'ar'
            ? 'تحكم باللغة (العربية RTL / الإنجليزية LTR) والمظهر وأضف أجهزة وكواشف جديدة دون إعادة بناء التطبيق.'
            : 'Configure bilingual interface (Arabic RTL / English LTR), clinical theme, and dynamically register new chromatography instruments & detectors.'}
        </p>
      </div>

      {/* Language & Theme */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'لغة الواجهة والاتجاه' : 'Interface Language & Direction'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {language === 'ar' ? 'التبديل الفوري بين العربية (RTL) والإنجليزية (LTR)' : 'Switch instantaneously between English (LTR) and Arabic (RTL)'}
            </div>
          </div>
          <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              className={`px-3 py-1 rounded font-medium ${
                language === 'en' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              English (LTR)
            </button>
            <button
              type="button"
              onClick={() => onChangeLanguage('ar')}
              className={`px-3 py-1 rounded font-medium ${
                language === 'ar' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              العربية (RTL)
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ar' ? 'مظهر محطة العمل' : 'Laboratory Appearance'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {language === 'ar' ? 'الوضع السريري الفاتح أو وضع المختبر الداكن' : 'Clinical Light canvas or Low-Glare Lab Dark mode'}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
          >
            {darkMode
              ? language === 'ar'
                ? 'التبديل إلى الوضع الفاتح'
                : 'Switch to Light Mode'
              : language === 'ar'
              ? 'التبديل إلى الوضع الداكن'
              : 'Switch to Dark Mode'}
          </button>
        </div>
      </div>

      {/* Extensible Instrument Registry */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'الأجهزة والكواشف المسجلة' : 'Registered Chromatography Instruments & Detectors'}
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {instruments.map((inst) => (
              <div key={inst.id} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {inst.manufacturer} {inst.model}
                  </div>
                  <span className="text-xs font-mono text-blue-700 dark:text-blue-400">
                    {inst.technique} · {inst.defaultColumnLengthCm} cm
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {language === 'ar' ? 'الكواشف:' : 'Detectors:'}{' '}
                  {inst.detectors.map((d) => `${d.code} (${d.defaultUnit})`).join(' · ')}
                </div>
                <div className="text-[11px] text-slate-500">
                  {language === 'ar' ? 'الصيغ المدعومة:' : 'Import Formats:'}{' '}
                  {inst.supportedImportFormats.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Add Custom Instrument Form */}
        <form
          onSubmit={handleRegisterInstrument}
          className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3.5 text-xs"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ar' ? 'إضافة جهاز أو تقنية جديدة (Plugin)' : 'Register New Instrument / Technique'}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="reg-mfg" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'الشركة المصنعة' : 'Manufacturer'}
              </label>
              <input
                id="reg-mfg"
                type="text"
                required
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="e.g., Agilent / Waters"
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="reg-model" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'الطراز' : 'Instrument Model'}
              </label>
              <input
                id="reg-model"
                type="text"
                required
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g., 1260 Infinity II"
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="reg-tech" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'التقنية' : 'Technique'}
              </label>
              <input
                id="reg-tech"
                type="text"
                required
                value={technique}
                onChange={(e) => setTechnique(e.target.value)}
                placeholder="GC / HPLC / SFC / IC"
                className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="reg-col" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'طول العمود (cm)' : 'Default Column (cm)'}
              </label>
              <input
                id="reg-col"
                type="number"
                min="1"
                value={colLength}
                onChange={(e) => setColLength(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="reg-det-code" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'رمز الكاشف' : 'Detector Code'}
              </label>
              <input
                id="reg-det-code"
                type="text"
                required
                value={detectorCode}
                onChange={(e) => setDetectorCode(e.target.value)}
                placeholder="DAD / ELSD / ECD"
                className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="reg-unit" className="block text-slate-500 mb-1">
                {language === 'ar' ? 'وحدة الإشارة' : 'Signal Unit'}
              </label>
              <input
                id="reg-unit"
                type="text"
                value={defaultUnit}
                onChange={(e) => setDefaultUnit(e.target.value)}
                placeholder="mAU / pA / mV"
                className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
          </div>
          <div>
            <label htmlFor="reg-det-name" className="block text-slate-500 mb-1">
              {language === 'ar' ? 'اسم الكاشف الكامل' : 'Detector Full Name'}
            </label>
            <input
              id="reg-det-name"
              type="text"
              value={detectorName}
              onChange={(e) => setDetectorName(e.target.value)}
              placeholder="e.g., Evaporative Light Scattering Detector"
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
          >
            <Plus className="w-3.5 h-3.5" />
            {language === 'ar' ? 'تسجيل الجهاز في المنصة' : 'Add Instrument Profile'}
          </button>
        </form>
      </div>
    </div>
  );
};
