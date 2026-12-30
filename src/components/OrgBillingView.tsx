import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CreditCard,
  FlaskConical,
  MailPlus,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface OrgBillingViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onTenantChanged?: (orgId: string, workspaceId: string) => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface OrgOverviewResponse {
  activeOrganization: {
    id: string;
    name: string;
    slug: string;
    labType: string;
    country: string;
    aiPolicyMode: string;
  } | null;
  activeWorkspaceId: string;
  activeRole: string;
  organizations: Array<{ id: string; name: string; slug: string; labType: string; role: string }>;
  workspaces: Array<{ id: string; name: string; description: string; labType: string; createdAt: string }>;
  members: Array<{
    userId: number;
    email: string;
    displayName: string;
    role: string;
    canViewBilling: boolean;
    status: string;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    role: string;
    status: string;
    expiresAt: string;
  }>;
  subscription: {
    id: string;
    planCode: string;
    status: string;
    billingCycle: string;
    providerName: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  plan: {
    code: string;
    name: string;
    monthlyPriceCents: number;
    annualPriceCents: number;
    currency: string;
    trialDays: number;
  } | null;
  limits: {
    maxLabs: number;
    maxMembers: number;
    maxAnalysesPerMonth: number;
    maxStorageMb: number;
    maxAiCallsPerMonth: number;
    customerPortalEnabled: boolean;
    biAnalyticsEnabled: boolean;
    apiAccessEnabled: boolean;
    webhooksEnabled: boolean;
  };
  usage: {
    labsCount: number;
    membersCount: number;
    analysesThisMonth: number;
    storageUsedMb: number;
    aiCallsThisMonth: number;
    activeApiKeys: number;
  };
  quotaWarnings: string[];
}

interface BillingOverviewResponse {
  availablePlans: Array<{
    code: string;
    name: string;
    monthlyPriceCents: number;
    annualPriceCents: number;
    currency: string;
    trialDays: number;
    limitsJson: Record<string, unknown>;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    planCode: string;
    amountCents: number;
    currency: string;
    status: string;
    providerMode: string;
    issuedAt: string;
    notes: string;
  }>;
  billingEvents: Array<{
    id: number;
    eventType: string;
    previousPlan: string;
    newPlan: string;
    providerStatus: string;
    createdAt: string;
  }>;
  paymentProvider: {
    provider: string;
    configured: boolean;
    mode: string;
    statusLabel: string;
    message: string;
  };
}

const COMMERCIAL_ROLES = [
  'Organization Owner',
  'Laboratory Administrator',
  'QA Manager',
  'Laboratory Reviewer',
  'Laboratory Analyst',
  'External Customer',
];

function formatMoney(cents: number, currency = 'USD'): string {
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

export const OrgBillingView: React.FC<OrgBillingViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onTenantChanged,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [tab, setTab] = useState<'org' | 'team' | 'billing'>('org');
  const [loading, setLoading] = useState(false);
  const [orgData, setOrgData] = useState<OrgOverviewResponse | null>(null);
  const [billingData, setBillingData] = useState<BillingOverviewResponse | null>(null);
  const [billingDenied, setBillingDenied] = useState(false);

  // Forms
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgLabType, setNewOrgLabType] = useState('Pharmaceutical QC Lab');
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState('HPLC / Analytical QC');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('Laboratory Analyst');
  const [inviteTokenPreview, setInviteTokenPreview] = useState('');
  const [acceptToken, setAcceptToken] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [busyAction, setBusyAction] = useState(false);

  const loadData = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    setBillingDenied(false);
    try {
      const orgRes = await apiFetch('/api/orgs/current');
      if (orgRes.ok) {
        setOrgData(await orgRes.json());
      }
      const billRes = await apiFetch('/api/billing/overview');
      if (billRes.status === 403) {
        setBillingDenied(true);
        setBillingData(null);
      } else if (billRes.ok) {
        setBillingData(await billRes.json());
      }
    } catch {
      onNotify('error', isAr ? 'تعذر تحميل بيانات المؤسسة' : 'Failed to load organization overview');
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, isAr, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setBusyAction(true);
    try {
      const res = await apiFetch('/api/orgs', {
        method: 'POST',
        body: JSON.stringify({ name: newOrgName.trim(), labType: newOrgLabType }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify('error', data.error || 'Failed to create organization');
        return;
      }
      setNewOrgName('');
      onNotify('success', isAr ? 'تم إنشاء المؤسسة بنجاح' : 'Organization created', data.organization?.name);
      if (data.organization?.id && data.workspace?.id && onTenantChanged) {
        onTenantChanged(data.organization.id, data.workspace.id);
      }
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setBusyAction(true);
    try {
      const res = await apiFetch('/api/orgs/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name: newWsName.trim(), labType: newWsType }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify('warning', isAr ? 'تعذر إنشاء المختبر' : 'Could not create lab workspace', data.error);
        return;
      }
      setNewWsName('');
      onNotify('success', isAr ? 'تم إنشاء مساحة المختبر' : 'Lab workspace created', data.workspace?.name);
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusyAction(true);
    setInviteTokenPreview('');
    try {
      const res = await apiFetch('/api/orgs/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify('error', data.error || 'Invitation failed');
        return;
      }
      setInviteEmail('');
      if (data.inviteTokenPreview) setInviteTokenPreview(data.inviteTokenPreview);
      onNotify('success', isAr ? 'تم إصدار الدعوة' : 'Invitation issued', data.deliveryNotice);
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptToken.trim()) return;
    setBusyAction(true);
    try {
      const res = await apiFetch('/api/orgs/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: acceptToken.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify('error', data.error || 'Invalid invitation token');
        return;
      }
      setAcceptToken('');
      onNotify('success', isAr ? 'تم الانضمام للمؤسسة' : 'Joined organization', data.role);
      if (data.organizationId && data.workspaceId && onTenantChanged) {
        onTenantChanged(data.organizationId, data.workspaceId);
      }
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleChangeRole = async (userId: number, role: string) => {
    const res = await apiFetch(`/api/orgs/members/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Role update failed');
      return;
    }
    onNotify('success', isAr ? 'تم تحديث الدور بنجاح' : 'Member role updated', role);
    await loadData();
  };

  const handleSelectPlan = async (planCode: string) => {
    setBusyAction(true);
    try {
      const res = await apiFetch('/api/billing/subscribe', {
        method: 'POST',
        body: JSON.stringify({ planCode, billingCycle }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify('error', data.error || 'Plan change failed');
        return;
      }
      onNotify(
        'success',
        isAr ? 'تم تحديث خطة الاشتراك' : 'Subscription plan updated',
        `${planCode.toUpperCase()} · ${data.invoice?.invoiceNumber || ''}`
      );
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelSubscription = async () => {
    setBusyAction(true);
    try {
      const res = await apiFetch('/api/billing/cancel', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onNotify('error', data.error || 'Cancel failed');
        return;
      }
      onNotify('info', isAr ? 'تم تسجيل إلغاء التجديد' : 'Subscription marked canceled');
      await loadData();
    } finally {
      setBusyAction(false);
    }
  };

  if (isDemoMode) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
              {isAr ? 'المؤسسة والمختبرات والاشتراكات' : 'Organization, Multi-Lab & Subscription Billing'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'معاينة اصطناعية للهيكل التجاري متعدد المؤسسات — أنشئ حساباً لإدارة مؤسستك الفعلية.'
                : 'Synthetic preview of multi-organization SaaS workspaces, RBAC roles, quotas, and configurable billing plans.'}
            </p>
          </div>
          <span className="text-xs font-mono text-amber-700 dark:text-amber-400">
            Synthetic Demo Preview · Read-Only
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { label: isAr ? 'الخطة النشطة' : 'Active Plan', value: 'Laboratory (Trial)' },
            { label: isAr ? 'المختبرات المستقلة' : 'Lab Workspaces', value: '3 / 5' },
            { label: isAr ? 'الأعضاء النشطون' : 'Team Seats', value: '8 / 15' },
            { label: isAr ? 'التحليلات هذا الشهر' : 'Monthly Analyses', value: '412 / 1,500' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
              <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2 text-xs text-slate-600 dark:text-slate-300">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {isAr ? 'ملاحظة بوابة الدفع والأسعار' : 'Payment Provider & Indicative Pricing Notice'}
          </div>
          <p>
            {isAr
              ? 'تدعم ChromAI خطط Individual و Laboratory و Enterprise القابلة للتعديل من لوحة إدارة المنصة، مع بوابة دفع قابلة للربط (Stripe / Moyasar / HyperPay / Tap) — الحالة الحالية في العرض التجريبي: Not Configured، ولا يتم تخزين أي بطاقات ائتمانية.'
              : 'ChromAI supports configurable Individual, Laboratory, and Enterprise plans with server-enforced quotas and pluggable Stripe / Moyasar / HyperPay / Tap adapters (currently Not Configured; zero credit card storage).'}
          </p>
        </div>
      </div>
    );
  }

  const limits = orgData?.limits;
  const usage = orgData?.usage;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'إدارة المؤسسة والمختبرات والاشتراكات' : 'Organization, Workspaces & SaaS Billing'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            {orgData?.activeOrganization?.name || authUser?.organizationName || 'Organization'} ·{' '}
            {orgData?.activeRole || authUser?.role} · Plan: {orgData?.plan?.name || 'Trial'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Quota Warnings */}
      {orgData && orgData.quotaWarnings.length > 0 && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {isAr ? 'تنبيهات حدود الاستهلاك (أعلى من 80%)' : 'Subscription Quota Warnings'}
          </div>
          {orgData.quotaWarnings.map((w, idx) => (
            <div key={idx} className="font-mono">
              {w}
            </div>
          ))}
        </div>
      )}

      {/* Usage Strip */}
      {limits && usage && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              label: isAr ? 'المختبرات المستقلة' : 'Lab Workspaces',
              used: usage.labsCount,
              max: limits.maxLabs,
              unit: '',
            },
            {
              label: isAr ? 'الأعضاء' : 'Active Members',
              used: usage.membersCount,
              max: limits.maxMembers,
              unit: '',
            },
            {
              label: isAr ? 'التحليلات / شهر' : 'Analyses / mo',
              used: usage.analysesThisMonth,
              max: limits.maxAnalysesPerMonth,
              unit: '',
            },
            {
              label: isAr ? 'التخزين' : 'Storage Used',
              used: usage.storageUsedMb,
              max: limits.maxStorageMb,
              unit: 'MB',
            },
            {
              label: isAr ? 'استدعاءات الذكاء' : 'AI Calls / mo',
              used: usage.aiCallsThisMonth,
              max: limits.maxAiCallsPerMonth,
              unit: '',
            },
          ].map((m) => {
            const pct = m.max > 0 ? Math.min(100, Math.round((m.used / m.max) * 100)) : 0;
            return (
              <div
                key={m.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                <div className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                  {m.used} / {m.max} {m.unit}
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${pct >= 80 ? 'bg-amber-600' : 'bg-blue-700 dark:bg-blue-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'org' as const, icon: Building2, label: isAr ? 'المؤسسات والمختبرات' : 'Organizations & Labs' },
          { id: 'team' as const, icon: Users, label: isAr ? 'الفريق والدعوات والأدوار' : 'Team, Invites & RBAC' },
          { id: 'billing' as const, icon: CreditCard, label: isAr ? 'الاشتراكات والفواتير' : 'Plans, Invoices & Billing' },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-blue-700 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Organizations & Multi-Lab Workspaces */}
      {tab === 'org' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Active Organization & Switcher */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'المؤسسات المنضم إليها' : 'Your Organizations'}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(orgData?.organizations ?? []).map((o) => {
                const isActive = o.id === orgData?.activeOrganization?.id;
                return (
                  <div key={o.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{o.name}</div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                        {o.labType} · {o.role}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isActive}
                      onClick={() => {
                        if (onTenantChanged) onTenantChanged(o.id, '');
                        void loadData();
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium ${
                        isActive
                          ? 'text-emerald-700 dark:text-emerald-400 font-mono'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {isActive ? (isAr ? 'نشط' : 'Active') : isAr ? 'تبديل' : 'Switch'}
                    </button>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleCreateOrg} className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? 'إنشاء مؤسسة جديدة مستقلة' : 'Create New Organization'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder={isAr ? 'اسم المؤسسة / الجامعة' : 'Organization / University Name'}
                  className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  value={newOrgLabType}
                  onChange={(e) => setNewOrgLabType(e.target.value)}
                  placeholder={isAr ? 'نوع المختبر' : 'Laboratory Type'}
                  className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 rounded-md disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {isAr ? 'إنشاء مؤسسة' : 'Create Organization'}
              </button>
            </form>
          </div>

          {/* Independent Lab Workspaces within Active Org */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'مساحات المختبرات المستقلة داخل المؤسسة' : 'Independent Lab Workspaces'}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(orgData?.workspaces ?? []).map((ws) => {
                const isActive = ws.id === orgData?.activeWorkspaceId;
                return (
                  <div key={ws.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{ws.name}</div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                        {ws.labType} · {ws.id}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isActive}
                      onClick={() => {
                        if (orgData?.activeOrganization?.id && onTenantChanged) {
                          onTenantChanged(orgData.activeOrganization.id, ws.id);
                        }
                        void loadData();
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium ${
                        isActive
                          ? 'text-emerald-700 dark:text-emerald-400 font-mono'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isActive ? (isAr ? 'الحالي' : 'Current') : isAr ? 'فتح' : 'Select'}
                    </button>
                  </div>
                );
              })}
            </div>

            {authUser?.permissions.canManageOrganization && (
              <form onSubmit={handleCreateWorkspace} className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? 'إضافة مساحة مختبر جديدة' : 'Add Independent Lab Workspace'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    placeholder={isAr ? 'مثال: مختبر GC البيئي' : 'e.g. Environmental GC Lab'}
                    className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                  <input
                    type="text"
                    value={newWsType}
                    onChange={(e) => setNewWsType(e.target.value)}
                    placeholder={isAr ? 'التخصص' : 'Lab Discipline'}
                    className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isAr ? 'إنشاء مختبر جديد' : 'Create Lab Workspace'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Team, Invitations & RBAC */}
      {tab === 'team' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                {isAr ? 'أعضاء المؤسسة وصلاحيات RBAC' : 'Organization Members & Commercial Roles'}
              </h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {orgData?.members.length ?? 0} {isAr ? 'عضو' : 'members'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{isAr ? 'الاسم' : 'Member'}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{isAr ? 'البريد' : 'Email'}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{isAr ? 'الدور التجاري' : 'Role'}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{isAr ? 'الفوترة' : 'Billing Access'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(orgData?.members ?? []).map((m) => (
                    <tr key={m.userId}>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {m.displayName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">{m.email}</td>
                      <td className="px-4 py-2.5">
                        {authUser?.permissions.canManageOrganization && m.userId !== authUser.id ? (
                          <select
                            value={m.role}
                            onChange={(e) => void handleChangeRole(m.userId, e.target.value)}
                            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          >
                            {COMMERCIAL_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono text-slate-800 dark:text-slate-200">{m.role}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        {m.canViewBilling ? (isAr ? 'مصرح' : 'Authorized') : isAr ? 'محجوب' : 'Restricted'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Invite Member */}
            {authUser?.permissions.canManageOrganization && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                  <MailPlus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'دعوة عضو عبر البريد الإلكتروني' : 'Invite Team Member by Email'}
                </h3>
                <form onSubmit={handleInviteMember} className="space-y-2.5">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colleague@laboratory.org"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    {COMMERCIAL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
                  >
                    {isAr ? 'إرسال الدعوة' : 'Issue Invitation'}
                  </button>
                </form>
                {inviteTokenPreview && (
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono break-all">
                    <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Invitation Token (SMTP Not Configured — share securely):
                    </div>
                    {inviteTokenPreview}
                  </div>
                )}
              </div>
            )}

            {/* Accept Invitation */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                {isAr ? 'قبول دعوة للانضمام إلى مؤسسة' : 'Accept Organization Invitation'}
              </h3>
              <form onSubmit={handleAcceptInvite} className="space-y-2.5">
                <input
                  type="text"
                  value={acceptToken}
                  onChange={(e) => setAcceptToken(e.target.value)}
                  placeholder="inv_..."
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <button
                  type="submit"
                  disabled={busyAction || !acceptToken.trim()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 rounded-md disabled:opacity-50"
                >
                  {isAr ? 'قبول الدعوة' : 'Accept Token'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Subscription Plans & Billing */}
      {tab === 'billing' && (
        <div className="space-y-6">
          {billingDenied ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-50">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                {isAr ? 'البيانات المالية محجوبة عن دورك الحالي' : 'Financial Records Restricted by RBAC'}
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'عرض الخطط والفواتير وإدارة الاشتراكات متاح فقط لمالك المؤسسة (Organization Owner) أو مدير المختبر (Laboratory Administrator).'
                  : 'Subscription management and billing invoices are restricted to Organization Owner and Laboratory Administrator roles.'}
              </p>
            </div>
          ) : (
            <>
              {/* Payment Provider Status */}
              {billingData?.paymentProvider && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {isAr ? 'بوابة الدفع الإلكتروني:' : 'Payment Provider Status:'}{' '}
                      <span className="font-mono text-amber-700 dark:text-amber-400">
                        {billingData.paymentProvider.statusLabel}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{billingData.paymentProvider.message}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`px-3 py-1.5 rounded text-xs font-medium ${
                        billingCycle === 'monthly'
                          ? 'bg-slate-900 dark:bg-blue-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {isAr ? 'شهري' : 'Monthly'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('annual')}
                      className={`px-3 py-1.5 rounded text-xs font-medium ${
                        billingCycle === 'annual'
                          ? 'bg-slate-900 dark:bg-blue-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {isAr ? 'سنوي' : 'Annual'}
                    </button>
                  </div>
                </div>
              )}

              {/* Plan Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(billingData?.availablePlans ?? []).map((p) => {
                  const isCurrent = orgData?.subscription?.planCode === p.code;
                  const lim = p.limitsJson as Record<string, unknown>;
                  const priceCents =
                    billingCycle === 'annual' ? p.annualPriceCents : p.monthlyPriceCents;
                  return (
                    <div
                      key={p.code}
                      className={`bg-white dark:bg-slate-900 border rounded-lg p-5 flex flex-col justify-between gap-4 ${
                        isCurrent
                          ? 'border-blue-600 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-50">
                            {p.name}
                          </span>
                          {isCurrent && (
                            <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-400">
                              {isAr ? 'الحالية' : 'CURRENT'}
                            </span>
                          )}
                        </div>
                        <div>
                          <div className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-50">
                            {formatMoney(priceCents, p.currency)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {billingCycle === 'annual' ? '/ year' : '/ month'} ·{' '}
                            {isAr ? 'سعر تجريبي قابل للتعديل' : 'Configurable trial rate'}
                          </div>
                        </div>
                        <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono">
                          <li>Labs: {String(lim.maxLabs ?? 1)} · Seats: {String(lim.maxMembers ?? 1)}</li>
                          <li>Analyses/mo: {String(lim.maxAnalysesPerMonth ?? 100)}</li>
                          <li>Storage: {String(lim.maxStorageMb ?? 250)} MB</li>
                          <li>AI Calls/mo: {String(lim.maxAiCallsPerMonth ?? 50)}</li>
                          <li>Portal: {lim.customerPortalEnabled ? 'Included' : 'Locked'}</li>
                          <li>BI & API/Webhooks: {lim.apiAccessEnabled ? 'Included' : 'Locked'}</li>
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSelectPlan(p.code)}
                        className={`w-full py-2 text-xs font-semibold rounded-md transition-colors ${
                          isCurrent
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200'
                            : 'bg-blue-700 hover:bg-blue-800 text-white'
                        }`}
                      >
                        {isCurrent
                          ? isAr
                            ? 'تجديد الخطة'
                            : 'Renew / Apply Cycle'
                          : isAr
                            ? 'اختيار هذه الخطة'
                            : `Switch to ${p.name}`}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Invoices & Billing Events */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      {isAr ? 'سجل الفواتير' : 'Invoices'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCancelSubscription()}
                      className="text-[11px] text-red-600 dark:text-red-400 hover:underline"
                    >
                      {isAr ? 'إلغاء الاشتراك' : 'Cancel Subscription'}
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(billingData?.invoices ?? []).length === 0 ? (
                      <div className="p-4 text-slate-500">
                        {isAr ? 'لا توجد فواتير صادرة بعد.' : 'No invoices generated yet.'}
                      </div>
                    ) : (
                      (billingData?.invoices ?? []).map((inv) => (
                        <div key={inv.id} className="p-3.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {inv.invoiceNumber} · {inv.planCode.toUpperCase()}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{inv.notes}</div>
                          </div>
                          <div className="text-end font-mono tabular-nums shrink-0">
                            <div className="font-semibold">{formatMoney(inv.amountCents, inv.currency)}</div>
                            <div className="text-[11px] text-slate-500">{inv.status}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
                    {isAr ? 'سجل أحداث الفوترة' : 'Billing Ledger Events'}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(billingData?.billingEvents ?? []).length === 0 ? (
                      <div className="p-4 text-slate-500">
                        {isAr ? 'لا توجد أحداث فوترة مسجلة.' : 'No billing events recorded yet.'}
                      </div>
                    ) : (
                      (billingData?.billingEvents ?? []).map((ev) => (
                        <div key={ev.id} className="p-3 flex items-center justify-between gap-2 font-mono text-[11px]">
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{ev.eventType}</span>{' '}
                            <span className="text-slate-500">
                              {ev.previousPlan} → {ev.newPlan}
                            </span>
                          </div>
                          <span className="text-slate-500">{new Date(ev.createdAt).toLocaleDateString()}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
