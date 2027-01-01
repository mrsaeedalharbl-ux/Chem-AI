import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  CopilotConversationDetail,
  CopilotConversationSummary,
  CopilotMessageRecord,
  CopilotSaveState,
  CopilotStructuredData,
  PinnedLabContext,
} from '../types/copilot';
import { Language } from '../i18n/translations';

interface PendingMessageRetry {
  conversationId: string;
  clientMessageId: string;
  role: 'user' | 'assistant';
  text: string;
  structured?: CopilotStructuredData | null;
  contextSnapshotRef?: string | null;
}

interface DemoStoragePayload {
  activeConversationId: string | null;
  conversations: CopilotConversationSummary[];
  messagesByConversation: Record<string, CopilotMessageRecord[]>;
  draftByConversation: Record<string, string>;
}

const DEMO_STORAGE_KEY = 'chromai_demo_copilot_conversations_v1';

function makeClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getActiveConvPointerKey(userId: number, workspaceId: string): string {
  return `chromai_copilot_active_conv_${userId}_${workspaceId}`;
}

function getDraftStorageKey(userId: number | 'demo', workspaceId: string): string {
  return `chromai_copilot_drafts_${userId}_${workspaceId}`;
}

function getPendingQueueKey(userId: number, workspaceId: string): string {
  return `chromai_copilot_pending_${userId}_${workspaceId}`;
}

function safeReadJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export interface CopilotConversationContextValue {
  conversations: CopilotConversationSummary[];
  activeConversationId: string | null;
  activeConversation: CopilotConversationSummary | null;
  activeMessages: CopilotMessageRecord[];
  activePinnedContext: PinnedLabContext;
  liveWorkspaceContext: PinnedLabContext;
  hasWorkspaceContextDrift: boolean;
  draftText: string;
  scrollTop: number;
  mode: 'copilot' | 'tutor';
  drawerOpen: boolean;
  isLoadingConversations: boolean;
  isLoadingMessages: boolean;
  isSending: boolean;
  saveState: CopilotSaveState;
  saveError: string | null;
  sendError: string | null;
  lastSavedAt: string | null;
  pendingRetryCount: number;
  isDemoMode: boolean;

  setMode: (mode: 'copilot' | 'tutor') => void;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  setDraftText: (text: string) => void;
  setScrollTop: (top: number) => void;
  clearSendError: () => void;

  createConversation: (opts?: { title?: string }) => Promise<CopilotConversationSummary | null>;
  selectConversation: (conversationId: string) => Promise<void>;
  renameConversation: (conversationId: string, newTitle: string) => Promise<boolean>;
  deleteConversation: (conversationId: string) => Promise<boolean>;
  syncPinnedContextWithWorkspace: () => Promise<boolean>;
  sendQuestion: (questionText: string) => Promise<void>;
  retryPendingSaves: () => Promise<void>;
  refreshConversations: () => Promise<void>;
}

const CopilotConversationContext = createContext<CopilotConversationContextValue | null>(null);

export interface CopilotConversationProviderProps {
  children: React.ReactNode;
  authUser: { id: number; email: string; workspaceId: string } | null;
  isDemoMode: boolean;
  language: Language;
  aiDataAuthorized: boolean;
  liveWorkspaceContext: PinnedLabContext;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export const CopilotConversationProvider: React.FC<CopilotConversationProviderProps> = ({
  children,
  authUser,
  isDemoMode,
  language,
  aiDataAuthorized,
  liveWorkspaceContext,
  onNotify,
}) => {
  const isAuthenticated = Boolean(authUser && !isDemoMode);
  const scopeKey = isAuthenticated
    ? `auth:${authUser!.id}:${authUser!.workspaceId}`
    : isDemoMode
      ? 'demo'
      : 'guest';

  const [conversations, setConversations] = useState<CopilotConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messagesByConversation, setMessagesByConversation] = useState<
    Record<string, CopilotMessageRecord[]>
  >({});
  const [draftByConversation, setDraftByConversation] = useState<Record<string, string>>({});
  const [scrollTopByConversation, setScrollTopByConversation] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<'copilot' | 'tutor'>('copilot');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  const [isLoadingConversations, setIsLoadingConversations] = useState<boolean>(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<CopilotSaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [pendingQueue, setPendingQueue] = useState<PendingMessageRetry[]>([]);

  const loadedConvIdsRef = useRef<Set<string>>(new Set());
  const prevScopeKeyRef = useRef<string>('');
  const hydratedScopeRef = useRef<string>('');
  const liveContextRef = useRef<PinnedLabContext>(liveWorkspaceContext);
  liveContextRef.current = liveWorkspaceContext;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConversation[activeConversationId] ?? [] : []),
    [activeConversationId, messagesByConversation]
  );

  // CRITICAL: Conversation uses its own pinned scientific context once created;
  // navigating to another section or selecting another sample NEVER overwrites it automatically.
  const activePinnedContext = useMemo(
    () => activeConversation?.pinnedContext ?? liveWorkspaceContext,
    [activeConversation, liveWorkspaceContext]
  );

  const hasWorkspaceContextDrift = useMemo(() => {
    if (!activeConversation) return false;
    const pinned = activeConversation.pinnedContext;
    const pinnedChromId = pinned.chromatogram?.id ?? null;
    const liveChromId = liveWorkspaceContext.chromatogram?.id ?? null;
    const pinnedSpecId = pinned.spectral?.spectrumId ?? null;
    const liveSpecId = liveWorkspaceContext.spectral?.spectrumId ?? null;
    const pinnedCompName = pinned.molecular?.activeCompound?.name ?? null;
    const liveCompName = liveWorkspaceContext.molecular?.activeCompound?.name ?? null;
    return (
      pinnedChromId !== liveChromId ||
      (liveSpecId !== null && pinnedSpecId !== liveSpecId) ||
      (liveCompName !== null && pinnedCompName !== liveCompName)
    );
  }, [activeConversation, liveWorkspaceContext]);

  const draftKey = activeConversationId ?? '__new__';
  const draftText = draftByConversation[draftKey] ?? '';
  const scrollTop = scrollTopByConversation[draftKey] ?? 0;

  // Persist demo conversations to sessionStorage ONLY after current scope has hydrated
  useEffect(() => {
    if (!isDemoMode || hydratedScopeRef.current !== scopeKey) return;
    const payload: DemoStoragePayload = {
      activeConversationId,
      conversations,
      messagesByConversation,
      draftByConversation,
    };
    safeWriteJson(window.sessionStorage, DEMO_STORAGE_KEY, payload);
  }, [isDemoMode, scopeKey, activeConversationId, conversations, messagesByConversation, draftByConversation]);

  // Persist drafts lightly in sessionStorage for authenticated users ONLY after hydration
  useEffect(() => {
    if (!isAuthenticated || !authUser || hydratedScopeRef.current !== scopeKey) return;
    safeWriteJson(
      window.sessionStorage,
      getDraftStorageKey(authUser.id, authUser.workspaceId),
      draftByConversation
    );
  }, [isAuthenticated, authUser, scopeKey, draftByConversation]);

  // Persist active conversation pointer in localStorage (scoped by userId + workspaceId)
  useEffect(() => {
    if (!isAuthenticated || !authUser || !activeConversationId) return;
    try {
      window.localStorage.setItem(
        getActiveConvPointerKey(authUser.id, authUser.workspaceId),
        activeConversationId
      );
    } catch {
      // Ignore storage errors
    }
  }, [isAuthenticated, authUser, activeConversationId]);

  const loadConversationDetail = useCallback(
    async (convId: string, force = false) => {
      if (!isAuthenticated) return;
      if (!force && loadedConvIdsRef.current.has(convId)) return;

      setIsLoadingMessages(true);
      try {
        const res = await apiFetch(`/api/copilot/conversations/${encodeURIComponent(convId)}`);
        const data = (await res.json()) as { conversation?: CopilotConversationDetail; error?: string };
        if (!res.ok || !data.conversation) {
          throw new Error(data.error || 'Failed to load conversation messages.');
        }
        const detail = data.conversation;
        loadedConvIdsRef.current.add(convId);
        setMessagesByConversation((prev) => ({
          ...prev,
          [convId]: detail.messages ?? [],
        }));
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? {
                  id: detail.id,
                  title: detail.title,
                  status: detail.status,
                  language: detail.language,
                  pinnedContext: detail.pinnedContext,
                  messageCount: detail.messageCount,
                  lastMessagePreview: detail.lastMessagePreview,
                  createdAt: detail.createdAt,
                  updatedAt: detail.updatedAt,
                }
              : c
          )
        );
        setSaveState('saved');
        setSaveError(null);
      } catch (err) {
        setSaveState('error');
        setSaveError(err instanceof Error ? err.message : 'Failed to load conversation history.');
      } finally {
        setIsLoadingMessages(false);
      }
    },
    [isAuthenticated]
  );

  const refreshConversations = useCallback(async () => {
    if (!isAuthenticated || !authUser) return;
    setIsLoadingConversations(true);
    try {
      const res = await apiFetch('/api/copilot/conversations');
      const data = (await res.json()) as {
        conversations?: CopilotConversationSummary[];
        activeConversationId?: string | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load conversations.');
      }
      const list = Array.isArray(data.conversations) ? data.conversations : [];
      setConversations(list);

      // Determine best conversation to restore: saved pointer -> current active -> server latest
      let savedPointer: string | null = null;
      try {
        savedPointer = window.localStorage.getItem(
          getActiveConvPointerKey(authUser.id, authUser.workspaceId)
        );
      } catch {
        savedPointer = null;
      }

      const preferredId =
        (savedPointer && list.some((c) => c.id === savedPointer) ? savedPointer : null) ||
        (activeConversationId && list.some((c) => c.id === activeConversationId)
          ? activeConversationId
          : null) ||
        data.activeConversationId ||
        list[0]?.id ||
        null;

      setActiveConversationId(preferredId);
      if (preferredId) {
        await loadConversationDetail(preferredId, true);
      }
      setSaveState(list.length > 0 ? 'saved' : 'idle');
      setSaveError(null);
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : 'Could not synchronize Copilot history.');
    } finally {
      setIsLoadingConversations(false);
    }
  }, [isAuthenticated, authUser, activeConversationId, loadConversationDetail]);

  // Scope lifecycle: load on login / demo init; wipe completely on logout / user switch
  useEffect(() => {
    if (prevScopeKeyRef.current === scopeKey) return;
    prevScopeKeyRef.current = scopeKey;
    loadedConvIdsRef.current.clear();
    setSendError(null);
    setSaveError(null);

    if (scopeKey === 'guest') {
      // Strict privacy hygiene on sign-out: wipe all conversation memory immediately
      setConversations([]);
      setActiveConversationId(null);
      setMessagesByConversation({});
      setDraftByConversation({});
      setScrollTopByConversation({});
      setPendingQueue([]);
      setDrawerOpen(false);
      setSaveState('idle');
      return;
    }

    if (isDemoMode) {
      const saved = safeReadJson<DemoStoragePayload>(window.sessionStorage, DEMO_STORAGE_KEY);
      if (saved && Array.isArray(saved.conversations)) {
        setConversations(saved.conversations);
        setActiveConversationId(saved.activeConversationId ?? saved.conversations[0]?.id ?? null);
        setMessagesByConversation(saved.messagesByConversation ?? {});
        setDraftByConversation(saved.draftByConversation ?? {});
      } else {
        setConversations([]);
        setActiveConversationId(null);
        setMessagesByConversation({});
        setDraftByConversation({});
      }
      setPendingQueue([]);
      setSaveState('saved');
      hydratedScopeRef.current = scopeKey;
      return;
    }

    if (isAuthenticated && authUser) {
      const savedDrafts = safeReadJson<Record<string, string>>(
        window.sessionStorage,
        getDraftStorageKey(authUser.id, authUser.workspaceId)
      );
      setDraftByConversation(savedDrafts ?? {});
      const savedQueue = safeReadJson<PendingMessageRetry[]>(
        window.sessionStorage,
        getPendingQueueKey(authUser.id, authUser.workspaceId)
      );
      setPendingQueue(Array.isArray(savedQueue) ? savedQueue : []);
      hydratedScopeRef.current = scopeKey;
      void refreshConversations();
    }
  }, [scopeKey, isDemoMode, isAuthenticated, authUser, refreshConversations]);

  // Retry queue flush helper (idempotent via clientMessageId)
  const retryPendingSaves = useCallback(async () => {
    if (!isAuthenticated || !authUser || pendingQueue.length === 0) return;
    setSaveState('saving');
    setSaveError(null);
    const remaining: PendingMessageRetry[] = [];

    for (const item of pendingQueue) {
      try {
        const res = await apiFetch(
          `/api/copilot/conversations/${encodeURIComponent(item.conversationId)}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              role: item.role,
              text: item.text,
              clientMessageId: item.clientMessageId,
              structured: item.structured ?? null,
              contextSnapshotRef: item.contextSnapshotRef ?? null,
            }),
          }
        );
        const data = (await res.json()) as {
          message?: CopilotMessageRecord;
          conversation?: CopilotConversationSummary;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Retry failed');

        if (data.message) {
          setMessagesByConversation((prev) => ({
            ...prev,
            [item.conversationId]: (prev[item.conversationId] ?? []).map((m) =>
              m.clientMessageId === item.clientMessageId
                ? { ...data.message!, deliveryState: 'saved' }
                : m
            ),
          }));
        }
        if (data.conversation) {
          setConversations((prev) =>
            prev.map((c) => (c.id === data.conversation!.id ? data.conversation! : c))
          );
        }
      } catch {
        remaining.push(item);
      }
    }

    setPendingQueue(remaining);
    safeWriteJson(window.sessionStorage, getPendingQueueKey(authUser.id, authUser.workspaceId), remaining);
    if (remaining.length === 0) {
      setSaveState('saved');
      setLastSavedAt(new Date().toISOString());
      setSaveError(null);
    } else {
      setSaveState('error');
      setSaveError(
        language === 'ar'
          ? 'تعذر حفظ بعض الرسائل بسبب انقطاع الاتصال. يمكنك إعادة المحاولة.'
          : 'Some messages could not be synced due to a network error. Click Retry.'
      );
    }
  }, [isAuthenticated, authUser, pendingQueue, language]);

  // Automatically flush pending saves when browser regains connectivity
  useEffect(() => {
    const handleOnline = () => {
      if (pendingQueue.length > 0) {
        void retryPendingSaves();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [pendingQueue.length, retryPendingSaves]);

  const createConversation = useCallback(
    async (opts?: { title?: string }): Promise<CopilotConversationSummary | null> => {
      const snapshot: PinnedLabContext = {
        ...liveContextRef.current,
        capturedAt: new Date().toISOString(),
      };
      const defaultTitle =
        opts?.title?.trim() ||
        (snapshot.chromatogram?.name
          ? `${language === 'ar' ? 'تحليل' : 'Session'}: ${snapshot.chromatogram.name.slice(0, 48)}`
          : language === 'ar'
            ? 'محادثة جديدة مع المساعد الذكي'
            : 'New Copilot Conversation');

      if (isDemoMode) {
        const now = new Date().toISOString();
        const created: CopilotConversationSummary = {
          id: makeClientId('conv_demo'),
          title: defaultTitle,
          status: 'active',
          language,
          pinnedContext: snapshot,
          messageCount: 0,
          lastMessagePreview: '',
          createdAt: now,
          updatedAt: now,
        };
        setConversations((prev) => [created, ...prev]);
        setMessagesByConversation((prev) => ({ ...prev, [created.id]: [] }));
        setActiveConversationId(created.id);
        setSendError(null);
        setSaveState('saved');
        setLastSavedAt(now);
        return created;
      }

      if (!isAuthenticated) return null;

      setSaveState('saving');
      setSaveError(null);
      try {
        const res = await apiFetch('/api/copilot/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: defaultTitle,
            language,
            pinnedContext: snapshot,
          }),
        });
        const data = (await res.json()) as {
          conversation?: CopilotConversationDetail;
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          throw new Error(data.error || 'Failed to create conversation.');
        }
        const summary: CopilotConversationSummary = {
          id: data.conversation.id,
          title: data.conversation.title,
          status: data.conversation.status,
          language: data.conversation.language,
          pinnedContext: data.conversation.pinnedContext,
          messageCount: data.conversation.messageCount,
          lastMessagePreview: data.conversation.lastMessagePreview,
          createdAt: data.conversation.createdAt,
          updatedAt: data.conversation.updatedAt,
        };
        loadedConvIdsRef.current.add(summary.id);
        setConversations((prev) => [summary, ...prev]);
        setMessagesByConversation((prev) => ({ ...prev, [summary.id]: [] }));
        setActiveConversationId(summary.id);
        setSendError(null);
        setSaveState('saved');
        setLastSavedAt(new Date().toISOString());
        return summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create conversation.';
        setSaveState('error');
        setSaveError(msg);
        onNotify?.('error', language === 'ar' ? 'تعذر إنشاء المحادثة' : 'Conversation Error', msg);
        return null;
      }
    },
    [isDemoMode, isAuthenticated, language, onNotify]
  );

  const selectConversation = useCallback(
    async (conversationId: string) => {
      setActiveConversationId(conversationId);
      setSendError(null);
      if (isAuthenticated) {
        await loadConversationDetail(conversationId);
      }
    },
    [isAuthenticated, loadConversationDetail]
  );

  const renameConversation = useCallback(
    async (conversationId: string, newTitle: string): Promise<boolean> => {
      const trimmed = newTitle.trim();
      if (!trimmed) return false;

      if (isDemoMode) {
        const now = new Date().toISOString();
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? { ...c, title: trimmed, updatedAt: now } : c))
        );
        setLastSavedAt(now);
        setSaveState('saved');
        return true;
      }

      if (!isAuthenticated) return false;
      setSaveState('saving');
      setSaveError(null);
      try {
        const res = await apiFetch(`/api/copilot/conversations/${encodeURIComponent(conversationId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: trimmed }),
        });
        const data = (await res.json()) as {
          conversation?: CopilotConversationSummary;
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          throw new Error(data.error || 'Failed to rename conversation.');
        }
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? data.conversation! : c))
        );
        setSaveState('saved');
        setLastSavedAt(new Date().toISOString());
        return true;
      } catch (err) {
        setSaveState('error');
        setSaveError(err instanceof Error ? err.message : 'Rename failed.');
        return false;
      }
    },
    [isDemoMode, isAuthenticated]
  );

  const deleteConversation = useCallback(
    async (conversationId: string): Promise<boolean> => {
      if (isDemoMode) {
        setConversations((prev) => {
          const next = prev.filter((c) => c.id !== conversationId);
          if (activeConversationId === conversationId) {
            setActiveConversationId(next[0]?.id ?? null);
          }
          return next;
        });
        setMessagesByConversation((prev) => {
          const copy = { ...prev };
          delete copy[conversationId];
          return copy;
        });
        setSaveState('saved');
        setLastSavedAt(new Date().toISOString());
        return true;
      }

      if (!isAuthenticated) return false;
      setSaveState('saving');
      setSaveError(null);
      try {
        const res = await apiFetch(`/api/copilot/conversations/${encodeURIComponent(conversationId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Failed to delete conversation.');
        }
        loadedConvIdsRef.current.delete(conversationId);
        setConversations((prev) => {
          const next = prev.filter((c) => c.id !== conversationId);
          if (activeConversationId === conversationId) {
            const nextId = next[0]?.id ?? null;
            setActiveConversationId(nextId);
            if (nextId) {
              void loadConversationDetail(nextId);
            }
          }
          return next;
        });
        setMessagesByConversation((prev) => {
          const copy = { ...prev };
          delete copy[conversationId];
          return copy;
        });
        setSaveState('saved');
        setLastSavedAt(new Date().toISOString());
        return true;
      } catch (err) {
        setSaveState('error');
        setSaveError(err instanceof Error ? err.message : 'Failed to delete conversation.');
        return false;
      }
    },
    [isDemoMode, isAuthenticated, activeConversationId, loadConversationDetail]
  );

  const syncPinnedContextWithWorkspace = useCallback(async (): Promise<boolean> => {
    if (!activeConversationId) return false;
    const nextSnapshot: PinnedLabContext = {
      ...liveContextRef.current,
      capturedAt: new Date().toISOString(),
    };

    if (isDemoMode) {
      const now = new Date().toISOString();
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId
            ? { ...c, pinnedContext: nextSnapshot, updatedAt: now }
            : c
        )
      );
      setSaveState('saved');
      setLastSavedAt(now);
      return true;
    }

    if (!isAuthenticated) return false;
    setSaveState('saving');
    setSaveError(null);
    try {
      const res = await apiFetch(
        `/api/copilot/conversations/${encodeURIComponent(activeConversationId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pinnedContext: nextSnapshot }),
        }
      );
      const data = (await res.json()) as {
        conversation?: CopilotConversationSummary;
        error?: string;
      };
      if (!res.ok || !data.conversation) {
        throw new Error(data.error || 'Failed to sync scientific context.');
      }
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversationId ? data.conversation! : c))
      );
      setSaveState('saved');
      setLastSavedAt(new Date().toISOString());
      onNotify?.(
        'info',
        language === 'ar' ? 'تم تحديث السياق العلمي' : 'Scientific Context Synced',
        nextSnapshot.chromatogram?.name || nextSnapshot.spectral?.name || ''
      );
      return true;
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : 'Failed to sync context.');
      return false;
    }
  }, [activeConversationId, isDemoMode, isAuthenticated, language, onNotify]);

  const sendQuestion = useCallback(
    async (questionText: string) => {
      const trimmed = questionText.trim();
      if (!trimmed || isSending) return;

      if (!isDemoMode && !aiDataAuthorized) {
        setSendError(
          language === 'ar'
            ? 'يرجى تفعيل موافقة مشاركة البيانات للذكاء الاصطناعي أولاً لاستخدام المساعد الذكي.'
            : 'Enable AI data-sharing authorization above before sending processed lab metrics to the AI Copilot.'
        );
        return;
      }

      setSendError(null);

      // Ensure we have a durable conversation pinned to scientific context
      let targetConv = activeConversation;
      if (!targetConv) {
        targetConv = await createConversation();
        if (!targetConv) return;
      }

      const convId = targetConv.id;
      const pinnedCtx = targetConv.pinnedContext;
      const existingMsgs = messagesByConversation[convId] ?? [];
      const userClientMsgId = makeClientId('cmsg_u');
      const assistantClientMsgId = `${userClientMsgId}:assistant`;
      const nowIso = new Date().toISOString();

      const optimisticUserMsg: CopilotMessageRecord = {
        id: userClientMsgId,
        conversationId: convId,
        clientMessageId: userClientMsgId,
        seq: existingMsgs.length + 1,
        role: 'user',
        text: trimmed,
        timestamp: nowIso,
        deliveryState: isDemoMode ? 'saved' : 'saving',
      };

      setMessagesByConversation((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] ?? []), optimisticUserMsg],
      }));
      setDraftByConversation((prev) => ({ ...prev, [convId]: '', __new__: '' }));

      // Safe Demo Mode: deterministic pinned-context analytical response stored in centralized session context
      if (isDemoMode) {
        setIsSending(true);
        const chrom = pinnedCtx.chromatogram;
        const topPeak = chrom?.peaks?.[0];
        const summaryLines: string[] = [];
        if (chrom) {
          summaryLines.push(
            language === 'ar'
              ? `السياق العلمي المثبّت لهذه المحادثة: ${chrom.name} (${chrom.peakCount} قمة مكتشفة، جهاز ${chrom.instrument}).`
              : `Pinned scientific context for this conversation: ${chrom.name} (${chrom.peakCount} detected peaks, ${chrom.instrument}).`
          );
          if (topPeak) {
            summaryLines.push(
              language === 'ar'
                ? `أبرز قمة مسجلة: ${topPeak.name} عند زمن احتجاز ${topPeak.rt.toFixed(3)} ${chrom.timeUnit} (المساحة ${topPeak.areaPercent.toFixed(2)}%، عدم التماثل ${topPeak.asymmetry.toFixed(2)}).`
                : `Leading peak: ${topPeak.name} at RT ${topPeak.rt.toFixed(3)} ${chrom.timeUnit} (${topPeak.areaPercent.toFixed(2)}% area, asymmetry ${topPeak.asymmetry.toFixed(2)}).`
            );
          }
        }
        if (pinnedCtx.spectral) {
          summaryLines.push(
            language === 'ar'
              ? `الطيف المربوط: ${pinnedCtx.spectral.name} (${pinnedCtx.spectral.technique}، ${pinnedCtx.spectral.peakCount} حزمة طيفية).`
              : `Linked spectrum: ${pinnedCtx.spectral.name} (${pinnedCtx.spectral.technique}, ${pinnedCtx.spectral.peakCount} bands).`
          );
        }
        summaryLines.push(
          language === 'ar'
            ? 'أنت تستخدم حالياً وضع العرض التجريبي الآمن (Safe Demo Mode)؛ يتم حفظ المحادثة وسياقها في جلسة المتصفح. سجّل الدخول لتفعيل استجابات Gemini المباشرة والحفظ الدائم في قاعدة بيانات PostgreSQL.'
            : 'You are in Safe Demo Mode: this conversation and its pinned scientific context persist across navigation and refresh in your session. Sign in to enable live Gemini AI responses and permanent PostgreSQL persistence.'
        );

        const structured: CopilotStructuredData = {
          summaryAnswer: summaryLines.join(' '),
          measuredValuesUsed: chrom
            ? [
                `Dataset: ${chrom.name}`,
                `Peaks detected: ${chrom.peakCount}`,
                ...(topPeak
                  ? [`${topPeak.name}: RT ${topPeak.rt.toFixed(3)} ${chrom.timeUnit}, Area ${topPeak.areaPercent.toFixed(2)}%, As ${topPeak.asymmetry.toFixed(2)}`]
                  : []),
                ...(pinnedCtx.calibration
                  ? [`Calibration R² = ${pinnedCtx.calibration.rSquared.toFixed(5)} (${pinnedCtx.calibration.analyteName})`]
                  : []),
              ]
            : ['No chromatogram pinned'],
          calculationStepsAudited: [
            language === 'ar'
              ? 'تم التحقق من القيم المحسوبة من سياق المحادثة المثبّت دون تعديل عند التنقل.'
              : 'Verified deterministic metrics from the conversation pinned scientific context.',
          ],
          possibleCauses: [],
          verificationExperiments: [],
          confidenceAndUncertainty:
            language === 'ar'
              ? 'وضع العرض التجريبي — ملخص حتمي من البيانات المثبّتة.'
              : 'Safe Demo Mode — deterministic summary from pinned workspace metrics.',
          citedPeakIds: topPeak ? [topPeak.id] : [],
          suggestedFollowUps: [
            language === 'ar'
              ? 'لخّص حالة ضبط الجودة ومنحنى المعايرة في هذا السياق'
              : 'Summarize QC status and calibration curve in this context',
          ],
        };

        const assistantMsg: CopilotMessageRecord = {
          id: makeClientId('cmsg_a'),
          conversationId: convId,
          clientMessageId: assistantClientMsgId,
          seq: existingMsgs.length + 2,
          role: 'assistant',
          text: structured.summaryAnswer,
          structured,
          timestamp: new Date().toISOString(),
          deliveryState: 'saved',
        };

        const isDefault =
          /^New (Copilot )?Conversation/i.test(targetConv.title) ||
          /^محادثة جديدة/.test(targetConv.title);
        const updatedAt = new Date().toISOString();

        setMessagesByConversation((prev) => ({
          ...prev,
          [convId]: [...(prev[convId] ?? []), assistantMsg],
        }));
        setConversations((prev) =>
          prev
            .map((c) =>
              c.id === convId
                ? {
                    ...c,
                    title: isDefault ? trimmed.slice(0, 68) : c.title,
                    messageCount: (prev.find((x) => x.id === convId)?.messageCount ?? 0) + 2,
                    lastMessagePreview: assistantMsg.text.slice(0, 140),
                    updatedAt,
                  }
                : c
            )
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        );
        setSaveState('saved');
        setLastSavedAt(updatedAt);
        setIsSending(false);
        return;
      }

      // Authenticated Mode: durable PostgreSQL persistence + Gemini Copilot
      setIsSending(true);
      setSaveState('saving');
      setSaveError(null);

      const recentHistory = existingMsgs.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      try {
        const res = await apiFetch('/api/ai/copilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: trimmed,
            labContext: pinnedCtx,
            history: recentHistory,
            language,
            conversationId: convId,
            clientMessageId: userClientMsgId,
            assistantClientMessageId: assistantClientMsgId,
          }),
        });
        const data = (await res.json()) as CopilotStructuredData & {
          error?: string;
          userMessage?: CopilotMessageRecord | null;
          assistantMessage?: CopilotMessageRecord | null;
          conversation?: CopilotConversationSummary | null;
        };

        if (!res.ok) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }

        const savedUser: CopilotMessageRecord = data.userMessage
          ? { ...data.userMessage, deliveryState: 'saved' }
          : { ...optimisticUserMsg, deliveryState: 'saved' };

        const savedAssistant: CopilotMessageRecord = data.assistantMessage
          ? { ...data.assistantMessage, deliveryState: 'saved' }
          : {
              id: assistantClientMsgId,
              conversationId: convId,
              clientMessageId: assistantClientMsgId,
              seq: existingMsgs.length + 2,
              role: 'assistant',
              text: data.summaryAnswer || 'No summary returned.',
              structured: data,
              timestamp: new Date().toISOString(),
              deliveryState: 'saved',
            };

        setMessagesByConversation((prev) => {
          const current = prev[convId] ?? [];
          const replaced = current.map((m) =>
            m.clientMessageId === userClientMsgId ? savedUser : m
          );
          const hasAssistant = replaced.some(
            (m) =>
              m.id === savedAssistant.id ||
              (savedAssistant.clientMessageId && m.clientMessageId === savedAssistant.clientMessageId)
          );
          return {
            ...prev,
            [convId]: hasAssistant ? replaced : [...replaced, savedAssistant],
          };
        });

        if (data.conversation) {
          setConversations((prev) =>
            prev
              .map((c) => (c.id === data.conversation!.id ? data.conversation! : c))
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          );
        }

        setSaveState('saved');
        setLastSavedAt(new Date().toISOString());
        setSaveError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI Copilot request failed.';
        setSendError(message);

        // Fallback: ensure the user's message is durably saved via idempotent endpoint even if Gemini failed
        try {
          const saveRes = await apiFetch(
            `/api/copilot/conversations/${encodeURIComponent(convId)}/messages`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                role: 'user',
                text: trimmed,
                clientMessageId: userClientMsgId,
                contextSnapshotRef: pinnedCtx.chromatogram?.id ?? null,
              }),
            }
          );
          if (saveRes.ok) {
            const savedData = (await saveRes.json()) as {
              message?: CopilotMessageRecord;
              conversation?: CopilotConversationSummary;
            };
            setMessagesByConversation((prev) => ({
              ...prev,
              [convId]: (prev[convId] ?? []).map((m) =>
                m.clientMessageId === userClientMsgId
                  ? { ...(savedData.message ?? m), deliveryState: 'saved' }
                  : m
              ),
            }));
            if (savedData.conversation) {
              setConversations((prev) =>
                prev.map((c) => (c.id === savedData.conversation!.id ? savedData.conversation! : c))
              );
            }
            setSaveState('saved');
            setLastSavedAt(new Date().toISOString());
          } else {
            throw new Error('Could not persist message to server.');
          }
        } catch {
          // Queue locally for idempotent retry once network/DB recovers
          const queueItem: PendingMessageRetry = {
            conversationId: convId,
            clientMessageId: userClientMsgId,
            role: 'user',
            text: trimmed,
            contextSnapshotRef: pinnedCtx.chromatogram?.id ?? null,
          };
          setPendingQueue((prev) => {
            const next = [...prev, queueItem];
            if (authUser) {
              safeWriteJson(
                window.sessionStorage,
                getPendingQueueKey(authUser.id, authUser.workspaceId),
                next
              );
            }
            return next;
          });
          setMessagesByConversation((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).map((m) =>
              m.clientMessageId === userClientMsgId ? { ...m, deliveryState: 'failed' } : m
            ),
          }));
          setSaveState('error');
          setSaveError(
            language === 'ar'
              ? 'تعذر حفظ الرسالة على الخادم. تم حفظها مؤقتاً لإعادة المحاولة دون تكرار.'
              : 'Could not save message to server. Queued locally for duplicate-free retry.'
          );
        }
      } finally {
        setIsSending(false);
      }
    },
    [
      isSending,
      isDemoMode,
      aiDataAuthorized,
      language,
      activeConversation,
      createConversation,
      messagesByConversation,
      authUser,
    ]
  );

  const setDraftText = useCallback(
    (text: string) => {
      setDraftByConversation((prev) => ({ ...prev, [draftKey]: text }));
    },
    [draftKey]
  );

  const setScrollTop = useCallback(
    (top: number) => {
      setScrollTopByConversation((prev) => ({ ...prev, [draftKey]: top }));
    },
    [draftKey]
  );

  const toggleDrawer = useCallback(() => {
    setDrawerOpen((prev) => !prev);
  }, []);

  const clearSendError = useCallback(() => {
    setSendError(null);
  }, []);

  const value = useMemo<CopilotConversationContextValue>(
    () => ({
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
      drawerOpen,
      isLoadingConversations,
      isLoadingMessages,
      isSending,
      saveState,
      saveError,
      sendError,
      lastSavedAt,
      pendingRetryCount: pendingQueue.length,
      isDemoMode,
      setMode,
      setDrawerOpen,
      toggleDrawer,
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
      refreshConversations,
    }),
    [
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
      drawerOpen,
      isLoadingConversations,
      isLoadingMessages,
      isSending,
      saveState,
      saveError,
      sendError,
      lastSavedAt,
      pendingQueue.length,
      isDemoMode,
      toggleDrawer,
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
      refreshConversations,
    ]
  );

  return (
    <CopilotConversationContext.Provider value={value}>
      {children}
    </CopilotConversationContext.Provider>
  );
};

export function useCopilotConversation(): CopilotConversationContextValue {
  const ctx = useContext(CopilotConversationContext);
  if (!ctx) {
    throw new Error('useCopilotConversation must be used inside CopilotConversationProvider');
  }
  return ctx;
}
