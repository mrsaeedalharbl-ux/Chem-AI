import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileLock2,
  History,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile, ServerAiConsent } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface SecurityPrivacyViewProps {
  language: Language;
  isDemoMode: boolean;
  user: AuthUserProfile | null;
  aiConsent: ServerAiConsent | null;
  onConsentUpdated: (consent: ServerAiConsent) => void;
  onUserUpdated: (user: AuthUserProfile) => void;
  onAccountDeleted: () => void;
  onRequestSignIn: () => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

type SecurityTab = 'privacy' | 'ai-consent' | 'account-mfa' | 'roles-files' | 'backups-audit';

interface PrivacyOverviewData {
  retentionDays: number;
  deletionPolicy: 'hard-delete' | 'anonymize-audit';
  counts: { analyses: number; privateFiles: number; reports: number; aiEvents: number };
  supportGrants: Array<{
    id: string;
    supportEmail: string;
    scope: string;
    reason: string;
    expiresAt: string;
    revokedAt: string | null;
    createdAt: string;
  }>;
  aiSharingHistory: Array<{
    id: string;
    endpoint: string;
    redactedFieldsCount: number;
    promptPreview: string;
    createdAt: string;
  }>;
}

interface SessionItem {
  id: string;
  authMethod: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

interface PrivateFileItem {
  id: string;
  category: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

interface BackupItem {
  backupId: string;
  createdAt: string;
  createdByEmail: string;
  rowCounts: Record<string, number>;
  dataSha256: string;
}

interface AuditLogItem {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  dataOrigin: string;
  softwareVersion: string;
  algorithmVersion: string;
  entryHash: string;
  createdAt: string;
}

const CONSENT_CATEGORY_LABELS: {
  key: keyof ServerAiConsent['categories'];
  en: string;
  ar: string;
}[] = [
  { key: 'chromatogramMetrics', en: 'Chromatogram Peak Metrics & Copilot', ar: 'قياسات قمم الكروماتوجرام والمساعد' },
  { key: 'calibrationSummary', en: 'Calibration Regression & DoE Models', ar: 'منحنى المعايرة ونماذج DoE' },
  { key: 'qcMetrics', en: 'Quality Control (Westgard / SPC) Metrics', ar: 'مؤشرات ضبط الجودة (Westgard)' },
  { key: 'spectralPeaks', en: 'Processed Spectral Bands (FTIR/UV/Raman)', ar: 'القمم الطيفية المعالجة' },
  { key: 'troubleshootingSymptoms', en: 'Instrument Troubleshooting Symptoms', ar: 'أعراض وأعطال الأجهزة' },
  { key: 'researchQueries', en: 'Literature & Method Research Queries', ar: 'استفسارات الأدبيات والطرق' },
  { key: 'imageDigitization', en: 'Chromatogram Image / PDF Digitization', ar: 'رقمنة صور الكروماتوجرام' },
];

export const SecurityPrivacyView: React.FC<SecurityPrivacyViewProps> = ({
  language,
  isDemoMode,
  user,
  aiConsent,
  onConsentUpdated,
  onUserUpdated,
  onAccountDeleted,
  onRequestSignIn,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [tab, setTab] = useState<SecurityTab>('ai-consent');
  const [overview, setOverview] = useState<PrivacyOverviewData | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [files, setFiles] = useState<PrivateFileItem[]>([]);
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [auditItems, setAuditItems] = useState<AuditLogItem[]>([]);
  const [availableRoles, setAvailableRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  // Editable form states
  const [retentionDays, setRetentionDays] = useState(365);
  const [deletionPolicy, setDeletionPolicy] = useState<'hard-delete' | 'anonymize-audit'>('hard-delete');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportReason, setSupportReason] = useState('');
  const [supportHours, setSupportHours] = useState(4);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  // Local editable AI consent mirror
  const [consentDraft, setConsentDraft] = useState<ServerAiConsent>(() => ({
    enabled: aiConsent?.enabled ?? false,
    provider: aiConsent?.provider ?? 'Google Gemini API (Server-Proxied)',
    redactPii: aiConsent?.redactPii ?? true,
    categories: aiConsent?.categories ?? {
      chromatogramMetrics: false,
      calibrationSummary: false,
      qcMetrics: false,
      spectralPeaks: false,
      troubleshootingSymptoms: false,
      researchQueries: false,
      imageDigitization: false,
    },
    grantedAt: aiConsent?.grantedAt ?? null,
    withdrawnAt: aiConsent?.withdrawnAt ?? null,
  }));

  useEffect(() => {
    if (aiConsent) setConsentDraft(aiConsent);
  }, [aiConsent]);

  const loadAllSecurityData = useCallback(async () => {
    if (isDemoMode || !user) return;
    setLoading(true);
    try {
      const [ovRes, sessRes, filesRes, rolesRes, auditRes] = await Promise.all([
        apiFetch('/api/privacy/overview'),
        apiFetch('/api/auth/sessions'),
        apiFetch('/api/files'),
        apiFetch('/api/workspace/roles'),
        apiFetch('/api/audit-logs'),
      ]);
      if (ovRes.ok) {
        const d = await ovRes.json();
        setOverview(d);
        setRetentionDays(d.retentionDays ?? 365);
        setDeletionPolicy(d.deletionPolicy ?? 'hard-delete');
      }
      if (sessRes.ok) {
        const d = await sessRes.json();
        setSessions(d.sessions ?? []);
        setCurrentSessionId(d.currentSessionId ?? null);
      }
      if (filesRes.ok) {
        const d = await filesRes.json();
        setFiles(d.files ?? []);
      }
      if (rolesRes.ok) {
        const d = await rolesRes.json();
        setAvailableRoles(d.availableRoles ?? []);
      }
      if (auditRes.ok) {
        const d = await auditRes.json();
        setAuditItems(d.logs ?? []);
      }
      if (user.permissions.canManageBackups) {
        const bkpRes = await apiFetch('/api/backups');
        if (bkpRes.ok) {
          const d = await bkpRes.json();
          setBackups(d.backups ?? []);
        }
      }
    } catch {
      // handled cleanly in UI
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, user]);

  useEffect(() => {
    loadAllSecurityData();
  }, [loadAllSecurityData]);

  if (isDemoMode || !user) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-2.5 text-base font-bold">
          <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          {isAr ? 'مركز الأمن والخصوصية (وضع التجربة المعزول)' : 'Security & Privacy Center (Isolated Demo Mode)'}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
          {isAr
            ? 'أنت حالياً في وضع التجربة الاصطناعي المعزول بالكامل عن قاعدة البيانات الإنتاجية. سجّل الدخول بحساب مختبر خاص لتفعيل إدارة موافقة Gemini AI والمصادقة الثنائية TOTP وتصدير البيانات والنسخ الاحتياطي وسجل التدقيق غير القابل للتعديل.'
            : 'You are currently exploring the isolated synthetic demo sandbox with zero connection to production user accounts or private storage. Sign in to a private laboratory account to manage server-enforced Gemini AI consent, TOTP MFA, private signed file downloads, RBAC roles, backups, and the append-only audit trail.'}
        </p>
        <button
          type="button"
          onClick={onRequestSignIn}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
        >
          <Lock className="w-3.5 h-3.5" />
          {isAr ? 'تسجيل الدخول لمساحة عمل خاصة' : 'Sign In for Private Workspace'}
        </button>
      </div>
    );
  }

  const handleSaveConsent = async (overrideEnabled?: boolean) => {
    const nextEnabled = overrideEnabled !== undefined ? overrideEnabled : consentDraft.enabled;
    const nextCategories =
      overrideEnabled === true
        ? {
            chromatogramMetrics: true,
            calibrationSummary: true,
            qcMetrics: true,
            spectralPeaks: true,
            troubleshootingSymptoms: true,
            researchQueries: true,
            imageDigitization: true,
          }
        : overrideEnabled === false
          ? {
              chromatogramMetrics: false,
              calibrationSummary: false,
              qcMetrics: false,
              spectralPeaks: false,
              troubleshootingSymptoms: false,
              researchQueries: false,
              imageDigitization: false,
            }
          : consentDraft.categories;

    const res = await apiFetch('/api/privacy/consent', {
      method: 'PUT',
      body: JSON.stringify({
        enabled: nextEnabled,
        redactPii: consentDraft.redactPii,
        categories: nextCategories,
      }),
    });
    const data = await res.json();
    if (res.ok && data.consent) {
      setConsentDraft(data.consent);
      onConsentUpdated(data.consent);
      onNotify(
        'success',
        nextEnabled
          ? isAr
            ? 'تم تسجيل موافقة الذكاء الاصطناعي'
            : 'AI Consent Recorded'
          : isAr
            ? 'تم سحب موافقة الذكاء الاصطناعي'
            : 'AI Consent Withdrawn'
      );
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Failed to update AI consent.');
    }
  };

  const handleSaveRetention = async () => {
    const res = await apiFetch('/api/privacy/settings', {
      method: 'PUT',
      body: JSON.stringify({ retentionDays, deletionPolicy }),
    });
    const data = await res.json();
    if (res.ok) {
      onNotify('success', isAr ? 'تم حفظ إعدادات الاحتفاظ والحذف' : 'Privacy Settings Saved');
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Failed to update settings.');
    }
  };

  const handleExportUserData = async () => {
    const res = await apiFetch('/api/privacy/export');
    if (!res.ok) {
      onNotify('error', 'Failed to export user data.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ChromAI_UserExport_${user.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', isAr ? 'تم تنزيل نسخة بياناتك الكاملة' : 'Full User Data Export Downloaded');
    loadAllSecurityData();
  };

  const handleCreateSupportGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/privacy/support-grants', {
      method: 'POST',
      body: JSON.stringify({
        supportEmail,
        reason: supportReason,
        durationHours: supportHours,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setSupportEmail('');
      setSupportReason('');
      onNotify('success', isAr ? 'تم إصدار تفويض دعم مؤقت' : 'Temporary Support Access Granted');
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Failed to create support grant.');
    }
  };

  const handleRevokeSupportGrant = async (grantId: string) => {
    const res = await apiFetch(`/api/privacy/support-grants/${encodeURIComponent(grantId)}/revoke`, {
      method: 'POST',
    });
    if (res.ok) {
      onNotify('info', isAr ? 'تم إلغاء تفويض الدعم' : 'Support Access Revoked');
      loadAllSecurityData();
    }
  };

  const handleInitMfa = async () => {
    const res = await apiFetch('/api/auth/mfa/setup', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setMfaSetup(data);
    } else {
      onNotify('error', data.error || 'MFA initialization failed.');
    }
  };

  const handleEnableMfa = async () => {
    const res = await apiFetch('/api/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code: mfaCode }),
    });
    const data = await res.json();
    if (res.ok) {
      setMfaSetup(null);
      setMfaCode('');
      onUserUpdated({ ...user, mfaEnabled: true });
      onNotify('success', isAr ? 'تم تفعيل المصادقة الثنائية TOTP' : 'TOTP MFA Enabled');
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Invalid authenticator code.');
    }
  };

  const handleDisableMfa = async () => {
    const res = await apiFetch('/api/auth/mfa/disable', { method: 'POST' });
    if (res.ok) {
      onUserUpdated({ ...user, mfaEnabled: false });
      onNotify('info', isAr ? 'تم إيقاف المصادقة الثنائية' : 'TOTP MFA Disabled');
      loadAllSecurityData();
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    const res = await apiFetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}/revoke`, {
      method: 'POST',
    });
    if (res.ok) {
      onNotify('info', isAr ? 'تم إنهاء الجلسة' : 'Session Revoked');
      loadAllSecurityData();
    }
  };

  const handleRoleChange = async (role: string) => {
    const res = await apiFetch('/api/workspace/my-role', {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdated({ ...user, role: data.role, permissions: data.permissions });
      onNotify('success', isAr ? 'تم تحديث الدور الوظيفي' : 'Workspace Role Updated', data.role);
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Role update failed.');
    }
  };

  const handleUploadPrivateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result || '').split(',')[1] || '';
      const res = await apiFetch('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          category: 'spectrum',
          dataBase64: b64,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        onNotify('success', isAr ? 'تم حفظ الملف في المخزن الخاص' : 'Saved to Private File Vault', file.name);
        loadAllSecurityData();
      } else {
        onNotify('error', data.error || 'Upload rejected.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSignedDownload = async (fileId: string, originalFilename: string) => {
    const signRes = await apiFetch(`/api/files/${encodeURIComponent(fileId)}/sign`, { method: 'POST' });
    const signData = await signRes.json();
    if (!signRes.ok || !signData.downloadUrl) {
      onNotify('error', signData.error || 'Failed to sign download link.');
      return;
    }
    const dlRes = await apiFetch(signData.downloadUrl);
    if (!dlRes.ok) {
      onNotify('error', 'Download denied or expired.');
      return;
    }
    const blob = await dlRes.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = originalFilename;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', isAr ? 'تم تنزيل الملف برابط موقع' : 'Downloaded via Short-Lived Signed URL');
    loadAllSecurityData();
  };

  const handleCreateBackup = async () => {
    const res = await apiFetch('/api/backups', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      onNotify('success', isAr ? 'تم إنشاء نسخة احتياطية موثقة' : 'Verified PostgreSQL Backup Created', data.manifest.backupId);
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Backup creation failed.');
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    const res = await apiFetch(`/api/backups/${encodeURIComponent(backupId)}/restore`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      onNotify('success', isAr ? 'تمت الاستعادة والتحقق من التطابق' : 'Backup Restored & SHA-256 Verified', backupId);
      loadAllSecurityData();
    } else {
      onNotify('error', data.error || 'Restore failed.');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      onNotify('error', isAr ? 'اكتب DELETE للتأكيد' : 'Type DELETE to confirm permanent deletion.');
      return;
    }
    const res = await apiFetch('/api/privacy/account', {
      method: 'DELETE',
      body: JSON.stringify({ deletionPolicy }),
    });
    if (res.ok) {
      onNotify('info', isAr ? 'تم حذف الحساب وبياناته وفق السياسة المحددة' : 'Account Deleted Per Policy');
      onAccountDeleted();
    } else {
      const data = await res.json();
      onNotify('error', data.error || 'Account deletion failed.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-50">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'مركز الأمن والخصوصية وحوكمة البيانات' : 'Security, Privacy & Data Governance Center'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{user.email}</span>
            <span className="font-mono text-blue-700 dark:text-blue-400">{user.role}</span>
            <span className="font-mono">Workspace: {user.workspaceId}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={loadAllSecurityData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {isAr ? 'تحديث السجلات' : 'Refresh'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'ai-consent' as SecurityTab, icon: Sparkles, en: 'Gemini AI Privacy & Consent', ar: 'خصوصية وموافقة Gemini AI' },
          { id: 'privacy' as SecurityTab, icon: Shield, en: 'Privacy, Export & Support Access', ar: 'الخصوصية والتصدير وتفويض الدعم' },
          { id: 'account-mfa' as SecurityTab, icon: KeyRound, en: 'Account, TOTP MFA & Sessions', ar: 'الحساب والمصادقة الثنائية والجلسات' },
          { id: 'roles-files' as SecurityTab, icon: FileLock2, en: 'RBAC Roles & Private File Vault', ar: 'الأدوار وخزنة الملفات الخاصة' },
          { id: 'backups-audit' as SecurityTab, icon: History, en: 'Backups & Immutable Audit Trail', ar: 'النسخ الاحتياطي وسجل التدقيق' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {isAr ? item.ar : item.en}
            </button>
          );
        })}
      </div>

      {/* TAB 1: GEMINI AI PRIVACY & CONSENT */}
      {tab === 'ai-consent' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                  {isAr ? 'موافقة مشاركة البيانات مع Google Gemini API' : 'External AI Data-Sharing Consent (Google Gemini API)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isAr
                    ? 'يتم التحقق من هذه الموافقة على الخادم قبل أي استدعاء لـ Gemini (يعيد الخادم HTTP 403 عند تعطيلها). يمكنك سحب الموافقة في أي وقت.'
                    : 'Enforced server-side before every Gemini API call (returns HTTP 403 when disabled). Requests are proxied server-side—no API keys are exposed to the browser.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSaveConsent(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
                >
                  {isAr ? 'تفعيل الكل والموافقة' : 'Grant All Categories'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveConsent(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md"
                >
                  {isAr ? 'سحب الموافقة' : 'Withdraw Consent'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentDraft.enabled}
                  onChange={(e) => setConsentDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="mt-0.5"
                />
                <div className="text-xs">
                  <div className="font-semibold">{isAr ? 'تمكين إرسال السياق المختار إلى Gemini' : 'Enable Server-Proxied Gemini Analysis'}</div>
                  <div className="text-slate-500 mt-0.5">
                    {isAr ? 'المزود: Google Gemini API (بدون حفظ سجل لدى المزود store: false)' : 'Provider: Google Gemini API (stateless store: false)'}
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentDraft.redactPii}
                  onChange={(e) => setConsentDraft((prev) => ({ ...prev, redactPii: e.target.checked }))}
                  className="mt-0.5"
                />
                <div className="text-xs">
                  <div className="font-semibold">{isAr ? 'تنقيح المعرفات الشخصية وتقليص المصفوفات تلقائياً' : 'Automatic PII Redaction & Payload Minimization'}</div>
                  <div className="text-slate-500 mt-0.5">
                    {isAr ? 'يزيل البريد والهواتف وأسماء المحللين والمختبرات قبل الإرسال.' : 'Strips emails, analyst/lab names, tokens, and dense raw detector arrays before transmission.'}
                  </div>
                </div>
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? 'فئات البيانات المسموح بمشاركتها:' : 'Granular Permitted Data Categories:'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {CONSENT_CATEGORY_LABELS.map((cat) => (
                  <label
                    key={cat.key}
                    className="flex items-center gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(consentDraft.categories[cat.key])}
                      onChange={(e) =>
                        setConsentDraft((prev) => ({
                          ...prev,
                          categories: { ...prev.categories, [cat.key]: e.target.checked },
                        }))
                      }
                    />
                    <span>{isAr ? cat.ar : cat.en}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="font-mono text-slate-500">
                {consentDraft.grantedAt
                  ? `Granted: ${new Date(consentDraft.grantedAt).toISOString().slice(0, 19)} UTC`
                  : consentDraft.withdrawnAt
                    ? `Withdrawn: ${new Date(consentDraft.withdrawnAt).toISOString().slice(0, 19)} UTC`
                    : 'Status: Not granted (OFF by default)'}
              </div>
              <button
                type="button"
                onClick={() => handleSaveConsent()}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {isAr ? 'حفظ تفضيلات الموافقة' : 'Save Consent Preferences'}
              </button>
            </div>
          </div>

          {/* AI Sharing Audit History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {isAr ? 'سجل عمليات إرسال البيانات للذكاء الاصطناعي' : 'AI Data-Sharing History'}
            </h4>
            {overview?.aiSharingHistory && overview.aiSharingHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-start text-slate-500">
                      <th className="py-2 pe-3 text-start">Time (UTC)</th>
                      <th className="py-2 pe-3 text-start">Endpoint</th>
                      <th className="py-2 pe-3 text-start">PII Redacted</th>
                      <th className="py-2 text-start">Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.aiSharingHistory.map((ev) => (
                      <tr key={ev.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-2 pe-3 font-mono whitespace-nowrap">{ev.createdAt.slice(0, 19)}</td>
                        <td className="py-2 pe-3 font-mono">{ev.endpoint}</td>
                        <td className="py-2 pe-3 font-mono text-emerald-700 dark:text-emerald-400">
                          {ev.redactedFieldsCount} fields
                        </td>
                        <td className="py-2 truncate max-w-md">{ev.promptPreview}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                {isAr ? 'لم يتم إرسال أي بيانات مخبرية للذكاء الاصطناعي حتى الآن.' : 'No external AI transmissions recorded for your workspace.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PRIVACY, RETENTION, EXPORT & SUPPORT ACCESS */}
      {tab === 'privacy' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold">{isAr ? 'الاحتفاظ بالبيانات وتصديرها' : 'Data Retention & Full Export'}</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">{isAr ? 'التحليلات المحفوظة' : 'Saved Analyses'}</div>
                <div className="text-lg font-mono font-bold">{overview?.counts.analyses ?? 0}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">{isAr ? 'الملفات والتقارير الخاصة' : 'Private Files & PDFs'}</div>
                <div className="text-lg font-mono font-bold">
                  {(overview?.counts.privateFiles ?? 0) + (overview?.counts.reports ?? 0)}
                </div>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">
                  {isAr ? 'مدة الاحتفاظ بالبيانات (أيام)' : 'Data Retention Period (Days)'}
                </label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">
                  {isAr ? 'سياسة حذف الحساب' : 'Account Deletion Policy'}
                </label>
                <select
                  value={deletionPolicy}
                  onChange={(e) => setDeletionPolicy(e.target.value as 'hard-delete' | 'anonymize-audit')}
                  className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value="hard-delete">
                    {isAr ? 'حذف نهائي شامل لجميع السجلات والملفات' : 'Hard Delete (Remove all records, files, and audit rows)'}
                  </option>
                  <option value="anonymize-audit">
                    {isAr ? 'حذف البيانات مع إخفاء الهوية في سجل التدقيق' : 'Delete Data + Anonymize Scientific Audit Trail'}
                  </option>
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSaveRetention}
                  className="px-3.5 py-1.5 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {isAr ? 'حفظ السياسة' : 'Save Policy'}
                </button>
                <button
                  type="button"
                  onClick={handleExportUserData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isAr ? 'تصدير جميع بياناتي (JSON)' : 'Export All My Data (JSON)'}
                </button>
              </div>
            </div>

            {/* Danger Zone: Account Deletion */}
            <div className="border-t border-red-200 dark:border-red-900/60 pt-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-400">
                <AlertTriangle className="w-4 h-4" />
                {isAr ? 'حذف الحساب نهائياً' : 'Permanent Account Deletion'}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'اكتب DELETE أدناه لتأكيد حذف حسابك وجميع الكروماتوجرامات والملفات الخاصة وفق السياسة المختارة.'
                  : 'Type DELETE below to permanently remove your account, chromatograms, private files, and reports according to your deletion policy.'}
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="flex-1 px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-red-300 dark:border-red-800 rounded"
                />
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isAr ? 'حذف الحساب' : 'Delete Account'}
                </button>
              </div>
            </div>
          </div>

          {/* Explicit Support Access Grants */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {isAr ? 'تفويض وصول الدعم الفني المؤقت' : 'Explicit Support Access Authorization'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'لا يمتلك مسؤولو الدعم أي وصول تلقائي لبياناتك التحليلية الخاصة. يمكنك منح تفويض قراءة مؤقت وقابل للإلغاء فوراً.'
                  : 'Platform Support Administrators have ZERO automatic access to your private analytical data. Grant temporary, read-only, revocable access only when needed.'}
              </p>
            </div>

            <form onSubmit={handleCreateSupportGrant} className="space-y-2.5 text-xs">
              <input
                type="email"
                required
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                placeholder="support-engineer@chromai-lab.example"
                className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={supportReason}
                  onChange={(e) => setSupportReason(e.target.value)}
                  placeholder={isAr ? 'سبب التفويض (مثل فحص ملف)' : 'Reason (e.g., parser troubleshooting)'}
                  className="flex-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
                <select
                  value={supportHours}
                  onChange={(e) => setSupportHours(Number(e.target.value))}
                  className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value={1}>1h</option>
                  <option value={4}>4h</option>
                  <option value={24}>24h</option>
                  <option value={72}>72h</option>
                </select>
              </div>
              <button
                type="submit"
                className="px-3.5 py-1.5 font-semibold text-white bg-slate-900 dark:bg-blue-700 rounded hover:opacity-90"
              >
                {isAr ? 'منح تفويض مؤقت' : 'Authorize Temporary Support Access'}
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {(overview?.supportGrants ?? []).length === 0 ? (
                <div className="text-xs text-slate-500">
                  {isAr ? 'لا توجد تفويضات دعم نشطة (وصول الدعم مغلق بالكامل).' : 'No support access grants issued. Support access is completely closed.'}
                </div>
              ) : (
                overview!.supportGrants.map((g) => (
                  <div
                    key={g.id}
                    className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold">{g.supportEmail}</div>
                      <div className="text-[11px] text-slate-500">
                        {g.reason} · Expires {g.expiresAt.slice(0, 16)} UTC
                      </div>
                    </div>
                    {g.revokedAt ? (
                      <span className="text-[11px] font-mono text-slate-400">REVOKED</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRevokeSupportGrant(g.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-red-700 border border-red-300 rounded hover:bg-red-50"
                      >
                        {isAr ? 'إلغاء' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ACCOUNT, TOTP MFA & ACTIVE SESSIONS */}
      {tab === 'account-mfa' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'المصادقة الثنائية (TOTP MFA)' : 'Multi-Factor Authentication (TOTP MFA)'}
            </h3>
            <div className="flex items-center justify-between text-xs p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span>{isAr ? 'الحالة الحالية:' : 'Current Status:'}</span>
              <span className={`font-mono font-bold ${user.mfaEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {user.mfaEnabled ? 'ENABLED (RFC 6238 TOTP)' : 'DISABLED'}
              </span>
            </div>

            {!user.mfaEnabled && !mfaSetup && (
              <button
                type="button"
                onClick={handleInitMfa}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {isAr ? 'إعداد تطبيق المصادقة (Google Authenticator / Authy)' : 'Set Up Authenticator App (TOTP)'}
              </button>
            )}

            {mfaSetup && (
              <div className="space-y-3 p-3.5 rounded border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/30 text-xs">
                <div>
                  <div className="font-semibold mb-1">{isAr ? 'المفتاح السري (Base32):' : 'Secret Key (Base32):'}</div>
                  <code className="block p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded font-mono break-all">
                    {mfaSetup.secret}
                  </code>
                </div>
                <div>
                  <div className="font-semibold mb-1">OTPAuth URI:</div>
                  <code className="block p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded font-mono text-[10px] break-all">
                    {mfaSetup.otpAuthUri}
                  </code>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="flex-1 px-3 py-1.5 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                  />
                  <button
                    type="button"
                    onClick={handleEnableMfa}
                    className="px-3.5 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                  >
                    {isAr ? 'تأكيد وتفعيل' : 'Verify & Enable'}
                  </button>
                </div>
              </div>
            )}

            {user.mfaEnabled && (
              <button
                type="button"
                onClick={handleDisableMfa}
                className="px-3.5 py-1.5 text-xs font-semibold text-red-700 border border-red-300 rounded hover:bg-red-50"
              >
                {isAr ? 'إلغاء تفعيل MFA' : 'Disable TOTP MFA'}
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold">{isAr ? 'الجلسات النشطة والقابلة للإلغاء' : 'Active & Revocable Sessions'}</h3>
            {sessions.length === 0 ? (
              <div className="text-xs text-slate-500">
                {isAr
                  ? 'مسجل الدخول عبر رمز Firebase قصير الأجل (تُجدد تلقائياً دون تخزين في localStorage).'
                  : 'Signed in via short-lived Firebase ID token (auto-refreshed without localStorage tokens).'}
              </div>
            ) : (
              <div className="space-y-2">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold flex items-center gap-2">
                        <span>{s.id}</span>
                        {s.id === currentSessionId && (
                          <span className="text-[10px] text-emerald-700 dark:text-emerald-400">CURRENT</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Expires {s.expiresAt.slice(0, 16)} UTC · {s.ipAddress || 'local'}
                      </div>
                    </div>
                    {s.revokedAt ? (
                      <span className="text-[11px] font-mono text-slate-400">REVOKED</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-red-700 border border-red-300 rounded hover:bg-red-50 shrink-0"
                      >
                        {isAr ? 'إنهاء' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: RBAC ROLES & PRIVATE FILE VAULT */}
      {tab === 'roles-files' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'الأدوار والصلاحيات (RBAC)' : 'Configurable Laboratory Roles (RBAC)'}
            </h3>
            <div className="space-y-2 text-xs">
              {(availableRoles.length > 0
                ? availableRoles
                : [
                    'Laboratory Analyst',
                    'Laboratory Reviewer',
                    'QA Manager',
                    'Workspace Owner',
                    'Platform Support Administrator',
                  ]
              ).map((roleName) => {
                const isActive = user.role === roleName;
                return (
                  <div
                    key={roleName}
                    className={`p-3 rounded border flex items-center justify-between gap-2 ${
                      isActive
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="font-semibold">{roleName}</div>
                      <div className="text-[11px] text-slate-500">
                        {roleName === 'Platform Support Administrator'
                          ? 'Zero automatic access to private analytical content without user grant.'
                          : roleName === 'Laboratory Analyst'
                            ? 'Create/edit analyses; cannot approve final QA runs.'
                            : roleName === 'Laboratory Reviewer'
                              ? 'Review & approve runs; cannot delete analytical records.'
                              : roleName === 'QA Manager'
                                ? 'Review/approve runs, manage workspace roles & backups.'
                                : 'Full control of own isolated private workspace.'}
                      </div>
                    </div>
                    {isActive ? (
                      <span className="text-[11px] font-mono font-bold text-blue-700 dark:text-blue-400">ACTIVE</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRoleChange(roleName)}
                        className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                      >
                        {isAr ? 'تبديل الدور' : 'Switch Role'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <FileLock2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                {isAr ? 'خزنة الملفات الخاصة (روابط موقعة)' : 'Private File Vault (Signed Downloads)'}
              </h3>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {isAr ? 'رفع ملف طيفي/مخبري' : 'Upload Private File'}
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,.jdx,.dx,.mzml,.json,.pdf,.png,.jpg,.xlsx"
                  onChange={handleUploadPrivateFile}
                  className="hidden"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              {isAr
                ? 'تُخزن الملفات خارج المجلدات العامة مع التحقق من النوع والحجم وتنزيلها عبر روابط HMAC قصيرة الأجل مقتصرة على المالك.'
                : 'Stored strictly outside public directories with MIME/magic-byte checks and owner-restricted 3-minute HMAC-SHA256 signed download URLs.'}
            </p>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {files.length === 0 ? (
                <div className="text-xs text-slate-500">
                  {isAr ? 'لا توجد ملفات خاصة مخزنة بعد.' : 'No private files stored yet. Generated PDF reports and uploaded spectra appear here.'}
                </div>
              ) : (
                files.map((f) => (
                  <div
                    key={f.id}
                    className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{f.originalFilename}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {f.category} · {(f.sizeBytes / 1024).toFixed(1)} KB · SHA256 {f.sha256.slice(0, 10)}…
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSignedDownload(f.id, f.originalFilename)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      {isAr ? 'تحميل موقع' : 'Signed Download'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: BACKUPS & IMMUTABLE AUDIT TRAIL */}
      {tab === 'backups-audit' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Database className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'النسخ الاحتياطي واستعادة قاعدة البيانات' : 'PostgreSQL Snapshots & Verified Restore'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAr
                    ? 'نسخ احتياطي موثق بتوقيع SHA-256 واستعادة معاملاتية لبيانات مساحة العمل.'
                    : 'Creates SHA-256 checksummed workspace backups and verifies integrity before transactional PostgreSQL restoration.'}
                </p>
              </div>
              {user.permissions.canManageBackups && (
                <button
                  type="button"
                  onClick={handleCreateBackup}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                >
                  {isAr ? 'إنشاء نسخة احتياطية الآن' : 'Create Verified Backup'}
                </button>
              )}
            </div>
            {backups.length === 0 ? (
              <div className="text-xs text-slate-500">
                {user.permissions.canManageBackups
                  ? isAr
                    ? 'لا توجد نسخ احتياطية بعد.'
                    : 'No snapshots created yet.'
                  : isAr
                    ? 'إدارة النسخ الاحتياطي متاحة لدور QA Manager أو Workspace Owner.'
                    : 'Backup management requires QA Manager or Workspace Owner role.'}
              </div>
            ) : (
              <div className="space-y-2">
                {backups.slice(0, 6).map((b) => (
                  <div
                    key={b.backupId}
                    className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold">{b.backupId}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {b.createdAt.slice(0, 19)} UTC · Analyses: {b.rowCounts.analyses ?? 0} · SHA256 {b.dataSha256.slice(0, 12)}…
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreBackup(b.backupId)}
                      className="px-2.5 py-1 text-[11px] font-semibold border border-emerald-400 text-emerald-700 dark:text-emerald-400 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      {isAr ? 'استعادة وتحقق' : 'Verify & Restore'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {isAr ? 'سجل التدقيق العلمي والأمني غير القابل للتعديل' : 'Append-Only Scientific & Security Audit Trail'}
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                ChromAI-4.0.0 · SHA-256 Hash-Chained
              </span>
            </div>
            <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded p-2.5">
              {isAr
                ? 'تنويه شفاف: يوفر هذا السجل تتبعاً متسلسلاً غير قابل للتعديل للاستخدام المخبري الداخلي، ولا يُعد شهادة امتثال رسمية لـ 21 CFR Part 11 أو ISO/IEC 17025.'
                : 'Disclosure: This hash-chained audit trail supports internal scientific traceability and accountability, and does not represent formal 21 CFR Part 11 or ISO/IEC 17025 regulatory certification.'}
            </p>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pe-3 text-start">Time (UTC)</th>
                    <th className="py-2 pe-3 text-start">Actor</th>
                    <th className="py-2 pe-3 text-start">Action</th>
                    <th className="py-2 pe-3 text-start">Resource</th>
                    <th className="py-2 pe-3 text-start">Origin</th>
                    <th className="py-2 text-start">Chain Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {auditItems.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-1.5 pe-3 font-mono whitespace-nowrap">{log.createdAt.slice(0, 19)}</td>
                      <td className="py-1.5 pe-3">{log.actorEmail}</td>
                      <td className="py-1.5 pe-3 font-mono font-semibold">{log.action}</td>
                      <td className="py-1.5 pe-3 font-mono">{log.resourceType}:{log.resourceId.slice(0, 16)}</td>
                      <td className="py-1.5 pe-3 font-mono">{log.dataOrigin}</td>
                      <td className="py-1.5 font-mono text-[10px] text-slate-500">{log.entryHash.slice(0, 14)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
