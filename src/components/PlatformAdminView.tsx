import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Server, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface PlatformAdminViewProps {
  language: Language;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface AdminOverview {
  softwareVersion: string;
  privacyIsolationNotice: string;
  metrics: {
    registeredOrganizations: number;
    activeAccounts: number;
    subscriptionsByPlan: Record<string, number>;
    subscriptionsByStatus: Record<string, number>;
    totalStorageMb: number;
    totalAiCalls: number;
    activeSupportGrants: number;
  };
  serviceHealth: {
    apiStatus: string;
    databaseStatus: string;
    geminiConfigured: boolean;
    paymentProvider: { statusLabel: string; provider: string; configured: boolean };
  };
  plans: Array<{
    code: string;
    name: string;
    monthlyPriceCents: number;
    annualPriceCents: number;
    trialDays: number;
    limitsJson: Record<string, unknown>;
  }>;
  salesInquiries: Array<{
    id: string;
    organizationName: string;
    contactName: string;
    contactEmail: string;
    planInterest: string;
    labCount: number;
    message: string;
    status: string;
    createdAt: string;
  }>;
}

export const PlatformAdminView: React.FC<PlatformAdminViewProps> = ({ language, onNotify }) => {
  const isAr = language === 'ar';
  const [data, setData] = useState<AdminOverview | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [priceEdits, setPriceEdits] = useState<Record<string, { monthly: string; annual: string }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    try {
      const res = await apiFetch('/api/platform-admin/overview');
      if (res.status === 403) {
        setDenied(true);
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as AdminOverview;
        setData(d);
        const map: Record<string, { monthly: string; annual: string }> = {};
        for (const p of d.plans) {
          map[p.code] = {
            monthly: String(p.monthlyPriceCents / 100),
            annual: String(p.annualPriceCents / 100),
          };
        }
        setPriceEdits(map);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSavePlan = async (code: string) => {
    const ed = priceEdits[code];
    if (!ed) return;
    const res = await apiFetch(`/api/platform-admin/plans/${code}`, {
      method: 'PATCH',
      body: JSON.stringify({
        monthlyPriceCents: Math.round(Number(ed.monthly) * 100),
        annualPriceCents: Math.round(Number(ed.annual) * 100),
      }),
    });
    if (res.ok) {
      onNotify('success', isAr ? 'تم تحديث تسعير الخطة' : `Updated ${code} trial pricing`);
      await load();
    } else {
      onNotify('error', 'Failed to update plan');
    }
  };

  const handleInquiryStatus = async (id: string, status: string) => {
    const res = await apiFetch(`/api/platform-admin/sales-inquiries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify('success', 'Inquiry status updated');
      await load();
    }
  };

  if (denied) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs space-y-2">
        <div className="flex items-center gap-2 font-bold">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          {isAr ? 'لوحة إدارة المنصة محصورة بمشغلي النظام فقط' : 'Platform Admin Restricted'}
        </div>
        <p className="text-slate-600 dark:text-slate-400">
          {isAr
            ? 'لا يُسمح بالدخول لهذه اللوحة إلا لحسابات Platform Support Administrator المصرح بها.'
            : 'Access is strictly restricted to Platform Support Administrator accounts.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'لوحة إدارة المنصة (مشغّلو النظام فقط)' : 'Platform Admin Dashboard (Operator Telemetry)'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            {data?.softwareVersion || 'ChromAI-5.0.0'} · Aggregate Operational Counts ONLY
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {isAr ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      {/* Zero Private Data Access Disclosure */}
      <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <span className="text-slate-700 dark:text-slate-300">
          {data?.privacyIsolationNotice ||
            'Platform Admin has ZERO automatic access to private analytical chromatograms, sample IDs, or laboratory files.'}
        </span>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: 'Organizations', value: String(data.metrics.registeredOrganizations) },
              { label: 'Active Accounts', value: String(data.metrics.activeAccounts) },
              { label: 'Total Storage', value: `${data.metrics.totalStorageMb} MB` },
              { label: 'Total AI Calls', value: String(data.metrics.totalAiCalls) },
              { label: 'Active Support Grants', value: String(data.metrics.activeSupportGrants) },
            ].map((k) => (
              <div
                key={k.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5"
              >
                <div className="text-[11px] text-slate-500">{k.label}</div>
                <div className="text-lg font-mono font-bold tabular-nums mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          {/* Configurable Plan Pricing Editor */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
              {isAr ? 'تعديل أسعار الخطط التجريبية' : 'Configurable Subscription Plans (Editable Trial Rates)'}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.plans.map((p) => (
                <div key={p.code} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold">
                      {p.name} ({p.code})
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Trial: {p.trialDays} days · Orgs on plan:{' '}
                      {data.metrics.subscriptionsByPlan[p.code] ?? 0}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="1"
                      value={priceEdits[p.code]?.monthly ?? ''}
                      onChange={(e) =>
                        setPriceEdits((prev) => ({
                          ...prev,
                          [p.code]: { ...prev[p.code], monthly: e.target.value },
                        }))
                      }
                      className="w-24 px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <span className="text-slate-400">/mo</span>
                    <input
                      type="number"
                      step="1"
                      value={priceEdits[p.code]?.annual ?? ''}
                      onChange={(e) =>
                        setPriceEdits((prev) => ({
                          ...prev,
                          [p.code]: { ...prev[p.code], annual: e.target.value },
                        }))
                      }
                      className="w-24 px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <span className="text-slate-400">/yr</span>
                    <button
                      type="button"
                      onClick={() => void handleSavePlan(p.code)}
                      className="px-3 py-1 font-semibold text-white bg-blue-700 rounded"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Commercial Sales Inquiries */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
              {isAr ? 'طلبات المبيعات والمؤسسات' : 'Commercial Sales & Enterprise Inquiries'}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.salesInquiries.length === 0 ? (
                <div className="p-4 text-slate-500">No sales inquiries submitted yet.</div>
              ) : (
                data.salesInquiries.map((inq) => (
                  <div key={inq.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">
                        {inq.organizationName} · {inq.contactName} ({inq.contactEmail})
                      </div>
                      <div className="text-slate-500 font-mono text-[11px]">
                        Plan: {inq.planInterest} · Labs: {inq.labCount} · {inq.message}
                      </div>
                    </div>
                    <select
                      value={inq.status}
                      onChange={(e) => void handleInquiryStatus(inq.id, e.target.value)}
                      className="px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    >
                      <option value="new">new</option>
                      <option value="contacted">contacted</option>
                      <option value="resolved">resolved</option>
                    </select>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
