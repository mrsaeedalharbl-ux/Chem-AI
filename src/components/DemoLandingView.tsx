import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Compass,
  Database,
  FileText,
  KeyRound,
  Languages,
  Lock,
  Mail,
  Moon,
  Send,
  Shield,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { signInWithGoogle } from '../lib/firebase';
import { apiFetch, AuthUserProfile, ServerAiConsent, setMemorySessionToken } from '../lib/apiClient';
import {
  AiLabCopilotIcon,
  CalibrationCurveIcon,
  ChromAiLogoMark,
  ChromatogramIcon,
  LabInstrumentIcon,
  LabSampleVialIcon,
  MoleculeStructureIcon,
  PeakIntegrationIcon,
  QcChartIcon,
  SpectraWaveIcon,
} from './ui/ScientificIcons';

interface DemoLandingViewProps {
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: AuthUserProfile, consent: ServerAiConsent | null) => void;
  onEnterDemoMode: (startTour?: boolean) => void;
}

type AuthTab = 'signin' | 'register' | 'reset';
type ShowcaseKey = 'dashboard' | 'chromatogram' | 'molecular' | 'spectral';

interface PublicPlan {
  code: string;
  name: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  trialDays: number;
  limitsJson: {
    maxLabs?: number;
    maxMembers?: number;
    maxAnalysesPerMonth?: number;
    maxStorageMb?: number;
    maxAiCallsPerMonth?: number;
    customerPortalEnabled?: boolean;
    biAnalyticsEnabled?: boolean;
    apiAccessEnabled?: boolean;
    webhooksEnabled?: boolean;
  };
}

export const DemoLandingView: React.FC<DemoLandingViewProps> = ({
  language,
  onChangeLanguage,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
  onEnterDemoMode,
}) => {
  const isAr = language === 'ar';
  const [authTab, setAuthTab] = useState<AuthTab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetPreview, setResetPreview] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  // Interactive real-screenshot product showcase state
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseKey>('dashboard');
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  // Live Commercial Pricing State
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [pricingNotice, setPricingNotice] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  // Commercial Sales Inquiry Form
  const [salesOrg, setSalesOrg] = useState('');
  const [salesContact, setSalesContact] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [salesPlan, setSalesPlan] = useState('laboratory');
  const [salesLabs, setSalesLabs] = useState(2);
  const [salesMsg, setSalesMsg] = useState('');
  const [salesStatus, setSalesStatus] = useState('');
  const [salesBusy, setSalesBusy] = useState(false);

  useEffect(() => {
    fetch('/api/public/plans')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.plans) setPlans(d.plans);
        if (d?.pricingNotice) setPricingNotice(d.pricingNotice);
      })
      .catch(() => {});
  }, []);

  const loadMeAndFinish = async () => {
    const meRes = await apiFetch('/api/auth/me');
    if (!meRes.ok) {
      throw new Error(isAr ? 'فشل التحقق من الجلسة.' : 'Failed to verify authenticated session.');
    }
    const meData = await meRes.json();
    onAuthenticated(meData.user, meData.aiConsent ?? null);
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInWithGoogle();
      setMemorySessionToken(null);
      await loadMeAndFinish();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تسجيل الدخول عبر Google.'
            : 'Google Sign-In could not be completed.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (authTab === 'signin') {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.mfaRequired) setMfaRequired(true);
          setError(data.error || 'Login failed.');
          return;
        }
        if (data.sessionToken) setMemorySessionToken(data.sessionToken);
        await loadMeAndFinish();
      } else if (authTab === 'register') {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, displayName }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Registration failed.');
          return;
        }
        if (data.sessionToken) setMemorySessionToken(data.sessionToken);
        await loadMeAndFinish();
      } else {
        if (!resetToken.trim()) {
          const res = await apiFetch('/api/auth/password-reset/request', {
            method: 'POST',
            body: JSON.stringify({ email }),
          });
          const data = await res.json();
          if (!res.ok) {
            setError(data.error || 'Reset request failed.');
            return;
          }
          setInfo(data.message || 'Reset token issued.');
          if (data.resetTokenPreview) {
            setResetPreview(data.resetTokenPreview);
            setResetToken(data.resetTokenPreview);
          }
        } else {
          const res = await apiFetch('/api/auth/password-reset/confirm', {
            method: 'POST',
            body: JSON.stringify({ token: resetToken.trim(), newPassword }),
          });
          const data = await res.json();
          if (!res.ok) {
            setError(data.error || 'Reset confirmation failed.');
            return;
          }
          setInfo(data.message || 'Password updated. You may now sign in.');
          setAuthTab('signin');
          setResetToken('');
          setNewPassword('');
          setResetPreview('');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSalesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalesBusy(true);
    setSalesStatus('');
    try {
      const res = await fetch('/api/public/sales-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: salesOrg,
          contactName: salesContact,
          contactEmail: salesEmail,
          planInterest: salesPlan,
          labCount: salesLabs,
          message: salesMsg,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setSalesStatus(d.error || 'Could not submit inquiry.');
        return;
      }
      setSalesOrg('');
      setSalesContact('');
      setSalesEmail('');
      setSalesMsg('');
      setSalesStatus(
        isAr
          ? `تم تسجيل طلب مؤسستك بنجاح (${d.inquiry?.id}). سيتواصل معك فريق المبيعات.`
          : `Enterprise request logged (${d.inquiry?.id}). Our commercial team will follow up.`
      );
    } finally {
      setSalesBusy(false);
    }
  };

  const showcaseItems: {
    key: ShowcaseKey;
    label: string;
    subtitle: string;
    src: string;
    alt: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      key: 'dashboard',
      label: isAr ? 'منضدة المختبر التحليلي' : 'Laboratory Workbench',
      subtitle: isAr
        ? 'لوحة قيادة موحدة للجلسات النشطة ومؤشرات القمم والمعايرة وتنبيهات Westgard QC.'
        : 'Unified operational console for active analytical sessions, peak KPIs, calibration linearity, and Westgard QC alerts.',
      src: '/screenshots/chromai-dashboard.png',
      alt: 'ChromAI Analytical Laboratory Workbench showing chromatogram trace, KPIs, and active sessions',
      icon: LabInstrumentIcon,
    },
    {
      key: 'chromatogram',
      label: isAr ? 'عارض الكروماتوجرام والقمم' : 'Chromatography & Peaks',
      subtitle: isAr
        ? 'معالجة إشارة حتمية (Savitzky-Golay، AsLS)، سحب حدود التكامل، وجدول قمم قابل للبحث والفرز.'
        : 'Deterministic Savitzky-Golay smoothing, AsLS baseline modeling, interactive L/R integration bounds, and searchable peak tables.',
      src: '/screenshots/chromai-chromatogram.png',
      alt: 'ChromAI Interactive Chromatogram Viewer with baseline correction and peak inspector',
      icon: ChromatogramIcon,
    },
    {
      key: 'molecular',
      label: isAr ? 'الذكاء الجزيئي ثلاثي الأبعاد' : 'Molecular Intelligence 3D',
      subtitle: isAr
        ? 'بحث PubChem بالاسم أو الصيغة أو CAS أو SMILES، عرض OpenChemLib 2D ونماذج 3Dmol.js وربط الأدلة بالقمم.'
        : 'PubChem lookup by name, formula, CAS, or SMILES with synchronized OpenChemLib 2D, interactive 3Dmol conformers, and peak evidence links.',
      src: '/screenshots/chromai-molecular.png',
      alt: 'ChromAI Molecular Intelligence Explorer displaying interactive 3D conformer and 2D structure',
      icon: MoleculeStructureIcon,
    },
    {
      key: 'spectral',
      label: isAr ? 'الذكاء الطيفي (FTIR/UV/Raman)' : 'Spectral Intelligence',
      subtitle: isAr
        ? 'تحليل أطياف FTIR و UV-Vis و Raman و MS مع تصحيح خط الأساس ومطابقة المكتبة المرجعية.'
        : 'FTIR, UV-Vis, Raman, and MS spectrum processing with inverted wavenumber axes, baseline fitting, and cosine library matching.',
      src: '/screenshots/chromai-spectral.png',
      alt: 'ChromAI Spectral Intelligence Workspace displaying ATR-FTIR spectrum with library overlay',
      icon: SpectraWaveIcon,
    },
  ];

  const currentShowcase = showcaseItems.find((s) => s.key === activeShowcase) ?? showcaseItems[0];

  const workflowStages = [
    {
      num: '01',
      title: isAr ? 'استيراد وتحقق البيانات الخام' : 'Raw Data Import & Validation',
      desc: isAr
        ? 'استيراد ملفات CSV/TXT من أجهزة GC و HPLC و UHPLC و IC و FTIR مع التحقق من انتظام الزمن وحفظ الإشارة الأصلية دون تعديل.'
        : 'Ingest GC, HPLC, UHPLC, IC, and FTIR CSV/TXT exports with monotonicity verification while preserving raw arrays unmodified.',
    },
    {
      num: '02',
      title: isAr ? 'تنقية الإشارة والتكامل الدقيق' : 'Denoising, Baseline & Integration',
      desc: isAr
        ? 'مرشحات Savitzky-Golay، خط أساس AsLS، تصنيف المرشحين والمرفوضين، وسحب حدود التكامل يدوياً مع حساب USP Tf و Rs و N.'
        : 'Apply Savitzky-Golay filtering, AsLS baseline correction, candidate peak auditing, and manual boundary dragging with USP Tf, Rs, and N.',
    },
    {
      num: '03',
      title: isAr ? 'التحديد الجزيئي والطيفي' : '2D/3D Molecular & Spectral ID',
      desc: isAr
        ? 'استكشاف البنى الكيميائية ثلاثية الأبعاد وربط القمم بأدلة متعامدة (MS/FTIR/Raman أو معيار مرجعي) دون استنتاج غير علمي.'
        : 'Inspect verified 2D/3D structures and grade peak-to-compound assignments using orthogonal MS/FTIR/Raman or reference standard evidence.',
    },
    {
      num: '04',
      title: isAr ? 'المعايرة الكمية وضبط الجودة' : 'Weighted Calibration & Westgard QC',
      desc: isAr
        ? 'انحدار موزون 1/x و 1/x²، تقدير الارتياب ±U95، حدود ICH Q2 LOD/LOQ، ومخططات ليفي-جينينغز بقواعد Westgard.'
        : 'Run unweighted or weighted (1/x, 1/x²) regression, ±U95 uncertainty, ICH Q2 LOD/LOQ, and Levey-Jennings Westgard rule checks.',
    },
    {
      num: '05',
      title: isAr ? 'الاعتماد المقفل وتقارير A4 PDF' : 'Locked Sign-Off & A4 PDF Reports',
      desc: isAr
        ? 'مراجعة علمية من 6 مراحل مع قفل إصدار غير قابل للتعديل وسجل تدقيق شامل وتصدير تقارير PDF ثنائية اللغة.'
        : 'Complete 6-stage scientific review with immutable revision locks, versioned audit logs, and bilingual A4 PDF report exports.',
    },
  ];

  const capabilities = [
    {
      icon: ChromatogramIcon,
      title: isAr ? 'محرك كروماتوغرافيا حتمي' : 'Deterministic Chromatography DSP',
      desc: isAr
        ? 'كشف ذكي للقمم، إزالة الضوضاء، خطوط أساس متعددة، وتصنيف واضح للقمم المقبولة وغير المؤكدة والمرفوضة.'
        : 'Multi-criteria peak detection, Savitzky-Golay denoising, AsLS/rolling-ball baselines, and transparent candidate filtering.',
    },
    {
      icon: PeakIntegrationIcon,
      title: isAr ? 'التكامل التلقائي واليدوي' : 'Precision Peak Integration',
      desc: isAr
        ? 'تكامل من خط الأساس أو وادي لوادي أو كشط مماسي، مع تعديل فوري للحدود وحساب المساحة النسبية ومعاملات الكفاءة.'
        : 'Baseline-to-baseline, valley-to-valley, and tangential skimming with interactive L/R handles and USP/EP metrics.',
    },
    {
      icon: MoleculeStructureIcon,
      title: isAr ? 'الذكاء الجزيئي وبنى 2D/3D' : 'Molecular Intelligence & 3D Studio',
      desc: isAr
        ? 'استعلام مباشر من PubChem وتصيير OpenChemLib 2D و 3Dmol.js وتحليل المجموعات الوظيفية وتصدير SDF/JSON/PDF.'
        : 'Live PubChem lookup, synchronized 2D/3D visualization, functional group detection, and structured SDF/JSON/PDF export.',
    },
    {
      icon: SpectraWaveIcon,
      title: isAr ? 'المطيافية والكيمياء القياسية' : 'Spectroscopy & Chemometrics',
      desc: isAr
        ? 'معالجة أطياف FTIR و UV-Vis و Raman و MS إلى جانب PCA و PLS وتصميم التجارب DoE Response Surface.'
        : 'FTIR, UV-Vis, Raman, and MS spectral matching alongside multivariate PCA, PLS modeling, and DoE optimization.',
    },
    {
      icon: CalibrationCurveIcon,
      title: isAr ? 'التحليل الكمي ومعايرة ICH Q2' : 'ICH Q2 Quantitative Calibration',
      desc: isAr
        ? 'معيار خارجي وداخلي وإضافة قياسية، كشف القيم الشاذة، منحنى البواقي، والارتياب التحليلي عند ثقة 95%.'
        : 'External/internal standard and standard addition curves with residual diagnostics, outlier detection, and ±U95.',
    },
    {
      icon: QcChartIcon,
      title: isAr ? 'ضبط الجودة والاعتماد المقفل' : 'Westgard QC & Scientific Review',
      desc: isAr
        ? 'مخططات ليفي-جينينغز وقواعد Westgard ومراجعة علمية مقفلة من 6 مراحل مع بصمة SHA-256 موثقة.'
        : 'Levey-Jennings control charts, automated Westgard alerts, and immutable 6-stage review with SHA-256 revision hashes.',
    },
    {
      icon: AiLabCopilotIcon,
      title: isAr ? 'مساعد المختبر الذكي (Opt-In)' : 'Grounded AI Lab Copilot',
      desc: isAr
        ? 'تفسير ذكي مبني فقط على قياساتك المحسوبة مع موافقة صريحة وحجب تلقائي للبيانات الشخصية قبل الإرسال.'
        : 'Interpretation grounded strictly in your computed metrics, gated by server-persisted consent and automatic PII redaction.',
    },
    {
      icon: LabSampleVialIcon,
      title: isAr ? 'إدارة المختبر وبوابة العملاء وAPI' : 'LIMS/ELN, Portal & OpenAPI',
      desc: isAr
        ? 'دفتر تجارب إلكتروني ومكتبة طرق SOP وبوابة عملاء وتحليلات BI وواجهات REST v1 و Webhooks موقّعة.'
        : 'Sample registry, versioned SOP methods, customer portal, Laboratory BI analytics, and scoped REST API v1 + webhooks.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#070D19] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar: [ChromAI Mark + Wordmark] — [5 Navigation Links] — [Launch Safe Demo CTA] */}
      <header className="border-b border-[#1D3252] bg-[#0B1526]/95 backdrop-blur sticky top-0 z-30 text-slate-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="#overview"
            className="flex items-center gap-2.5 text-base font-semibold tracking-tight whitespace-nowrap shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-[#112038] border border-[#1D3252] flex items-center justify-center">
              <ChromAiLogoMark className="w-5 h-5" />
            </div>
            <div className="flex flex-col leading-none">
              <span className="text-sm font-bold text-white tracking-tight">
                Chrom<span className="text-sky-400">AI</span>
              </span>
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-slate-400 mt-0.5 hidden sm:block">
                Analytical Lab
              </span>
            </div>
          </a>

          <nav
            aria-label="Primary landing navigation"
            className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300"
          >
            <a href="#platform" className="hover:text-white transition-colors whitespace-nowrap">
              {isAr ? 'المنصة' : 'Platform'}
            </a>
            <a href="#capabilities" className="hover:text-white transition-colors whitespace-nowrap">
              {isAr ? 'القدرات العلمية' : 'Capabilities'}
            </a>
            <a href="#workflow" className="hover:text-white transition-colors whitespace-nowrap">
              {isAr ? 'سير العمل' : 'Workflow'}
            </a>
            <a href="#security" className="hover:text-white transition-colors whitespace-nowrap">
              {isAr ? 'الأمان والوثائق' : 'Security'}
            </a>
            <a href="#pricing" className="hover:text-white transition-colors whitespace-nowrap">
              {isAr ? 'الخطط والأسعار' : 'Pricing'}
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onEnterDemoMode(true)}
            data-testid="enter-safe-demo-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md whitespace-nowrap shrink-0 transition-colors"
          >
            {isAr ? 'تشغيل العرض الآمن' : 'Launch Safe Demo'}
            <ArrowRight className={`w-3.5 h-3.5 ${isAr ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </header>

      {/* DEEP INSTRUMENT NAVY SCIENTIFIC HERO BAND */}
      <section
        id="overview"
        className="bg-[#0B1526] text-slate-100 border-b border-[#1D3252] relative overflow-hidden"
      >
        {/* Subtle technical coordinate grid background */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #38bdf8 1px, transparent 1px), linear-gradient(to bottom, #38bdf8 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Hero Editorial Column */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-4">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-400">
                {isAr
                  ? 'CHROMAI · منصة تحليل كروماتوغرافي وطيفي وجزيئي للمختبرات'
                  : 'CHROMAI · ENTERPRISE CHROMATOGRAPHY, SPECTROSCOPY & MOLECULAR PLATFORM'}
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-white leading-[1.14]">
                {isAr
                  ? 'دقة المختبرات التحليلية الحديثة في منصة علمية واحدة'
                  : 'Precision Analytical Intelligence for Modern Laboratories'}
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                {isAr
                  ? 'عالج إشارات GC و HPLC و UHPLC و IC و FTIR و UV-Vis و Raman بخوارزميات حتمية، اربط القمم بالبنى الجزيئية ثلاثية الأبعاد، أنجز المعايرة الكمية ومخططات Westgard QC، وأصدر تقارير A4 PDF موقّعة داخل بيئة PostgreSQL معزولة لكل مؤسسة.'
                  : 'Process GC, HPLC, UHPLC, IC, FTIR, UV-Vis, and Raman data with deterministic signal algorithms, connect peaks to 2D/3D molecular structures, execute ICH Q2 calibration and Westgard QC, and issue signed A4 laboratory reports inside isolated multi-organization workspaces.'}
              </p>
            </div>

            {/* Primary Demo & Documentation Actions */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onEnterDemoMode(true)}
                data-testid="start-guided-tour-btn"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                {isAr ? 'ابدأ الجولة التفاعلية الآمنة' : 'Start Guided Product Tour'}
              </button>
              <button
                type="button"
                onClick={() => onEnterDemoMode(false)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-100 bg-[#112038] hover:bg-[#162a48] border border-[#1D3252] rounded-md transition-colors whitespace-nowrap"
              >
                {isAr ? 'استكشاف مساحة المختبر' : 'Explore Safe Demo'}
              </button>
              <a
                href="/api/public/platform-guide.pdf"
                download="ChromAI-5.0-Platform-Guide-AR.pdf"
                data-testid="download-platform-guide-pdf-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-sky-300 hover:text-white transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                {isAr ? 'دليل المنصة (PDF)' : 'Platform Guide (PDF)'}
              </a>
            </div>

            {/* Grounded Architecture Specification Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#1D3252]">
              <div>
                <div className="text-[11px] text-slate-400">
                  {isAr ? 'العزل متعدد المؤسسات' : 'Tenant Isolation'}
                </div>
                <div className="text-xs font-mono font-semibold text-teal-400 mt-1">
                  PostgreSQL + RLS
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {isAr ? 'المحرك العلمي' : 'Signal & Quant Engine'}
                </div>
                <div className="text-xs font-mono font-semibold text-white mt-1">
                  Deterministic DSP
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {isAr ? 'الذكاء الجزيئي' : 'Molecular Stack'}
                </div>
                <div className="text-xs font-mono font-semibold text-white mt-1">
                  PubChem · 2D · 3Dmol
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {isAr ? 'خصوصية الذكاء الاصطناعي' : 'AI Data Privacy'}
                </div>
                <div className="text-xs font-mono font-semibold text-sky-400 mt-1">
                  Opt-In · PII Redacted
                </div>
              </div>
            </div>

            {/* Inline Language & Theme Controls (Outside 3-Zone Top Bar) */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1 text-xs">
              <button
                type="button"
                onClick={() => onChangeLanguage(language === 'en' ? 'ar' : 'en')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#112038] hover:bg-[#162a48] border border-[#1D3252] rounded-md text-slate-200 transition-colors"
              >
                <Languages className="w-3.5 h-3.5 text-sky-400" />
                {isAr ? 'Switch to English (LTR)' : 'التبديل إلى العربية (RTL)'}
              </button>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#112038] hover:bg-[#162a48] border border-[#1D3252] rounded-md text-slate-200 transition-colors"
              >
                {darkMode ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                )}
                {darkMode ? (isAr ? 'الوضع الفاتح' : 'Light Mode') : isAr ? 'الوضع الداكن' : 'Dark Mode'}
              </button>
              <span className="font-mono text-[11px] text-slate-400">
                {isAr
                  ? 'بيانات عرض اصطناعية آمنة · تجربة 14 يوماً مجاناً'
                  : 'Zero-risk synthetic demo · 14-day lab trial included'}
              </span>
            </div>
          </div>

          {/* Right Private Workspace Authentication Card */}
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 border border-[#dce4ee] dark:border-slate-700/80 rounded-xl p-6 shadow-2xl space-y-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-50">
                  <Lock className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  {isAr ? 'الدخول إلى مساحة مختبرك الخاصة' : 'Private Organization Workspace Access'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isAr
                    ? 'إنشاء الحساب يهيّئ تلقائياً مؤسستك ومختبرك الأول وفترة تجربة 14 يوماً على خطة Laboratory.'
                    : 'Registration automatically provisions your isolated organization, primary laboratory workspace, and 14-day Laboratory trial.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-50"
              >
                <Shield className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                {isAr ? 'المتابعة بحساب Google (Firebase Auth)' : 'Continue with Google (Firebase Auth)'}
              </button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-white dark:bg-[#0F172A] px-2 text-slate-400">
                    {isAr ? 'أو البريد الإلكتروني وكلمة المرور' : 'Or Work Email & Password'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-md text-xs font-medium">
                {(['signin', 'register', 'reset'] as const).map((tabKey) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => {
                      setAuthTab(tabKey);
                      setError('');
                      setInfo('');
                    }}
                    className={`py-1.5 rounded transition-colors ${
                      authTab === tabKey
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tabKey === 'signin'
                      ? isAr
                        ? 'دخول'
                        : 'Sign In'
                      : tabKey === 'register'
                        ? isAr
                          ? 'حساب جديد'
                          : 'Create Account'
                        : isAr
                          ? 'استعادة'
                          : 'Reset'}
                  </button>
                ))}
              </div>

              {error && (
                <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}
              {info && (
                <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                  <div>{info}</div>
                  {import.meta.env.DEV && resetPreview && (
                    <div className="font-mono text-[11px] break-all">
                      Local Testing Token: {resetPreview}
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                {authTab === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'الاسم الكامل' : 'Analyst / Full Name'}
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={isAr ? 'د. سارة أحمد' : 'Dr. Elena Vance'}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? 'البريد الإلكتروني الرسمي' : 'Work Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="analyst@laboratory.org"
                      className="w-full ps-8 pe-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                    />
                  </div>
                </div>

                {authTab !== 'reset' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'كلمة المرور' : 'Password'}
                    </label>
                    <div className="relative">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5" />
                      <input
                        type="password"
                        required
                        minLength={10}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          authTab === 'register'
                            ? isAr
                              ? '10 أحرف على الأقل (حرف كبير وصغير ورقم)'
                              : 'Min 10 chars (upper, lower, number)'
                            : '••••••••••'
                        }
                        className="w-full ps-8 pe-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                      />
                    </div>
                  </div>
                )}

                {authTab === 'signin' && mfaRequired && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'رمز المصادقة الثنائية (TOTP)' : '6-Digit TOTP Code'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-sky-500 rounded-md"
                    />
                  </div>
                )}

                {authTab === 'reset' && (
                  <>
                    <input
                      type="text"
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Reset token (leave empty to request)"
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                    {resetToken.trim() && (
                      <input
                        type="password"
                        required
                        minLength={10}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 10 chars)"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    )}
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors disabled:opacity-50"
                >
                  {authTab === 'register' && <UserPlus className="w-3.5 h-3.5" />}
                  {loading
                    ? isAr
                      ? 'جارٍ التحقق...'
                      : 'Authenticating...'
                    : authTab === 'signin'
                      ? isAr
                        ? 'تسجيل الدخول الآمن'
                        : 'Sign In Securely'
                      : authTab === 'register'
                        ? isAr
                          ? 'إنشاء مؤسسة ومختبر خاص'
                          : 'Create Organization & Lab'
                        : isAr
                          ? 'استعادة كلمة المرور'
                          : 'Reset Password'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-14 space-y-20">
        {/* REAL PRODUCT INTERFACE SHOWCASE */}
        <section id="platform" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
                {isAr ? 'واجهات العمل الحقيقية للمنصة' : 'LIVE APPLICATION INTERFACE'}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {isAr
                  ? 'بيئة عمل علمية موحدة — بدون فوضى أو نوافذ متفرقة'
                  : 'One Cohesive Scientific Workstation Across Every Technique'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onEnterDemoMode(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
            >
              {isAr ? 'افتح الواجهة التفاعلية الآن' : 'Launch interactive workspace'}
              <ArrowRight className={`w-3.5 h-3.5 ${isAr ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Interactive Workspace Switcher Tabs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {showcaseItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === activeShowcase;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveShowcase(item.key)}
                  className={`text-start p-3.5 rounded-lg border transition-colors ${
                    isActive
                      ? 'bg-[#0B1526] text-white border-[#1D3252] dark:bg-sky-950/60 dark:border-sky-600'
                      : 'bg-white dark:bg-slate-900 border-[#dce4ee] dark:border-slate-800 hover:border-sky-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-sky-400' : 'text-sky-700 dark:text-sky-400'
                      }`}
                    />
                    <span className="text-xs font-semibold truncate">{item.label}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Real Captured Application Screenshot inside Instrument Frame */}
          <div className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-xl overflow-hidden shadow-md">
            <div className="px-4 py-2.5 bg-[#0B1526] border-b border-[#1D3252] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <ChromAiLogoMark className="w-4 h-4" />
                <span className="font-mono text-[11px] text-slate-200">{currentShowcase.label}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {isAr ? 'لقطة حقيقية من واجهة ChromAI' : 'Actual ChromAI Interface Capture'}
              </span>
            </div>

            {!imgErrors[currentShowcase.key] ? (
              <div className="bg-slate-100 dark:bg-slate-950">
                <img
                  src={currentShowcase.src}
                  alt={currentShowcase.alt}
                  loading="eager"
                  onError={() =>
                    setImgErrors((prev) => ({ ...prev, [currentShowcase.key]: true }))
                  }
                  className="w-full h-auto block border-b border-[#dce4ee] dark:border-slate-800"
                />
              </div>
            ) : (
              <div className="aspect-[16/10] bg-[#0B1526] flex flex-col items-center justify-center p-8 text-center text-slate-300 gap-3">
                <currentShowcase.icon className="w-10 h-10 text-sky-400" />
                <div className="text-sm font-semibold text-white">{currentShowcase.label}</div>
                <p className="text-xs text-slate-400 max-w-md">{currentShowcase.subtitle}</p>
              </div>
            )}

            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900">
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-3xl">
                {currentShowcase.subtitle}
              </p>
              <button
                type="button"
                onClick={() => onEnterDemoMode(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md whitespace-nowrap"
              >
                {isAr ? 'جرّب هذه الواجهة' : 'Try This Workspace'}
                <ArrowRight className={`w-3.5 h-3.5 ${isAr ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
        </section>

        {/* END-TO-END ANALYTICAL WORKFLOW */}
        <section id="workflow" className="space-y-6 border-t border-[#dce4ee] dark:border-slate-800 pt-14">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
              {isAr ? 'سير العمل المخبري المتكامل' : 'END-TO-END ANALYTICAL WORKFLOW'}
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {isAr
                ? 'من الإشارة الخام حتى التقرير الموقّع في 5 مراحل مترابطة'
                : 'From Raw Instrument Trace to Signed Report in 5 Structured Stages'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {workflowStages.map((stage) => (
              <div
                key={stage.num}
                className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="text-xs font-mono font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                    {stage.num}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {stage.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {stage.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* CAPABILITIES GRID (CUSTOM SCIENTIFIC SVG ICONS) */}
        <section id="capabilities" className="space-y-6 border-t border-[#dce4ee] dark:border-slate-800 pt-14">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
              {isAr ? 'القدرات العلمية والتشغيلية' : 'SCIENTIFIC & OPERATIONAL CAPABILITIES'}
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {isAr
                ? 'مصممة للكيميائيين التحليليين ومشرفي الجودة ومديري المختبرات'
                : 'Engineered for Analytical Chemists, QA Leads & Laboratory Directors'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {capabilities.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={idx}
                  className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg p-5 space-y-2.5"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#F4F7FA] dark:bg-slate-800 border border-[#dce4ee] dark:border-slate-700 flex items-center justify-center text-sky-700 dark:text-sky-400">
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* DATA SECURITY, SCIENTIFIC INTEGRITY & OPENAPI */}
        <section id="security" className="grid grid-cols-1 lg:grid-cols-12 gap-8 border-t border-[#dce4ee] dark:border-slate-800 pt-14">
          <div className="lg:col-span-6 space-y-4">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
              {isAr ? 'النزاهة العلمية وأمن البيانات' : 'SCIENTIFIC INTEGRITY & SECURITY ARCHITECTURE'}
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {isAr
                ? 'هندسة شفافة قابلة للتدقيق وتكامل OpenAPI 3.1.0'
                : 'Transparent Auditability, Tenant Isolation & OpenAPI 3.1.0'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {isAr
                ? 'تحفظ ChromAI الإشارات الخام دون تعديل أبداً، ولا تدّعي تحديد هوية المركب من زمن الاحتجاز وحده دون دليل متعامد (MS/FTIR/Raman أو معيار مرجعي). كما تفصح المنصة بشفافية عن عدم ادعاء شهادة FDA 21 CFR Part 11 أو اعتماد ISO/IEC 17025.'
                : 'ChromAI keeps raw instrument signals immutable and never claims definitive compound identification from retention time alone without orthogonal MS/FTIR/Raman or reference standard verification. We transparently disclose that ChromAI does not claim FDA 21 CFR Part 11 or ISO/IEC 17025 certification.'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
              <div className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg p-4 space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
                  {isAr ? 'عزل مؤسسي في PostgreSQL' : 'PostgreSQL Tenant Isolation'}
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isAr
                    ? 'جداول منظمة بعزل كامل على مستوى المؤسسة والمختبر وروابط ملفات موقّعة بـ HMAC.'
                    : 'Structured schema with org/workspace scoping, RLS policies, and HMAC-signed private downloads.'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-lg p-4 space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  {isAr ? 'خصوصية الذكاء الاصطناعي بالموافقة' : 'Opt-In Redacted Gemini AI'}
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isAr
                    ? 'يتطلب موافقة محفوظة على الخادم لكل فئة بيانات مع حجب تلقائي للبيانات الحساسة.'
                    : 'Server-persisted per-category consent required before sending any PII-redacted summary.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <a
                href="/api/public/platform-guide.pdf"
                download="ChromAI-5.0-Platform-Guide-AR.pdf"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md"
              >
                <FileText className="w-3.5 h-3.5" />
                {isAr ? 'تحميل الدليل الشامل للمنصة (PDF)' : 'Download Full Platform Guide (PDF)'}
              </a>
              <a
                href="/api/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-semibold text-white bg-[#0B1526] dark:bg-slate-800 hover:bg-[#112038] rounded-md"
              >
                <Code2 className="w-3.5 h-3.5 text-sky-400" />
                GET /api/openapi.json
              </a>
            </div>
          </div>

          {/* Commercial Sales Request Form */}
          <div id="sales" className="lg:col-span-6">
            <form
              onSubmit={handleSalesSubmit}
              className="bg-white dark:bg-slate-900 border border-[#dce4ee] dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                  <LabInstrumentIcon className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  {isAr ? 'طلب نشر مؤسسي للمختبرات والجامعات' : 'Request Institutional or Multi-Lab Deployment'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'سجّل متطلبات أجهزتك وعدد المحللين للتواصل حول التهيئة المؤسسية أو تكامل LIMS.'
                    : 'Share your instrument fleet, analyst team size, or LIMS/Webhook integration requirements.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={salesOrg}
                  onChange={(e) => setSalesOrg(e.target.value)}
                  placeholder={isAr ? 'اسم المؤسسة / الجامعة' : 'Organization / University'}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  required
                  value={salesContact}
                  onChange={(e) => setSalesContact(e.target.value)}
                  placeholder={isAr ? 'اسم مسؤول التواصل' : 'Contact Name'}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="email"
                  required
                  value={salesEmail}
                  onChange={(e) => setSalesEmail(e.target.value)}
                  placeholder={isAr ? 'البريد الرسمي' : 'Work Email'}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={salesPlan}
                    onChange={(e) => setSalesPlan(e.target.value)}
                    className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    <option value="individual">Individual</option>
                    <option value="laboratory">Laboratory</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={salesLabs}
                    onChange={(e) => setSalesLabs(Number(e.target.value))}
                    placeholder="Labs"
                    className="px-2.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
              </div>
              <textarea
                rows={3}
                value={salesMsg}
                onChange={(e) => setSalesMsg(e.target.value)}
                placeholder={
                  isAr
                    ? 'تفاصيل الأجهزة (HPLC/GC/FTIR/MS)، عدد المحللين، أو متطلبات التكامل...'
                    : 'Tell us about your instruments (HPLC/GC/FTIR/MS), team size, or LIMS integration needs...'
                }
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              {salesStatus && (
                <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  {salesStatus}
                </div>
              )}
              <button
                type="submit"
                disabled={salesBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md disabled:opacity-50 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {salesBusy
                  ? isAr
                    ? 'جارٍ الإرسال...'
                    : 'Submitting...'
                  : isAr
                    ? 'إرسال طلب المؤسسة'
                    : 'Submit Institutional Inquiry'}
              </button>
            </form>
          </div>
        </section>

        {/* PRICING SECTION (LIVE FROM /api/public/plans) */}
        <section id="pricing" className="space-y-6 border-t border-[#dce4ee] dark:border-slate-800 pt-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
                {isAr ? 'خطط الاشتراك القابلة للتكوين' : 'CONFIGURABLE SUBSCRIPTION PLANS'}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {isAr ? 'خطط واضحة للباحثين والمختبرات والمؤسسات' : 'Transparent Plans for Researchers, Labs & Enterprises'}
              </h2>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md text-xs font-medium">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1.5 rounded transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isAr ? 'شهري' : 'Monthly'}
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3 py-1.5 rounded transition-colors ${
                  billingCycle === 'annual'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isAr ? 'سنوي' : 'Annual'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {plans.map((p) => {
              const cents = billingCycle === 'annual' ? p.annualPriceCents : p.monthlyPriceCents;
              const lim = p.limitsJson || {};
              const isHighlighted = p.code === 'laboratory';
              return (
                <div
                  key={p.code}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-6 flex flex-col justify-between gap-5 ${
                    isHighlighted
                      ? 'border-sky-600 dark:border-sky-500 ring-1 ring-sky-600/15'
                      : 'border-[#dce4ee] dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {p.trialDays}-day trial · {isAr ? 'سعر تجريبي استرشادي' : 'Configurable trial rate'}
                      </div>
                    </div>
                    <div className="text-3xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                      {p.currency} {(cents / 100).toFixed(0)}
                      <span className="text-xs font-normal text-slate-500">
                        {billingCycle === 'annual' ? ' / yr' : ' / mo'}
                      </span>
                    </div>
                    <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Labs: {lim.maxLabs ?? 1} · Members: {lim.maxMembers ?? 1}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Monthly Analyses: {lim.maxAnalysesPerMonth ?? 100}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Storage: {lim.maxStorageMb ?? 250} MB · AI Calls: {lim.maxAiCallsPerMonth ?? 50}/mo
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span>
                          Customer Portal: {lim.customerPortalEnabled ? 'Included' : 'Upgrade'} · API:{' '}
                          {lim.apiAccessEnabled ? 'Included' : 'Upgrade'}
                        </span>
                      </li>
                    </ul>
                  </div>
                  <a
                    href={p.code === 'enterprise' ? '#sales' : '#overview'}
                    className={`w-full text-center py-2.5 text-xs font-semibold rounded-md transition-colors ${
                      isHighlighted
                        ? 'bg-sky-700 hover:bg-sky-800 text-white'
                        : 'bg-[#0B1526] dark:bg-slate-800 hover:bg-[#112038] text-white'
                    }`}
                  >
                    {p.code === 'enterprise'
                      ? isAr
                        ? 'تواصل مع المبيعات'
                        : 'Contact Enterprise Sales'
                      : isAr
                        ? 'ابدأ التجربة المجانية'
                        : 'Start Free Trial'}
                  </a>
                </div>
              );
            })}
          </div>

          {pricingNotice && (
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{pricingNotice}</p>
          )}
        </section>
      </main>

      {/* CLEAN SCIENTIFIC FOOTER */}
      <footer className="border-t border-[#1D3252] bg-[#0B1526] text-slate-400 py-8 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <ChromAiLogoMark className="w-5 h-5" />
            <div>
              <span className="font-semibold text-white">ChromAI</span>
              <span className="mx-2 text-slate-600">·</span>
              <span>
                {isAr
                  ? 'منصة الكروماتوغرافيا والمطيافية والذكاء الجزيئي للمختبرات التحليلية'
                  : 'Chromatography, Spectroscopy & Molecular Intelligence Laboratory Platform'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
            <a href="#platform" className="hover:text-white transition-colors">
              {isAr ? 'المنصة' : 'Platform'}
            </a>
            <a href="#security" className="hover:text-white transition-colors">
              {isAr ? 'الأمان' : 'Security'}
            </a>
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">
              OpenAPI 3.1
            </a>
            <span>© {new Date().getFullYear()} ChromAI</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
