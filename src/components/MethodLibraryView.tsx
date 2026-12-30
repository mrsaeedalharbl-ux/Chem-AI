import React, { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Copy,
  Edit3,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface MethodLibraryViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface MethodRecord {
  id: string;
  methodCode: string;
  name: string;
  technique: string;
  analyticalTarget: string;
  sampleType: string;
  provenance: string;
  verificationState: string;
  approvalStatus: string;
  currentVersion: number;
  approvedByEmail: string;
  conditionsJson: Record<string, unknown>;
  acceptanceLimitsJson: Record<string, unknown>;
  updatedAt: string;
}

interface MethodTemplate {
  templateId: string;
  name: string;
  technique: string;
  analyticalTarget: string;
  sampleType: string;
  provenance: string;
  conditions: Record<string, unknown>;
  columnsReagents: Record<string, unknown>;
  wavelengths: string[];
  acceptanceLimits: Record<string, unknown>;
  samplePrepSteps: string[];
  qcRequirements: Record<string, unknown>;
}

const TECHNIQUES = ['All', 'HPLC', 'UHPLC', 'GC', 'GC-MS', 'IC', 'UV-Vis', 'FTIR', 'Raman'];

export const MethodLibraryView: React.FC<MethodLibraryViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [methods, setMethods] = useState<MethodRecord[]>([]);
  const [templates, setTemplates] = useState<MethodTemplate[]>([]);
  const [filterTech, setFilterTech] = useState('All');
  const [loading, setLoading] = useState(false);

  // Create Form
  const [name, setName] = useState('');
  const [technique, setTechnique] = useState('HPLC');
  const [target, setTarget] = useState('');
  const [sampleType, setSampleType] = useState('Liquid Extract');
  const [provenance, setProvenance] = useState<'User-Created Method' | 'Published Reference Method'>(
    'User-Created Method'
  );
  const [mobilePhaseOrCarrier, setMobilePhaseOrCarrier] = useState('ACN:H2O (40:60)');
  const [minRs, setMinRs] = useState('2.0');

  // Revision modal state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editChangeSummary, setEditChangeSummary] = useState('');
  const [editTarget, setEditTarget] = useState('');

  const loadLibrary = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    try {
      const q = filterTech !== 'All' ? `?technique=${encodeURIComponent(filterTech)}` : '';
      const [mRes, tRes] = await Promise.all([
        apiFetch(`/api/methods${q}`),
        apiFetch('/api/methods/templates'),
      ]);
      if (mRes.ok) {
        const d = await mRes.json();
        setMethods(d.methods ?? []);
      }
      if (tRes.ok) {
        const d = await tRes.json();
        setTemplates(d.templates ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, filterTech]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleCreateMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) return;
    const res = await apiFetch('/api/methods', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        technique,
        analyticalTarget: target.trim(),
        sampleType: sampleType.trim(),
        provenance,
        conditions: { primaryCondition: mobilePhaseOrCarrier },
        acceptanceLimits: { minResolutionRs: Number(minRs) || 2.0 },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Failed to create method');
      return;
    }
    setName('');
    setTarget('');
    onNotify(
      'success',
      isAr ? 'تمت إضافة الطريقة (غير متحقق منها افتراضياً)' : 'Method created as Unverified Draft',
      data.method?.methodCode
    );
    await loadLibrary();
  };

  const handleUseTemplate = async (tpl: MethodTemplate) => {
    const res = await apiFetch('/api/methods', {
      method: 'POST',
      body: JSON.stringify({
        name: tpl.name,
        technique: tpl.technique,
        analyticalTarget: tpl.analyticalTarget,
        sampleType: tpl.sampleType,
        provenance: tpl.provenance,
        conditions: tpl.conditions,
        columnsReagents: tpl.columnsReagents,
        wavelengths: tpl.wavelengths,
        acceptanceLimits: tpl.acceptanceLimits,
        samplePrepSteps: tpl.samplePrepSteps,
        qcRequirements: tpl.qcRequirements,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Could not import template');
      return;
    }
    onNotify('success', isAr ? 'تم استيراد القالب كمسودة غير محققة' : 'Template imported as Unverified Draft', data.method?.methodCode);
    await loadLibrary();
  };

  const handleDuplicate = async (id: string) => {
    const res = await apiFetch(`/api/methods/${id}/duplicate`, { method: 'POST' });
    if (res.ok) {
      onNotify('success', isAr ? 'تم نسخ الطريقة إلى مسودة جديدة' : 'Method duplicated as Unverified Draft');
      await loadLibrary();
    }
  };

  const handleSaveRevision = async (id: string) => {
    const res = await apiFetch(`/api/methods/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        analyticalTarget: editTarget,
        changeSummary: editChangeSummary.trim() || 'Updated analytical parameters',
      }),
    });
    if (res.ok) {
      setEditingId(null);
      setEditChangeSummary('');
      onNotify('success', isAr ? 'تم حفظ إصدار جديد للطريقة' : 'Method revision saved');
      await loadLibrary();
    }
  };

  const handleApproveVerify = async (id: string) => {
    const res = await apiFetch(`/api/methods/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        verificationState: 'Verified Method',
        approvalStatus: 'Approved',
        note: 'Verified and approved by authorized QA reviewer',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('warning', isAr ? 'يتطلب اعتماد الطريقة صلاحية QA/Admin' : 'QA Manager or Admin role required', data.error);
      return;
    }
    onNotify('success', isAr ? 'تم التحقق واعتماد الطريقة' : 'Method marked Verified & Approved');
    await loadLibrary();
  };

  const demoMethods: MethodRecord[] = [
    {
      id: 'demo-m1',
      methodCode: 'HPLC-C18-01',
      name: '[Synthetic] Reverse-Phase HPLC Assay (C18)',
      technique: 'HPLC',
      analyticalTarget: 'Caffeine & Phenolic Standards',
      sampleType: 'Aqueous Extract',
      provenance: 'Published Reference Method',
      verificationState: 'Verified Method',
      approvalStatus: 'Approved',
      currentVersion: 2,
      approvedByEmail: 'qa-manager@example.org',
      conditionsJson: { mobilePhase: 'ACN : 0.1% H3PO4 (35:65)', flowRateMlMin: 1.0 },
      acceptanceLimitsJson: { minResolutionRs: 2.0, maxTailingTf: 1.5 },
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'demo-m2',
      methodCode: 'GC-FID-04',
      name: '[Synthetic] Capillary GC Residual Solvents',
      technique: 'GC',
      analyticalTarget: 'Ethanol, Methanol, Acetone',
      sampleType: 'Headspace Vial',
      provenance: 'User-Created Method',
      verificationState: 'Unverified Method',
      approvalStatus: 'Draft',
      currentVersion: 1,
      approvedByEmail: '',
      conditionsJson: { carrierGas: 'Helium 1.5 mL/min', ovenProgram: '40C -> 240C' },
      acceptanceLimitsJson: { minResolutionRs: 1.5 },
      updatedAt: new Date().toISOString(),
    },
  ];

  const list = isDemoMode
    ? demoMethods.filter((m) => filterTech === 'All' || m.technique === filterTech)
    : methods;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'مكتبة الطرق التحليلية المركزية' : 'Analytical Method Library'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'إدارة طرق HPLC و UHPLC و GC و GC-MS و IC و UV-Vis و FTIR و Raman مع الإصدارات والموافقة والتمييز العلمي الصارم.'
              : 'Versioned SOP repository across HPLC, UHPLC, GC, GC-MS, IC, UV-Vis, FTIR, and Raman with explicit provenance and verification states.'}
          </p>
        </div>
        {!isDemoMode && (
          <button
            type="button"
            onClick={() => void loadLibrary()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        )}
      </div>

      {/* Scientific Classification Rule Banner */}
      <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {isAr ? 'قاعدة التحقق العلمي: ' : 'Scientific Verification Rule: '}
        </span>
        {isAr
          ? 'تُضاف جميع الطرق الجديدة تلقائياً كـ "Unverified Method / Draft" ولا تُصنف "Verified Method" إلا بعد مراجعة واعتماد صريح من مسؤول الجودة QA أو مدير المختبر.'
          : 'All newly created or duplicated methods default to "Unverified Method / Draft". Verification requires explicit QA Manager or Laboratory Administrator approval.'}
      </div>

      {/* Technique Filters */}
      <div className="flex flex-wrap gap-1.5">
        {TECHNIQUES.map((tech) => (
          <button
            key={tech}
            type="button"
            onClick={() => setFilterTech(tech)}
            className={`px-3 py-1 text-xs font-mono rounded-md border transition-colors ${
              filterTech === tech
                ? 'bg-slate-900 dark:bg-blue-700 text-white border-transparent'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
            }`}
          >
            {tech}
          </button>
        ))}
      </div>

      {/* Create New Method + Reference Templates */}
      {!isDemoMode && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateMethod}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'إنشاء طريقة تحليلية جديدة' : 'Register New Analytical Method'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                minLength={3}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isAr ? 'اسم الطريقة التحليلية' : 'Method Name'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <select
                value={technique}
                onChange={(e) => setTechnique(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                {TECHNIQUES.filter((t) => t !== 'All').map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={isAr ? 'المركب المستهدف' : 'Analytical Target'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                value={sampleType}
                onChange={(e) => setSampleType(e.target.value)}
                placeholder={isAr ? 'نوع العينة' : 'Sample Matrix / Type'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <select
                value={provenance}
                onChange={(e) =>
                  setProvenance(
                    e.target.value as 'User-Created Method' | 'Published Reference Method'
                  )
                }
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="User-Created Method">User-Created Method</option>
                <option value="Published Reference Method">Published Reference Method</option>
              </select>
              <input
                type="text"
                value={mobilePhaseOrCarrier}
                onChange={(e) => setMobilePhaseOrCarrier(e.target.value)}
                placeholder={isAr ? 'الطور المتحرك / الغاز الحامل' : 'Mobile Phase / Carrier'}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Min Rs:</span>
                <input
                  type="number"
                  step="0.1"
                  value={minRs}
                  onChange={(e) => setMinRs(e.target.value)}
                  className="w-20 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                {isAr ? 'حفظ الطريقة كمسودة' : 'Create Method (Unverified Draft)'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              {isAr ? 'قوالب طرق مرجعية جاهزة' : 'Starter Method Templates'}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {templates.map((tpl) => (
                <div key={tpl.templateId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {tpl.technique} · {tpl.provenance}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleUseTemplate(tpl)}
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded shrink-0"
                  >
                    {isAr ? 'استيراد' : 'Use Template'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Methods Repository List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'الطرق المسجلة في المؤسسة' : 'Organization Analytical Methods'}
          </h3>
          <span className="text-xs font-mono text-slate-500">{list.length} methods</span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              {isAr ? 'لا توجد طرق تحليلية مسجلة لهذا الفلتر بعد.' : 'No analytical methods registered for this filter yet.'}
            </div>
          ) : (
            list.map((m) => (
              <div key={m.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      <span className="font-mono text-blue-700 dark:text-blue-400">{m.methodCode}</span> ·{' '}
                      {m.name}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {m.technique} · v{m.currentVersion} · {m.provenance} ·{' '}
                      <span
                        className={
                          m.verificationState === 'Verified Method'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-amber-700 dark:text-amber-400 font-semibold'
                        }
                      >
                        {m.verificationState}
                      </span>{' '}
                      · {m.approvalStatus}
                    </div>
                    {m.analyticalTarget && (
                      <div className="text-slate-600 dark:text-slate-300 mt-1">
                        Target: {m.analyticalTarget} · Matrix: {m.sampleType}
                      </div>
                    )}
                  </div>
                  {!isDemoMode && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(m.id);
                          setEditTarget(m.analyticalTarget);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded"
                      >
                        <Edit3 className="w-3 h-3" />
                        {isAr ? 'إصدار جديد' : 'New Version'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(m.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded"
                      >
                        <Copy className="w-3 h-3" />
                        {isAr ? 'نسخ' : 'Duplicate'}
                      </button>
                      {authUser?.permissions.canApproveMethods &&
                        m.verificationState !== 'Verified Method' && (
                          <button
                            type="button"
                            onClick={() => void handleApproveVerify(m.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {isAr ? 'تحقق واعتماد QA' : 'Verify & Approve'}
                          </button>
                        )}
                    </div>
                  )}
                </div>

                {editingId === m.id && (
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editTarget}
                      onChange={(e) => setEditTarget(e.target.value)}
                      placeholder="Updated target"
                      className="px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <input
                      type="text"
                      value={editChangeSummary}
                      onChange={(e) => setEditChangeSummary(e.target.value)}
                      placeholder={isAr ? 'ملخص التغيير...' : 'Change summary for audit history...'}
                      className="flex-1 min-w-[180px] px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveRevision(m.id)}
                      className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 rounded"
                    >
                      {isAr ? 'حفظ v' + (m.currentVersion + 1) : 'Save v' + (m.currentVersion + 1)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2 py-1 text-xs text-slate-500"
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
