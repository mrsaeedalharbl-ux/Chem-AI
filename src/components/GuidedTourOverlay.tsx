import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react';
import { Language, NavSection } from '../i18n/translations';

interface GuidedTourOverlayProps {
  language: Language;
  active: boolean;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
}

const TOUR_STEPS: Array<{
  nav: NavSection;
  enTitle: string;
  arTitle: string;
  enBody: string;
  arBody: string;
}> = [
  {
    nav: 'viewer',
    enTitle: '1. Interactive Chromatogram & Peak Engine',
    arTitle: '1. عارض الكروماتوجرام ومحرك القمم',
    enBody:
      'Inspect synthetic GC/HPLC chromatograms with Savitzky-Golay smoothing, AsLS baseline correction, USP tailing (Tf), resolution (Rs), and interactive zoom.',
    arBody:
      'استعرض الكروماتوجرام الاصطناعي مع تنعيم Savitzky-Golay وتصحيح خط الأساس AsLS وحسابات Tf و Rs والتكبير التفاعلي.',
  },
  {
    nav: 'quant',
    enTitle: '2. Weighted Quantitative Calibration',
    arTitle: '2. المعايرة الكمية الموزونة',
    enBody:
      'Evaluate linear regression (1/x, 1/x²), ICH Q2 LOD/LOQ limits, recovery %, and 95% confidence uncertainty bands.',
    arBody:
      'تقييم الانحدار الخطي الموزون وحدود LOD/LOQ وفق ICH Q2 ونسب الاسترجاع وعدم اليقين.',
  },
  {
    nav: 'qc',
    enTitle: '3. Westgard & Levey-Jennings QC',
    arTitle: '3. ضبط الجودة ومخططات ويستغارد',
    enBody:
      'Track Shewhart control charts, Westgard 1-2s / 1-3s / 2-2s / R-4s violations, and baseline drift.',
    arBody:
      'متابعة مخططات ليفي-جينينغز وقواعد ويستغارد واكتشاف انحراف الأداء.',
  },
  {
    nav: 'spectral',
    enTitle: '4. Spectral Intelligence (FTIR / UV-Vis / Raman)',
    arTitle: '4. الذكاء الطيفي (FTIR / UV-Vis / Raman)',
    enBody:
      'Analyze functional group peaks and match reference spectra deterministically.',
    arBody:
      'تحليل المجموعات الوظيفية ومطابقة الأطياف المرجعية بدقة حسابية.',
  },
  {
    nav: 'reviews',
    enTitle: '5. 6-Stage Scientific Review & Version Lock',
    arTitle: '5. المراجعة العلمية وقفل الإصدارات',
    enBody:
      'Walk through Analyst Processing -> Automated Checks -> Reviewer Inspection -> QA Review -> Final Approval -> Report Release with immutable locking.',
    arBody:
      'استعراض مراحل المراجعة الست مع قفل الإصدار المعتمد والتوقيع الداخلي الموثق.',
  },
  {
    nav: 'methods',
    enTitle: '6. Centralized Analytical Method Library',
    arTitle: '6. مكتبة الطرق التحليلية المركزية',
    enBody:
      'Browse versioned HPLC, GC, and FTIR SOPs distinguishing Published vs User-Created and Verified vs Unverified states.',
    arBody:
      'تصفح طرق التحليل القياسية مع التمييز الصارم بين الطرق المرجعية والمضافة والمحققة.',
  },
  {
    nav: 'bi',
    enTitle: '7. Laboratory Business Intelligence (BI)',
    arTitle: '7. تحليلات أعمال المختبر (BI)',
    enBody:
      'Monitor turnaround time, QC pass rates, instrument utilization, storage/AI quotas, and export CSV/JSON.',
    arBody:
      'متابعة زمن الإنجاز ونسب نجاح QC وكفاءة الأجهزة وتصدير تقارير الأعمال.',
  },
  {
    nav: 'reports',
    enTitle: '8. Bilingual A4 Scientific PDF Reports',
    arTitle: '8. تقارير PDF العلمية ثنائية اللغة',
    enBody:
      'Generate crisp vector A4 PDF reports with chromatogram plots, peak tables, calibration curves, and QC verdicts.',
    arBody:
      'إصدار تقارير A4 PDF احترافية تتضمن الكروماتوجرام وجداول القمم والمنحنى القياسي.',
  },
];

export const GuidedTourOverlay: React.FC<GuidedTourOverlayProps> = ({
  language,
  active,
  onClose,
  onNavigate,
}) => {
  const isAr = language === 'ar';
  const [stepIdx, setStepIdx] = useState(0);

  if (!active) return null;
  const current = TOUR_STEPS[stepIdx];

  const goTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, nextIdx));
    setStepIdx(clamped);
    onNavigate(TOUR_STEPS[clamped].nav);
  };

  return (
    <div
      data-testid="guided-tour-banner"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,440px)] bg-white dark:bg-slate-900 border border-blue-600/40 dark:border-blue-500/50 rounded-lg shadow-xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
          <Compass className="w-4 h-4 shrink-0" />
          <span>
            {isAr ? 'جولة المنتج التفاعلية' : 'Guided Product Tour'} · {stepIdx + 1}/{TOUR_STEPS.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close guided tour"
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-1">
        <div className="text-sm font-bold text-slate-900 dark:text-slate-50">
          {isAr ? current.arTitle : current.enTitle}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {isAr ? current.arBody : current.enBody}
        </p>
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          disabled={stepIdx === 0}
          onClick={() => goTo(stepIdx - 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded disabled:opacity-40"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {isAr ? 'السابق' : 'Back'}
        </button>
        {stepIdx < TOUR_STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => goTo(stepIdx + 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
          >
            {isAr ? 'التالي' : 'Next Step'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
          >
            {isAr ? 'إنهاء الجولة' : 'Finish Tour'}
          </button>
        )}
      </div>
    </div>
  );
};
