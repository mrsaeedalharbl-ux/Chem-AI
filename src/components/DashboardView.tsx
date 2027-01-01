import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileText,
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
import { AuthUserProfile } from '../lib/apiClient';
import { ChromatogramChart } from './ChromatogramChart';
import { EmptyStateCard, MetricTile, StatusIndicator } from './ui/DesignSystem';
import {
  AiLabCopilotIcon,
  CalibrationCurveIcon,
  ChromatogramIcon,
  LabInstrumentIcon,
  MoleculeStructureIcon,
  QcChartIcon,
  SpectraWaveIcon,
} from './ui/ScientificIcons';

type DashboardRolePerspective = 'analyst' | 'supervisor' | 'owner';

interface DashboardViewProps {
  language: Language;
  authUser?: AuthUserProfile | null;
  isDemoMode?: boolean;
  datasets: RawChromatogram[];
  activeId: string;
  activeProcessed: ProcessedChromatogram;
  activeCalibration: CalibrationResult;
  qcEvaluation: QcEvaluationResult;
  instruments: InstrumentProfile[];
  savedHistory: SavedAnalysisRecord[];
  recentReports: GeneratedReportRecord[];
  validationResults: ValidationTestResult[];
  workflowAlertCount?: number;
  lastAiSummary?: string | null;
  onSelectDataset: (id: string) => void;
  onLoadSavedRecord: (record: SavedAnalysisRecord) => void;
  onNavigate: (section: NavSection) => void;
  onStartGuidedTour?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  language,
  authUser,
  isDemoMode = false,
  datasets,
  activeId,
  activeProcessed,
  activeCalibration,
  qcEvaluation,
  instruments,
  savedHistory,
  recentReports,
  validationResults,
  workflowAlertCount = 0,
  lastAiSummary,
  onSelectDataset,
  onLoadSavedRecord,
  onNavigate,
  onStartGuidedTour,
}) => {
  const t = TRANSLATIONS[language];
  const isAr = language === 'ar';

  const defaultPerspective: DashboardRolePerspective = useMemo(() => {
    if (authUser?.role === 'owner' || authUser?.role === 'admin') return 'owner';
    if (authUser?.role === 'reviewer') return 'supervisor';
    return 'analyst';
  }, [authUser?.role]);

  const [perspective, setPerspective] = useState<DashboardRolePerspective>(defaultPerspective);

  const canViewOwner =
    isDemoMode || authUser?.role === 'owner' || authUser?.role === 'admin';
  const canViewSupervisor =
    isDemoMode ||
    authUser?.role === 'owner' ||
    authUser?.role === 'admin' ||
    authUser?.role === 'reviewer';

  const inst = findInstrument(instruments, activeProcessed.raw.instrumentId);
  const det = findDetector(inst, activeProcessed.raw.detectorId);
  const minRs =
    activeProcessed.resolutions.length > 0
      ? Math.min(...activeProcessed.resolutions.map((r) => r.resolution))
      : null;
  const passedTests = validationResults.filter((v) => v.passed).length;

  const roleCounts = datasets.reduce(
    (acc, d) => {
      acc[d.sampleRole] = (acc[d.sampleRole] || 0) + 1;
      return acc;
    },
    { sample: 0, standard: 0, blank: 0, qc: 0 } as Record<string, number>
  );

  const greetingName =
    authUser?.displayName || authUser?.email?.split('@')[0] || (isAr ? 'الباحث التحليلي' : 'Analyst');

  const pendingTasks = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      target: NavSection;
      severity: 'warning' | 'info';
    }> = [];
    if (qcEvaluation.violations.length > 0) {
      items.push({
        id: 'task-qc',
        title: isAr
          ? `${qcEvaluation.violations.length} تنبيهات Westgard تحتاج مراجعة`
          : `${qcEvaluation.violations.length} Westgard QC alert(s) need review`,
        detail: isAr
          ? 'تحقق من مخطط ليفي-جينينغز قبل متابعة التحليل الكمي.'
          : 'Inspect the Levey-Jennings chart before releasing quantitative runs.',
        target: 'qc',
        severity: 'warning',
      });
    }
    if (activeProcessed.warnings.length > 0) {
      items.push({
        id: 'task-chrom',
        title: isAr
          ? `${activeProcessed.warnings.length} ملاحظات جودة على الكروماتوجرام النشط`
          : `${activeProcessed.warnings.length} signal diagnostic notice(s) on active run`,
        detail: isAr
          ? 'راجع خط الأساس أو الفصل أو حدود التكامل اليدوي.'
          : 'Review baseline fit, peak resolution, or integration bounds.',
        target: 'peaks',
        severity: 'warning',
      });
    }
    if (workflowAlertCount > 0) {
      items.push({
        id: 'task-wf',
        title: isAr
          ? `${workflowAlertCount} إشعارات تشغيلية ومهام مختبرية`
          : `${workflowAlertCount} laboratory workflow reminder(s)`,
        detail: isAr
          ? 'راجع صلاحية المعايير القياسية وجداول صيانة الأجهزة.'
          : 'Check standard expirations, instrument maintenance, and review queue.',
        target: 'workflows',
        severity: 'info',
      });
    }
    return items;
  }, [qcEvaluation.violations.length, activeProcessed.warnings.length, workflowAlertCount, isAr]);

  const quickActions: Array<{
    id: NavSection;
    icon: React.ComponentType<{ className?: string }>;
    labelEn: string;
    labelAr: string;
    primary?: boolean;
  }> = [
    { id: 'import', icon: Upload, labelEn: 'Import Data', labelAr: 'استيراد بيانات', primary: true },
    { id: 'viewer', icon: ChromatogramIcon, labelEn: 'Chromatography', labelAr: 'الكروماتوغرافيا' },
    { id: 'spectral', icon: SpectraWaveIcon, labelEn: 'Spectral Analysis', labelAr: 'التحليل الطيفي' },
    { id: 'quant', icon: CalibrationCurveIcon, labelEn: 'Calibration Curve', labelAr: 'منحنى المعايرة' },
    { id: 'molecules', icon: MoleculeStructureIcon, labelEn: 'Molecular 3D', labelAr: 'الذكاء الجزيئي' },
    { id: 'ai', icon: AiLabCopilotIcon, labelEn: 'AI Lab Copilot', labelAr: 'المساعد الذكي' },
    { id: 'reports', icon: FileText, labelEn: 'Generate Report', labelAr: 'توليد تقرير A4' },
  ];

  return (
    <div className="space-y-6 chromai-view-enter">
      {/* Laboratory Operations Command Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <p className="text-[11px] font-mono font-medium text-sky-700 dark:text-sky-400">
            {inst.manufacturer} {inst.model} · {det.code} · {inst.technique} · L={activeProcessed.raw.columnLengthCm} cm
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-1 text-balance">
            {perspective === 'owner'
              ? isAr
                ? `لوحة عمليات المؤسسة — ${greetingName}`
                : `Organization Laboratory Operations — ${greetingName}`
              : perspective === 'supervisor'
              ? isAr
                ? `إشراف ومراجعة المختبر — ${greetingName}`
                : `Laboratory Supervision & QA — ${greetingName}`
              : isAr
              ? `لوحة المختبر التحليلي — ${greetingName}`
              : `Analytical Laboratory Workbench — ${greetingName}`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            {isAr
              ? 'إدارة الجلسات الكروماتوغرافية والطيفية، فحص القمم والمعايرة الكمية، مراقبة ضبط الجودة، والربط الجزيئي وتوليد تقارير A4.'
              : 'Monitor active chromatographic and spectral sessions, verify peak integration and calibration curves, review QC rules, and issue signed A4 laboratory reports.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(canViewSupervisor || canViewOwner) && (
            <div
              role="group"
              aria-label={isAr ? 'تبديل منظور لوحة التحكم' : 'Dashboard workspace perspective'}
              className="flex items-center gap-0.5 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
            >
              <button
                type="button"
                onClick={() => setPerspective('analyst')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  perspective === 'analyst'
                    ? 'bg-[#0B1526] dark:bg-sky-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {isAr ? 'محلل' : 'Analyst'}
              </button>
              {canViewSupervisor && (
                <button
                  type="button"
                  onClick={() => setPerspective('supervisor')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    perspective === 'supervisor'
                      ? 'bg-[#0B1526] dark:bg-sky-700 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {isAr ? 'مشرف' : 'Supervisor'}
                </button>
              )}
              {canViewOwner && (
                <button
                  type="button"
                  onClick={() => setPerspective('owner')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    perspective === 'owner'
                      ? 'bg-[#0B1526] dark:bg-sky-700 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {isAr ? 'المالك' : 'Owner'}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigate('import')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {isAr ? 'جلسة تحليل جديدة' : 'New Analysis'}
          </button>
        </div>
      </div>

      {/* Quick Actions Scientific Toolbar */}
      <div
        aria-label={isAr ? 'إجراءات المختبر السريعة' : 'Laboratory quick actions'}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 flex items-center gap-2 overflow-x-auto"
      >
        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 px-2 shrink-0 hidden sm:inline">
          {isAr ? 'وصول سريع' : 'Quick Actions'}
        </span>
        <div className="flex items-center gap-1.5 min-w-max">
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.id}
                type="button"
                onClick={() => onNavigate(qa.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  qa.primary
                    ? 'bg-[#0B1526] dark:bg-sky-700 text-white hover:bg-[#142542] dark:hover:bg-sky-600'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {isAr ? qa.labelAr : qa.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Owner Perspective Callout Strip (real controls, zero fabricated revenue) */}
      {perspective === 'owner' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono font-medium text-sky-700 dark:text-sky-400">
              {isAr ? 'إدارة المؤسسة والمنصة' : 'Organization & Workspace Governance'}
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              {isAr
                ? 'تحكم كامل بالمساحات، الأعضاء، الاشتراكات، تحليلات الاستخدام، وسجل التدقيق'
                : 'Unified governance for lab workspaces, team roles, subscriptions, utilization, and audit trails'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              {isDemoMode
                ? isAr
                  ? 'أنت تستعرض وضع التجربة الاصطناعي. لا يتم عرض إيرادات وهمية أو بيانات عملاء خاصة.'
                  : 'Safe Demo Mode active. Real organizational metrics load from PostgreSQL upon sign-in—no simulated customer or billing data is shown.'
                : isAr
                ? 'جميع المقاييس مستخرجة مباشرة من قاعدة بيانات مؤسستك المعزولة على PostgreSQL.'
                : 'All operational records are queried directly from your tenant-isolated PostgreSQL workspace.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('owner-center')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              {isAr ? 'فتح مركز إدارة المؤسسة' : 'Open User & Org Control'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bi')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
            >
              {isAr ? 'تحليلات أعمال المختبر' : 'Lab BI Analytics'}
            </button>
          </div>
        </div>
      )}

      {/* Supervisor Operational Focus Row */}
      {perspective === 'supervisor' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MetricTile
            label={isAr ? 'تنبيهات سير العمل والمختبر' : 'Operational Workflow Alerts'}
            value={workflowAlertCount}
            sublabel={isAr ? 'معايير منتهية / صيانة / مراجعات' : 'Standards, maintenance & review queue'}
            tone={workflowAlertCount > 0 ? 'warning' : 'success'}
            actionLabel={isAr ? 'فتح تتبع سير العمل' : 'Open workflow queue'}
            onAction={() => onNavigate('workflows')}
          />
          <MetricTile
            label={isAr ? 'بوابة المراجعة والاعتماد' : 'Scientific Review & Lock'}
            value={savedHistory.length}
            unit={isAr ? 'سجل' : 'saved'}
            sublabel={isAr ? 'قفل النسخ وسجل التغييرات' : '6-stage review & immutable locking'}
            tone="accent"
            actionLabel={isAr ? 'فتح المراجعة العلمية' : 'Review queue'}
            onAction={() => onNavigate('reviews')}
          />
          <MetricTile
            label={isAr ? 'التحقق من الطرق (ICH Q2)' : 'Method Validation (ICH Q2)'}
            value={`${passedTests}/${validationResults.length}`}
            sublabel={isAr ? 'اختبارات التحقق الخوارزمي' : 'Algorithm verification suite'}
            tone="success"
            actionLabel={isAr ? 'فتح مركز التحقق' : 'Open Validation Center'}
            onAction={() => onNavigate('validation')}
          />
        </div>
      )}

      {/* Core Analytical KPI Strip (Strictly Grounded in Live State) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label={t.metrics.peaksCount}
          value={activeProcessed.peaks.length}
          unit={isAr ? 'قمة نشطة' : 'accepted'}
          sublabel={`Σ Area: ${activeProcessed.totalArea.toFixed(1)} · Min Rs: ${minRs !== null ? minRs.toFixed(2) : '—'}`}
          actionLabel={isAr ? 'فحص القمم والمرشحين' : 'Inspect peaks'}
          onAction={() => onNavigate('peaks')}
        />
        <MetricTile
          label={isAr ? 'خطية منحنى المعايرة' : 'Calibration Linearity'}
          value={activeCalibration.pointsUsed >= 2 ? activeCalibration.rSquared.toFixed(4) : '—'}
          unit="R²"
          sublabel={`${activeCalibration.method} · n=${activeCalibration.pointsUsed}`}
          tone={activeCalibration.qcLinearityPass ? 'success' : 'warning'}
          actionLabel={isAr ? 'مراجعة المنحنى' : 'Open calibration'}
          onAction={() => onNavigate('quant')}
        />
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isAr ? 'حالة ضبط الجودة (QC)' : 'Quality Control Status'}
            </div>
            <div className="mt-2">
              {qcEvaluation.overallStatus === 'out-of-control' ? (
                <span className="inline-flex items-center gap-1.5 text-base font-semibold text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  {isAr ? 'خارج السيطرة' : 'Out of Control'}
                </span>
              ) : qcEvaluation.overallStatus === 'warning' ? (
                <span className="inline-flex items-center gap-1.5 text-base font-semibold text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {isAr ? 'تحذير ±2σ' : 'Warning ±2σ'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-base font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  {isAr ? 'ضمن السيطرة' : 'In Control'}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('qc')}
            className="mt-2.5 text-xs font-mono text-sky-700 dark:text-sky-400 hover:underline w-fit"
          >
            {qcEvaluation.points.length} {isAr ? 'قراءة' : 'runs'} · {qcEvaluation.violations.length}{' '}
            {isAr ? 'تنبيهات' : 'alerts'}
          </button>
        </div>
        <MetricTile
          label={isAr ? 'التحقق الخوارزمي والأجهزة' : 'Verification & Instruments'}
          value={`${passedTests}/${validationResults.length}`}
          unit={isAr ? 'ناجح' : 'passing'}
          sublabel={`${instruments.length} ${isAr ? 'أنظمة مسجلة' : 'registered systems'}`}
          tone="success"
          actionLabel={isAr ? 'عرض التفاصيل' : 'Inspect suite'}
          onAction={() => onNavigate('history')}
        />
      </div>

      {/* Main Chromatogram Stage + Active Sessions & Pending Tasks */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {activeProcessed.raw.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {activeProcessed.raw.isSynthetic ? t.badges.synthetic : activeProcessed.raw.sourceFormat} ·{' '}
                {activeProcessed.raw.times.length.toLocaleString()} {isAr ? 'نقطة بيانات' : 'pts'} ·{' '}
                RMS {activeProcessed.noiseRms.toFixed(3)} {activeProcessed.raw.signalUnit}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('viewer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {isAr ? 'فتح العارض الكامل والتكامل' : 'Open interactive viewer'}
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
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
                {isAr ? 'ملاحظات جودة الكروماتوجرام النشط' : 'Active Chromatogram Quality Diagnostics'}
              </div>
              {activeProcessed.warnings.map((w) => (
                <div key={w.id} className="text-xs text-amber-800 dark:text-amber-200/90">
                  <span className="font-semibold">{isAr ? w.titleAr : w.titleEn}:</span>{' '}
                  {isAr ? w.messageAr : w.messageEn}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Active Sessions + Pending Attention Queue */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {isAr ? 'الجلسات والكروماتوجرامات النشطة' : 'Active Analytical Sessions'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'اختر أي تشغيل لمعاينة الإشارة والقمم.'
                    : 'Select any run to inspect its trace and peaks.'}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{datasets.length} runs</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[250px]">
              {datasets.map((ds) => {
                const isActive = ds.id === activeId;
                return (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => onSelectDataset(ds.id)}
                    className={`w-full text-start px-4 py-2.5 transition-colors ${
                      isActive
                        ? 'bg-sky-50/90 dark:bg-sky-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-medium truncate ${
                          isActive
                            ? 'text-sky-800 dark:text-sky-300'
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
                      {ds.sampleRole} · {ds.times.length.toLocaleString()} pts · {ds.signalUnit}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pending Laboratory Attention Queue */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-amber-600" />
                {isAr ? 'المهام وتنبيهات ضبط الجودة' : 'Pending Tasks & QC Alerts'}
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{pendingTasks.length}</span>
            </div>
            {pendingTasks.length === 0 ? (
              <div className="p-4">
                <StatusIndicator
                  tone="nominal"
                  label={isAr ? 'جميع القياسات النشطة مستقرة' : 'All active checks nominal'}
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {pendingTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onNavigate(task.target)}
                    className="w-full text-start px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {task.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {task.detail}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Activity Row: Recent Saved Experiments, Recent Reports, Instrument Registry & AI Copilot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Saved Experiments */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {isAr ? 'التجارب المحفوظة مؤخراً' : 'Recent Saved Experiments'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs text-sky-700 dark:text-sky-400 hover:underline"
            >
              {isAr ? 'السجل الكامل' : 'View all'}
            </button>
          </div>
          {savedHistory.length === 0 ? (
            <div className="p-4">
              <EmptyStateCard
                title={isAr ? 'لا توجد تجارب محفوظة بعد' : 'No saved experiments yet'}
                description={
                  isAr
                    ? 'ستظهر تحليلاتك المحفوظة في PostgreSQL هنا بمجرد حفظ أول تشغيل.'
                    : 'Saved chromatograms and audit records will appear here once you save your first analytical run.'
                }
                actionLabel={isAr ? 'استيراد كروماتوجرام' : 'Import chromatogram'}
                onAction={() => onNavigate('import')}
              />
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
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-50 dark:hover:bg-sky-950/40 shrink-0"
                  >
                    <FolderOpen className="w-3 h-3" />
                    {isAr ? 'فتح' : 'Load'}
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
              {isAr ? 'التقارير العلمية الحديثة' : 'Recent Laboratory Reports'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs text-sky-700 dark:text-sky-400 hover:underline"
            >
              {isAr ? 'توليد تقرير' : 'Generate'}
            </button>
          </div>
          {recentReports.length === 0 ? (
            <div className="p-4">
              <EmptyStateCard
                title={isAr ? 'لا توجد تقارير PDF بعد' : 'No reports generated yet'}
                description={
                  isAr
                    ? 'أنشئ تقرير A4 علمي يتضمن الرسم البياني وجدول القمم والمعايرة وسجل التدقيق.'
                    : 'Generate a bilingual A4 laboratory report containing your chromatogram, peak table, calibration, and audit trail.'
                }
                actionLabel={isAr ? 'إعداد تقرير A4' : 'Create PDF report'}
                onAction={() => onNavigate('reports')}
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentReports.slice(0, 4).map((rep) => (
                <div key={`${rep.reportId}-${rep.generatedAt}`} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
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

        {/* Registered Instrument Workspace & AI Copilot Summary */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                <LabInstrumentIcon className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                {isAr ? 'حالة الأجهزة وملخص العينات' : 'Instruments & Sample Mix'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('instruments')}
                className="font-mono text-[11px] text-sky-700 dark:text-sky-400 hover:underline"
              >
                {instruments.length} {isAr ? 'أنظمة' : 'systems'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="text-[10px] text-slate-500">{isAr ? 'عينات' : 'Samples'}</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.sample}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="text-[10px] text-slate-500">{isAr ? 'معايير' : 'Standards'}</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.standard}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="text-[10px] text-slate-500">{isAr ? 'فراغ' : 'Blanks'}</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.blank}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="text-[10px] text-slate-500">{isAr ? 'ضبط جودة' : 'QC Runs'}</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{qcEvaluation.points.length}</div>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
              {lastAiSummary ? (
                <p className="line-clamp-3 leading-relaxed">{lastAiSummary}</p>
              ) : (
                <p className="leading-relaxed">
                  {isAr
                    ? 'اطلب من المساعد المخبري الذكي تفسير أشكال القمم، مراجعة خطية المعايرة، أو اقتراح فحوصات التحقق.'
                    : 'Use AI Lab Copilot to interpret peak symmetry, review calibration residuals, or plan verification runs.'}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-950/80 rounded-md transition-colors"
            >
              <AiLabCopilotIcon className="w-3.5 h-3.5" />
              {isAr ? 'فتح المساعد الذكي' : 'Open AI Copilot'}
            </button>
            {onStartGuidedTour && (
              <button
                type="button"
                onClick={onStartGuidedTour}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
                title={isAr ? 'مساعد الإعداد والجولة' : 'Setup & Guided Tour'}
                aria-label={isAr ? 'مساعد الإعداد والجولة' : 'Setup & Guided Tour'}
              >
                <Compass className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Scientific Modules Launchpad */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            sec: 'peaks' as NavSection,
            icon: Layers,
            titleEn: 'Peak Detection & DSP',
            titleAr: 'معالجة الإشارة والقمم',
            descEn: 'Savitzky-Golay denoising, AsLS baseline models, and candidate peak auditing.',
            descAr: 'تنقية الإشارة ومقارنة نماذج خط الأساس وفحص القمم والمرشحين.',
          },
          {
            sec: 'molecules' as NavSection,
            icon: MoleculeStructureIcon,
            titleEn: 'Molecular Intelligence',
            titleAr: 'الذكاء الجزيئي 3D',
            descEn: '2D OpenChemLib & 3D conformers, functional groups, and evidence-graded peak links.',
            descAr: 'بنى ثنائية وثلاثية الأبعاد، المجموعات الوظيفية، وربط أدلة التعرف بالقمم.',
          },
          {
            sec: 'spectral' as NavSection,
            icon: SpectraWaveIcon,
            titleEn: 'Spectral Intelligence',
            titleAr: 'الذكاء الطيفي',
            descEn: 'FTIR, UV-Vis, Raman, and MS peak matching against reference spectra.',
            descAr: 'تحليل أطياف FTIR وUV-Vis وRaman ومطابقة الأطياف المرجعية.',
          },
          {
            sec: 'quant' as NavSection,
            icon: CalibrationCurveIcon,
            titleEn: 'Quantitative Calibration',
            titleAr: 'التحليل الكمي والمعايرة',
            descEn: 'Weighted regression (1/x, 1/x²), ±U95 uncertainty, residuals, and ICH LOD/LOQ.',
            descAr: 'الانحدار الموزون، الارتياب ±U95، البواقي، وحدود LOD/LOQ.',
          },
          {
            sec: 'qc' as NavSection,
            icon: QcChartIcon,
            titleEn: 'Quality Control & ICH',
            titleAr: 'ضبط الجودة والتحقق',
            descEn: 'Levey-Jennings charts, Westgard rules, sample overlays, and ICH validation.',
            descAr: 'مخططات ليفي-جينينغز وقواعد ويستغارد والتحقق من الطرق.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.sec}
              type="button"
              onClick={() => onNavigate(card.sec)}
              className="text-start bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500 rounded-lg p-4 transition-colors group"
            >
              <div className="flex items-center justify-between">
                <Icon className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-sky-600 transition-colors rtl:rotate-180" />
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2.5">
                {isAr ? card.titleAr : card.titleEn}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {isAr ? card.descAr : card.descEn}
              </p>
            </button>
          );
        })}
      </div>

      {/* Scientific Verification Scope Notice */}
      <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
        <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <span>{t.badges.notCertified}</span>
      </div>
    </div>
  );
};
