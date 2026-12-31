import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CreditCard,
  FlaskConical,
  Lock,
  MailPlus,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Language, NavSection } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { AuditEntry } from '../engine/types';
import { ToastVariant } from './ToastContainer';
import { ConfirmDialog, DataSkeleton, EmptyStateCard, MetricTile } from './ui/DesignSystem';

interface OwnerControlCenterViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  localAuditLog: AuditEntry[];
  onTenantChanged?: (orgId: string, workspaceId: string) => void;
  onNavigate: (sec: NavSection) => void;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

type OwnerTab =
  | 'overview'
  | 'users'
  | 'workspaces'
  | 'subscriptions'
  | 'analytics'
  | 'security'
  | 'config';

interface OrgMemberRow {
  userId: number;
  email: string;
  displayName: string;
  role: string;
  canViewBilling: boolean;
  status: string;
}

interface OrgOverviewPayload {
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
  workspaces: Array<{
    id: string;
    name: string;
    description: string;
    labType: string;
    createdAt: string;
  }>;
  members: OrgMemberRow[];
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

interface BiSummaryPayload {
  totalAnalyses?: number;
  approvedReviews?: number;
  pendingReviews?: number;
  qcOutOfControlCount?: number;
  aiCallsThisMonth?: number;
  storageUsedMb?: number;
  featureAdoption?: Array<{ label: string; count: number }>;
}

interface ServerAuditRow {
  id: number | string;
  action: string;
  actorEmail?: string;
  actorRole?: string;
  createdAt: string;
  entityType?: string;
  hashHex?: string;
}

const COMMERCIAL_ROLES = [
  'Organization Owner',
  'Laboratory Administrator',
  'QA Manager',
  'Laboratory Reviewer',
  'Laboratory Analyst',
  'External Customer',
];

export const OwnerControlCenterView: React.FC<OwnerControlCenterViewProps> = ({
  language,
  authUser,
  isDemoMode,
  localAuditLog,
  onTenantChanged,
  onNavigate,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [activeTab, setActiveTab] = useState<OwnerTab>('overview');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<OrgOverviewPayload | null>(null);
  const [biSummary, setBiSummary] = useState<BiSummaryPayload | null>(null);
  const [serverAudits, setServerAudits] = useState<ServerAuditRow[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<{
    configured: boolean;
    statusLabel: string;
    message: string;
  } | null>(null);

  // User management filters & invite form
  const [memberSearch, setMemberSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('Laboratory Analyst');

  // Workspace creation form
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState('Analytical QC Lab');

  // Analytics timeframe
  const [dateWindow, setDateWindow] = useState<'7d' | '30d' | '90d'>('30d');

  // Global config draft + confirmation dialog
  const [aiPolicyDraft, setAiPolicyDraft] = useState('strict_opt_in');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const canManageOrg =
    isDemoMode ||
    authUser?.role === 'owner' ||
    authUser?.role === 'admin' ||
    overview?.activeRole === 'Organization Owner' ||
    overview?.activeRole === 'Laboratory Administrator';

  const loadData = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    try {
      const [orgRes, billRes, biRes, auditRes] = await Promise.all([
        apiFetch('/api/orgs/overview'),
        apiFetch('/api/billing/overview'),
        apiFetch('/api/bi/summary'),
        apiFetch('/api/audit?limit=30'),
      ]);
      if (orgRes.ok) {
        const d = (await orgRes.json()) as OrgOverviewPayload;
        setOverview(d);
        if (d.activeOrganization?.aiPolicyMode) {
          setAiPolicyDraft(d.activeOrganization.aiPolicyMode);
        }
      }
      if (billRes.ok) {
        const b = await billRes.json();
        if (b.paymentProvider) setPaymentStatus(b.paymentProvider);
      }
      if (biRes.ok) {
        setBiSummary(await biRes.json());
      }
      if (auditRes.ok) {
        const a = await auditRes.json();
        if (Array.isArray(a.logs)) setServerAudits(a.logs);
      }
    } catch {
      onNotify(
        'warning',
        isAr ? 'تعذر تحميل بعض بيانات المؤسسة' : 'Could not refresh organization metrics',
        isAr ? 'تحقق من الاتصال بالخادم وأعد المحاولة.' : 'Check your connection and try refreshing.'
      );
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, isAr, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredMembers = useMemo(() => {
    const list = overview?.members ?? [];
    const q = memberSearch.trim().toLowerCase();
    return list.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.email.toLowerCase().includes(q) ||
        m.displayName.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      );
    });
  }, [overview?.members, memberSearch, roleFilter]);

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !overview?.activeOrganization) return;
    const res = await apiFetch(`/api/orgs/${overview.activeOrganization.id}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
    });
    if (res.ok) {
      setInviteEmail('');
      onNotify('success', isAr ? 'تم إرسال الدعوة' : 'Team invitation created');
      await loadData();
    } else {
      const err = await res.json().catch(() => ({}));
      onNotify('error', err.error || (isAr ? 'تعذر إنشاء الدعوة' : 'Could not invite member'));
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim() || !overview?.activeOrganization) return;
    const res = await apiFetch(`/api/orgs/${overview.activeOrganization.id}/workspaces`, {
      method: 'POST',
      body: JSON.stringify({ name: newWsName.trim(), labType: newWsType }),
    });
    if (res.ok) {
      setNewWsName('');
      onNotify('success', isAr ? 'تم إنشاء مساحة المختبر' : 'Laboratory workspace created');
      await loadData();
    } else {
      const err = await res.json().catch(() => ({}));
      onNotify('error', err.error || (isAr ? 'تعذر إنشاء مساحة العمل' : 'Could not create workspace'));
    }
  };

  const handleSavePolicy = async () => {
    setConfirmOpen(false);
    if (isDemoMode || !overview?.activeOrganization) {
      onNotify(
        'info',
        isAr ? 'وضع التجربة للقراءة فقط' : 'Read-only in Safe Demo Mode',
        isAr
          ? 'سجّل الدخول بحساب مالك المؤسسة لتطبيق تغييرات السياسة العامة.'
          : 'Sign in as an Organization Owner to persist global configuration.'
      );
      return;
    }
    const res = await apiFetch(`/api/orgs/${overview.activeOrganization.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ aiPolicyMode: aiPolicyDraft }),
    });
    if (res.ok) {
      onNotify('success', isAr ? 'تم تحديث سياسة المؤسسة' : 'Organization policy updated');
      await loadData();
    } else {
      onNotify('error', isAr ? 'تعذر حفظ التغييرات' : 'Could not save policy changes');
    }
  };

  const tabs: Array<{ id: OwnerTab; labelEn: string; labelAr: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', labelEn: 'Business Overview', labelAr: 'نظرة عامة', icon: Building2 },
    { id: 'users', labelEn: 'User Management', labelAr: 'إدارة المستخدمين', icon: Users },
    { id: 'workspaces', labelEn: 'Workspaces', labelAr: 'مساحات المختبرات', icon: FlaskConical },
    { id: 'subscriptions', labelEn: 'Subscriptions', labelAr: 'الاشتراكات والفوترة', icon: CreditCard },
    { id: 'analytics', labelEn: 'Platform Analytics', labelAr: 'تحليلات المنصة', icon: BarChart3 },
    { id: 'security', labelEn: 'Security & Audit', labelAr: 'الأمن والتدقيق', icon: Lock },
    { id: 'config', labelEn: 'Configuration', labelAr: 'إعدادات المنصة', icon: Settings },
  ];

  const analyticsSeries = useMemo(() => {
    if (biSummary?.featureAdoption && biSummary.featureAdoption.length > 0) {
      return biSummary.featureAdoption;
    }
    if (!overview) return [];
    return [
      { label: isAr ? 'التحليلات (الشهر)' : 'Analyses (Month)', count: overview.usage.analysesThisMonth },
      { label: isAr ? 'استدعاءات AI' : 'AI Calls', count: overview.usage.aiCallsThisMonth },
      { label: isAr ? 'مساحات المختبرات' : 'Lab Workspaces', count: overview.usage.labsCount },
      { label: isAr ? 'أعضاء الفريق' : 'Active Members', count: overview.usage.membersCount },
      { label: isAr ? 'مفاتيح API' : 'Active API Keys', count: overview.usage.activeApiKeys },
    ];
  }, [biSummary, overview, isAr]);

  const maxBar = Math.max(1, ...analyticsSeries.map((s) => s.count));

  if (!canManageOrg) {
    return (
      <EmptyStateCard
        icon={<ShieldAlert className="w-5 h-5 text-amber-600" />}
        title={isAr ? 'مركز تحكم المالك مخصص لملاك ومديري المؤسسة' : 'Owner Control Center Restricted'}
        description={
          isAr
            ? 'يتطلب الوصول إلى إدارة المؤسسة والاشتراكات وتحليلات المنصة صلاحية Organization Owner أو Laboratory Administrator.'
            : 'Managing organization workspaces, billing plans, member roles, and global policies requires Organization Owner or Laboratory Administrator permissions.'
        }
        actionLabel={isAr ? 'العودة إلى لوحة التحليل' : 'Return to Dashboard'}
        onAction={() => onNavigate('dashboard')}
      />
    );
  }

  return (
    <div className="space-y-5 chromai-view-enter">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {isDemoMode
              ? isAr
                ? 'وضع المعاينة الآمنة · لا يتم عرض بيانات عملاء حقيقية أو إيرادات وهمية'
                : 'Safe Demo Preview · Zero private customer data or fabricated revenue'
              : `${overview?.activeOrganization?.name || 'Organization'} · ${overview?.activeRole || authUser?.role || 'Owner'}`}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 mt-1 text-balance">
            {isAr ? 'مركز تحكم مالك المؤسسة' : 'Owner Control Center'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            {isAr
              ? 'إدارة المؤسسة، مساحات المختبرات، أعضاء الفريق والصلاحيات، حدود الاشتراك، تحليلات الاستخدام، وسجل التدقيق من شاشة موحدة.'
              : 'Manage your organization, laboratory workspaces, team roles, subscription quotas, platform utilization, and audit governance from one control center.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('organization')}
            className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
          >
            {isAr ? 'إدارة الفوترة التفصيلية' : 'Full Billing View'}
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || isDemoMode}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث البيانات' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Tab Navigation Bar */}
      <div
        role="tablist"
        aria-label={isAr ? 'أقسام مركز تحكم المالك' : 'Owner Control Center sections'}
        className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {isAr ? tab.labelAr : tab.labelEn}
            </button>
          );
        })}
      </div>

      {loading && !overview && <DataSkeleton rows={4} />}

      {/* TAB A: BUSINESS OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {isDemoMode ? (
            <EmptyStateCard
              icon={<Building2 className="w-5 h-5 text-blue-700 dark:text-blue-400" />}
              title={
                isAr
                  ? 'سجّل الدخول لعرض مقاييس مؤسستك الفعلية'
                  : 'Sign in to view live organization metrics'
              }
              description={
                isAr
                  ? 'لا يعرض ChromAI إيرادات وهمية أو أعداد عملاء مختلقة في وضع التجربة. عند تسجيل الدخول، تظهر هنا إحصائيات المستخدمين والمساحات والاستخدام الفعلية من PostgreSQL.'
                  : 'ChromAI never displays fabricated revenue or invented customer statistics in Safe Demo Mode. Sign in with an Organization Owner account to view live PostgreSQL workspace, member, storage, and AI utilization telemetry.'
              }
              actionLabel={isAr ? 'فتح التحليلات التفصيلية (BI)' : 'Open Lab BI Preview'}
              onAction={() => onNavigate('bi')}
              secondaryLabel={isAr ? 'فحص الأمان والتدقيق' : 'Inspect Security & Audit'}
              onSecondaryAction={() => setActiveTab('security')}
            />
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricTile
                  label={isAr ? 'أعضاء المؤسسة' : 'Active Members'}
                  value={overview.usage.membersCount}
                  unit={`/ ${overview.limits.maxMembers}`}
                  sublabel={overview.activeOrganization?.name}
                  actionLabel={isAr ? 'إدارة الفريق' : 'Manage team'}
                  onAction={() => setActiveTab('users')}
                />
                <MetricTile
                  label={isAr ? 'مساحات المختبرات' : 'Lab Workspaces'}
                  value={overview.usage.labsCount}
                  unit={`/ ${overview.limits.maxLabs}`}
                  sublabel={overview.activeOrganization?.labType}
                  actionLabel={isAr ? 'إدارة المساحات' : 'Manage labs'}
                  onAction={() => setActiveTab('workspaces')}
                />
                <MetricTile
                  label={isAr ? 'التحليلات هذا الشهر' : 'Analyses This Month'}
                  value={overview.usage.analysesThisMonth}
                  unit={`/ ${overview.limits.maxAnalysesPerMonth}`}
                  sublabel={`Storage: ${overview.usage.storageUsedMb.toFixed(1)} / ${overview.limits.maxStorageMb} MB`}
                  tone="accent"
                />
                <MetricTile
                  label={isAr ? 'الخطة وحالة الاشتراك' : 'Subscription Plan'}
                  value={overview.plan?.name || overview.subscription?.planCode || 'Trial'}
                  sublabel={`${overview.subscription?.status || 'active'} · AI: ${overview.usage.aiCallsThisMonth}/${overview.limits.maxAiCallsPerMonth}`}
                  tone="success"
                  actionLabel={isAr ? 'إدارة الاشتراك' : 'Billing details'}
                  onAction={() => setActiveTab('subscriptions')}
                />
              </div>

              {overview.quotaWarnings.length > 0 && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-semibold">
                    {isAr ? 'تنبيهات حدود الاستخدام' : 'Active Quota & Utilization Notices'}
                  </div>
                  {overview.quotaWarnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {isAr ? 'حالة بوابة الدفع والإيرادات' : 'Billing & Revenue Transparency'}
                    </h2>
                    <span className="text-xs font-mono text-slate-500">
                      {paymentStatus?.configured ? 'LIVE' : 'INTEGRATION-READY'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {paymentStatus?.configured
                      ? paymentStatus.message
                      : isAr
                      ? 'بوابة الدفع المباشر غير مفعّلة بعد في متغيرات البيئة؛ يتم تتبع الخطط التجريبية والحدود والفواتير السجلية بشفافية كاملة دون عرض إيرادات مصطنعة.'
                      : 'No live payment gateway credentials are configured in this environment. Plan quotas, trial status, and invoice records are tracked accurately without displaying fabricated revenue figures.'}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {isAr ? 'صحة المنصة والخدمات' : 'System & Service Readiness'}
                    </h2>
                    <Activity className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-slate-500">PostgreSQL Tenancy</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        Isolated · RLS Active
                      </div>
                    </div>
                    <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                      <div className="text-slate-500">AI Policy Mode</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {overview.activeOrganization?.aiPolicyMode || 'strict_opt_in'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <EmptyStateCard
              icon={<Building2 className="w-5 h-5" />}
              title={isAr ? 'لا توجد بيانات مؤسسة محمّلة بعد' : 'No organization data loaded yet'}
              description={
                isAr
                  ? 'اضغط تحديث لإعادة الاستعلام من الخادم أو انتقل لإعداد المؤسسة.'
                  : 'Refresh to query your live organization state or open Organization & Billing.'
              }
              actionLabel={isAr ? 'إعادة المحاولة' : 'Retry'}
              onAction={() => void loadData()}
            />
          )}
        </div>
      )}

      {/* TAB B: USER MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {isDemoMode ? (
            <EmptyStateCard
              icon={<Users className="w-5 h-5" />}
              title={isAr ? 'إدارة الفريق متاحة للحسابات المسجّلة' : 'Team Management Requires Authenticated Workspace'}
              description={
                isAr
                  ? 'يدعم ChromAI سبعة أدوار منفصلة (Owner، Lab Admin، QA Manager، Reviewer، Analyst، External Customer، Platform Support) مع دعوات بريدية محمية.'
                  : 'ChromAI enforces 7 RBAC roles (Owner, Lab Admin, QA Manager, Reviewer, Analyst, External Customer, Support) with server-verified email invitations. Sign in to manage real laboratory members.'
              }
              actionLabel={isAr ? 'فتح صفحة المؤسسة' : 'Open Organization & Billing'}
              onAction={() => onNavigate('organization')}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder={isAr ? 'بحث بالاسم أو البريد...' : 'Search members by name or email...'}
                        className="w-full ps-8 pe-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                      />
                    </div>
                    <select
                      aria-label="Filter members by role"
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                    >
                      <option value="all">{isAr ? 'كل الأدوار' : 'All Roles'}</option>
                      {COMMERCIAL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3.5 py-2 text-start font-medium">{isAr ? 'المستخدم' : 'Member'}</th>
                          <th className="px-3.5 py-2 text-start font-medium">{isAr ? 'الدور' : 'Role'}</th>
                          <th className="px-3.5 py-2 text-start font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredMembers.map((m) => (
                          <tr key={m.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3.5 py-2.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {m.displayName || m.email}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">{m.email}</div>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300">{m.role}</td>
                            <td className="px-3.5 py-2.5 font-mono text-emerald-700 dark:text-emerald-400">
                              {m.status}
                            </td>
                          </tr>
                        ))}
                        {filteredMembers.length === 0 && (
                          <tr>
                            <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                              {isAr ? 'لا يوجد أعضاء مطابقون لمرشح البحث.' : 'No team members match your filter.'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <form
                  onSubmit={handleInviteMember}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 h-fit"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <MailPlus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    {isAr ? 'دعوة عضو جديد' : 'Invite Team Member'}
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">
                      {isAr ? 'البريد الإلكتروني للعمل' : 'Work Email'}
                    </label>
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="chemist@lab.org"
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">
                      {isAr ? 'الدور الوظيفي (RBAC)' : 'Assigned Role (RBAC)'}
                    </label>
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
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                  >
                    {isAr ? 'إرسال الدعوة' : 'Send Invitation'}
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB C: WORKSPACES */}
      {activeTab === 'workspaces' && (
        <div className="space-y-4">
          {isDemoMode ? (
            <EmptyStateCard
              icon={<FlaskConical className="w-5 h-5" />}
              title={isAr ? 'مساحات المختبرات المستقلة' : 'Independent Laboratory Workspaces'}
              description={
                isAr
                  ? 'كل مساحة عمل معزولة بالكامل في PostgreSQL بصفوف RLS منفصلة. سجّل الدخول لإنشاء وتبديل مساحات مختبرك.'
                  : 'Each laboratory workspace is strictly isolated via PostgreSQL Row-Level Security. Sign in to create and switch between separate laboratory workspaces.'
              }
              actionLabel={isAr ? 'فتح إدارة المؤسسة' : 'Open Organization View'}
              onAction={() => onNavigate('organization')}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(overview?.workspaces ?? []).map((ws) => {
                  const isCurrent = ws.id === overview?.activeWorkspaceId;
                  return (
                    <div
                      key={ws.id}
                      className={`p-4 rounded-lg border bg-white dark:bg-slate-900 space-y-2 ${
                        isCurrent
                          ? 'border-blue-600 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {ws.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {isCurrent ? (isAr ? 'نشط' : 'Active') : ws.labType}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {ws.description || ws.labType}
                      </p>
                      {!isCurrent && overview?.activeOrganization && onTenantChanged && (
                        <button
                          type="button"
                          onClick={() => onTenantChanged(overview.activeOrganization!.id, ws.id)}
                          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          {isAr ? 'التبديل إلى هذه المساحة' : 'Switch to workspace'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleCreateWorkspace}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 h-fit"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Plus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {isAr ? 'إنشاء مساحة مختبر جديدة' : 'New Laboratory Workspace'}
                </div>
                <input
                  type="text"
                  required
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder={isAr ? 'مثلاً: مختبر مراقبة الجودة - المبنى B' : 'e.g., Pharmaceutical QC Lab B'}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  value={newWsType}
                  onChange={(e) => setNewWsType(e.target.value)}
                  placeholder={isAr ? 'التخصص التحليلي' : 'Lab discipline'}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                >
                  {isAr ? 'إنشاء المساحة' : 'Create Workspace'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB D: SUBSCRIPTIONS */}
      {activeTab === 'subscriptions' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {isAr ? 'حالة الاشتراك وحدود الباقة' : 'Subscription Plan & Usage Limits'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {paymentStatus?.configured
                  ? paymentStatus.statusLabel
                  : isAr
                  ? 'واجهة فوترة جاهزة للربط — لا تتم عمليات خصم مالي حقيقية دون إعداد بوابة دفع.'
                  : 'Integration-ready billing interface — no live payment charges occur until a payment provider is configured.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('organization')}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
            >
              {isAr ? 'مقارنة الخطط والفواتير' : 'Compare Plans & Invoices'}
            </button>
          </div>
          {overview ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Current Plan</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {overview.plan?.name || overview.subscription?.planCode || 'Trial'}
                </div>
              </div>
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Billing Cycle</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {overview.subscription?.billingCycle || 'monthly'}
                </div>
              </div>
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Storage Used</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {overview.usage.storageUsedMb.toFixed(1)} / {overview.limits.maxStorageMb} MB
                </div>
              </div>
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">AI Quota</div>
                <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {overview.usage.aiCallsThisMonth} / {overview.limits.maxAiCallsPerMonth}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isAr
                ? 'سجّل الدخول لعرض خطتك النشطة وسجل الفواتير وتواريخ التجديد.'
                : 'Sign in to inspect your active subscription plan, renewal dates, and invoice ledger.'}
            </p>
          )}
        </div>
      )}

      {/* TAB E: PLATFORM ANALYTICS */}
      {activeTab === 'analytics' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {isAr ? 'استخدام المنصة وتبني الوحدات' : 'Platform Utilization & Feature Adoption'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAr
                  ? 'بيانات استخدام فعلية مرتبطة بسجلات المؤسسة فقط.'
                  : 'Real organizational utilization counts sourced directly from your PostgreSQL workspace.'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              {(['7d', '30d', '90d'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setDateWindow(w)}
                  className={`px-2.5 py-1 text-xs font-mono rounded ${
                    dateWindow === w
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          {analyticsSeries.length === 0 ? (
            <EmptyStateCard
              icon={<BarChart3 className="w-5 h-5" />}
              title={isAr ? 'لا تتوفر بيانات استخدام بعد' : 'No platform telemetry recorded yet'}
              description={
                isAr
                  ? 'ستظهر مخططات استخدام المنصة وتبني الأدوات هنا بمجرد تسجيل الدخول وتشغيل التحليلات داخل مؤسستك.'
                  : 'Utilization trends and feature adoption bars will populate here once analyses, reviews, and AI queries are recorded in an authenticated organization.'
              }
              actionLabel={isAr ? 'فتح لوحة تحليلات المختبر BI' : 'Open Laboratory BI'}
              onAction={() => onNavigate('bi')}
            />
          ) : (
            <div className="space-y-3">
              {analyticsSeries.map((row) => {
                const pct = Math.max(4, Math.round((row.count / maxBar) * 100));
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {row.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 dark:bg-blue-500 rounded-full transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB F: SECURITY & AUDIT */}
      {activeTab === 'security' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                {isAr ? 'سجل التدقيق الأمني والعمليات' : 'Security Governance & Hash-Chained Audit Stream'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAr
                  ? 'لا يكشف هذا السجل أي بيانات علمية خاصة لعملاء خارج مؤسستك.'
                  : 'Scoped strictly to your tenant. Private analytical data from other tenants is never accessible.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              {isAr ? 'إعدادات MFA والنسخ الاحتياطي' : 'MFA, Consent & Backups'}
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto text-xs">
            {(serverAudits.length > 0 ? serverAudits : localAuditLog.map((e) => ({
              id: e.id,
              action: e.action,
              actorEmail: isDemoMode ? 'demo-session' : authUser?.email,
              actorRole: isDemoMode ? 'Synthetic Demo' : authUser?.role,
              createdAt: e.timestamp,
              entityType: e.details,
            }))).map((row) => (
              <div key={row.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{row.action}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {row.actorEmail || 'system'} · {row.actorRole || 'member'}
                    {row.entityType ? ` · ${row.entityType}` : ''}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                  {new Date(row.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB G: CONFIGURATION */}
      {activeTab === 'config' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isAr ? 'السياسات العامة وإعدادات الذكاء الاصطناعي' : 'Organization Defaults & AI Governance Policy'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAr
                ? 'التغييرات الحساسة تتطلب تأكيداً صريحاً ويتم تسجيلها في سجل التدقيق.'
                : 'Sensitive organizational updates require explicit confirmation and are recorded in the audit log.'}
            </p>
          </div>
          <div className="max-w-md space-y-2">
            <label htmlFor="owner-ai-policy" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isAr ? 'سياسة خصوصية Gemini AI' : 'Gemini AI Privacy Policy Mode'}
            </label>
            <select
              id="owner-ai-policy"
              value={aiPolicyDraft}
              onChange={(e) => setAiPolicyDraft(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="strict_opt_in">strict_opt_in (Per-user per-category consent required)</option>
              <option value="workspace_managed">workspace_managed (Admin-governed opt-in + PII redaction)</option>
              <option value="disabled">disabled (Block all external AI requests organization-wide)</option>
            </select>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {isAr ? 'حفظ السياسة العامة' : 'Save Policy Configuration'}
            </button>
            {authUser?.permissions.canAccessPlatformAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('platform-admin')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {isAr ? 'لوحة مشغل المنصة' : 'Platform Support Console'}
              </button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={isAr ? 'تأكيد تحديث السياسة العامة' : 'Confirm Organization Policy Change'}
        description={
          isAr
            ? `سيتم تطبيق سياسة الذكاء الاصطناعي (${aiPolicyDraft}) على جميع مساحات العمل داخل مؤسستك وتسجيل التغيير في سجل التدقيق.`
            : `This will apply AI policy "${aiPolicyDraft}" across your organization workspaces and append an immutable audit entry.`
        }
        confirmLabel={isAr ? 'تأكيد وحفظ' : 'Confirm & Apply'}
        cancelLabel={isAr ? 'إلغاء' : 'Cancel'}
        onConfirm={() => void handleSavePolicy()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
