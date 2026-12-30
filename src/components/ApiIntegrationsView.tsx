import React, { useCallback, useEffect, useState } from 'react';
import {
  Code2,
  Key,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Webhook,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface ApiIntegrationsViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  roleCeiling: string;
  rateLimitPerMin: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface WebhookRow {
  id: string;
  name: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: string;
}

const ALL_SCOPES = ['samples:read', 'samples:write', 'analyses:read', 'reports:read', 'webhooks:manage'];
const ALL_EVENTS = [
  'sample.created',
  'sample.received',
  'analysis.completed',
  'review.requested',
  'result.approved',
  'report.generated',
  'subscription.changed',
];

export const ApiIntegrationsView: React.FC<ApiIntegrationsViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [usageLogs, setUsageLogs] = useState<
    Array<{ id: number; method: string; path: string; statusCode: number; durationMs: number; createdAt: string }>
  >([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [deliveries, setDeliveries] = useState<
    Array<{ id: number; eventType: string; deliveryStatus: string; responseCode: number | null; createdAt: string }>
  >([]);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(false);

  // Create API key state
  const [keyName, setKeyName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['samples:read', 'analyses:read']);
  const [newKeyRaw, setNewKeyRaw] = useState('');

  // Create Webhook state
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whEvents, setWhEvents] = useState<string[]>(['sample.created', 'result.approved']);
  const [newWhSecret, setNewWhSecret] = useState('');

  const loadAll = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    setDenied(false);
    try {
      const [kRes, wRes] = await Promise.all([
        apiFetch('/api/developer/api-keys'),
        apiFetch('/api/developer/webhooks'),
      ]);
      if (kRes.status === 403 || wRes.status === 403) {
        setDenied(true);
        return;
      }
      if (kRes.ok) {
        const d = await kRes.json();
        setKeys(d.keys ?? []);
        setUsageLogs(d.usageLogs ?? []);
      }
      if (wRes.ok) {
        const d = await wRes.json();
        setWebhooks(d.endpoints ?? []);
        setDeliveries(d.deliveries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleScope = (s: string) => {
    setSelectedScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const toggleEvent = (e: string) => {
    setWhEvents((prev) => (prev.includes(e) ? prev.filter((x) => x !== e) : [...prev, e]));
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/developer/api-keys', {
      method: 'POST',
      body: JSON.stringify({
        name: keyName.trim() || 'LIMS Integration Key',
        scopes: selectedScopes,
        roleCeiling: 'Laboratory Analyst',
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      onNotify('warning', isAr ? 'تعذر إنشاء مفتاح API' : 'API key creation blocked', d.error);
      return;
    }
    setKeyName('');
    setNewKeyRaw(d.apiKey || '');
    onNotify('success', isAr ? 'تم إصدار مفتاح API (يُعرض مرة واحدة)' : 'Scoped API key issued (shown once)');
    await loadAll();
  };

  const handleRevokeKey = async (id: string) => {
    const res = await apiFetch(`/api/developer/api-keys/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('info', isAr ? 'تم إلغاء مفتاح API' : 'API key revoked');
      await loadAll();
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/developer/webhooks', {
      method: 'POST',
      body: JSON.stringify({
        name: whName.trim() || 'LIMS Webhook',
        url: whUrl.trim(),
        events: whEvents,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      onNotify('warning', isAr ? 'تم رفض عنوان الويب هوك' : 'Webhook rejected', d.error);
      return;
    }
    setWhName('');
    setWhUrl('');
    setNewWhSecret(d.signingSecret || '');
    onNotify('success', isAr ? 'تم تسجيل نقطة الويب هوك' : 'Webhook endpoint registered');
    await loadAll();
  };

  const handleTestWebhook = async (id: string) => {
    const res = await apiFetch(`/api/developer/webhooks/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({ eventType: 'sample.created' }),
    });
    if (res.ok) {
      onNotify('success', isAr ? 'تم تسجيل اختبار توقيع HMAC بنجاح' : 'Dry-run HMAC webhook test logged');
      await loadAll();
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    const res = await apiFetch(`/api/developer/webhooks/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onNotify('info', isAr ? 'تم حذف الويب هوك' : 'Webhook deleted');
      await loadAll();
    }
  };

  if (isDemoMode) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
          {isAr ? 'واجهة API وتكامل Webhooks و OpenAPI' : 'REST API v1, Scoped Keys, Webhooks & OpenAPI'}
        </h2>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 text-xs space-y-3">
          <p className="text-slate-600 dark:text-slate-300">
            {isAr
              ? 'تدعم ChromAI مفاتيح API مقيدة بالنطاقات (X-API-Key: chak_...)، وتوقيع HMAC-SHA256 لجميع أحداث Webhooks السبعة مع حماية SSRF، ومواصفات OpenAPI 3.1.0 الحية.'
              : 'ChromAI provides org-scoped API keys (X-API-Key: chak_...), SSRF-guarded HMAC-SHA256 webhooks across 7 laboratory events, and a live OpenAPI 3.1.0 schema.'}
          </p>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-mono font-semibold text-white bg-slate-900 dark:bg-blue-700 rounded"
          >
            <Code2 className="w-3.5 h-3.5" />
            GET /api/openapi.json
          </a>
        </div>
      </div>
    );
  }

  if (denied) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs space-y-2">
        <div className="flex items-center gap-2 font-bold">
          <ShieldAlert className="w-4 h-4 text-amber-600" />
          {isAr ? 'إدارة مفاتيح API والويب هوك مقيدة' : 'Developer API & Webhooks Restricted'}
        </div>
        <p className="text-slate-600 dark:text-slate-400">
          {isAr
            ? 'يتطلب هذا القسم صلاحية Organization Owner أو Laboratory Administrator.'
            : 'API key and webhook administration requires Organization Owner or Laboratory Administrator role.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'واجهة API وتكاملات LIMS / ERP و Webhooks' : 'API Keys, Webhooks & OpenAPI Integrations'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            Org: {authUser?.organizationName || authUser?.organizationId} · OpenAPI 3.1.0 · HMAC-SHA256
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold bg-slate-900 dark:bg-blue-700 text-white rounded-md"
          >
            <Code2 className="w-3.5 h-3.5" />
            OpenAPI 3.1 JSON
          </a>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* API Keys & Webhooks Creation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreateKey}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Key className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            {isAr ? 'إصدار مفتاح API مقيد بالنطاق' : 'Create Scoped Organization API Key'}
          </h3>
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder={isAr ? 'اسم التكامل (مثال: LIMS Connector)' : 'Key Label (e.g. LIMS Connector)'}
            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
          />
          <div className="flex flex-wrap gap-2 text-xs">
            {ALL_SCOPES.map((sc) => (
              <label key={sc} className="inline-flex items-center gap-1 font-mono text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedScopes.includes(sc)}
                  onChange={() => toggleScope(sc)}
                />
                {sc}
              </label>
            ))}
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
          >
            {isAr ? 'توليد مفتاح API' : 'Generate API Key'}
          </button>
          {newKeyRaw && (
            <div className="p-3 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] font-mono break-all">
              <div className="font-bold text-amber-900 dark:text-amber-200 mb-1">
                Copy once (hashed server-side, never shown again):
              </div>
              {newKeyRaw}
            </div>
          )}
        </form>

        <form
          onSubmit={handleCreateWebhook}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Webhook className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            {isAr ? 'تسجيل Webhook محمي من SSRF (HTTPS فقط)' : 'Register SSRF-Protected Webhook (HTTPS)'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              placeholder={isAr ? 'اسم الويب هوك' : 'Endpoint Name'}
              className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
            <input
              type="url"
              required
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder="https://hooks.your-lims.org/chromai"
              className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {ALL_EVENTS.map((ev) => (
              <label key={ev} className="inline-flex items-center gap-1 font-mono text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={whEvents.includes(ev)}
                  onChange={() => toggleEvent(ev)}
                />
                {ev}
              </label>
            ))}
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 rounded-md"
          >
            {isAr ? 'تسجيل Webhook' : 'Register Webhook'}
          </button>
          {newWhSecret && (
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono break-all">
              HMAC Signing Secret (copy once): {newWhSecret}
            </div>
          )}
        </form>
      </div>

      {/* Existing Keys & Webhooks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
            {isAr ? 'مفاتيح API النشطة والملغاة' : 'Issued API Keys'}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {keys.length === 0 ? (
              <div className="p-4 text-slate-500">No API keys created yet.</div>
            ) : (
              keys.map((k) => (
                <div key={k.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {k.name} · <span className="font-mono text-slate-500">{k.keyPrefix}…</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {(k.scopes || []).join(', ')} · {k.revokedAt ? 'REVOKED' : 'ACTIVE'}
                    </div>
                  </div>
                  {!k.revokedAt && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeKey(k.id)}
                      className="text-red-600 dark:text-red-400 hover:underline text-xs inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      {isAr ? 'إلغاء' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
            {isAr ? 'نقاط Webhooks المسجلة' : 'Registered Webhook Endpoints'}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {webhooks.length === 0 ? (
              <div className="p-4 text-slate-500">No webhooks configured yet.</div>
            ) : (
              webhooks.map((w) => (
                <div key={w.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{w.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">{w.url}</div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {(w.events || []).join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTestWebhook(w.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded text-[11px]"
                    >
                      <Play className="w-3 h-3" />
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteWebhook(w.id)}
                      className="text-red-600 dark:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Usage & Delivery Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="font-bold">{isAr ? 'سجل استدعاءات REST API v1' : 'Recent REST API v1 Usage Logs'}</div>
          {usageLogs.length === 0 ? (
            <div className="text-slate-500">No API v1 calls logged yet.</div>
          ) : (
            usageLogs.slice(0, 10).map((u) => (
              <div key={u.id} className="font-mono text-[11px] flex justify-between gap-2">
                <span className="truncate">
                  {u.method} {u.path}
                </span>
                <span className="shrink-0 text-slate-500">
                  {u.statusCode} · {u.durationMs}ms
                </span>
              </div>
            ))
          )}
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="font-bold">{isAr ? 'سجل إرسال Webhooks' : 'Recent Webhook Deliveries'}</div>
          {deliveries.length === 0 ? (
            <div className="text-slate-500">No webhook deliveries yet.</div>
          ) : (
            deliveries.slice(0, 10).map((d) => (
              <div key={d.id} className="font-mono text-[11px] flex justify-between gap-2">
                <span>{d.eventType}</span>
                <span className="text-slate-500">
                  {d.deliveryStatus} {d.responseCode ? `(${d.responseCode})` : ''}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
