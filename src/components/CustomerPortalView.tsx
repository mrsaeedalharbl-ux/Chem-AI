import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  ClipboardPlus,
  ExternalLink,
  Link2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface CustomerPortalViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface PortalOrder {
  id: string;
  orderCode: string;
  sampleCode: string;
  sampleName: string;
  sampleMatrix: string;
  requestedAnalysisType: string;
  status: string;
  priority: string;
  customerName: string;
  customerEmail: string;
  customerNotes: string;
  reanalysisRequested: boolean;
  reanalysisReason: string;
  dueAt: string | null;
  createdAt: string;
  notificationsJson: Array<{ id: string; at: string; message: string }>;
}

interface SharedLinkRow {
  id: string;
  title: string;
  recipientEmail: string;
  expiresAt: string;
  revokedAt: string | null;
  accessCount: number;
  createdAt: string;
}

const ORDER_STAGES = ['Submitted', 'Received', 'In Progress', 'Under Review', 'Approved', 'Completed'];

export const CustomerPortalView: React.FC<CustomerPortalViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [orders, setOrders] = useState<PortalOrder[]>([]);
  const [shares, setShares] = useState<SharedLinkRow[]>([]);
  const [loading, setLoading] = useState(false);

  // New Order Form
  const [sampleCode, setSampleCode] = useState('');
  const [sampleName, setSampleName] = useState('');
  const [sampleMatrix, setSampleMatrix] = useState('Aqueous Extract');
  const [analysisType, setAnalysisType] = useState('HPLC Assay');
  const [priority, setPriority] = useState('Normal');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');

  // Share Link Form
  const [shareTitle, setShareTitle] = useState('');
  const [shareRecipient, setShareRecipient] = useState('');
  const [shareHours, setShareHours] = useState(72);
  const [latestShareUrl, setLatestShareUrl] = useState('');
  const [reanalysisInput, setReanalysisInput] = useState<Record<string, string>>({});

  const loadPortal = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    try {
      const [ordRes, shrRes] = await Promise.all([
        apiFetch('/api/portal/orders'),
        apiFetch('/api/portal/shares'),
      ]);
      if (ordRes.ok) {
        const d = await ordRes.json();
        setOrders(d.orders ?? []);
      }
      if (shrRes.ok) {
        const d = await shrRes.json();
        setShares(d.shares ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sampleCode.trim() || !sampleName.trim()) return;
    const res = await apiFetch('/api/portal/orders', {
      method: 'POST',
      body: JSON.stringify({
        sampleCode: sampleCode.trim(),
        sampleName: sampleName.trim(),
        sampleMatrix,
        requestedAnalysisType: analysisType,
        priority,
        customerEmail: customerEmail.trim() || undefined,
        customerNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('warning', isAr ? 'تعذر تسجيل الطلب' : 'Order submission blocked', data.error);
      return;
    }
    setSampleCode('');
    setSampleName('');
    setCustomerNotes('');
    onNotify('success', isAr ? 'تم تسجيل طلب العينة' : 'Sample order submitted', data.order?.orderCode);
    await loadPortal();
  };

  const handleAdvanceStatus = async (orderId: string, status: string) => {
    const res = await apiFetch(`/api/portal/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Failed to update status');
      return;
    }
    onNotify('success', isAr ? 'تم تحديث حالة الطلب' : 'Order lifecycle updated', status);
    await loadPortal();
  };

  const handleRequestReanalysis = async (orderId: string) => {
    const reason = (reanalysisInput[orderId] || '').trim();
    if (reason.length < 4) {
      onNotify('warning', isAr ? 'أدخل سبب طلب إعادة التحليل' : 'Enter a reason (min 4 chars)');
      return;
    }
    const res = await apiFetch(`/api/portal/orders/${orderId}/reanalysis`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Reanalysis request failed');
      return;
    }
    setReanalysisInput((prev) => ({ ...prev, [orderId]: '' }));
    onNotify('info', isAr ? 'تم تسجيل طلب إعادة التحليل' : 'Reanalysis request logged');
    await loadPortal();
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/portal/shares', {
      method: 'POST',
      body: JSON.stringify({
        title: shareTitle.trim() || 'Authorized Analytical Result Package',
        recipientEmail: shareRecipient.trim(),
        expiresInHours: shareHours,
        publicSummary: {
          issuedBy: authUser?.organizationName || 'ChromAI Lab',
          issuedAt: new Date().toISOString(),
        },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Share link creation failed');
      return;
    }
    setShareTitle('');
    setShareRecipient('');
    const fullUrl = `${window.location.origin}${data.sharePath}`;
    setLatestShareUrl(fullUrl);
    onNotify('success', isAr ? 'تم إنشاء رابط مشاركة مؤقت آمن' : 'Temporary share link created');
    await loadPortal();
  };

  const handleRevokeShare = async (shareId: string) => {
    const res = await apiFetch(`/api/portal/shares/${shareId}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('info', isAr ? 'تم إلغاء رابط المشاركة فوراً' : 'Share link revoked immediately');
      await loadPortal();
    }
  };

  const demoOrders: PortalOrder[] = [
    {
      id: 'demo-ord-1',
      orderCode: 'ORD-2026-A41F',
      sampleCode: 'SYN-SMP-041',
      sampleName: '[Synthetic] Botanical Extract Lot #41',
      sampleMatrix: 'Methanol Extract',
      requestedAnalysisType: 'HPLC Assay',
      status: 'Under Review',
      priority: 'High',
      customerName: 'QA Client (Synthetic)',
      customerEmail: 'qa-client@example.org',
      customerNotes: 'Verify potency against USP monograph limits.',
      reanalysisRequested: false,
      reanalysisReason: '',
      dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      notificationsJson: [
        { id: 'n1', at: new Date().toISOString(), message: 'Order moved to Under Review by QA Reviewer.' },
      ],
    },
    {
      id: 'demo-ord-2',
      orderCode: 'ORD-2026-B90C',
      sampleCode: 'SYN-SMP-042',
      sampleName: '[Synthetic] Solvent Purity Batch #12',
      sampleMatrix: 'Liquid',
      requestedAnalysisType: 'GC-FID Residual Solvents',
      status: 'Approved',
      priority: 'Normal',
      customerName: 'R&D Partner (Synthetic)',
      customerEmail: 'partner@example.org',
      customerNotes: '',
      reanalysisRequested: false,
      reanalysisReason: '',
      dueAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      notificationsJson: [],
    },
  ];

  const displayOrders = isDemoMode ? demoOrders : orders;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'بوابة العملاء ومشاركة النتائج الآمنة' : 'Customer Portal & Secure Result Sharing'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'إدارة دورة حياة طلبات العينات (6 مراحل) وإصدار روابط مشاركة مؤقتة قابلة للإلغاء دون تسريب بيانات المختبر الداخلية.'
              : 'Track external sample orders through a 6-stage lifecycle and issue expiring, revocable result links with zero internal lab leakage.'}
          </p>
        </div>
        {!isDemoMode && (
          <button
            type="button"
            onClick={() => void loadPortal()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        )}
      </div>

      {/* Submit New Order + Create Share Link */}
      {!isDemoMode && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSubmitOrder}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <ClipboardPlus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'تقديم طلب تحليل عينة جديد' : 'Submit New Sample Analysis Order'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={sampleCode}
                onChange={(e) => setSampleCode(e.target.value)}
                placeholder={isAr ? 'رمز العينة (SMP-101)' : 'Sample Code (e.g. SMP-101)'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono"
              />
              <input
                type="text"
                required
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                placeholder={isAr ? 'اسم العينة' : 'Sample Name'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                value={sampleMatrix}
                onChange={(e) => setSampleMatrix(e.target.value)}
                placeholder={isAr ? 'المصفوفة' : 'Matrix'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                value={analysisType}
                onChange={(e) => setAnalysisType(e.target.value)}
                placeholder={isAr ? 'نوع التحليل (HPLC / GC / FTIR)' : 'Requested Analysis (HPLC/GC/FTIR)'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder={isAr ? 'بريد العميل (اختياري)' : 'Customer Email (optional)'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="Normal">Normal Priority</option>
                <option value="High">High Priority</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={customerNotes}
              onChange={(e) => setCustomerNotes(e.target.value)}
              placeholder={isAr ? 'ملاحظات إضافية...' : 'Customer specifications or storage notes...'}
              className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {isAr ? 'إرسال الطلب' : 'Submit Order'}
            </button>
          </form>

          <form
            onSubmit={handleCreateShareLink}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'إنشاء رابط مشاركة نتيجة مؤقت' : 'Issue Temporary Expiring Result Share Link'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr
                ? 'يعرض الرابط حزمة النتائج المصرح بها فقط، مع تسجيل كل عملية دخول وإمكانية الإلغاء الفوري.'
                : 'Grants read-only access strictly to authorized files/reports; logs every access and can be revoked anytime.'}
            </p>
            <input
              type="text"
              value={shareTitle}
              onChange={(e) => setShareTitle(e.target.value)}
              placeholder={isAr ? 'عنوان حزمة النتائج' : 'Result Package Title'}
              className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="email"
                value={shareRecipient}
                onChange={(e) => setShareRecipient(e.target.value)}
                placeholder={isAr ? 'بريد المستلم' : 'Recipient Email'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="number"
                min={1}
                max={720}
                value={shareHours}
                onChange={(e) => setShareHours(Number(e.target.value))}
                className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 rounded-md"
            >
              {isAr ? 'إصدار رابط آمن' : 'Generate Expiring Share Link'}
            </button>
            {latestShareUrl && (
              <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono break-all flex items-center justify-between gap-2">
                <span>{latestShareUrl}</span>
                <a
                  href={latestShareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-700 dark:text-blue-400 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Orders Lifecycle Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'سجل طلبات العينات (6 مراحل)' : 'Sample Orders & 6-Stage Lifecycle'}
          </h3>
          <span className="text-xs font-mono text-slate-500">
            {displayOrders.length} {isAr ? 'طلب' : 'orders'}
          </span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {displayOrders.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              {isAr ? 'لا توجد طلبات عينات مسجلة بعد.' : 'No sample orders submitted yet.'}
            </div>
          ) : (
            displayOrders.map((ord) => (
              <div key={ord.id} className="p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {ord.orderCode} · {ord.sampleCode} — {ord.sampleName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {ord.requestedAnalysisType} · {ord.sampleMatrix} · Priority: {ord.priority} ·{' '}
                      {ord.customerEmail}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {ord.status}
                    </span>
                    {!isDemoMode &&
                      (authUser?.permissions.canManageCustomerOrders ||
                        authUser?.permissions.canCreateEditAnalyses) && (
                        <select
                          value={ord.status}
                          onChange={(e) => void handleAdvanceStatus(ord.id, e.target.value)}
                          className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        >
                          {ORDER_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      )}
                  </div>
                </div>

                {/* Progress Strip */}
                <div className="grid grid-cols-6 gap-1">
                  {ORDER_STAGES.map((st, idx) => {
                    const currentIdx = ORDER_STAGES.indexOf(ord.status);
                    const reached = idx <= currentIdx;
                    return (
                      <div key={st} className="space-y-1">
                        <div
                          className={`h-1 rounded-full ${
                            reached ? 'bg-blue-700 dark:bg-blue-500' : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {st}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {ord.reanalysisRequested && (
                  <div className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                    Reanalysis Requested: {ord.reanalysisReason}
                  </div>
                )}

                {!isDemoMode && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={reanalysisInput[ord.id] || ''}
                      onChange={(e) =>
                        setReanalysisInput((prev) => ({ ...prev, [ord.id]: e.target.value }))
                      }
                      placeholder={
                        isAr ? 'سبب طلب إعادة التحليل أو استفسار...' : 'Request reanalysis or inquiry...'
                      }
                      className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRequestReanalysis(ord.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isAr ? 'طلب إعادة تحليل' : 'Request Reanalysis'}
                    </button>
                  </div>
                )}

                {Array.isArray(ord.notificationsJson) && ord.notificationsJson.length > 0 && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Bell className="w-3 h-3 shrink-0" />
                    <span>{ord.notificationsJson[0].message}</span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Active Temporary Share Links */}
      {!isDemoMode && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-bold">
            {isAr ? 'روابط المشاركة المؤقتة وسجل الوصول' : 'Temporary Share Links & Access Count'}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {shares.length === 0 ? (
              <div className="p-4 text-slate-500">
                {isAr ? 'لا توجد روابط مشاركة صادرة.' : 'No active share links created yet.'}
              </div>
            ) : (
              shares.map((s) => (
                <div key={s.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{s.title}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {s.recipientEmail || 'General authorized link'} · Expires:{' '}
                      {new Date(s.expiresAt).toLocaleString()} · Views: {s.accessCount} ·{' '}
                      {s.revokedAt ? 'REVOKED' : 'ACTIVE'}
                    </div>
                  </div>
                  {!s.revokedAt && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeShare(s.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isAr ? 'إلغاء فوري' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
