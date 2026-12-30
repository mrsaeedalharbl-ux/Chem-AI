import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { Language } from '../i18n/translations';
import { apiFetch, AuthUserProfile } from '../lib/apiClient';
import { ToastVariant } from './ToastContainer';

interface ReviewWorkflowViewProps {
  language: Language;
  authUser: AuthUserProfile | null;
  isDemoMode: boolean;
  onNotify: (variant: ToastVariant, title: string, message?: string) => void;
}

interface ReviewQueueItem {
  id: string;
  name: string;
  sampleId: string;
  technique: string;
  reviewStatus: string;
  currentVersion: number;
  isLocked: boolean;
  updatedAt: string;
}

interface ReviewDetail {
  analysis: ReviewQueueItem;
  stages: string[];
  versions: Array<{
    id: string;
    versionNumber: number;
    stage: string;
    changeReason: string;
    createdByEmail: string;
    approvedByEmail: string;
    approvedAt: string | null;
    internalSignatureHash: string;
    isApprovedLocked: boolean;
    createdAt: string;
  }>;
  events: Array<{
    id: number;
    actorEmail: string;
    actorRole: string;
    fromStage: string;
    toStage: string;
    decision: string;
    comment: string;
    signatureHash: string;
    createdAt: string;
  }>;
  complianceDisclosure: string;
}

const STAGES = [
  'Analyst Processing',
  'Automated Scientific Checks',
  'Reviewer Inspection',
  'QA Review',
  'Final Approval',
  'Report Release',
];

export const ReviewWorkflowView: React.FC<ReviewWorkflowViewProps> = ({
  language,
  authUser,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [targetStage, setTargetStage] = useState<string>('Automated Scientific Checks');
  const [comment, setComment] = useState('');
  const [newVersionReason, setNewVersionReason] = useState('');
  const [loading, setLoading] = useState(false);

  const loadQueue = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/reviews');
      if (res.ok) {
        const d = await res.json();
        const list = (d.items ?? []) as ReviewQueueItem[];
        setItems(list);
        if (list.length > 0 && !selectedId) {
          setSelectedId(list[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, selectedId]);

  const loadDetail = useCallback(
    async (id: string) => {
      if (isDemoMode || !id) return;
      const res = await apiFetch(`/api/reviews/${id}`);
      if (res.ok) {
        const d = (await res.json()) as ReviewDetail;
        setDetail(d);
        const curIdx = STAGES.indexOf(d.analysis.reviewStatus);
        if (curIdx >= 0 && curIdx < STAGES.length - 1) {
          setTargetStage(STAGES[curIdx + 1]);
        }
      }
    },
    [isDemoMode]
  );

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleAdvance = async () => {
    if (!selectedId) return;
    const res = await apiFetch(`/api/reviews/${selectedId}/advance`, {
      method: 'POST',
      body: JSON.stringify({ targetStage, comment }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('warning', isAr ? 'تعذر الانتقال للمرحلة' : 'Stage transition blocked', data.error);
      return;
    }
    setComment('');
    onNotify('success', isAr ? 'تم تحديث مرحلة المراجعة' : 'Review stage advanced', targetStage);
    await loadQueue();
    await loadDetail(selectedId);
  };

  const handleRequestReanalysis = async () => {
    if (!selectedId || comment.trim().length < 4) {
      onNotify('warning', isAr ? 'أدخل تعليقاً يوضح سبب إعادة التحليل' : 'Enter a comment explaining reanalysis');
      return;
    }
    const res = await apiFetch(`/api/reviews/${selectedId}/request-reanalysis`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Failed to request reanalysis');
      return;
    }
    setComment('');
    onNotify('info', isAr ? 'تم إرجاع التحليل لإعادة المعالجة' : 'Reanalysis requested');
    await loadQueue();
    await loadDetail(selectedId);
  };

  const handleCreateNewVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || newVersionReason.trim().length < 5) {
      onNotify('warning', isAr ? 'يجب توثيق سبب التعديل (5 أحرف على الأقل)' : 'Documented change reason required (min 5 chars)');
      return;
    }
    const res = await apiFetch(`/api/reviews/${selectedId}/new-version`, {
      method: 'POST',
      body: JSON.stringify({ changeReason: newVersionReason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      onNotify('error', data.error || 'Could not create new version');
      return;
    }
    setNewVersionReason('');
    onNotify(
      'success',
      isAr ? 'تم إنشاء إصدار جديد قابل للتعديل' : `Created unlocked version v${data.version?.versionNumber}`
    );
    await loadQueue();
    await loadDetail(selectedId);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            {isAr ? 'سير عمل المراجعة والاعتماد العلمي (6 مراحل)' : 'Scientific Review & Approval Workflow'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'فحص القمم والنتائج الكمية وضبط الجودة، مع قفل غير قابل للتعديل للإصدارات المعتمدة وتوقيع داخلي موثق.'
              : '6-stage scientific sign-off with immutable approved versions, mandatory change reasons for new revisions, and internal SHA-256 traceability signatures.'}
          </p>
        </div>
        {!isDemoMode && (
          <button
            type="button"
            onClick={() => void loadQueue()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        )}
      </div>

      {/* Honest Compliance Disclosure */}
      <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {isAr ? 'إفصاح التوقيع الداخلي: ' : 'Internal Approval Signature Notice: '}
        </span>
        {isAr
          ? 'توثق الموافقات الداخلية هوية المستخدم المصادق عليه ودوره والوقت UTC وبصمة SHA-256 للتتبع المخبري الداخلي، ولا تُعد اعتماداً تنظيمياً وفق FDA 21 CFR Part 11 أو ISO/IEC 17025.'
          : 'Documented internal approval signatures record authenticated user identity, role, UTC timestamp, and SHA-256 hash for internal laboratory traceability. They do NOT represent formal FDA 21 CFR Part 11 or ISO/IEC 17025 regulatory certification.'}
      </div>

      {isDemoMode ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                [Synthetic] GC-2030 Standard Hydrocarbon Mix · v1
              </div>
              <div className="text-xs font-mono text-slate-500">
                Sample SYN-GC-001 · Stage: QA Review · Automated Scientific Checks: Passed
              </div>
            </div>
            <span className="text-xs font-mono text-blue-700 dark:text-blue-400">
              Synthetic Workflow Preview
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            {STAGES.map((st, idx) => (
              <div
                key={st}
                className={`p-2.5 rounded border text-xs ${
                  idx <= 3
                    ? 'border-blue-600/40 bg-blue-50/50 dark:bg-blue-950/20 text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500'
                }`}
              >
                <div className="font-mono text-[10px]">0{idx + 1}</div>
                <div className="font-medium mt-0.5">{st}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
              {isAr ? 'التحليلات المحفوظة للمراجعة' : 'Saved Analyses in Workspace'}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {items.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  {isAr
                    ? 'احفظ تحليلاً من عارض الكروماتوجرام لبدء سير عمل المراجعة والاعتماد.'
                    : 'Save a run from the Chromatogram Viewer to start the 6-stage review workflow.'}
                </div>
              ) : (
                items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-start p-3.5 text-xs transition-colors ${
                      selectedId === item.id
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                      {item.isLocked && <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                      {item.sampleId || item.technique} · v{item.currentVersion} · {item.reviewStatus}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right Inspection & Approval Detail */}
          <div className="lg:col-span-8 space-y-5">
            {!detail ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs text-slate-500">
                {isAr ? 'اختر تحليلاً من القائمة لعرض سجل الإصدارات والمراجعة.' : 'Select a saved analysis to inspect versions and review stages.'}
              </div>
            ) : (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                        {detail.analysis.name}
                      </h3>
                      <div className="text-xs font-mono text-slate-500">
                        v{detail.analysis.currentVersion} · {detail.analysis.technique} · Status:{' '}
                        <span className="text-blue-700 dark:text-blue-400 font-semibold">
                          {detail.analysis.reviewStatus}
                        </span>
                      </div>
                    </div>
                    {detail.analysis.isLocked && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        <Lock className="w-3.5 h-3.5" />
                        {isAr ? 'إصدار معتمد مقفل (غير قابل للتعديل)' : 'APPROVED & IMMUTABLY LOCKED'}
                      </div>
                    )}
                  </div>

                  {/* 6-Stage Progress */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {STAGES.map((st, idx) => {
                      const activeIdx = STAGES.indexOf(detail.analysis.reviewStatus);
                      const completed = activeIdx >= idx;
                      return (
                        <div
                          key={st}
                          className={`p-2 rounded border text-[11px] ${
                            completed
                              ? 'border-blue-600/40 bg-blue-50/50 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500'
                          }`}
                        >
                          <div className="font-mono text-[10px]">0{idx + 1}</div>
                          <div className="font-medium leading-tight mt-0.5">{st}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Action Controls */}
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <select
                        value={targetStage}
                        onChange={(e) => setTargetStage(e.target.value)}
                        className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder={isAr ? 'ملاحظات المراجع / سبب القرار...' : 'Reviewer inspection comment...'}
                        className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleAdvance()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isAr ? 'اعتماد والانتقال للمرحلة' : `Advance to ${targetStage}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRequestReanalysis()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-md"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {isAr ? 'طلب إعادة تحليل' : 'Request Reanalysis'}
                      </button>
                    </div>
                    {!authUser?.permissions.canReviewApproveRuns && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400">
                        {isAr
                          ? 'ملاحظة: مراحل فحص المراجع وQA والاعتماد النهائي تتطلب صلاحية Reviewer أو QA Manager أو Admin.'
                          : 'Note: Reviewer Inspection, QA Review, and Final Approval require Reviewer, QA Manager, or Admin role.'}
                      </div>
                    )}
                  </div>

                  {/* Create New Documented Version */}
                  <form
                    onSubmit={handleCreateNewVersion}
                    className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2"
                  >
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      {isAr ? 'إنشاء إصدار جديد موثق (بعد القفل)' : 'Create New Revision (Mandatory Change Reason)'}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={newVersionReason}
                        onChange={(e) => setNewVersionReason(e.target.value)}
                        placeholder={
                          isAr
                            ? 'سبب التعديل الموثق (مثال: إعادة تكامل القمة P2)...'
                            : 'Documented change reason (e.g. re-integrated tailing peak P2)...'
                        }
                        className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 rounded-md"
                      >
                        {isAr ? 'إنشاء إصدار جديد' : 'Create v' + (detail.analysis.currentVersion + 1)}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Version & Signature History */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    {isAr ? 'سجل الإصدارات والتوقيعات الداخلية' : 'Version History & Internal Approval Signatures'}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {detail.versions.map((v) => (
                      <div key={v.id} className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            v{v.versionNumber} · {v.stage}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {v.isApprovedLocked ? 'LOCKED' : 'OPEN'}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          Reason: {v.changeReason} · Created by {v.createdByEmail}
                        </div>
                        {v.internalSignatureHash && (
                          <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 break-all">
                            Signed by {v.approvedByEmail} · SHA-256: {v.internalSignatureHash.slice(0, 32)}…
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
