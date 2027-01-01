import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { Language, NavSection } from '../../i18n/translations';

/**
 * ChromAI Analytical Laboratory Design System Primitives
 * Enforces flat single-elevation clinical surfaces, hairline borders,
 * tabular numerals, WCAG AA contrast, non-hue-only status signaling,
 * zero decorative pills, and full Arabic RTL + Dark Mode parity.
 */

export interface ScientificPageHeaderProps {
  techniqueMeta?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}

export const ScientificPageHeader: React.FC<ScientificPageHeaderProps> = ({
  techniqueMeta,
  title,
  description,
  actions,
}) => (
  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4 mb-5">
    <div className="min-w-0">
      {techniqueMeta && (
        <div className="text-[11px] font-mono font-medium text-sky-700 dark:text-sky-400 tracking-wide">
          {techniqueMeta}
        </div>
      )}
      <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-0.5 text-balance">
        {title}
      </h1>
      {description && (
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl leading-relaxed">
          {description}
        </p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
    )}
  </div>
);

export interface StatusIndicatorProps {
  tone: 'nominal' | 'warning' | 'critical' | 'info' | 'neutral';
  label: string;
  detail?: string;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ tone, label, detail }) => {
  const styles: Record<StatusIndicatorProps['tone'], string> = {
    nominal: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    critical: 'text-rose-700 dark:text-rose-400',
    info: 'text-sky-700 dark:text-sky-400',
    neutral: 'text-slate-600 dark:text-slate-400',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${styles[tone]}`}>
      {tone === 'nominal' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
      {tone === 'warning' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
      {tone === 'critical' && <XCircle className="w-3.5 h-3.5 shrink-0" />}
      {(tone === 'info' || tone === 'neutral') && <Info className="w-3.5 h-3.5 shrink-0" />}
      <span>{label}</span>
      {detail && (
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          · {detail}
        </span>
      )}
    </span>
  );
};

export interface MetricTileProps {
  label: string;
  value: string | number;
  unit?: string;
  sublabel?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
  actionLabel?: string;
  onAction?: () => void;
}

const TONE_CLASSES: Record<NonNullable<MetricTileProps['tone']>, string> = {
  neutral: 'text-slate-900 dark:text-slate-50',
  accent: 'text-sky-700 dark:text-sky-400',
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-rose-700 dark:text-rose-400',
};

export const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  unit,
  sublabel,
  tone = 'neutral',
  actionLabel,
  onAction,
}) => (
  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 transition-colors hover:border-slate-300 dark:hover:border-slate-700 flex flex-col justify-between">
    <div>
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`text-2xl font-mono font-semibold tabular-nums ${TONE_CLASSES[tone]}`}>
          {value}
        </span>
        {unit && (
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{unit}</span>
        )}
      </div>
      {sublabel && (
        <div className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
          {sublabel}
        </div>
      )}
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap w-fit"
      >
        {actionLabel}
        <ChevronRight className="w-3 h-3 rtl:rotate-180" />
      </button>
    )}
  </div>
);

export interface EmptyStateCardProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  icon?: React.ReactNode;
}

export const EmptyStateCard: React.FC<EmptyStateCardProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  icon,
}) => (
  <div className="bg-slate-50/70 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-6 text-center flex flex-col items-center justify-center gap-2.5">
    {icon && (
      <div className="w-9 h-9 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400">
        {icon}
      </div>
    )}
    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
      {description}
    </p>
    {(actionLabel || secondaryLabel) && (
      <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap"
          >
            {actionLabel}
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </button>
        )}
        {secondaryLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
          >
            {secondaryLabel}
          </button>
        )}
      </div>
    )}
  </div>
);

export const DataSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading data">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="h-10 rounded-md bg-slate-100 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-800"
      />
    ))}
  </div>
);

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 no-print"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="chromai-confirm-title"
        aria-describedby="chromai-confirm-desc"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-5 shadow-xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                destructive ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            />
            <div>
              <h3
                id="chromai-confirm-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {title}
              </h3>
              <p
                id="chromai-confirm-desc"
                className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed"
              >
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-3.5 py-2 text-xs font-medium text-white rounded-md whitespace-nowrap ${
              destructive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-sky-700 hover:bg-sky-800'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface GuidedWorkflowStep {
  nav: NavSection;
  stepNum: number;
  labelEn: string;
  labelAr: string;
}

const CHROM_WORKFLOW_STEPS: GuidedWorkflowStep[] = [
  { nav: 'import', stepNum: 1, labelEn: 'Import', labelAr: 'الاستيراد' },
  { nav: 'viewer', stepNum: 2, labelEn: 'Chromatogram', labelAr: 'الكروماتوجرام' },
  { nav: 'peaks', stepNum: 3, labelEn: 'Peaks', labelAr: 'القمم' },
  { nav: 'integration', stepNum: 4, labelEn: 'Integrate', labelAr: 'التكامل' },
  { nav: 'molecules', stepNum: 5, labelEn: 'Structure', labelAr: 'البنية' },
  { nav: 'quant', stepNum: 6, labelEn: 'Quantitate', labelAr: 'المعايرة' },
  { nav: 'reports', stepNum: 7, labelEn: 'Report', labelAr: 'التقرير' },
];

export const ChromatogramWorkflowBar: React.FC<{
  activeNav: NavSection;
  language: Language;
  onNavigate: (sec: NavSection) => void;
  peakCount: number;
}> = ({ activeNav, language, onNavigate, peakCount }) => {
  const activeIdx = CHROM_WORKFLOW_STEPS.findIndex((s) => s.nav === activeNav);
  if (activeIdx === -1) return null;
  const isAr = language === 'ar';

  return (
    <nav
      aria-label={isAr ? 'مراحل سير عمل التحليل الكروماتوغرافي' : 'Chromatography analytical workflow'}
      className="mb-4 bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 no-print"
    >
      <ol className="flex flex-wrap items-center gap-1 min-w-0">
        {CHROM_WORKFLOW_STEPS.map((step, idx) => {
          const isCurrent = idx === activeIdx;
          const isPrior = idx < activeIdx;
          return (
            <li key={step.nav} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onNavigate(step.nav)}
                aria-current={isCurrent ? 'step' : undefined}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isCurrent
                    ? 'bg-[#0B1526] dark:bg-sky-700 text-white'
                    : isPrior
                    ? 'text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-mono ${
                    isCurrent
                      ? 'bg-sky-400/25 text-sky-200 dark:bg-white/20 dark:text-white'
                      : isPrior
                      ? 'bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isPrior ? <Check className="w-2.5 h-2.5" /> : step.stepNum}
                </span>
                <span>{isAr ? step.labelAr : step.labelEn}</span>
              </button>
              {idx < CHROM_WORKFLOW_STEPS.length - 1 && (
                <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-700 shrink-0 rtl:rotate-180" />
              )}
            </li>
          );
        })}
      </ol>
      <span className="hidden lg:inline text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 border-s border-[#dce4ee] dark:border-slate-800 ps-3">
        {isAr ? `${peakCount} قمة نشطة` : `${peakCount} active peaks`}
      </span>
    </nav>
  );
};

export interface ModuleContextGuide {
  purposeEn: string;
  purposeAr: string;
  inputEn: string;
  inputAr: string;
  outputEn: string;
  outputAr: string;
}

export const MODULE_CONTEXT_GUIDES: Partial<Record<NavSection, ModuleContextGuide>> = {
  import: {
    purposeEn: 'Start a new analytical session by uploading raw chromatogram files or digitizing a printed trace.',
    purposeAr: 'ابدأ جلسة تحليل جديدة برفع ملفات الكروماتوجرام الخام أو رقمنة رسم مطبوع.',
    inputEn: 'CSV, TSV, TXT, Shimadzu LabSolutions export, XLSX, JCAMP-DX, or PNG/PDF.',
    inputAr: 'ملفات CSV وTSV وTXT وLabSolutions وXLSX وJCAMP-DX أو صور PNG/PDF.',
    outputEn: 'Validated immutable raw trace with noise, duplicate-timestamp, and sampling diagnostics.',
    outputAr: 'إشارة خام محمية وغير معدلة مع فحص الضوضاء والأزمنة المكررة ومعدل العينات.',
  },
  viewer: {
    purposeEn: 'Inspect raw vs. processed detector traces, zoom into co-eluting regions, and audit peak metrics.',
    purposeAr: 'افحص الإشارة الخام والمعالجة، كبّر مناطق التداخل، وراجع مؤشرات القمم التحليلية.',
    inputEn: 'Active loaded chromatogram (GC, HPLC/UHPLC, or IC) and processing profile.',
    inputAr: 'الكروماتوجرام النشط (GC أو HPLC/UHPLC أو IC) وملف المعالجة المختار.',
    outputEn: 'Interactive chromatographic plot, peak inspection metrics, and compound linkage.',
    outputAr: 'رسم كروماتوغرافي تفاعلي ومؤشرات القمم وربطها بالهوية الجزيئية.',
  },
  peaks: {
    purposeEn: 'Denoise raw detector data, remove baseline drift, and classify analytical peaks vs. noise.',
    purposeAr: 'تنقية إشارة الكاشف، إزالة انحراف خط الأساس، وتصنيف القمم التحليلية مقابل الضوضاء.',
    inputEn: 'Active chromatogram + selected starting preset (Sensitive, Balanced, or Strict).',
    inputAr: 'الكروماتوجرام النشط مع اختيار ملف البداية (حساس، متوازن، أو صارم).',
    outputEn: 'Accepted peaks with S/N, prominence, USP Tf, resolution Rs, and auditable rejected candidates.',
    outputAr: 'قمم مقبولة مع S/N والبروز وUSP Tf وRs وسجل كامل للمرشحين المستبعدين.',
  },
  integration: {
    purposeEn: 'Refine start/end integration bounds, perpendicular drops, and tangential skims with full audit history.',
    purposeAr: 'ضبط حدود بداية ونهاية التكامل والانحدار العمودي والماسي مع سجل تدقيق كامل.',
    inputEn: 'Selected analytical peak and manual boundary adjustments.',
    inputAr: 'القمة التحليلية المختارة وحدود التكامل اليدوية.',
    outputEn: 'Recalculated peak area, Area%, height, USP tailing factor, and auditable override record.',
    outputAr: 'مساحة القمة المعاد حسابها والنسبة المئوية والارتفاع وعامل التذييل مع سجل التعديلات.',
  },
  molecules: {
    purposeEn: 'Search chemical databases, inspect 2D/3D structures, analyze functional groups, and link candidate evidence to peaks.',
    purposeAr: 'ابحث في قواعد البيانات الكيميائية، استعرض البنى ثنائية وثلاثية الأبعاد، واربط أدلة التعرف بالقمم.',
    inputEn: 'Compound name, molecular formula, CAS, SMILES, InChIKey, or selected chromatographic/spectral peak.',
    inputAr: 'اسم المركب أو الصيغة الجزيئية أو CAS أو SMILES أو InChIKey أو قمة تحليلية.',
    outputEn: '2D OpenChemLib structure, interactive 3D conformer, physicochemical descriptors, and evidence-graded peak linkage.',
    outputAr: 'بنية 2D و3D تفاعلية ومؤشرات فيزيائية-كيميائية وتوثيق مستوى دليل التعرف.',
  },
  quant: {
    purposeEn: 'Build weighted calibration curves and calculate unknown sample concentrations with ±U95 uncertainty.',
    purposeAr: 'بناء منحنيات معايرة موزونة وحساب تركيز العينات المجهولة مع الارتياب ±U95.',
    inputEn: 'Calibration standard levels (Area/Response vs. Concentration) and unknown peak responses.',
    inputAr: 'مستويات المعايرة القياسية واستجابات العينات المجهولة.',
    outputEn: 'OLS/WLS regression (1/x, 1/x²), R², residual plot, ICH Q2 LOD/LOQ, and ±U95 intervals.',
    outputAr: 'معادلة الانحدار الموزون، R²، مخطط البواقي، حدود LOD/LOQ، وفترة الارتياب ±U95.',
  },
  spectral: {
    purposeEn: 'Inspect FTIR, UV-Vis, Raman, and MS spectra with baseline correction and reference matching.',
    purposeAr: 'تحليل أطياف FTIR وUV-Vis وRaman وMS مع تصحيح خط الأساس ومطابقة المكتبة المرجعية.',
    inputEn: 'JCAMP-DX / CSV spectrum or built-in reference spectra.',
    inputAr: 'ملف طيف JCAMP-DX أو CSV أو الأطياف المرجعية المدمجة.',
    outputEn: 'Peak wavenumber/wavelength table, cosine/Pearson similarity matches, and functional group notes.',
    outputAr: 'جدول القمم الطيفية ومطابقة التشابه والملاحظات الوظيفية.',
  },
  chemometrics: {
    purposeEn: 'Explore multivariate batch differences and build predictive calibration models.',
    purposeAr: 'استكشاف الفروقات متعددة المتغيرات بين الدفعات وبناء نماذج التنبؤ الكمي.',
    inputEn: 'Sample-by-variable feature matrix (spectral intensities or peak areas).',
    inputAr: 'مصفوفة العينات والمتغيرات (شدات طيفية أو مساحات قمم).',
    outputEn: 'PCA scores/loadings, Hotelling T² outlier flags, NIPALS PLS1 LOOCV, PLS-DA, and K-Means.',
    outputAr: 'نتائج PCA ورصد الشواذ بـ Hotelling T² ونماذج PLS1/PLS-DA وتصنيف K-Means.',
  },
  validation: {
    purposeEn: 'Evaluate analytical method performance against configurable ICH Q2(R2) criteria.',
    purposeAr: 'تقييم أداء الطريقة التحليلية وفق معايير ICH Q2(R2) القابلة للتخصيص.',
    inputEn: 'Linearity, repeatability, intermediate precision, recovery, specificity, and robustness inputs.',
    inputAr: 'بيانات الخطية والتكرارية والدقة الوسيطة والاسترداد والنوعية والمتانة.',
    outputEn: 'Pass/Fail verification matrix with RSD%, recovery bounds, and method readiness notes.',
    outputAr: 'مصفوفة مطابقة مع RSD% وحدود الاسترداد وتوصيات الجاهزية.',
  },
  qc: {
    purposeEn: 'Monitor analytical drift and shift across control injections using Shewhart & Westgard rules.',
    purposeAr: 'مراقبة استقرار الجهاز وانحراف القياسات عبر مخططات ليفي-جينينغز وقواعد ويستغارد.',
    inputEn: 'Target control value, historical SD, and sequential QC run measurements.',
    inputAr: 'القيمة المستهدفة والانحراف المعياري وقراءات ضبط الجودة المتسلسلة.',
    outputEn: 'Levey-Jennings chart with ±1σ/±2σ/±3σ limits and Westgard rule alerts (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10x).',
    outputAr: 'مخطط ليفي-جينينغز بحدود ±1σ/±2σ/±3σ وتنبيهات قواعد ويستغارد.',
  },
  ai: {
    purposeEn: 'Ask a data-grounded analytical assistant to explain peaks, calibration, or QC anomalies.',
    purposeAr: 'اطلب من المساعد العلمي تفسير القمم أو المعايرة أو تنبيهات ضبط الجودة استناداً للبيانات المحسوبة.',
    inputEn: 'Explicit per-category privacy consent + active computed chromatogram/calibration/QC metrics.',
    inputAr: 'موافقة الخصوصية الصريحة + الأرقام المحسوبة الفعلية للكروماتوجرام والمعايرة.',
    outputEn: 'Grounded scientific interpretation citing exact Peak IDs (never invents compound names or release decisions).',
    outputAr: 'تفسير علمي مرتبط بمعرفات القمم دون اختلاق أسماء مركبات أو قرارات اعتماد.',
  },
  'owner-center': {
    purposeEn: 'Unified SaaS command center for organization owners: workspaces, team roles, subscriptions, analytics, and audit governance.',
    purposeAr: 'مركز القيادة الموحد لملاك المؤسسة: مساحات المختبرات، الفريق والصلاحيات، الاشتراكات، التحليلات، وسجل التدقيق.',
    inputEn: 'Live PostgreSQL organization, member, subscription, BI, and hash-chained audit records.',
    inputAr: 'سجلات المؤسسة والأعضاء والاشتراكات وتحليلات الاستخدام والتدقيق من PostgreSQL.',
    outputEn: 'Real-time organizational visibility and permission-checked administrative controls (zero fabricated revenue).',
    outputAr: 'رؤية فورية للمؤسسة وأدوات إدارة محمية بالصلاحيات دون بيانات أو إيرادات وهمية.',
  },
};

export const ContextualGuideStrip: React.FC<{
  nav: NavSection;
  language: Language;
  expanded: boolean;
  onToggle: () => void;
}> = ({ nav, language, expanded, onToggle }) => {
  const guide = MODULE_CONTEXT_GUIDES[nav];
  if (!guide) return null;
  const isAr = language === 'ar';

  return (
    <div className="mb-4 no-print">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <Info className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400 shrink-0" />
          <span className="truncate">{isAr ? guide.purposeAr : guide.purposeEn}</span>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          {expanded
            ? isAr
              ? 'إخفاء الدليل'
              : 'Hide guide'
            : isAr
            ? 'كيف تعمل هذه الشاشة؟'
            : 'How this works'}
        </button>
      </div>
      {expanded && (
        <div className="mt-2 p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              {isAr ? 'المدخلات المطلوبة' : 'Required Input'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              {isAr ? guide.inputAr : guide.inputEn}
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              {isAr ? 'المخرجات العلمية' : 'Generated Output'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              {isAr ? guide.outputAr : guide.outputEn}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
