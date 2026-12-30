import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Compass, ArrowRight } from 'lucide-react';
import { Language, NavSection } from '../i18n/translations';
import { apiFetch } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface OnboardingWizardViewProps {
  language: Language;
  isDemoMode: boolean;
  onNavigate: (section: NavSection) => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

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
    enTitle: '1. Create Organization & Workspace',
    arTitle: '1. إنشاء المؤسسة ومساحة المختبر',
    enDesc: 'Verify your organization name, country, and primary analytical lab workspace.',
    arDesc: 'تأكيد اسم المؤسسة والدولة ومساحة المختبر التحليلي الأساسية.',
    targetNav: 'organization',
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
    enTitle: '3. Select Analytical Techniques',
    arTitle: '3. اختيار التقنيات التحليلية المستخدمة',
    enDesc: 'Activate HPLC, UHPLC, GC, GC-MS, IC, UV-Vis, FTIR, or Raman workflows.',
    arDesc: 'تفعيل تقنيات HPLC و UHPLC و GC و IC و FTIR و UV-Vis و Raman.',
    targetNav: 'methods',
  },
  {
    id: 'instruments',
    enTitle: '4. Register Analytical Instruments',
    arTitle: '4. إضافة الأجهزة التحليلية',
    enDesc: 'Define your laboratory instruments, detectors, and maintenance logs.',
    arDesc: 'تسجيل أجهزة الكروماتوغرافيا والمطيافية وجداول الصيانة.',
    targetNav: 'instruments',
  },
  {
    id: 'roles',
    enTitle: '5. Review Team Roles & Permissions',
    arTitle: '5. تهيئة الأدوار والصلاحيات (RBAC)',
    enDesc: 'Separate Analyst, Reviewer, QA Manager, Lab Admin, and External Customer privileges.',
    arDesc: 'فصل صلاحيات المحلل والمراجع ومدير الجودة ومدير المختبر والعميل الخارجي.',
    targetNav: 'organization',
  },
  {
    id: 'qc_settings',
    enTitle: '6. Configure Quality Control Rules',
    arTitle: '6. تهيئة إعدادات ضبط الجودة (Westgard/QC)',
    enDesc: 'Set Shewhart / Levey-Jennings control targets and drift alert thresholds.',
    arDesc: 'ضبط حدود مخططات ليفي-جينينغز وقواعد ويستغارد.',
    targetNav: 'qc',
  },
  {
    id: 'methods',
    enTitle: '7. Import Starter Analytical Methods',
    arTitle: '7. إعداد مكتبة الطرق التحليلية',
    enDesc: 'Import reference method templates or create your first SOP draft.',
    arDesc: 'استيراد قوالب طرق مرجعية أو إنشاء أول مسودة SOP.',
    targetNav: 'methods',
  },
  {
    id: 'invite_team',
    enTitle: '8. Invite Laboratory Team Members',
    arTitle: '8. دعوة فريق المختبر',
    enDesc: 'Send email invitations for analysts, reviewers, or QA approvers.',
    arDesc: 'إصدار دعوات للزملاء والمراجعين ومديري الجودة.',
    targetNav: 'organization',
  },
  {
    id: 'synthetic_trial',
    enTitle: '9. Run Synthetic Verification Analysis',
    arTitle: '9. تجربة تحليل كروماتوجرافي اصطناعي',
    enDesc: 'Test peak integration, weighted calibration, and PDF export on synthetic data.',
    arDesc: 'اختبار تكامل القمم والمنحنى القياسي وتقرير PDF على بيانات اصطناعية.',
    targetNav: 'viewer',
  },
  {
    id: 'complete',
    enTitle: '10. Complete Workspace Readiness',
    arTitle: '10. إتمام جاهزية مساحة المختبر',
    enDesc: 'Confirm AI privacy consent preferences and begin live analytical operations.',
    arDesc: 'تأكيد تفضيلات خصوصية الذكاء الاصطناعي والانطلاق في العمل الفعلي.',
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

  const pct = Math.round((completed.length / STEP_DEFINITIONS.length) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <Compass className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'مساعد الإعداد الذكي للمختبر (10 خطوات)' : 'Smart Laboratory Onboarding Assistant'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'يمكنك إكمال الخطوات تدريجياً أو تخطي أي خطوة والعودة إليها لاحقاً؛ يتم حفظ التقدم تلقائياً لمؤسستك.'
              : 'Complete steps progressively or skip ahead at any time; progress is saved per organization.'}
          </p>
        </div>
        <div className="text-right">
          <div className="text-lg font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
            {pct}%
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            {completed.length} / {STEP_DEFINITIONS.length} {isAr ? 'مكتمل' : 'completed'}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-blue-700 dark:bg-blue-500 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
        {STEP_DEFINITIONS.map((step) => {
          const done = completed.includes(step.id);
          return (
            <div key={step.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void toggleStep(step.id)}
                  className="mt-0.5 text-blue-700 dark:text-blue-400"
                  aria-label={step.enTitle}
                >
                  {done ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-300 dark:text-slate-700" />
                  )}
                </button>
                <div>
                  <div
                    className={`text-xs font-bold ${
                      done
                        ? 'text-slate-500 line-through'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {isAr ? step.arTitle : step.enTitle}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isAr ? step.arDesc : step.enDesc}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(step.targetNav)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md shrink-0"
              >
                {isAr ? 'فتح القسم' : 'Open Module'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
