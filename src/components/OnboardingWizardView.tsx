import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Compass,
  FlaskConical,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { Language, NavSection } from '../i18n/translations';
import { apiFetch } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface OnboardingWizardViewProps {
  language: Language;
  isDemoMode: boolean;
  onNavigate: (section: NavSection) => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

type OnboardingRoleId = 'chemist' | 'technician' | 'qa' | 'supervisor' | 'owner';

const ROLE_PATHS: Array<{
  id: OnboardingRoleId;
  icon: React.ComponentType<{ className?: string }>;
  titleEn: string;
  titleAr: string;
  descEn: string;
  descAr: string;
  recommendedFlows: Array<{
    nav: NavSection;
    labelEn: string;
    labelAr: string;
    noteEn: string;
    noteAr: string;
  }>;
}> = [
  {
    id: 'chemist',
    icon: FlaskConical,
    titleEn: 'Analytical Chemist',
    titleAr: 'كيميائي تحليلي',
    descEn: 'Upload chromatograms, refine peak integration, build weighted curves, and interpret spectra.',
    descAr: 'رفع الكروماتوجرام، تحسين تكامل القمم، بناء منحنيات المعايرة، وتحليل الأطياف.',
    recommendedFlows: [
      {
        nav: 'import',
        labelEn: 'Upload your first chromatogram CSV',
        labelAr: 'رفع أول ملف كروماتوجرام CSV',
        noteEn: 'Includes automatic validation and the 15k noisy stress CSV benchmark.',
        noteAr: 'يتضمن فحصاً تلقائياً للبيانات وملف اختبار ضوضاء 15,000 نقطة.',
      },
      {
        nav: 'peaks',
        labelEn: 'Inspect Peak Detection & Baseline Models',
        labelAr: 'فحص اكتشاف القمم ونماذج خط الأساس',
        noteEn: 'Compare AsLS, Adaptive Local, and Polynomial baselines side by side.',
        noteAr: 'قارن نماذج AsLS وAdaptive Local ومتعدد الحدود جنباً إلى جنب.',
      },
      {
        nav: 'quant',
        labelEn: 'Run Weighted Calibration & LOD/LOQ',
        labelAr: 'تشغيل المعايرة الموزونة وحساب LOD/LOQ',
        noteEn: 'Calculate unknown concentrations with ±U95 confidence intervals.',
        noteAr: 'احسب تركيز العينات المجهولة مع فترة الارتياب ±U95.',
      },
    ],
  },
  {
    id: 'technician',
    icon: Wrench,
    titleEn: 'Laboratory Technician',
    titleAr: 'فني مختبر',
    descEn: 'Track samples & reagents, monitor instruments, and compare routine runs against blanks.',
    descAr: 'متابعة العينات والكواشف، مراقبة الأجهزة، ومقارنة التشغيلات الروتينية.',
    recommendedFlows: [
      {
        nav: 'lims',
        labelEn: 'Open LIMS Sample & Reagent Inventory',
        labelAr: 'فتح سجل العينات والكواشف LIMS',
        noteEn: 'Log samples, CRM expirations, and ELN bench notes.',
        noteAr: 'توثيق العينات وصلاحية المعايير وملاحظات الدفتر المخبري.',
      },
      {
        nav: 'compare',
        labelEn: 'Overlay Blank, Standard & Sample Runs',
        labelAr: 'مقارنة العينة مع البلانك والمعيار',
        noteEn: 'Check retention time drift and carryover before reporting.',
        noteAr: 'فحص انزياح زمن الاحتجاز والترحيل قبل إصدار التقرير.',
      },
      {
        nav: 'toolkit',
        labelEn: 'Use Smart Lab Calculators',
        labelAr: 'استخدام حاسبات المختبر الذكية',
        noteEn: 'Molarity, serial dilutions (C1V1), ppm/ppb, and Beer-Lambert.',
        noteAr: 'المولارية، التخفيفات المتسلسلة، ppm/ppb، وقانون بير-لامبرت.',
      },
    ],
  },
  {
    id: 'qa',
    icon: ShieldCheck,
    titleEn: 'Quality Specialist (QA/QC)',
    titleAr: 'أخصائي ضمان وضبط الجودة',
    descEn: 'Track Westgard control charts, evaluate ICH Q2(R2) validation criteria, and inspect audit trails.',
    descAr: 'متابعة مخططات ويستغارد، تقييم معايير التحقق ICH Q2(R2)، وفحص سجل التدقيق.',
    recommendedFlows: [
      {
        nav: 'qc',
        labelEn: 'Inspect Shewhart / Westgard QC Charts',
        labelAr: 'فحص مخططات ضبط الجودة Westgard',
        noteEn: 'Detect 1-2s, 1-3s, 2-2s, R-4s, 4-1s, and 10x shift rules.',
        noteAr: 'رصد تنبيهات الانحراف والانزياح وفق قواعد ويستغارد.',
      },
      {
        nav: 'validation',
        labelEn: 'Open ICH Q2(R2) Method Validation Center',
        labelAr: 'فتح مركز التحقق من الطرق ICH Q2(R2)',
        noteEn: 'Configure acceptance criteria for linearity, precision, and recovery.',
        noteAr: 'ضبط معايير القبول للخطية والدقة والاسترداد.',
      },
      {
        nav: 'security',
        labelEn: 'Verify Hash-Chained Audit Log & Privacy',
        labelAr: 'فحص سجل التدقيق والخصوصية',
        noteEn: 'Review immutable audit entries and AI consent policies.',
        noteAr: 'مراجعة سجل التدقيق غير القابل للتعديل وسياسات موافقة AI.',
      },
    ],
  },
  {
    id: 'supervisor',
    icon: ClipboardCheck,
    titleEn: 'Laboratory Supervisor',
    titleAr: 'مشرف مختبر',
    descEn: 'Review analyst runs, sign off approved versions, manage method SOPs, and track turnaround KPIs.',
    descAr: 'مراجعة تحليلات الفريق، اعتماد النسخ المقفلة، إدارة الطرق SOP، ومتابعة مؤشرات الأداء.',
    recommendedFlows: [
      {
        nav: 'reviews',
        labelEn: 'Open 6-Stage Scientific Review Queue',
        labelAr: 'فتح قائمة المراجعة والاعتماد العلمي',
        noteEn: 'Lock approved analytical versions and track reviewer sign-offs.',
        noteAr: 'قفل النسخ المعتمدة وتوثيق توقيعات المراجعة.',
      },
      {
        nav: 'methods',
        labelEn: 'Manage Method Library & SOP Templates',
        labelAr: 'إدارة مكتبة الطرق التحليلية SOP',
        noteEn: 'Standardize HPLC, GC, and FTIR method parameters across the lab.',
        noteAr: 'توحيد بارامترات طرق HPLC وGC وFTIR داخل المختبر.',
      },
      {
        nav: 'reports',
        labelEn: 'Generate Bilingual A4 PDF Reports',
        labelAr: 'توليد تقارير مخبرية A4 بصيغة PDF',
        noteEn: 'Server-rendered vector reports with chromatogram charts and metrics.',
        noteAr: 'تقارير متجهية عالية الدقة باللغتين العربية والإنجليزية.',
      },
    ],
  },
  {
    id: 'owner',
    icon: Building2,
    titleEn: 'Organization Owner / Admin',
    titleAr: 'مالك المؤسسة / مدير النظام',
    descEn: 'Provision laboratory workspaces, invite teams with RBAC, monitor quotas, and configure API/webhooks.',
    descAr: 'إنشاء مساحات المختبرات، دعوة الفريق بصلاحيات RBAC، مراقبة الحصص، وإعداد API.',
    recommendedFlows: [
      {
        nav: 'owner-center',
        labelEn: 'Open Owner Control Center',
        labelAr: 'فتح مركز تحكم المالك',
        noteEn: 'Unified hub for workspaces, members, subscriptions, analytics, and audit.',
        noteAr: 'مركز موحد للمساحات والأعضاء والاشتراكات والتحليلات والتدقيق.',
      },
      {
        nav: 'developer',
        labelEn: 'Configure REST API Keys & Webhooks',
        labelAr: 'إعداد مفاتيح API والويب هوك',
        noteEn: 'Connect external LIMS/ERP systems using OpenAPI 3.1.0.',
        noteAr: 'ربط أنظمة LIMS وERP عبر واجهة OpenAPI 3.1.0.',
      },
      {
        nav: 'portal',
        labelEn: 'Set Up Customer Portal & Share Links',
        labelAr: 'إعداد بوابة العملاء وروابط المشاركة',
        noteEn: 'Share expiring read-only result packages with external clients.',
        noteAr: 'مشاركة حزم نتائج مؤقتة وآمنة مع العملاء الخارجيين.',
      },
    ],
  },
];

const STEP_DEFINITIONS: Array<{
  id: string;
  enTitle: string;
  arTitle: string;
  enDesc: string;
  arDesc: string;
  targetNav: NavSection;
}> = [
  {
    id: 'create_org',
    enTitle: '1. Verify Organization & Workspace',
    arTitle: '1. تأكيد المؤسسة ومساحة المختبر',
    enDesc: 'Confirm your organization profile and primary analytical lab workspace.',
    arDesc: 'تأكيد اسم المؤسسة ومساحة المختبر التحليلي الأساسية.',
    targetNav: 'owner-center',
  },
  {
    id: 'lab_type',
    enTitle: '2. Choose Laboratory Discipline',
    arTitle: '2. تحديد تخصص المختبر',
    enDesc: 'Configure whether your lab operates in Pharmaceutical QC, Food, Environmental, Academic, or R&D.',
    arDesc: 'تحديد طبيعة المختبر (دوائي، غذائي، بيئي، أكاديمي، أو بحث وتطوير).',
    targetNav: 'organization',
  },
  {
    id: 'techniques',
    enTitle: '3. Select Analytical Techniques & Methods',
    arTitle: '3. اختيار التقنيات والطرق التحليلية',
    enDesc: 'Review starter HPLC, UHPLC, GC, IC, UV-Vis, FTIR, and Raman method templates.',
    arDesc: 'استعراض قوالب طرق HPLC وGC وIC وFTIR وUV-Vis وRaman.',
    targetNav: 'methods',
  },
  {
    id: 'instruments',
    enTitle: '4. Register Analytical Instruments',
    arTitle: '4. تسجيل الأجهزة التحليلية',
    enDesc: 'Add your laboratory instruments, detectors, and maintenance logs.',
    arDesc: 'تسجيل أجهزة الكروماتوغرافيا والمطيافية وجداول الصيانة.',
    targetNav: 'instruments',
  },
  {
    id: 'roles',
    enTitle: '5. Review Team Roles & Permissions',
    arTitle: '5. تهيئة الأدوار والصلاحيات (RBAC)',
    enDesc: 'Separate Analyst, Reviewer, QA Manager, Lab Admin, and External Customer privileges.',
    arDesc: 'فصل صلاحيات المحلل والمراجع ومدير الجودة ومدير المختبر والعميل الخارجي.',
    targetNav: 'owner-center',
  },
  {
    id: 'qc_settings',
    enTitle: '6. Configure Quality Control Rules',
    arTitle: '6. تهيئة إعدادات ضبط الجودة (Westgard)',
    enDesc: 'Set Shewhart / Levey-Jennings control targets and drift alert thresholds.',
    arDesc: 'ضبط حدود مخططات ليفي-جينينغز وقواعد ويستغارد.',
    targetNav: 'qc',
  },
  {
    id: 'synthetic_trial',
    enTitle: '7. Run a Sample Chromatogram Analysis',
    arTitle: '7. تجربة تحليل كروماتوجرافي متكامل',
    enDesc: 'Test CSV validation, denoising, peak integration, calibration, and PDF export.',
    arDesc: 'اختبار التحقق من CSV والتنعيم وتكامل القمم والمعايرة وتقرير PDF.',
    targetNav: 'import',
  },
  {
    id: 'complete',
    enTitle: '8. Confirm Privacy & AI Consent Defaults',
    arTitle: '8. تأكيد تفضيلات الخصوصية وموافقة AI',
    enDesc: 'Verify per-category Gemini consent (OFF by default) and begin live analytical operations.',
    arDesc: 'مراجعة موافقات الذكاء الاصطناعي (مغلقة افتراضياً) والانطلاق في العمل الفعلي.',
    targetNav: 'security',
  },
];

export const OnboardingWizardView: React.FC<OnboardingWizardViewProps> = ({
  language,
  isDemoMode,
  onNavigate,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [selectedRole, setSelectedRole] = useState<OnboardingRoleId>(() => {
    try {
      const saved = localStorage.getItem('chromai_onboarding_role') as OnboardingRoleId | null;
      if (saved && ROLE_PATHS.some((r) => r.id === saved)) return saved;
    } catch {
      // ignore storage access issues
    }
    return 'chemist';
  });
  const [completed, setCompleted] = useState<string[]>(['create_org']);
  const [saving, setSaving] = useState(false);

  const loadProgress = useCallback(async () => {
    if (isDemoMode) return;
    const res = await apiFetch('/api/onboarding');
    if (res.ok) {
      const d = await res.json();
      if (Array.isArray(d.completedSteps)) setCompleted(d.completedSteps);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  const handleSelectRole = (id: OnboardingRoleId) => {
    setSelectedRole(id);
    try {
      localStorage.setItem('chromai_onboarding_role', id);
    } catch {
      // ignore
    }
  };

  const toggleStep = async (stepId: string) => {
    const next = completed.includes(stepId)
      ? completed.filter((s) => s !== stepId)
      : [...completed, stepId];
    setCompleted(next);
    if (isDemoMode) return;
    setSaving(true);
    try {
      const res = await apiFetch('/api/onboarding', {
        method: 'PUT',
        body: JSON.stringify({
          completedSteps: next,
          isCompleted: next.length === STEP_DEFINITIONS.length || next.includes('complete'),
        }),
      });
      if (res.ok) {
        onNotify('success', isAr ? 'تم حفظ تقدم الإعداد' : 'Onboarding progress saved');
      }
    } finally {
      setSaving(false);
    }
  };

  const activeRolePath = ROLE_PATHS.find((r) => r.id === selectedRole) ?? ROLE_PATHS[0];
  const progressPct = Math.round((completed.length / STEP_DEFINITIONS.length) * 100);

  return (
    <div className="space-y-6 chromai-view-enter">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
            {isAr ? 'دليل البداية التفاعلي حسب الدور الوظيفي' : 'ROLE-GUIDED LABORATORY ONBOARDING'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-1 flex items-center gap-2">
            <Compass className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'مرحباً بك في ChromAI — اختر مسارك' : 'Welcome to ChromAI — Choose Your Path'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            {isAr
              ? 'اختر دورك في المختبر لنقترح لك أفضل 3 خطوات للبدء فوراً، أو انتقل مباشرة إلى لوحة التحليل في أي وقت.'
              : 'Select your laboratory role to see the three most useful starting workflows, or skip straight to your dashboard at any time.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
        >
          {isAr ? 'تخطي إلى لوحة التحكم' : 'Skip to Dashboard'}
        </button>
      </div>

      {/* Role Selector Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {ROLE_PATHS.map((role) => {
          const Icon = role.icon;
          const active = role.id === selectedRole;
          return (
            <button
              key={role.id}
              type="button"
              onClick={() => handleSelectRole(role.id)}
              aria-pressed={active}
              className={`text-start p-4 rounded-lg border transition-colors ${
                active
                  ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Icon
                className={`w-4 h-4 ${
                  active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2">
                {isAr ? role.titleAr : role.titleEn}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                {isAr ? role.descAr : role.descEn}
              </p>
            </button>
          );
        })}
      </div>

      {/* Recommended First Workflows for Selected Role */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isAr
                ? `الخطوات المقترحة لدور: ${activeRolePath.titleAr}`
                : `Recommended Starting Workflows for ${activeRolePath.titleEn}`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAr
                ? 'اضغط على أي خطوة للانتقال مباشرة وتطبيقها على البيانات الاصطناعية أو ملفاتك.'
                : 'Click any workflow below to launch it immediately with your data or built-in synthetic datasets.'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {activeRolePath.recommendedFlows.map((flow, idx) => (
            <button
              key={flow.nav + idx}
              type="button"
              onClick={() => onNavigate(flow.nav)}
              className="text-start p-4 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 transition-colors flex flex-col justify-between gap-3"
            >
              <div>
                <div className="text-[11px] font-mono text-blue-700 dark:text-blue-400">
                  {isAr ? `الخطوة ${idx + 1}` : `Step 0${idx + 1}`}
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {isAr ? flow.labelAr : flow.labelEn}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {isAr ? flow.noteAr : flow.noteEn}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                {isAr ? 'ابدأ الآن' : 'Launch workflow'}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Workspace Readiness Checklist */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isAr ? 'قائمة جاهزية مساحة المختبر' : 'Laboratory Workspace Readiness Checklist'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {completed.length} / {STEP_DEFINITIONS.length}{' '}
              {isAr ? 'خطوات مكتملة' : 'steps completed'}
              {saving ? (isAr ? ' · جاري الحفظ...' : ' · Saving...') : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 min-w-[160px]">
            <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {progressPct}%
            </span>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {STEP_DEFINITIONS.map((step) => {
            const done = completed.includes(step.id);
            return (
              <div
                key={step.id}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => void toggleStep(step.id)}
                    aria-label={done ? `Mark ${step.enTitle} incomplete` : `Mark ${step.enTitle} complete`}
                    className="mt-0.5 text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 shrink-0"
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="w-4 h-4" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-semibold ${
                        done
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {isAr ? step.arTitle : step.enTitle}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isAr ? step.arDesc : step.enDesc}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(step.targetNav)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap shrink-0"
                >
                  {isAr ? 'فتح' : 'Open'}
                  <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
