import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  FlaskConical,
  KeyRound,
  Languages,
  Lock,
  Mail,
  Moon,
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
  onEnterDemoMode: () => void;
}

type AuthTab = 'signin' | 'register' | 'reset';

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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-slate-900 dark:bg-blue-700 text-white text-xs font-mono font-bold">
              CA
            </span>
            <div>
              <div className="text-base font-bold tracking-tight leading-none">
                Chrom<span className="text-blue-700 dark:text-blue-400">AI</span>{' '}
                <span className="text-xs font-mono font-normal text-slate-500 dark:text-slate-400">
                  v4.0
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'منصة الكيمياء التحليلية الآمنة متعددة المستخدمين'
                  : 'Secure Multi-User Analytical Chemistry Platform'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeLanguage(language === 'en' ? 'ar' : 'en')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
            >
              <Languages className="w-3.5 h-3.5" />
              {isAr ? 'English' : 'العربية'}
            </button>
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle dark mode"
              className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Hero & Dual Access Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-10 space-y-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Showcase Column */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {isAr
                  ? 'كروماتوغرافيا · مطيافية · معايرة كمية · ضبط جودة · خصوصية معزولة'
                  : 'CHROMATOGRAPHY · SPECTROSCOPY · QUANTITATION · QC · PRIVATE TENANCY'}
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
                {isAr
                  ? 'تحليل كروماتوجرافي ومخبري دقيق داخل مساحة عمل معزولة بالكامل'
                  : 'Rigorous Chromatography & Analytical Lab Intelligence with Private Tenant Isolation'}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {isAr
                  ? 'قم بمعالجة بيانات GC و HPLC و UHPLC و IC والمطيافية (FTIR / UV-Vis / Raman) بمحرك إشارات حتمي دقيق، مع عزل صارم لبيانات كل مستخدم في PostgreSQL، وموافقة صريحة ومخفية الهوية للذكاء الاصطناعي.'
                  : 'Process GC, HPLC, UHPLC, IC, and FTIR/UV-Vis/Raman datasets with deterministic signal processing, USP peak integration, weighted ICH Q2 calibration, and server-enforced PostgreSQL per-user isolation.'}
              </p>
            </div>

            {/* Safe Synthetic Demo Callout */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-50">
                    <Eye className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    {isAr ? 'وضع التجربة الآمن المعزول (بيانات اصطناعية فقط)' : 'Safe Isolated Demonstration Mode (Synthetic Data Only)'}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {isAr
                      ? 'استكشف جميع الوحدات العلمية فوراً ببيانات اصطناعية قابلة لإعادة الضبط دون الوصول لقاعدة البيانات الإنتاجية أو ملفات المستخدمين.'
                      : 'Explore all 12 scientific modules immediately using resettable synthetic datasets in browser memory—zero access to production records, private files, or external AI keys.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onEnterDemoMode}
                  data-testid="enter-safe-demo-btn"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {isAr ? 'تشغيل العرض التجريبي الآمن' : 'Launch Safe Demo'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Example Synthetic Chromatogram Preview Strip */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'التقنيات' : 'Techniques'}</div>
                  <div className="font-mono font-semibold mt-0.5">GC · HPLC · IC · FTIR</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'الوحدات العلمية' : 'Scientific Modules'}</div>
                  <div className="font-mono font-semibold mt-0.5">12 + Security Center</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'عزل البيانات' : 'Data Isolation'}</div>
                  <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">PostgreSQL Owner-Scoped</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{isAr ? 'خصوصية Gemini' : 'Gemini AI Privacy'}</div>
                  <div className="font-mono font-semibold text-blue-700 dark:text-blue-400 mt-0.5">Opt-In + PII Redacted</div>
                </div>
              </div>
            </div>

            {/* Scientific Capabilities Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                {
                  icon: Activity,
                  title: isAr ? 'معالجة الكروماتوجرام وتكامل القمم' : 'DSP & Peak Integration Engine',
                  desc: isAr
                    ? 'تنعيم Savitzky-Golay، خط أساس AsLS، حساب RT و Rs و Tf و N و HETP وتكامل يدوي وتلقائي.'
                    : 'Savitzky-Golay smoothing, AsLS baseline, USP Tf, As, Rs, N, HETP, valley & tangential skimming.',
                },
                {
                  icon: FlaskConical,
                  title: isAr ? 'المعايرة الكمية وضبط الجودة' : 'Quantitative Calibration & Westgard QC',
                  desc: isAr
                    ? 'انحدار خطي موزون (1/x, 1/x²)، حدود LOD/LOQ وفق ICH Q2، ومخططات Levey-Jennings.'
                    : 'Weighted regression (1/x, 1/x²), ICH Q2 LOD/LOQ, 95% uncertainty, and Shewhart/Westgard SPC.',
                },
                {
                  icon: Waves,
                  title: isAr ? 'الذكاء الطيفي والكيمياء القياسية' : 'Spectroscopy & Chemometrics',
                  desc: isAr
                    ? 'تحليل FTIR/UV-Vis/Raman، ومطابقة المكتبة، وتحليل PCA و PLS و K-Means.'
                    : 'FTIR/UV-Vis/Raman peak matching, DoE Response Surface Modeling, PCA, PLS, and Hotelling T².',
                },
                {
                  icon: FileText,
                  title: isAr ? 'تقارير A4 PDF وملفات خاصة موقعة' : 'Private A4 PDF Reports & Vault',
                  desc: isAr
                    ? 'تقارير PDF ثنائية اللغة مع روابط تحميل موقعة قصيرة الأجل مقتصرة على مالك الحساب.'
                    : 'Bilingual A4 vector PDF reports stored outside public directories with short-lived HMAC signed downloads.',
                },
              ].map((card, i) => {
                const Icon = card.icon;
                return (
                  <div
                    key={i}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                      {card.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{card.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 shadow-sm space-y-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-50">
                  <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'الدخول إلى مساحة المختبر الخاصة' : 'Private Laboratory Workspace Access'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'حسابك محمي بتشفير scrypt ومصادقة ثنائية اختيارية وعزل كامل لبياناتك.'
                    : 'Protected with scrypt password hashing, optional TOTP MFA, revocable sessions, and isolated PostgreSQL tenancy.'}
                </p>
              </div>

              {/* Google Sign-In (Firebase Auth) */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-50"
              >
                <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {isAr ? 'المتابعة باستخدام حساب Google (Firebase Auth)' : 'Continue with Google (Firebase Auth)'}
              </button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-white dark:bg-slate-900 px-2 text-slate-400">
                    {isAr ? 'أو بالبريد الإلكتروني وكلمة المرور' : 'Or Email & Password'}
                  </span>
                </div>
              </div>

              {/* Auth Mode Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setError('');
                    setInfo('');
                  }}
                  className={`py-1.5 rounded ${
                    authTab === 'signin'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isAr ? 'تسجيل الدخول' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setError('');
                    setInfo('');
                  }}
                  className={`py-1.5 rounded ${
                    authTab === 'register'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isAr ? 'حساب جديد' : 'Create Account'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('reset');
                    setError('');
                    setInfo('');
                  }}
                  className={`py-1.5 rounded ${
                    authTab === 'reset'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isAr ? 'استعادة كلمة المرور' : 'Reset'}
                </button>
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
                    <div className="font-mono text-[11px] break-all">
                      Dev Token: {resetPreview}
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                {authTab === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {isAr ? 'الاسم الكامل / اسم المحلل' : 'Analyst / Display Name'}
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
                    {isAr ? 'البريد الإلكتروني' : 'Email Address'}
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
                      {isAr ? 'رمز المصادقة الثنائية (TOTP 6 أرقام)' : 'Authenticator Code (6-Digit TOTP)'}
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
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? 'رمز الاستعادة (اتركه فارغاً لطلب رمز)' : 'Reset Token (leave empty to request)'}
                      </label>
                      <input
                        type="text"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste reset token"
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                    {resetToken.trim() && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
                        </label>
                        <input
                          type="password"
                          required
                          minLength={10}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min 10 chars (upper, lower, number)"
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                        />
                      </div>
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
                          ? 'إنشاء مساحة مختبر خاصة'
                          : 'Create Private Lab Workspace'
                        : resetToken.trim()
                          ? isAr
                            ? 'تأكيد كلمة المرور الجديدة'
                            : 'Confirm New Password'
                          : isAr
                            ? 'طلب رمز استعادة'
                            : 'Request Password Reset'}
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Privacy Principles & Honest Security Architecture Footer Band */}
        <section className="border-t border-slate-200 dark:border-slate-800 pt-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Database className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'عزل صارم لكل مستخدم' : 'Strict Multi-User Isolation'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'كل تحليل وعينة ومنحنى معايرة وملف طيفي وتقرير PDF مرتبط حصرياً بمالك الحساب الموثق على الخادم في PostgreSQL.'
                : 'Every chromatogram, sample ID, calibration curve, spectrum, and PDF report is strictly owner-scoped server-side in PostgreSQL with cross-user access blocked.'}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'تحكم صريح بخصوصية Gemini AI' : 'Explicit Gemini AI Consent & Redaction'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'لا تُرسل أي بيانات مخبرية إلى Gemini إلا بعد تفعيل الموافقة الصريحة على الخادم مع تنقيح المعرفات الشخصية وإمكانية سحب الموافقة في أي وقت.'
                : 'No laboratory data is transmitted to Google Gemini without server-recorded per-category consent. Identifiers are redacted automatically and consent can be withdrawn anytime.'}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'شفافية الامتثال والدعم' : 'Transparent Scope & Support Policy'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {isAr
                ? 'لا يملك مسؤولو الدعم وصولاً تلقائياً لبياناتك دون تفويض زمني صريح. لا تدّعي المنصة شهادة 21 CFR Part 11 أو ISO/IEC 17025.'
                : 'Support administrators have zero automatic access to private analytical data without revocable user grants. ChromAI does not claim formal 21 CFR Part 11 or ISO/IEC 17025 certification.'}
            </p>
          </div>
        </section>

        <footer className="border-t border-slate-200 dark:border-slate-800 pt-5 pb-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>ChromAI v4.0 · Private Multi-User Scientific Platform</span>
          </div>
          <div className="font-mono">
            security@chromai-lab.example · support@chromai-lab.example
          </div>
        </footer>
      </main>
    </div>
  );
};
