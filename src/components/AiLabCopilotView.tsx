import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Atom,
  Brain,
  Check,
  CheckCircle2,
  CloudCheck,
  CloudOff,
  Copy,
  Edit3,
  FlaskConical,
  GraduationCap,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Pin,
  RefreshCw,
  Send,
  ShieldCheck,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
  QcEvaluationResult,
  ReplicateStats,
  UnknownQuantResult,
  UnknownSampleEntry,
} from '../engine/types';
import { MethodValidationReport } from '../engine/validationCenterEngine';
import { MolecularCompoundRecord, PeakCompoundLink } from '../engine/molecularTypes';
import { Language } from '../i18n/translations';
import { AiAnalystTutorView } from './AiAnalystTutorView';
import { useCopilotConversation } from '../context/CopilotConversationContext';
import { CopilotMessageRecord } from '../types/copilot';

interface AiLabCopilotViewProps {
  language: Language;
  processed: ProcessedChromatogram;
  instruments: InstrumentProfile[];
  calibration: CalibrationResult | null;
  unknowns: UnknownSampleEntry[];
  unknownResults: UnknownQuantResult[];
  replicateStats: ReplicateStats;
  qcEvaluation: QcEvaluationResult;
  validationReport: MethodValidationReport;
  selectedPeakId: string | null;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  onInspectPeak: (peakId: string) => void;
  onSaveAiSummary?: (summary: string) => void;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  activeCompound?: MolecularCompoundRecord | null;
  peakLinks?: Record<string, PeakCompoundLink>;
  onOpenMolecularExplorer?: () => void;
  variant?: 'page' | 'drawer';
  onExpandToFullPage?: () => void;
  onCloseDrawer?: () => void;
}

export const AiLabCopilotView: React.FC<AiLabCopilotViewProps> = ({
  language,
  processed,
  instruments,
  calibration,
  qcEvaluation,
  selectedPeakId,
  initialPrompt,
  onClearInitialPrompt,
  onInspectPeak,
  onSaveAiSummary,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  onOpenMolecularExplorer,
  variant = 'page',
  onExpandToFullPage,
  onCloseDrawer,
}) => {
  const isAr = language === 'ar';
  const isDrawer = variant === 'drawer';

  const {
    conversations,
    activeConversationId,
    activeConversation,
    activeMessages,
    activePinnedContext,
    liveWorkspaceContext,
    hasWorkspaceContextDrift,
    draftText,
    scrollTop,
    mode,
    isLoadingConversations,
    isLoadingMessages,
    isSending,
    saveState,
    saveError,
    sendError,
    lastSavedAt,
    pendingRetryCount,
    isDemoMode,
    setMode,
    setDraftText,
    setScrollTop,
    clearSendError,
    createConversation,
    selectConversation,
    renameConversation,
    deleteConversation,
    syncPinnedContextWithWorkspace,
    sendQuestion,
    retryPendingSaves,
  } = useCopilotConversation();

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [historyPanelOpen, setHistoryPanelOpen] = useState<boolean>(!isDrawer);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const restoredConvIdRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef<number>(activeMessages.length);

  // Apply initialPrompt passed from peak inspection or quick actions
  useEffect(() => {
    if (initialPrompt) {
      setDraftText(initialPrompt);
      setMode('copilot');
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt, setDraftText, setMode]);

  // Notify parent when latest assistant summary changes (for PDF reports)
  useEffect(() => {
    if (!onSaveAiSummary || activeMessages.length === 0) return;
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      if (activeMessages[i].role === 'assistant' && activeMessages[i].text) {
        onSaveAiSummary(activeMessages[i].text);
        break;
      }
    }
  }, [activeMessages, onSaveAiSummary]);

  // Restore exact scroll position when returning to Copilot or switching conversations
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const key = activeConversationId ?? '__new__';
    if (restoredConvIdRef.current !== key) {
      restoredConvIdRef.current = key;
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollTop;
        }
      });
    }
  }, [activeConversationId, scrollTop, isLoadingMessages]);

  // Scroll smoothly to bottom only when a NEW message is appended
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (activeMessages.length > prevMsgCountRef.current) {
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    }
    prevMsgCountRef.current = activeMessages.length;
  }, [activeMessages.length]);

  const handleCopyResponse = (msg: CopilotMessageRecord) => {
    const s = msg.structured;
    const sections = [
      msg.text,
      s?.measuredValuesUsed?.length
        ? `\nMeasured Values Inspected:\n- ${s.measuredValuesUsed.join('\n- ')}`
        : '',
      s?.possibleCauses?.length
        ? `\nPossible Analytical Causes:\n- ${s.possibleCauses.join('\n- ')}`
        : '',
      s?.verificationExperiments?.length
        ? `\nSuggested Verification Experiments:\n- ${s.verificationExperiments.join('\n- ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(sections).then(() => {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 2000);
    });
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = draftText.trim();
    if (!q || isSending) return;
    await sendQuestion(q);
  };

  const handleStartRename = (id: string, currentTitle: string) => {
    setRenamingId(id);
    setRenameDraft(currentTitle);
    setConfirmDeleteId(null);
  };

  const handleCommitRename = async (id: string) => {
    if (!renameDraft.trim()) return;
    const ok = await renameConversation(id, renameDraft);
    if (ok) {
      setRenamingId(null);
      setRenameDraft('');
    }
  };

  const handleConfirmDelete = async (id: string) => {
    const ok = await deleteConversation(id);
    if (ok) {
      setConfirmDeleteId(null);
    }
  };

  const pinnedChrom = activePinnedContext.chromatogram;
  const pinnedCal = activePinnedContext.calibration;
  const pinnedQc = activePinnedContext.qc;
  const pinnedSpec = activePinnedContext.spectral;
  const pinnedMol = activePinnedContext.molecular;

  const quickPrompts = isAr
    ? [
        'اشرح القمم المكتشفة وجودة الفصل في هذا الكروماتوجرام المثبّت.',
        'ما سبب التذييل أو انخفاض كفاءة الفصل للقمم ذات عدم التماثل المرتفع؟',
        'دقّق منحنى المعايرة وتراكيز العينات المجهولة وحالة ضبط الجودة.',
        ...(pinnedSpec
          ? [`فسّر حزم طيف ${pinnedSpec.technique} المربوط (${pinnedSpec.name}).`]
          : []),
        ...(pinnedMol?.activeCompound
          ? [`فسّر العلاقة بين التركيب الجزيئي لمركب ${pinnedMol.activeCompound.name} وسلوك الاحتجاز الكروماتوجرافي.`]
          : []),
      ]
    : [
        'Explain the detected peaks, resolution, and separation quality in this pinned chromatogram.',
        'Why is peak asymmetry elevated, and what instrument checks should I verify first?',
        'Audit the calibration curve R², unknown concentrations, and active QC status.',
        ...(pinnedSpec
          ? [`Interpret the pinned ${pinnedSpec.technique} spectrum (${pinnedSpec.name}) and top library match.`]
          : []),
        ...(pinnedMol?.activeCompound
          ? [`Explain how ${pinnedMol.activeCompound.name} (${pinnedMol.activeCompound.formula}) structure influences chromatographic retention.`]
          : []),
      ];

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString(isAr ? 'ar-SA' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const saveIndicator = () => {
    if (saveState === 'saving') {
      return (
        <span
          data-testid="copilot-save-status"
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300"
        >
          <Loader2 className="w-3 h-3 animate-spin" />
          {isAr ? 'جاري الحفظ...' : 'Saving...'}
        </span>
      );
    }
    if (saveState === 'error' || pendingRetryCount > 0) {
      return (
        <button
          type="button"
          data-testid="copilot-save-status"
          onClick={() => void retryPendingSaves()}
          title={saveError || undefined}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
        >
          <CloudOff className="w-3 h-3" />
          {isAr ? 'خطأ بالحفظ — إعادة المحاولة' : 'Save Error — Retry'}
        </button>
      );
    }
    return (
      <span
        data-testid="copilot-save-status"
        title={lastSavedAt ? `${isAr ? 'آخر حفظ' : 'Last saved'}: ${formatTimestamp(lastSavedAt)}` : undefined}
        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
      >
        <CloudCheck className="w-3 h-3" />
        {isDemoMode
          ? isAr
            ? 'محفوظ بالجلسة'
            : 'Session Saved'
          : isAr
            ? 'محفوظ بقاعدة البيانات'
            : 'Saved'}
      </span>
    );
  };

  return (
    <div className={isDrawer ? 'flex flex-col h-full min-h-0' : 'space-y-4'}>
      {/* Header Bar */}
      <div
        className={`bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 ${
          isDrawer ? 'px-3.5 py-2.5 border-b shrink-0' : 'border rounded-lg p-4'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
            <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {isAr
                  ? 'المساعد الذكي للمختبر (AI Lab Copilot)'
                  : 'ChromAI Laboratory Copilot'}
              </h2>
              {saveIndicator()}
            </div>
            {!isDrawer && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'محادثات محفوظة وسياق علمي مثبّت لا يُفقد عند التنقل بين وحدات المختبر أو تحديث الصفحة.'
                  : 'Persistent conversations with pinned scientific context preserved across modules, page reloads, and sessions.'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isDrawer && (
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setMode('copilot')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${
                  mode === 'copilot'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                {isAr ? 'المساعد الذكي' : 'Lab Copilot'}
              </button>
              <button
                type="button"
                onClick={() => setMode('tutor')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${
                  mode === 'tutor'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                {isAr ? 'المعلم والاختبارات' : 'Tutor & Quiz'}
              </button>
            </div>
          )}

          {mode === 'copilot' && (
            <>
              <button
                type="button"
                onClick={() => setHistoryPanelOpen((v) => !v)}
                aria-label={isAr ? 'سجل المحادثات' : 'Toggle conversation history'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  historyPanelOpen
                    ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isAr ? `المحادثات (${conversations.length})` : `History (${conversations.length})`}
                </span>
              </button>
              <button
                type="button"
                data-testid="copilot-new-conversation-btn"
                onClick={() => void createConversation()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>{isAr ? 'محادثة جديدة' : 'New Conversation'}</span>
              </button>
            </>
          )}

          {isDrawer && onExpandToFullPage && (
            <button
              type="button"
              onClick={onExpandToFullPage}
              title={isAr ? 'فتح في الصفحة الكاملة' : 'Open full Copilot workspace'}
              aria-label={isAr ? 'فتح في الصفحة الكاملة' : 'Open full Copilot workspace'}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          {isDrawer && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              title={isAr ? 'إغلاق اللوحة' : 'Close Copilot drawer'}
              aria-label={isAr ? 'إغلاق اللوحة' : 'Close Copilot drawer'}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tutor Mode (full-page only) */}
      {!isDrawer && mode === 'tutor' ? (
        <AiAnalystTutorView
          language={language}
          processed={processed}
          instruments={instruments}
          calibration={calibration}
          selectedPeakId={selectedPeakId}
          onInspectPeak={onInspectPeak}
          onSaveAiSummary={onSaveAiSummary}
        />
      ) : (
        <div
          className={
            isDrawer
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50/40 dark:bg-slate-950/40'
              : `grid grid-cols-1 ${
                  historyPanelOpen ? 'xl:grid-cols-12' : 'lg:grid-cols-12'
                } gap-4 items-start`
          }
        >
          {/* Conversation History Sidebar (collapsible in drawer & desktop) */}
          {historyPanelOpen && (
            <aside
              data-testid="copilot-history-sidebar"
              className={
                isDrawer
                  ? 'border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 max-h-48 overflow-y-auto shrink-0 p-2.5 space-y-1.5'
                  : 'xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2.5'
              }
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? 'سجل المحادثات المحفوظة' : 'Saved Conversations'}
                </span>
                {isLoadingConversations && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />}
              </div>

              {conversations.length === 0 ? (
                <div className="p-3 rounded-md border border-dashed border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 text-center">
                  {isAr
                    ? 'لا توجد محادثات سابقة بعد. ابدأ بسؤال أو اضغط "محادثة جديدة".'
                    : 'No saved conversations yet. Send a question or click New Conversation.'}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[460px] overflow-y-auto pe-0.5">
                  {conversations.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const isRenaming = renamingId === conv.id;
                    const isConfirmingDel = confirmDeleteId === conv.id;
                    const pinnedLabel =
                      conv.pinnedContext?.chromatogram?.name ||
                      conv.pinnedContext?.spectral?.name ||
                      null;

                    return (
                      <div
                        key={conv.id}
                        data-testid={`copilot-conv-item-${conv.id}`}
                        className={`rounded-md border p-2 transition-colors ${
                          isActive
                            ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/40'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        {isRenaming ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleCommitRename(conv.id);
                                if (e.key === 'Escape') setRenamingId(null);
                              }}
                              aria-label={isAr ? 'إعادة تسمية المحادثة' : 'Rename conversation'}
                              className="flex-1 min-w-0 px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-blue-400 rounded focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => void handleCommitRename(conv.id)}
                              aria-label={isAr ? 'حفظ الاسم' : 'Save title'}
                              className="p-1 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              aria-label={isAr ? 'إلغاء' : 'Cancel rename'}
                              className="p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={() => void selectConversation(conv.id)}
                                className="flex-1 min-w-0 text-start"
                              >
                                <div className="flex items-center gap-1.5">
                                  {isActive && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span dir="auto" className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {conv.title}
                                  </span>
                                </div>
                                {pinnedLabel && (
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center gap-1">
                                    <Pin className="w-2.5 h-2.5 shrink-0 text-blue-600 dark:text-blue-400" />
                                    <span dir="auto" className="truncate">{pinnedLabel}</span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                                  <span>
                                    {conv.messageCount}{' '}
                                    {isAr ? 'رسائل' : conv.messageCount === 1 ? 'msg' : 'msgs'}
                                  </span>
                                  <span>{formatTimestamp(conv.updatedAt)}</span>
                                </div>
                              </button>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleStartRename(conv.id, conv.title)}
                                  title={isAr ? 'إعادة تسمية' : 'Rename'}
                                  aria-label={isAr ? 'إعادة تسمية المحادثة' : 'Rename conversation'}
                                  className="p-1 text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 rounded"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteId((prev) => (prev === conv.id ? null : conv.id))
                                  }
                                  title={isAr ? 'حذف المحادثة' : 'Delete conversation'}
                                  aria-label={isAr ? 'حذف المحادثة' : 'Delete conversation'}
                                  className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {isConfirmingDel && (
                              <div className="mt-2 pt-2 border-t border-rose-200 dark:border-rose-900 flex items-center justify-between gap-2 text-[10px]">
                                <span className="text-rose-700 dark:text-rose-300 font-medium">
                                  {isAr ? 'تأكيد الحذف النهائي؟' : 'Delete permanently?'}
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleConfirmDelete(conv.id)}
                                    className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                                  >
                                    {isAr ? 'حذف' : 'Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                  >
                                    {isAr ? 'إلغاء' : 'Cancel'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          )}

          {/* Main Conversation + Context Area */}
          <div
            className={
              isDrawer
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : `${historyPanelOpen ? 'xl:col-span-9' : 'lg:col-span-12'} grid grid-cols-1 lg:grid-cols-12 gap-4 items-start`
            }
          >
            {/* Pinned Scientific Context Card (sidebar on full page; compact banner in drawer) */}
            <div
              data-testid="copilot-pinned-context-panel"
              className={
                isDrawer
                  ? 'px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 space-y-2'
                  : 'lg:col-span-4 space-y-3'
              }
            >
              {/* Privacy & AI Consent Gate */}
              {!isDemoMode && (
                <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg p-2.5 text-[11px] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    {isAr ? 'تفويض إرسال البيانات للذكاء الاصطناعي' : 'AI Data-Sharing Authorization'}
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer text-amber-950 dark:text-amber-100">
                    <input
                      type="checkbox"
                      checked={aiDataAuthorized}
                      onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400"
                    />
                    <span>
                      {isAr
                        ? 'أوافق على إرسال ملخصات السياق العلمي المثبّت (بعد إزالة البيانات الشخصية) إلى Gemini.'
                        : 'Authorize sending minimized, PII-redacted pinned scientific context to Gemini.'}
                    </span>
                  </label>
                </div>
              )}

              {/* Pinned Context Summary */}
              <div
                className={
                  isDrawer
                    ? 'text-[11px] space-y-1.5'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5 text-xs'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <Pin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    {isAr ? 'السياق العلمي المثبّت للمحادثة' : 'Pinned Conversation Context'}
                  </span>
                  {activeConversation && (
                    <span className="text-[10px] font-mono text-slate-400">
                      {activeConversation.id.slice(0, 12)}
                    </span>
                  )}
                </div>

                <div className={isDrawer ? 'flex flex-wrap gap-x-3 gap-y-1 text-[11px]' : 'space-y-1.5 text-[11px]'}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">{isAr ? 'الكروماتوجرام:' : 'Chromatogram:'}</span>
                    <span
                      dir="auto"
                      data-testid="copilot-pinned-chrom-name"
                      className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]"
                    >
                      {pinnedChrom ? `${pinnedChrom.name} (${pinnedChrom.peakCount})` : isAr ? 'غير محدد' : 'None'}
                    </span>
                  </div>

                  {!isDrawer && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">{isAr ? 'الجهاز / الكاشف:' : 'Instrument:'}</span>
                        <span className="font-mono text-[10px] text-slate-700 dark:text-slate-300 truncate max-w-[175px]">
                          {pinnedChrom ? `${pinnedChrom.instrument}` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">{isAr ? 'المعايرة:' : 'Calibration:'}</span>
                        <span className="font-mono text-[10px] text-slate-700 dark:text-slate-300">
                          {pinnedCal
                            ? `R²=${pinnedCal.rSquared.toFixed(4)} (${pinnedCal.analyteName})`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">{isAr ? 'ضبط الجودة:' : 'QC Status:'}</span>
                        <span className="font-mono text-[10px] text-slate-700 dark:text-slate-300">
                          {pinnedQc ? `${pinnedQc.status} (${pinnedQc.alertCount} alerts)` : '—'}
                        </span>
                      </div>
                    </>
                  )}

                  {pinnedSpec && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{isAr ? 'الطيف:' : 'Spectrum:'}</span>
                      <span className="font-medium text-indigo-700 dark:text-indigo-300 truncate max-w-[180px]">
                        {pinnedSpec.technique} · {pinnedSpec.name}
                      </span>
                    </div>
                  )}

                  {pinnedMol?.activeCompound && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{isAr ? 'الجزيء:' : 'Molecule:'}</span>
                      <button
                        type="button"
                        onClick={() => onOpenMolecularExplorer?.()}
                        className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-400 hover:underline truncate max-w-[180px]"
                      >
                        <Atom className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {pinnedMol.activeCompound.name} ({pinnedMol.activeCompound.formula})
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Non-destructive Context Drift Notice — NEVER overwrites automatically! */}
                {hasWorkspaceContextDrift && (
                  <div
                    data-testid="copilot-context-drift-banner"
                    className="p-2 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-[11px] space-y-1.5"
                  >
                    <p className="text-blue-900 dark:text-blue-200 leading-snug">
                      {isAr
                        ? `تم الحفاظ على سياق هذه المحادثة كما هو. العينة النشطة حالياً في المنصة: ${liveWorkspaceContext.chromatogram?.name ?? '—'}`
                        : `This conversation keeps its original pinned context. Workspace is now viewing: ${liveWorkspaceContext.chromatogram?.name ?? '—'}`}
                    </p>
                    <button
                      type="button"
                      data-testid="copilot-sync-context-btn"
                      onClick={() => void syncPinnedContextWithWorkspace()}
                      className="inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950 rounded"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {isAr ? 'مزامنة سياق المساحة الحالية يدوياً' : 'Sync Current Workspace Context'}
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Prompts (full-page sidebar) */}
              {!isDrawer && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isAr ? 'أسئلة علمية سريعة' : 'Quick Scientific Prompts'}
                  </div>
                  <div className="space-y-1.5">
                    {quickPrompts.map((p, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void sendQuestion(p)}
                        disabled={isSending}
                        className="w-full text-start px-2.5 py-2 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 dark:hover:border-blue-600 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Chat Thread + Composer */}
            <div
              className={
                isDrawer
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-slate-900'
                  : 'lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col min-h-[540px] max-h-[760px]'
              }
            >
              {/* Active conversation sub-header */}
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
                <div className="min-w-0 flex items-center gap-2">
                  <span
                    dir="auto"
                    data-testid="copilot-active-title"
                    className="font-semibold text-slate-800 dark:text-slate-100 truncate"
                  >
                    {activeConversation?.title ||
                      (isAr ? 'محادثة جديدة مع المساعد الذكي' : 'New Copilot Conversation')}
                  </span>
                  {selectedPeakId && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                      Peak {selectedPeakId}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                  {activeMessages.length} {isAr ? 'رسالة' : activeMessages.length === 1 ? 'message' : 'messages'}
                </span>
              </div>

              {/* Scrollable Messages Viewport */}
              <div
                ref={scrollContainerRef}
                data-testid="copilot-messages-list"
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3"
              >
                {isLoadingMessages ? (
                  <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    {isAr ? 'جاري استعادة المحادثة...' : 'Restoring persisted conversation...'}
                  </div>
                ) : activeMessages.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <div className="w-10 h-10 mx-auto rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center">
                      <Brain className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                    </div>
                    <div className="space-y-1 max-w-md mx-auto">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {isAr
                          ? 'ابدأ محادثة تحليلية مرتبطة بسياق مختبرك'
                          : 'Start a persistent analytical conversation'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isAr
                          ? 'سيتم حفظ رسائلك وسياقك العلمي تلقائياً، ولن تختفي المحادثة عند التنقل بين الأقسام أو تحديث الصفحة.'
                          : 'Your messages and pinned scientific context are saved automatically and stay intact across section navigation and page reloads.'}
                      </p>
                    </div>
                    {isDrawer && (
                      <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                        {quickPrompts.slice(0, 2).map((p, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => void sendQuestion(p)}
                            className="px-2.5 py-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 text-slate-700 dark:text-slate-300 text-start"
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  activeMessages.map((m) => {
                    const s = m.structured;
                    return (
                      <div
                        key={m.id}
                        data-testid={`copilot-msg-${m.role}`}
                        className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {m.role === 'user' ? (
                          <div className="max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs bg-blue-700 text-white space-y-1 shadow-xs">
                            <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                            <div className="flex items-center justify-end gap-2 text-[10px] text-blue-100/80">
                              <span>{formatTimestamp(m.timestamp)}</span>
                              {m.deliveryState === 'saving' && (
                                <span className="inline-flex items-center gap-0.5">
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  {isAr ? 'حفظ...' : 'Saving'}
                                </span>
                              )}
                              {m.deliveryState === 'failed' && (
                                <span className="text-amber-200 font-semibold">
                                  {isAr ? 'بانتظار الإرسال' : 'Retry queued'}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="w-full max-w-[95%] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 p-3.5 text-xs space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                                <Brain className="w-3.5 h-3.5" />
                                <span>{isAr ? 'تفسير المساعد الذكي' : 'ChromAI Copilot'}</span>
                                <span className="text-[10px] font-normal text-slate-400">
                                  {formatTimestamp(m.timestamp)}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {s?.citedPeakIds &&
                                  s.citedPeakIds.map((pid) => (
                                    <button
                                      key={pid}
                                      type="button"
                                      onClick={() => onInspectPeak(pid)}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100"
                                    >
                                      <Target className="w-2.5 h-2.5" />
                                      {pid}
                                    </button>
                                  ))}
                                <button
                                  type="button"
                                  onClick={() => handleCopyResponse(m)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-blue-400"
                                >
                                  {copiedId === m.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-600" />
                                      {isAr ? 'تم النسخ' : 'Copied'}
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      {isAr ? 'نسخ' : 'Copy'}
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                              {m.text}
                            </p>

                            {s?.measuredValuesUsed && s.measuredValuesUsed.length > 0 && (
                              <div>
                                <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                  {isAr ? 'القيم المقاسة والمحسوبة المعتمدة' : 'Measured / Calculated Values Inspected'}
                                </div>
                                <ul className="list-disc ps-5 space-y-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                  {s.measuredValuesUsed.map((v, i) => (
                                    <li key={i}>{v}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {s?.calculationStepsAudited && s.calculationStepsAudited.length > 0 && (
                              <div>
                                <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                  {isAr ? 'تدقيق خطوات الحساب' : 'Calculation Audit'}
                                </div>
                                <ul className="list-disc ps-5 space-y-0.5 text-slate-600 dark:text-slate-300">
                                  {s.calculationStepsAudited.map((v, i) => (
                                    <li key={i}>{v}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {s?.possibleCauses && s.possibleCauses.length > 0 && (
                              <div>
                                <div className="font-semibold text-amber-800 dark:text-amber-300 mb-1">
                                  {isAr ? 'الأسباب التحليلية المحتملة' : 'Possible Analytical Causes (Hypotheses)'}
                                </div>
                                <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                                  {s.possibleCauses.map((v, i) => (
                                    <li key={i}>{v}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {s?.verificationExperiments && s.verificationExperiments.length > 0 && (
                              <div>
                                <div className="font-semibold text-emerald-800 dark:text-emerald-300 mb-1 flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {isAr ? 'تجارب التحقق المقترحة' : 'Suggested Verification Experiments'}
                                </div>
                                <ul className="list-disc ps-5 space-y-0.5 text-slate-700 dark:text-slate-300">
                                  {s.verificationExperiments.map((v, i) => (
                                    <li key={i}>{v}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {s?.confidenceAndUncertainty && (
                              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                <strong>{isAr ? 'الثقة وعدم اليقين:' : 'Confidence & Uncertainty:'}</strong>{' '}
                                {s.confidenceAndUncertainty}
                              </div>
                            )}

                            {s?.suggestedFollowUps && s.suggestedFollowUps.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {s.suggestedFollowUps.map((f, i) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() => void sendQuestion(f)}
                                    className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-slate-600 dark:text-slate-300 text-start"
                                  >
                                    {f}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {isSending && (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                    {isAr
                      ? 'جاري تدقيق السياق العلمي المثبّت وتوليد التفسير...'
                      : 'Auditing pinned scientific context and generating response...'}
                  </div>
                )}

                {sendError && (
                  <div className="p-3 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{sendError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={clearSendError}
                      aria-label="Dismiss error"
                      className="text-rose-500 hover:text-rose-800 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Message Composer */}
              <form
                onSubmit={handleSubmit}
                className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-white dark:bg-slate-900 shrink-0"
              >
                <input
                  type="text"
                  data-testid="copilot-input"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder={
                    isAr
                      ? 'اسأل المساعد الذكي عن القمم، المعايرة، الطيف أو ضبط الجودة...'
                      : 'Ask Copilot about peaks, calibration, spectra, or QC...'
                  }
                  className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-600 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  data-testid="copilot-send-btn"
                  disabled={isSending || !draftText.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {isAr ? 'إرسال' : 'Ask Copilot'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
