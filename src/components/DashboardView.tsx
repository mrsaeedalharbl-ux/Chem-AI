import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Brain,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Compass,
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
import { AuthUserProfile } from '../lib/apiClient';
import { ChromatogramChart } from './ChromatogramChart';
import { EmptyStateCard, MetricTile } from './ui/DesignSystem';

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

  const greetingName = authUser?.displayName || authUser?.email?.split('@')[0] || (isAr ? 'الباحث التحليلي' : 'Analyst');

  const pendingTasks = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; target: NavSection; severity: 'warning' | 'info' }> = [];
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

  return (
    <div className="space-y-6 chromai-view-enter">
      {/* Personalized Laboratory Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {inst.manufacturer} {inst.model} · {det.code} · {inst.technique} · L={activeProcessed.raw.columnLengthCm} cm
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-1 text-balance">
            {perspective === 'owner'
              ? isAr
                ? `مرحباً ${greetingName} — نظرة مالك المؤسسة`
                : `Welcome back, ${greetingName} — Organization Overview`
              : perspective === 'supervisor'
              ? isAr
                ? `مرحباً ${greetingName} — إشراف ومراجعة المختبر`
                : `Welcome back, ${greetingName} — Laboratory Supervision`
              : isAr
              ? `مرحباً ${greetingName} — بيئة التحليل الكروماتوغرافي`
              : `Welcome back, ${greetingName} — Analytical Workbench`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            {isAr
              ? 'ابدأ تحليلاً جديداً، راقب تنبيهات الجودة، وتابع القمم والمعايرة والتقارير من مساحة عمل واحدة مترابطة.'
              : 'Upload chromatograms, inspect peak integration and calibration quality, review QC alerts, and generate A4 reports from one unified laboratory workspace.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Role Perspective Segmented Switcher (respecting actual permissions) */}
          {(canViewSupervisor || canViewOwner) && (
            <div
              role="group"
              aria-label={isAr ? 'تبديل منظور لوحة التحكم' : 'Dashboard workspace perspective'}
              className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
            >
              <button
                type="button"
                onClick={() => setPerspective('analyst')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  perspective === 'analyst'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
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
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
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
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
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
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {isAr ? 'بدء تحليل جديد' : 'Start a new analysis'}
          </button>
        </div>
      </div>

      {/* Owner Perspective Callout Strip (real controls, zero fake revenue) */}
      {perspective === 'owner' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-blue-700 dark:text-blue-400">
              {isAr ? 'إدارة المؤسسة والمنصة التجارية' : 'SAAS ORGANIZATION COMMAND'}
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              {isAr
                ? 'تحكم كامل بالمساحات، الأعضاء، الاشتراكات، تحليلات الاستخدام، وسجل التدقيق'
                : 'Complete control over workspaces, team roles, subscriptions, utilization, and audit logs'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              {isDemoMode
                ? isAr
                  ? 'أنت تستعرض وضع التجربة الاصطناعي. لا يتم عرض إيرادات وهمية أو بيانات عملاء خاصة.'
                  : 'You are viewing Safe Demo Mode. Real organizational metrics load from PostgreSQL upon sign-in—no fake revenue or simulated customer data is displayed.'
                : isAr
                ? 'جميع المقاييس مستخرجة مباشرة من قاعدة بيانات مؤسستك المعزولة على PostgreSQL.'
                : 'All organizational telemetry is queried directly from your tenant-isolated PostgreSQL workspace.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('owner-center')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              {isAr ? 'فتح مركز تحكم المالك' : 'Open Owner Control Center'}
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

      {/* Supervisor Operational Focus Banner */}
      {perspective === 'supervisor' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MetricTile
            label={isAr ? 'تنبيهات سير العمل والمختبر' : 'Operational Workflow Alerts'}
            value={workflowAlertCount}
            sublabel={isAr ? 'معايير منتهية / صيانة / مراجعات' : 'Standards, maintenance & review queue'}
            tone={workflowAlertCount > 0 ? 'warning' : 'success'}
            actionLabel={isAr ? 'فتح أتمتة سير العمل' : 'Open workflow queue'}
            onAction={() => onNavigate('workflows')}
          />
          <MetricTile
            label={isAr ? 'بوابة المراجعة والاعتماد' : 'Scientific Review & Sign-Off'}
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

      {/* Core Analytical KPI Strip (Always Grounded in Real State) */}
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
          label={isAr ? 'حالة المعايرة الكمية' : 'Calibration Linearity'}
          value={activeCalibration.pointsUsed >= 2 ? activeCalibration.rSquared.toFixed(4) : '—'}
          unit="R²"
          sublabel={`${activeCalibration.method} · n=${activeCalibration.pointsUsed}`}
          tone={activeCalibration.qcLinearityPass ? 'success' : 'warning'}
          actionLabel={isAr ? 'مراجعة المنحنى' : 'Open calibration'}
          onAction={() => onNavigate('quant')}
        />
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isAr ? 'حالة ضبط الجودة (QC)' : 'Quality Control Status'}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-base font-semibold">
            {qcEvaluation.overallStatus === 'out-of-control' ? (
              <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                <ShieldAlert className="w-4 h-4" />
                {isAr ? 'خارج السيطرة' : 'Out of Control'}
              </span>
            ) : qcEvaluation.overallStatus === 'warning' ? (
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" />
                {isAr ? 'تحذير ±2σ' : 'Warning ±2σ'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                {isAr ? 'ضمن السيطرة' : 'In Control'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('qc')}
            className="mt-2 text-xs font-mono text-blue-700 dark:text-blue-400 hover:underline"
          >
            {qcEvaluation.points.length} {isAr ? 'قراءة' : 'runs'} · {qcEvaluation.violations.length}{' '}
            {isAr ? 'تنبيهات' : 'alerts'}
          </button>
        </div>
        <MetricTile
          label={isAr ? 'اختبارات التحقق الخوارزمي' : 'Algorithm Verification'}
          value={`${passedTests}/${validationResults.length}`}
          unit={isAr ? 'ناجح' : 'passing'}
          sublabel={isAr ? 'دقة الحسابات الحتمية' : 'Deterministic math self-tests'}
          tone="success"
          actionLabel={isAr ? 'عرض التفاصيل' : 'Inspect suite'}
          onAction={() => onNavigate('history')}
        />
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
                {activeProcessed.raw.times.length.toLocaleString()} {isAr ? 'نقطة بيانات' : 'data points'} ·{' '}
                RMS {activeProcessed.noiseRms.toFixed(3)} {activeProcessed.raw.signalUnit}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('viewer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {isAr ? 'فتح العارض الكامل والتكامل اليدوي' : 'Open interactive viewer'}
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

        {/* Right Column: Loaded Runs + Pending Tasks */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {isAr ? 'التشغيلات المتاحة' : 'Loaded Chromatograms'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'اختر أي تشغيل لمعاينته فوراً.'
                    : 'Select any run to inspect its trace and peaks.'}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{datasets.length} runs</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[260px]">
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
                {isAr ? 'مهام وتنبيهات تحتاج متابعة' : 'Needs Your Attention'}
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{pendingTasks.length}</span>
            </div>
            {pendingTasks.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'لا توجد تنبيهات عاجلة حالياً — جميع القياسات النشطة مستقرة.'
                  : 'All clear — no pending QC or signal diagnostics require immediate action.'}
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

      {/* Activity Row: Recent Saved Analyses, Recent Reports, AI Copilot & Sample Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Saved Analyses */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {isAr ? 'التحليلات المحفوظة مؤخراً' : 'Recent Saved Analyses'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
            >
              {isAr ? 'السجل الكامل' : 'View all'}
            </button>
          </div>
          {savedHistory.length === 0 ? (
            <div className="p-4">
              <EmptyStateCard
                title={isAr ? 'لا توجد تحليلات محفوظة بعد' : 'No saved analyses yet'}
                description={
                  isAr
                    ? 'ستظهر تحليلاتك المحفوظة هنا بمجرد إكمال وحفظ أول تشغيل.'
                    : 'Your recent analyses will appear here once you complete and save your first run.'
                }
                actionLabel={isAr ? 'رفع كروماتوجرام' : 'Upload chromatogram'}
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
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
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
              {isAr ? 'التقارير المولّدة مؤخراً' : 'Recent PDF Reports'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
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
                    : 'Generate a bilingual A4 laboratory report containing your chromatogram, peak table, and audit trail.'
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

        {/* AI Copilot Summary & Instrument Snapshot */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                {isAr ? 'ملخص العينات والمساعد الذكي' : 'Lab Snapshot & AI Copilot'}
              </h2>
              <span className="font-mono text-slate-500">{instruments.length} systems</span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-500">Samples</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.sample}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-500">Standards</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.standard}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-500">Blanks</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{roleCounts.blank}</div>
              </div>
              <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-[10px] text-slate-500">QC Runs</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{qcEvaluation.points.length}</div>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
              {lastAiSummary ? (
                <p className="line-clamp-3 leading-relaxed">{lastAiSummary}</p>
              ) : (
                <p className="leading-relaxed">
                  {isAr
                    ? 'اطلب من المساعد الذكي تفسير القمم أو مراجعة المعايرة استناداً لبياناتك المحسوبة.'
                    : 'Ask AI Lab Copilot to explain peak shapes, check calibration linearity, or suggest verification experiments.'}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 rounded-md transition-colors"
            >
              <Brain className="w-3.5 h-3.5" />
              {isAr ? 'فتح المساعد الذكي' : 'Open AI Copilot'}
            </button>
            {onStartGuidedTour && (
              <button
                type="button"
                onClick={onStartGuidedTour}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
                title={isAr ? 'مساعد الإعداد والجولة' : 'Setup & Role Onboarding'}
              >
                <Compass className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick Module Launchpad */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            sec: 'peaks' as NavSection,
            icon: Layers,
            titleEn: 'Signal & Peak Detection',
            titleAr: 'معالجة الإشارة والقمم',
            descEn: 'Denoise raw signals, compare baseline models, and inspect candidate peaks.',
            descAr: 'تنقية الإشارة ومقارنة نماذج خط الأساس وفحص القمم والمرشحين.',
          },
          {
            sec: 'quant' as NavSection,
            icon: FlaskConical,
            titleEn: 'Quantitative Calibration',
            titleAr: 'التحليل الكمي والمعايرة',
            descEn: 'Weighted regression, ±U95 uncertainty, residuals, and ICH LOD/LOQ.',
            descAr: 'الانحدار الموزون، الارتياب ±U95، البواقي، وحدود LOD/LOQ.',
          },
          {
            sec: 'qc' as NavSection,
            icon: ShieldCheck,
            titleEn: 'Quality Control Charts',
            titleAr: 'مخططات ضبط الجودة',
            descEn: 'Shewhart & Levey-Jennings charts with automated Westgard rule alerts.',
            descAr: 'مخططات ليفي-جينينغز وقواعد ويستغارد لاكتشاف الانحراف مبكراً.',
          },
          {
            sec: 'compare' as NavSection,
            icon: GitCompare,
            titleEn: 'Sample Comparison',
            titleAr: 'مقارنة العينات والتراكب',
            descEn: 'Overlay Blank, Standard, and Samples to catch RT drift and carryover.',
            descAr: 'تراكب العينات لرصد انزياح زمن الاحتجاز والترحيل.',
          },
          {
            sec: 'validation' as NavSection,
            icon: ClipboardCheck,
            titleEn: 'ICH Method Validation',
            titleAr: 'التحقق من الطرق (ICH)',
            descEn: 'Evaluate specificity, linearity, precision, recovery, and robustness.',
            descAr: 'تقييم النوعية والخطية والتكرارية والاسترداد والمتانة.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.sec}
              type="button"
              onClick={() => onNavigate(card.sec)}
              className="text-start bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 rounded-lg p-4 transition-colors group"
            >
              <div className="flex items-center justify-between">
                <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-600 transition-colors rtl:rotate-180" />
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

      {/* Scientific Non-Certification Notice */}
      <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
        <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <span>{t.badges.notCertified}</span>
      </div>
    </div>
  );
};
