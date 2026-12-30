import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  FileText,
  FlaskConical,
  FolderOpen,
  GitCompare,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  CalibrationResult,
  GeneratedReportRecord,
  InstrumentProfile,
  ProcessedChromatogram,
  QcEvaluationResult,
  RawChromatogram,
  SavedAnalysisRecord,
  ValidationTestResult,
} from '../engine/types';
import { findDetector, findInstrument } from '../engine/instruments';
import { Language, NavSection, TRANSLATIONS } from '../i18n/translations';
import { ChromatogramChart } from './ChromatogramChart';

interface DashboardViewProps {
  language: Language;
  datasets: RawChromatogram[];
  activeId: string;
  activeProcessed: ProcessedChromatogram;
  activeCalibration: CalibrationResult;
  qcEvaluation: QcEvaluationResult;
  instruments: InstrumentProfile[];
  savedHistory: SavedAnalysisRecord[];
  recentReports: GeneratedReportRecord[];
  validationResults: ValidationTestResult[];
  onSelectDataset: (id: string) => void;
  onLoadSavedRecord: (record: SavedAnalysisRecord) => void;
  onNavigate: (section: NavSection) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  language,
  datasets,
  activeId,
  activeProcessed,
  activeCalibration,
  qcEvaluation,
  instruments,
  savedHistory,
  recentReports,
  validationResults,
  onSelectDataset,
  onLoadSavedRecord,
  onNavigate,
}) => {
  const t = TRANSLATIONS[language];
  const inst = findInstrument(instruments, activeProcessed.raw.instrumentId);
  const det = findDetector(inst, activeProcessed.raw.detectorId);
  const minRs =
    activeProcessed.resolutions.length > 0
      ? Math.min(...activeProcessed.resolutions.map((r) => r.resolution))
      : null;
  const passedTests = validationResults.filter((v) => v.passed).length;

  // Real sample statistics computed directly from loaded datasets
  const roleCounts = datasets.reduce(
    (acc, d) => {
      acc[d.sampleRole] = (acc[d.sampleRole] || 0) + 1;
      return acc;
    },
    { sample: 0, standard: 0, blank: 0, qc: 0 } as Record<string, number>
  );

  return (
    <div className="space-y-6">
      {/* Top Analytical Overview Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {inst.manufacturer} {inst.model} · {det.code} · {inst.technique} · L={activeProcessed.raw.columnLengthCm} cm
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-1">
            {language === 'ar'
              ? 'لوحة التحليل الكروماتوغرافي العلمي'
              : 'Analytical Chromatography Workbench'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            {language === 'ar'
              ? 'معالجة رقمية دقيقة للإشارات، اكتشاف وتكامل القمم، التحليل الكمي، ضبط الجودة QC، مقارنة العينات، وتقارير مخبرية A4.'
              : 'Scientific signal processing, peak integration, quantitative calibration, Shewhart/Levey-Jennings QC, sample overlays, and server-rendered A4 PDF reports.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('import')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {t.actions.newAnalysis}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('viewer')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5" />
            {t.actions.openViewer}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            {t.nav.reports}
          </button>
        </div>
      </div>

      {/* Key Analytical & Laboratory Status Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.metrics.peaksCount}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
              {activeProcessed.peaks.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar' ? 'قمة نشطة' : 'active peaks'}
            </span>
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Σ Area: {activeProcessed.totalArea.toFixed(1)} · Min Rs: {minRs !== null ? minRs.toFixed(2) : '—'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar' ? 'حالة المعايرة الكمية' : 'Calibration Status'}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-mono font-semibold tabular-nums ${
                activeCalibration.qcLinearityPass
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {activeCalibration.pointsUsed >= 2 ? activeCalibration.rSquared.toFixed(4) : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">R²</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('quant')}
            className="mt-1 text-xs font-mono text-blue-700 dark:text-blue-400 hover:underline"
          >
            {activeCalibration.method} · n={activeCalibration.pointsUsed}
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar' ? 'حالة ضبط الجودة (QC)' : 'Quality Control Status'}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-base font-semibold">
            {qcEvaluation.overallStatus === 'out-of-control' ? (
              <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                <ShieldAlert className="w-4 h-4" />
                {language === 'ar' ? 'خارج السيطرة' : 'Out of Control'}
              </span>
            ) : qcEvaluation.overallStatus === 'warning' ? (
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                {language === 'ar' ? 'تحذير ±2σ' : 'Warning ±2σ'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                {language === 'ar' ? 'ضمن السيطرة' : 'In Control'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('qc')}
            className="mt-1 text-xs font-mono text-blue-700 dark:text-blue-400 hover:underline"
          >
            {qcEvaluation.points.length} {language === 'ar' ? 'قراءة' : 'runs'} · {qcEvaluation.violations.length}{' '}
            {language === 'ar' ? 'تنبيهات' : 'alerts'}
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar' ? 'اختبارات التحقق الخوارزمي' : 'Algorithm Verification Suite'}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {passedTests}/{validationResults.length}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar' ? 'اختبارات ناجحة' : 'checks passing'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="mt-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            {language === 'ar' ? 'عرض تفاصيل التحقق' : 'Inspect verification report'}
          </button>
        </div>
      </div>

      {/* Main Preview + Dataset Switcher Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {activeProcessed.raw.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeProcessed.raw.isSynthetic ? t.badges.synthetic : activeProcessed.raw.sourceFormat} ·{' '}
                {activeProcessed.raw.times.length} {language === 'ar' ? 'نقطة بيانات' : 'data points'} ·{' '}
                RMS {activeProcessed.noiseRms.toFixed(3)} {activeProcessed.raw.signalUnit}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('viewer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              {language === 'ar' ? 'فتح العارض الكامل والتكامل اليدوي' : 'Open full interactive viewer'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <ChromatogramChart
            processed={activeProcessed}
            language={language}
            selectedPeakId={null}
            onSelectPeak={() => onNavigate('viewer')}
            height={300}
            compact
            chartId="dashboard-preview"
          />

          {activeProcessed.warnings.length > 0 && (
            <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-lg p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                {language === 'ar' ? 'ملاحظات جودة الكروماتوجرام النشط' : 'Active Chromatogram Quality Diagnostics'}
              </div>
              {activeProcessed.warnings.map((w) => (
                <div key={w.id} className="text-xs text-amber-800 dark:text-amber-200/90">
                  <span className="font-semibold">
                    {language === 'ar' ? w.titleAr : w.titleEn}:
                  </span>{' '}
                  {language === 'ar' ? w.messageAr : w.messageEn}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Loaded Runs / Synthetic Reference Library */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                {language === 'ar' ? 'التشغيلات المتاحة' : 'Loaded Chromatograms'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {language === 'ar'
                  ? 'بيانات [Synthetic] مخصصة للتحقق فقط.'
                  : '[Synthetic] runs are reference test data.'}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">{datasets.length} runs</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[370px]">
            {datasets.map((ds) => {
              const isActive = ds.id === activeId;
              return (
                <button
                  key={ds.id}
                  type="button"
                  onClick={() => onSelectDataset(ds.id)}
                  className={`w-full text-start px-4 py-2.5 transition-colors ${
                    isActive
                      ? 'bg-blue-50/80 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-medium truncate ${
                        isActive
                          ? 'text-blue-800 dark:text-blue-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {ds.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {ds.technique}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    {ds.sampleRole.toUpperCase()} · {ds.times.length} pts · {ds.signalUnit}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Laboratory Activity: Recent Analyses, Recent PDF Reports & Sample/Instrument Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Saved Analyses */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'التحليلات المحفوظة مؤخراً' : 'Recent Saved Analyses'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
            >
              {language === 'ar' ? 'السجل الكامل' : 'View all'}
            </button>
          </div>
          {savedHistory.length === 0 ? (
            <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar'
                ? 'لا توجد تحليلات محفوظة بعد. استخدم زر "حفظ التحليل" لحفظ لقطة غير قابلة للتعديل.'
                : 'No saved runs yet. Click "Save Run" in the header to persist immutable snapshots.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savedHistory.slice(0, 4).map((rec) => (
                <div key={rec.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{rec.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {new Date(rec.savedAt).toLocaleDateString()} · {rec.raw.technique}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLoadSavedRecord(rec)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 shrink-0"
                  >
                    <FolderOpen className="w-3 h-3" />
                    {language === 'ar' ? 'فتح' : 'Load'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Generated PDF Reports */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'التقارير المولّدة مؤخراً' : 'Recent PDF Reports'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
            >
              {language === 'ar' ? 'توليد تقرير' : 'Generate'}
            </button>
          </div>
          {recentReports.length === 0 ? (
            <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar'
                ? 'لم يتم توليد تقارير PDF بعد. انتقل إلى التقارير العلمية لتوليد تقرير A4.'
                : 'No PDF reports generated yet. Open Reports to generate an A4 analytical PDF.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentReports.slice(0, 4).map((rep) => (
                <div key={`${rep.reportId}-${rep.generatedAt}`} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {rep.reportId}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {(rep.fileSizeBytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div className="text-slate-700 dark:text-slate-300 truncate mt-0.5">{rep.sampleName}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {rep.peakCount} peaks · {new Date(rep.generatedAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sample Statistics & Active Instrument Information */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'إحصائيات العينات والجهاز' : 'Sample Stats & Instrument'}
            </h2>
            <span className="font-mono text-slate-500">{instruments.length} systems</span>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
            <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">SAMPLES</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.sample}</div>
            </div>
            <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">STANDARDS</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.standard}</div>
            </div>
            <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">BLANKS</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.blank}</div>
            </div>
            <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">QC RUNS</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{qcEvaluation.points.length}</div>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
            <div>
              <strong>{language === 'ar' ? 'الجهاز النشط:' : 'Active Instrument:'}</strong> {inst.manufacturer} {inst.model}
            </div>
            <div>
              <strong>{language === 'ar' ? 'الكاشف:' : 'Detector:'}</strong> {det.code} ({det.defaultUnit})
            </div>
          </div>
        </div>
      </div>

      {/* Quick Module Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            sec: 'peaks' as NavSection,
            icon: Layers,
            titleEn: 'Signal & Peak Detection',
            titleAr: 'معالجة الإشارة والقمم',
            descEn: 'Preview-before-apply DSP, AsLS baseline, USP Tf & Rs.',
            descAr: 'معاينة المعالجة قبل التطبيق، AsLS وحساب Tf وRs.',
          },
          {
            sec: 'quant' as NavSection,
            icon: FlaskConical,
            titleEn: 'Quantitative Calibration',
            titleAr: 'التحليل الكمي والمعايرة',
            descEn: 'Weighted regression, ±U95 uncertainty, outliers & LOD/LOQ.',
            descAr: 'الانحدار الموزون، الارتياب ±U95، القيم الشاذة وLOD/LOQ.',
          },
          {
            sec: 'qc' as NavSection,
            icon: ShieldCheck,
            titleEn: 'Quality Control Charts',
            titleAr: 'مخططات ضبط الجودة',
            descEn: 'Shewhart & Levey-Jennings charts with Westgard rules.',
            descAr: 'مخططات Shewhart وLevey-Jennings وقواعد Westgard.',
          },
          {
            sec: 'compare' as NavSection,
            icon: GitCompare,
            titleEn: 'Sample Comparison',
            titleAr: 'مقارنة العينات والتراكب',
            descEn: 'Overlay Blank, Standard & Samples for RT drift & carryover.',
            descAr: 'تراكب العينات لرصد انزياح RT والترحيل.',
          },
          {
            sec: 'ai' as NavSection,
            icon: Brain,
            titleEn: 'AI Analyst & Tutor',
            titleAr: 'المحلل والمدرس الذكي',
            descEn: 'Data-grounded interpretation & analytical quizzes.',
            descAr: 'تفسير علمي مرتبط بالبيانات واختبارات تفاعلية.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.sec}
              type="button"
              onClick={() => onNavigate(card.sec)}
              className="text-start bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 rounded-lg p-4 transition-colors"
            >
              <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2">
                {language === 'ar' ? card.titleAr : card.titleEn}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {language === 'ar' ? card.descAr : card.descEn}
              </p>
            </button>
          );
        })}
      </div>

      {/* Scientific Non-Certification Notice */}
      <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
        <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <span>{t.badges.notCertified}</span>
      </div>
    </div>
  );
};
