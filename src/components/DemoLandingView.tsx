import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookMarked,
  Building2,
  CheckCircle2,
  Code2,
  Compass,
  Database,
  FileText,
  FlaskConical,
  KeyRound,
  Languages,
  Lock,
  Mail,
  Moon,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
  Waves,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { signInWithGoogle } from '../lib/firebase';
import { apiFetch, AuthUserProfile, ServerAiConsent, setMemorySessionToken } from '../lib/apiClient';

interface DemoLandingViewProps {
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: AuthUserProfile, consent: ServerAiConsent | null) => void;
  onEnterDemoMode: (startTour?: boolean) => void;
}

type AuthTab = 'signin' | 'register' | 'reset';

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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar: [Wordmark] — [5 Navigation Links] — [Primary CTA] */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="#overview"
            className="flex items-center gap-2 text-base font-bold tracking-tight whitespace-nowrap shrink-0"
          >
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-900 dark:bg-blue-700 text-white text-xs font-mono font-bold">
              CA
            </span>
            <span>
              Chrom<span className="text-blue-700 dark:text-blue-400">AI</span>
            </span>
          </a>

          <nav
            aria-label="Primary landing navigation"
            className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <a href="#overview" className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap">
              {isAr ? 'نظرة عامة' : 'Overview'}
            </a>
            <a href="#features" className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap">
              {isAr ? 'المميزات' : 'Features'}
            </a>
            <a href="#pricing" className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap">
              {isAr ? 'الخطط والأسعار' : 'Pricing'}
            </a>
            <a href="#docs" className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap">
              {isAr ? 'الوثائق وAPI' : 'Docs'}
            </a>
            <a href="#sales" className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap">
              {isAr ? 'المبيعات' : 'Sales'}
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onEnterDemoMode(true)}
            data-testid="enter-safe-demo-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-md whitespace-nowrap shrink-0"
          >
            {isAr ? 'تشغيل العرض الآمن' : 'Launch Safe Demo'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 space-y-16">
        {/* HERO & WORKSPACE AUTH */}
        <section id="overview" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {isAr
                  ? 'CHROMAI 5.0 · منصة SaaS للمختبرات التحليلية والكروماتوغرافيا'
                  : 'CHROMAI 5.0 · COMMERCIAL CHROMATOGRAPHY & LAB INTELLIGENCE SAAS'}
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
                {isAr
                  ? 'منصة تجارية متعددة المؤسسات للكروماتوغرافيا والمطيافية وإدارة المختبرات التحليلية'
                  : 'Multi-Organization Chromatography, Spectroscopy & Laboratory Operations Platform'}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {isAr
                  ? 'اجمع بين معالجة إشارات GC و HPLC و UHPLC و IC و FTIR الدقيقة، ومكتبة الطرق المركزية، وسير عمل الاعتماد العلمي المقفل، وبوابة العملاء، وتحليلات BI، وواجهات REST API و Webhooks داخل بيئة PostgreSQL معزولة لكل مؤسسة.'
                  : 'Combine deterministic GC/HPLC/UHPLC/IC/FTIR processing, weighted ICH Q2 calibration, 6-stage scientific review with immutable version locks, Customer Portal, Laboratory BI, and OpenAPI integrations in isolated PostgreSQL tenancy.'}
              </p>
            </div>

            {/* Safe Isolated Demo + Guided Product Tour Strip */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                    <Compass className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    {isAr
                      ? 'وضع التجربة الآمن + جولة المنتج التفاعلية'
                      : 'Safe Synthetic Demo Mode + Guided Product Tour'}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {isAr
                      ? 'استكشف الكروماتوجرام والمعايرة وضبط الجودة والمراجعة ومكتبة الطرق وتحليلات BI فوراً ببيانات اصطناعية معزولة.'
                      : 'Explore chromatograms, calibration, Westgard QC, review sign-off, method library, Lab BI, and PDF export using zero-risk synthetic datasets.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEnterDemoMode(true)}
                    data-testid="start-guided-tour-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {isAr ? 'ابدأ الجولة التفاعلية' : 'Start Guided Tour'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterDemoMode(false)}
                    className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                  >
                    {isAr ? 'استكشاف حر' : 'Free Explore'}
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'العزل متعدد المؤسسات' : 'Multi-Org Tenancy'}</div>
                  <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    PostgreSQL + RLS
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'أدوار RBAC التجارية' : 'Commercial RBAC'}</div>
                  <div className="font-mono font-semibold mt-0.5">7 Role Tiers</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'واجهة التكامل' : 'Developer API'}</div>
                  <div className="font-mono font-semibold mt-0.5">REST v1 + Webhooks</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'خصوصية Gemini AI' : 'Gemini AI Privacy'}</div>
                  <div className="font-mono font-semibold text-blue-700 dark:text-blue-400 mt-0.5">
                    Opt-In + PII Redacted
                  </div>
                </div>
              </div>
            </div>

            {/* Inline Language & Theme Utility Strip (outside top header) */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onChangeLanguage(language === 'en' ? 'ar' : 'en')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 rounded-md text-slate-700 dark:text-slate-200"
              >
                <Languages className="w-3.5 h-3.5" />
                {isAr ? 'Switch to English (LTR)' : 'التبديل إلى العربية (RTL)'}
              </button>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 rounded-md text-slate-700 dark:text-slate-200"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {darkMode ? (isAr ? 'الوضع الفاتح' : 'Light Mode') : isAr ? 'الوضع الداكن' : 'Dark Mode'}
              </button>
              <span className="font-mono text-[11px]">
                v5.0.0 · 14-Day Trial Included · Zero Card Required
              </span>
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 shadow-sm space-y-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-50">
                  <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'الدخول إلى مساحة مؤسستك الخاصة' : 'Private Organization Workspace Access'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'إنشاء الحساب يهيّئ تلقائياً مؤسستك ومختبرك الأول وفترة تجربة 14 يوماً على خطة Laboratory.'
                    : 'Registration provisions your isolated organization, primary lab workspace, and 14-day Laboratory trial automatically.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-50"
              >
                <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {isAr ? 'المتابعة بحساب Google (Firebase Auth)' : 'Continue with Google (Firebase Auth)'}
              </button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-white dark:bg-slate-900 px-2 text-slate-400">
                    {isAr ? 'أو البريد الإلكتروني وكلمة المرور' : 'Or Email & Password'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md text-xs font-medium">
                {(['signin', 'register', 'reset'] as const).map((tabKey) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => {
                      setAuthTab(tabKey);
                      setError('');
                      setInfo('');
                    }}
                    className={`py-1.5 rounded ${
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
                <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}
              {info && (
                <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                  <div>{info}</div>
                  {resetPreview && (
                    <div className="font-mono text-[11px] break-all">Dev Token: {resetPreview}</div>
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
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? 'البريد الإلكتروني' : 'Work Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="analyst@laboratory.org"
                      className="w-full ps-8 pe-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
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
                        className="w-full ps-8 pe-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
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
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-blue-400 rounded-md"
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
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors disabled:opacity-50"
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
        </section>

        {/* FEATURES SECTION */}
        <section id="features" className="space-y-6 border-t border-slate-200 dark:border-slate-800 pt-12">
          <div className="space-y-1">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {isAr ? 'قدرات المنصة العلمية والتجارية' : 'SCIENTIFIC & COMMERCIAL CAPABILITIES'}
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-50">
              {isAr ? 'كل ما يحتاجه المختبر التحليلي الحديث في منصة واحدة' : 'Built for Analytical Chemists, QA Managers & Commercial Labs'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                icon: Activity,
                title: isAr ? 'محرك كروماتوغرافيا حتمي' : 'Deterministic DSP & Peak Engine',
                desc: isAr
                  ? 'Savitzky-Golay و AsLS و USP Tf و Rs و N و HETP وتكامل يدوي وتلقائي.'
                  : 'Savitzky-Golay, AsLS baseline, USP Tf, As, Rs, N, HETP, and manual integration.',
              },
              {
                icon: FlaskConical,
                title: isAr ? 'معايرة ICH Q2 وضبط جودة' : 'ICH Q2 Calibration & Westgard QC',
                desc: isAr
                  ? 'انحدار موزون 1/x و 1/x² وحدود LOD/LOQ ومخططات ليفي-جينينغز.'
                  : 'Weighted regression, LOD/LOQ, 95% uncertainty, and Shewhart/Westgard rules.',
              },
              {
                icon: Waves,
                title: isAr ? 'مطيافية وكيمياء قياسية' : 'Spectroscopy & Chemometrics',
                desc: isAr
                  ? 'FTIR و UV-Vis و Raman و PCA و PLS و DoE Response Surface.'
                  : 'FTIR/UV-Vis/Raman matching, DoE response surface modeling, PCA, and PLS.',
              },
              {
                icon: ShieldCheck,
                title: isAr ? 'مراجعة علمية وقفل إصدارات' : '6-Stage Scientific Review & Lock',
                desc: isAr
                  ? 'قفل غير قابل للتعديل بعد الاعتماد النهائي مع توقيع SHA-256 داخلي موثق.'
                  : 'Immutable locked revisions after Final Approval with documented SHA-256 signatures.',
              },
              {
                icon: BookMarked,
                title: isAr ? 'مكتبة طرق مركزية' : 'Analytical Method Library',
                desc: isAr
                  ? 'إصدارات SOP لـ HPLC و GC و FTIR مع تمييز صارم بين Verified و Unverified.'
                  : 'Versioned SOP repository distinguishing Published vs User-Created and Verified states.',
              },
              {
                icon: Building2,
                title: isAr ? 'بوابة عملاء ومشاركة مؤقتة' : 'Customer Portal & Secure Shares',
                desc: isAr
                  ? 'دورة طلبات من 6 مراحل وروابط مشاركة مؤقتة قابلة للإلغاء مع سجل وصول.'
                  : '6-stage external sample lifecycle plus revocable expiring share packages.',
              },
              {
                icon: BarChart3,
                title: isAr ? 'تحليلات أعمال المختبر BI' : 'Laboratory BI & Cost Calculator',
                desc: isAr
                  ? 'زمن الإنجاز ونسب QC وكفاءة الأجهزة وحاسبة تكلفة اختيارية بإدخال المدير.'
                  : 'Turnaround time, QC pass rate, utilization, CSV/JSON export, and optional costing.',
              },
              {
                icon: Code2,
                title: isAr ? 'REST API v1 و Webhooks' : 'Scoped API Keys & Webhooks',
                desc: isAr
                  ? 'مفاتيح مقيدة بالنطاق وتوقيع HMAC-SHA256 وحماية SSRF ومواصفات OpenAPI 3.1.'
                  : 'Org-scoped X-API-Key auth, SSRF-guarded HMAC webhooks, and live OpenAPI 3.1.',
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={idx}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
                >
                  <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* PRICING SECTION (LIVE FROM /api/public/plans) */}
        <section id="pricing" className="space-y-6 border-t border-slate-200 dark:border-slate-800 pt-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {isAr ? 'خطط الاشتراك القابلة للتكوين' : 'CONFIGURABLE SUBSCRIPTION TIERS'}
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-50">
                {isAr ? 'اختر الخطة المناسبة لحجم مختبرك' : 'Transparent Plans for Researchers, Labs & Enterprises'}
              </h2>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md text-xs font-medium">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1.5 rounded ${
                  billingCycle === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isAr ? 'شهري' : 'Monthly'}
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3 py-1.5 rounded ${
                  billingCycle === 'annual'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50'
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
              return (
                <div
                  key={p.code}
                  className={`bg-white dark:bg-slate-900 border rounded-lg p-6 flex flex-col justify-between gap-5 ${
                    p.code === 'laboratory'
                      ? 'border-blue-600 dark:border-blue-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-4">
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-50">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {p.trialDays}-day trial · {isAr ? 'سعر تجريبي استرشادي' : 'Configurable trial rate'}
                      </div>
                    </div>
                    <div className="text-3xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                      {p.currency} {(cents / 100).toFixed(0)}
                      <span className="text-xs font-normal text-slate-500">
                        {billingCycle === 'annual' ? ' / yr' : ' / mo'}
                      </span>
                    </div>
                    <ul className="space-y-1.5 text-xs font-mono text-slate-600 dark:text-slate-300">
                      <li>Labs: {lim.maxLabs ?? 1} · Members: {lim.maxMembers ?? 1}</li>
                      <li>Monthly Analyses: {lim.maxAnalysesPerMonth ?? 100}</li>
                      <li>Storage Quota: {lim.maxStorageMb ?? 250} MB</li>
                      <li>AI Calls / mo: {lim.maxAiCallsPerMonth ?? 50}</li>
                      <li>Customer Portal: {lim.customerPortalEnabled ? 'Included' : 'Upgrade'}</li>
                      <li>Lab BI & REST API: {lim.apiAccessEnabled ? 'Included' : 'Upgrade'}</li>
                    </ul>
                  </div>
                  <a
                    href={p.code === 'enterprise' ? '#sales' : '#overview'}
                    className={`w-full text-center py-2 text-xs font-semibold rounded-md ${
                      p.code === 'laboratory'
                        ? 'bg-blue-700 hover:bg-blue-800 text-white'
                        : 'bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white'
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

        {/* DOCS & OPENAPI + SALES REQUEST */}
        <section id="docs" className="grid grid-cols-1 lg:grid-cols-12 gap-8 border-t border-slate-200 dark:border-slate-800 pt-12">
          <div className="lg:col-span-6 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {isAr ? 'الوثائق وتكامل الأنظمة' : 'API & SECURITY ARCHITECTURE'}
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
              {isAr ? 'مواصفات OpenAPI 3.1.0 وهندسة أمنية شفافة' : 'OpenAPI 3.1.0 Specification & Transparent Security'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isAr
                ? 'اربط ChromAI بأنظمة LIMS أو ERP عبر مفاتيح API مقيدة بالنطاقات وWebhooks موقّعة بـ HMAC-SHA256. لا يملك فريق الدعم وصولاً تلقائياً لبيانات المختبر، ولا تدّعي المنصة شهادة FDA 21 CFR Part 11 أو ISO/IEC 17025.'
                : 'Connect ChromAI to existing LIMS or ERP systems via scoped API keys and HMAC-SHA256 webhooks. Support operators have zero automatic access to private analytical data, and ChromAI transparently discloses non-certification under FDA 21 CFR Part 11 / ISO 17025.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="/api/public/platform-guide.pdf"
                download="ChromAI-5.0-Platform-Guide-AR.pdf"
                data-testid="download-platform-guide-pdf-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                <FileText className="w-3.5 h-3.5" />
                {isAr ? 'تحميل الدليل الشامل للمنصة (PDF)' : 'Download Full Platform Guide (PDF)'}
              </a>
              <a
                href="/api/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-semibold text-white bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 rounded-md"
              >
                <Code2 className="w-3.5 h-3.5" />
                GET /api/openapi.json
              </a>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  PostgreSQL Tenant Isolation
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  32 structured tables with org/workspace scoping, RLS policies, and HMAC-signed private file downloads.
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  Opt-In PII-Redacted Gemini AI
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Server-persisted per-category consent required before sending any redacted summary to Gemini.
                </p>
              </div>
            </div>
          </div>

          {/* Commercial Sales Request Form */}
          <div id="sales" className="lg:col-span-6">
            <form
              onSubmit={handleSalesSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3.5"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'طلب عرض تجاري للمؤسسات والجامعات' : 'Request Commercial Quote / Enterprise Deployment'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'سجّل احتياجات مختبرك ليتم حفظها في نظام طلبات المبيعات والتواصل معك.'
                    : 'Submit your multi-lab requirements directly to our commercial onboarding queue.'}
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
                    ? 'تفاصيل الأجهزة (HPLC/GC/FTIR)، عدد المحللين، أو متطلبات التكامل...'
                    : 'Tell us about your instruments (HPLC/GC/FTIR), team size, or LIMS integration needs...'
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {isAr ? 'إرسال طلب المبيعات' : 'Submit Sales Inquiry'}
              </button>
            </form>
          </div>
        </section>

        <footer className="border-t border-slate-200 dark:border-slate-800 pt-5 pb-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>ChromAI v5.0 · Commercial Multi-Organization Analytical Chemistry SaaS</span>
          </div>
          <div className="font-mono">
            sales@chromai-lab.example · security@chromai-lab.example
          </div>
        </footer>
      </main>
    </div>
  );
};
