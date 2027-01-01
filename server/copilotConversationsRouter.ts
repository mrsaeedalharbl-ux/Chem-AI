import crypto from 'node:crypto';
import express from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { copilotConversations, copilotMessages } from '../src/db/schema.ts';
import { appendAuditLog, AuthRequest, requireAuth } from './authMiddleware.ts';
import { PinnedLabContext, CopilotStructuredData } from '../src/types/copilot.ts';

const MAX_TITLE_LEN = 160;
const MAX_MESSAGE_LEN = 12000;
const MAX_CONTEXT_JSON_BYTES = 80_000;

/**
 * Strips accidental API keys, bearer tokens, private key blocks, or credential
 * assignments before persisting any Copilot message or context snapshot to PostgreSQL.
 */
export function scrubSecretsFromText(input: string): { text: string; redactedCount: number } {
  if (!input || typeof input !== 'string') return { text: '', redactedCount: 0 };
  let redactedCount = 0;
  let out = input;

  const patterns: Array<{ regex: RegExp; replacement: string }> = [
    // Google API keys (AIza...)
    { regex: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: '[REDACTED_API_KEY]' },
    // OpenAI / Anthropic / Stripe style secret keys (sk-... / pk_live_... / sk_live_...)
    { regex: /\b(?:sk|pk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g, replacement: '[REDACTED_API_KEY]' },
    { regex: /\bsk-[A-Za-z0-9_-]{18,}\b/g, replacement: '[REDACTED_API_KEY]' },
    // GitHub tokens (ghp_, gho_, github_pat_)
    { regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
    { regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
    // Bearer / JWT tokens
    { regex: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
    { regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: '[REDACTED_JWT]' },
    // Explicit key/password/secret key=value assignments
    {
      regex: /\b(api[_-]?key|secret[_-]?key|password|passwd|access[_-]?token|refresh[_-]?token|private[_-]?key)\s*[:=]\s*["']?([^\s"',;}{]{6,})["']?/gi,
      replacement: '$1=[REDACTED_SECRET]',
    },
  ];

  for (const { regex, replacement } of patterns) {
    out = out.replace(regex, (...args) => {
      redactedCount += 1;
      if (replacement.includes('$1') && typeof args[1] === 'string') {
        return `${args[1]}=[REDACTED_SECRET]`;
      }
      return replacement;
    });
  }

  return { text: out, redactedCount };
}

export function scrubSecretsDeep(value: unknown, depth = 0): { value: unknown; redactedCount: number } {
  if (depth > 8 || value === null || value === undefined) {
    return { value, redactedCount: 0 };
  }
  if (typeof value === 'string') {
    const res = scrubSecretsFromText(value);
    return { value: res.text, redactedCount: res.redactedCount };
  }
  if (typeof value !== 'object') {
    return { value, redactedCount: 0 };
  }
  if (Array.isArray(value)) {
    let total = 0;
    const arr = value.slice(0, 120).map((item) => {
      const r = scrubSecretsDeep(item, depth + 1);
      total += r.redactedCount;
      return r.value;
    });
    return { value: arr, redactedCount: total };
  }

  let total = 0;
  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 120);
  for (const [k, v] of entries) {
    if (/^(password|passwordHash|secret|apiKey|token|tokenHash|mfaSecret|authorization)$/i.test(k)) {
      total += 1;
      continue;
    }
    const r = scrubSecretsDeep(v, depth + 1);
    total += r.redactedCount;
    out[k] = r.value;
  }
  return { value: out, redactedCount: total };
}

function sanitizePinnedContext(raw: unknown): PinnedLabContext {
  const fallback: PinnedLabContext = {
    contextVersion: 1,
    capturedAt: new Date().toISOString(),
    sourceSection: 'ai',
    chromatogram: null,
    calibration: null,
    unknowns: [],
    qc: null,
    validationSummary: null,
    spectral: null,
    molecular: { activeCompound: null, peakLinks: [] },
    linkedReports: [],
    recentOperations: [],
  };

  if (!raw || typeof raw !== 'object') return fallback;
  const scrubbed = scrubSecretsDeep(raw).value as Record<string, unknown>;
  const serialized = JSON.stringify(scrubbed);
  if (serialized.length > MAX_CONTEXT_JSON_BYTES) {
    // Keep essential identifiers if caller passed an oversized payload
    return {
      ...fallback,
      sourceSection: typeof scrubbed.sourceSection === 'string' ? scrubbed.sourceSection.slice(0, 40) : 'ai',
      capturedAt:
        typeof scrubbed.capturedAt === 'string' ? scrubbed.capturedAt : new Date().toISOString(),
      chromatogram:
        scrubbed.chromatogram && typeof scrubbed.chromatogram === 'object'
          ? {
              ...(scrubbed.chromatogram as PinnedLabContext['chromatogram'] & Record<string, unknown>),
              peaks: Array.isArray((scrubbed.chromatogram as { peaks?: unknown[] }).peaks)
                ? ((scrubbed.chromatogram as { peaks: PinnedLabContext['chromatogram'] extends null ? never : NonNullable<PinnedLabContext['chromatogram']>['peaks'] }).peaks).slice(0, 30)
                : [],
            }
          : null,
    };
  }

  return {
    contextVersion: typeof scrubbed.contextVersion === 'number' ? scrubbed.contextVersion : 1,
    capturedAt:
      typeof scrubbed.capturedAt === 'string' && scrubbed.capturedAt.length <= 64
        ? scrubbed.capturedAt
        : new Date().toISOString(),
    sourceSection:
      typeof scrubbed.sourceSection === 'string' && scrubbed.sourceSection.length <= 40
        ? scrubbed.sourceSection
        : 'ai',
    chromatogram:
      scrubbed.chromatogram && typeof scrubbed.chromatogram === 'object'
        ? (scrubbed.chromatogram as PinnedLabContext['chromatogram'])
        : null,
    calibration:
      scrubbed.calibration && typeof scrubbed.calibration === 'object'
        ? (scrubbed.calibration as PinnedLabContext['calibration'])
        : null,
    unknowns: Array.isArray(scrubbed.unknowns)
      ? (scrubbed.unknowns as PinnedLabContext['unknowns']).slice(0, 40)
      : [],
    qc: scrubbed.qc && typeof scrubbed.qc === 'object' ? (scrubbed.qc as PinnedLabContext['qc']) : null,
    validationSummary:
      scrubbed.validationSummary && typeof scrubbed.validationSummary === 'object'
        ? (scrubbed.validationSummary as PinnedLabContext['validationSummary'])
        : null,
    spectral:
      scrubbed.spectral && typeof scrubbed.spectral === 'object'
        ? (scrubbed.spectral as PinnedLabContext['spectral'])
        : null,
    molecular:
      scrubbed.molecular && typeof scrubbed.molecular === 'object'
        ? {
            activeCompound:
              ((scrubbed.molecular as { activeCompound?: PinnedLabContext['molecular']['activeCompound'] })
                .activeCompound ?? null),
            peakLinks: Array.isArray((scrubbed.molecular as { peakLinks?: unknown[] }).peakLinks)
              ? ((scrubbed.molecular as { peakLinks: PinnedLabContext['molecular']['peakLinks'] }).peakLinks).slice(
                  0,
                  40
                )
              : [],
          }
        : { activeCompound: null, peakLinks: [] },
    linkedReports: Array.isArray(scrubbed.linkedReports)
      ? (scrubbed.linkedReports as PinnedLabContext['linkedReports']).slice(0, 20)
      : [],
    recentOperations: Array.isArray(scrubbed.recentOperations)
      ? (scrubbed.recentOperations as string[])
          .filter((s) => typeof s === 'string')
          .map((s) => s.slice(0, 140))
          .slice(0, 20)
      : [],
  };
}

function serializeConversationRow(row: typeof copilotConversations.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    status: row.status === 'archived' ? 'archived' : 'active',
    language: row.language || 'en',
    pinnedContext: sanitizePinnedContext(row.pinnedContextJson),
    messageCount: row.messageCount,
    lastMessagePreview: row.lastMessagePreview || '',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeMessageRow(row: typeof copilotMessages.$inferSelect) {
  return {
    id: row.id,
    conversationId: row.conversationId,
    clientMessageId: row.clientMessageId,
    seq: row.seq,
    role: row.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    text: row.content,
    structured: (row.structuredJson as CopilotStructuredData | null) ?? null,
    contextSnapshotRef: row.contextSnapshotRef,
    timestamp: row.createdAt.toISOString(),
    deliveryState: 'saved' as const,
  };
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || '127.0.0.1';
}

export async function verifyCopilotConversationOwnership(
  conversationId: string,
  ownerUserId: number,
  workspaceId: string
) {
  const [row] = await db
    .select()
    .from(copilotConversations)
    .where(eq(copilotConversations.id, conversationId))
    .limit(1);

  if (!row) {
    return { ok: false as const, status: 404, error: 'Conversation not found.' };
  }
  if (row.ownerUserId !== ownerUserId || row.workspaceId !== workspaceId) {
    return { ok: false as const, status: 403, error: 'Forbidden: conversation belongs to another user or workspace.' };
  }
  return { ok: true as const, conversation: row };
}

export async function appendCopilotMessageIdempotent(params: {
  conversationId: string;
  ownerUserId: number;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  clientMessageId?: string | null;
  structured?: CopilotStructuredData | null;
  contextSnapshotRef?: string | null;
  autoTitleIfDefault?: boolean;
}) {
  const ownership = await verifyCopilotConversationOwnership(
    params.conversationId,
    params.ownerUserId,
    params.workspaceId
  );
  if (!ownership.ok) return ownership;

  const cleanClientId =
    typeof params.clientMessageId === 'string' && params.clientMessageId.trim().length > 0
      ? params.clientMessageId.trim().slice(0, 96)
      : null;

  // Idempotency check: never duplicate when the same clientMessageId is retried
  if (cleanClientId) {
    const [existing] = await db
      .select()
      .from(copilotMessages)
      .where(
        and(
          eq(copilotMessages.conversationId, params.conversationId),
          eq(copilotMessages.clientMessageId, cleanClientId)
        )
      )
      .limit(1);

    if (existing) {
      return {
        ok: true as const,
        deduplicated: true,
        message: serializeMessageRow(existing),
        conversation: serializeConversationRow(ownership.conversation),
      };
    }
  }

  const scrubbedText = scrubSecretsFromText(String(params.content ?? '').slice(0, MAX_MESSAGE_LEN));
  const scrubbedStructured = params.structured
    ? (scrubSecretsDeep(params.structured).value as CopilotStructuredData)
    : null;

  // Compute next monotonic sequence number and insert safely
  const [seqRow] = await db
    .select({ maxSeq: sql<number>`coalesce(max(${copilotMessages.seq}), 0)` })
    .from(copilotMessages)
    .where(eq(copilotMessages.conversationId, params.conversationId));

  const nextSeq = Number(seqRow?.maxSeq ?? 0) + 1;
  const msgId = `cmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  let insertedRow: typeof copilotMessages.$inferSelect | undefined;
  try {
    const rows = await db
      .insert(copilotMessages)
      .values({
        id: msgId,
        conversationId: params.conversationId,
        ownerUserId: params.ownerUserId,
        workspaceId: params.workspaceId,
        clientMessageId: cleanClientId,
        seq: nextSeq,
        role: params.role,
        content: scrubbedText.text,
        structuredJson: scrubbedStructured,
        contextSnapshotRef: params.contextSnapshotRef ? String(params.contextSnapshotRef).slice(0, 120) : null,
      })
      .returning();
    insertedRow = rows[0];
  } catch (err: unknown) {
    // Handle race condition on unique (conversationId, clientMessageId)
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505' && cleanClientId) {
      const [existing] = await db
        .select()
        .from(copilotMessages)
        .where(
          and(
            eq(copilotMessages.conversationId, params.conversationId),
            eq(copilotMessages.clientMessageId, cleanClientId)
          )
        )
        .limit(1);
      if (existing) {
        return {
          ok: true as const,
          deduplicated: true,
          message: serializeMessageRow(existing),
          conversation: serializeConversationRow(ownership.conversation),
        };
      }
    }
    throw err;
  }

  const now = new Date();
  const preview = scrubbedText.text.replace(/\s+/g, ' ').trim().slice(0, 160);
  const currentTitle = ownership.conversation.title;
  const isDefaultTitle =
    /^New (Copilot )?Conversation/i.test(currentTitle) ||
    /^محادثة جديدة/.test(currentTitle) ||
    /^Lab Session/i.test(currentTitle);

  const nextTitle =
    params.autoTitleIfDefault && params.role === 'user' && isDefaultTitle && preview.length > 0
      ? preview.slice(0, 72)
      : currentTitle;

  const [updatedConv] = await db
    .update(copilotConversations)
    .set({
      title: nextTitle,
      messageCount: sql`${copilotConversations.messageCount} + 1`,
      lastMessagePreview: preview,
      updatedAt: now,
    })
    .where(eq(copilotConversations.id, params.conversationId))
    .returning();

  return {
    ok: true as const,
    deduplicated: false,
    message: serializeMessageRow(insertedRow),
    conversation: serializeConversationRow(updatedConv ?? ownership.conversation),
  };
}

export function createCopilotConversationsRouter(): express.Router {
  const router = express.Router();

  // List all conversations owned by the authenticated user in their active workspace
  router.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(copilotConversations)
        .where(
          and(
            eq(copilotConversations.ownerUserId, auth.userId),
            eq(copilotConversations.workspaceId, auth.workspaceId)
          )
        )
        .orderBy(desc(copilotConversations.updatedAt), desc(copilotConversations.createdAt))
        .limit(100);

      const conversations = rows.map(serializeConversationRow);
      res.json({
        conversations,
        activeConversationId: conversations[0]?.id ?? null,
      });
    } catch (err) {
      console.error('[ChromAI Copilot List Conversations Error]', err);
      res.status(500).json({ error: 'Failed to load Copilot conversations.' });
    }
  });

  // Create a new conversation with pinned scientific context snapshot
  router.post('/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const language = req.body?.language === 'ar' ? 'ar' : 'en';
      const defaultTitle =
        language === 'ar' ? 'محادثة جديدة مع المساعد الذكي' : 'New Copilot Conversation';
      const scrubbedTitle = scrubSecretsFromText(rawTitle || defaultTitle).text.slice(0, MAX_TITLE_LEN);
      const pinnedContext = sanitizePinnedContext(req.body?.pinnedContext);

      const convId = `conv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const now = new Date();

      const [created] = await db
        .insert(copilotConversations)
        .values({
          id: convId,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          title: scrubbedTitle || defaultTitle,
          status: 'active',
          language,
          pinnedContextJson: pinnedContext,
          messageCount: 0,
          lastMessagePreview: '',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'COPILOT_CONVERSATION_CREATED',
        resourceType: 'copilot_conversation',
        resourceId: convId,
        updatedValue: {
          title: created.title,
          chromatogramId: pinnedContext.chromatogram?.id ?? null,
          spectralId: pinnedContext.spectral?.spectrumId ?? null,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        conversation: {
          ...serializeConversationRow(created),
          messages: [],
        },
      });
    } catch (err) {
      console.error('[ChromAI Copilot Create Conversation Error]', err);
      res.status(500).json({ error: 'Failed to create Copilot conversation.' });
    }
  });

  // Get a single conversation with all messages ordered deterministically by seq ASC
  router.get('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const convId = String(req.params.id || '').trim();
      const check = await verifyCopilotConversationOwnership(convId, auth.userId, auth.workspaceId);
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }

      const msgRows = await db
        .select()
        .from(copilotMessages)
        .where(
          and(
            eq(copilotMessages.conversationId, convId),
            eq(copilotMessages.ownerUserId, auth.userId)
          )
        )
        .orderBy(asc(copilotMessages.seq), asc(copilotMessages.createdAt));

      res.json({
        conversation: {
          ...serializeConversationRow(check.conversation),
          messages: msgRows.map(serializeMessageRow),
        },
      });
    } catch (err) {
      console.error('[ChromAI Copilot Get Conversation Error]', err);
      res.status(500).json({ error: 'Failed to load Copilot conversation.' });
    }
  });

  // Rename, archive/activate, or explicitly re-sync pinned scientific context
  router.patch('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const convId = String(req.params.id || '').trim();
      const check = await verifyCopilotConversationOwnership(convId, auth.userId, auth.workspaceId);
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }

      const updates: Partial<typeof copilotConversations.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (typeof req.body?.title === 'string') {
        const cleanTitle = scrubSecretsFromText(req.body.title.trim()).text.slice(0, MAX_TITLE_LEN);
        if (!cleanTitle) {
          res.status(400).json({ error: 'Conversation title cannot be empty.' });
          return;
        }
        updates.title = cleanTitle;
      }

      if (req.body?.status === 'active' || req.body?.status === 'archived') {
        updates.status = req.body.status;
      }

      if (req.body?.language === 'ar' || req.body?.language === 'en') {
        updates.language = req.body.language;
      }

      if (req.body?.pinnedContext && typeof req.body.pinnedContext === 'object') {
        updates.pinnedContextJson = sanitizePinnedContext(req.body.pinnedContext);
      }

      const [updated] = await db
        .update(copilotConversations)
        .set(updates)
        .where(
          and(
            eq(copilotConversations.id, convId),
            eq(copilotConversations.ownerUserId, auth.userId),
            eq(copilotConversations.workspaceId, auth.workspaceId)
          )
        )
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'COPILOT_CONVERSATION_UPDATED',
        resourceType: 'copilot_conversation',
        resourceId: convId,
        previousValue: { title: check.conversation.title, status: check.conversation.status },
        updatedValue: {
          title: updated.title,
          status: updated.status,
          contextSynced: Boolean(req.body?.pinnedContext),
        },
        ipAddress: getClientIp(req),
      });

      res.json({ conversation: serializeConversationRow(updated) });
    } catch (err) {
      console.error('[ChromAI Copilot Update Conversation Error]', err);
      res.status(500).json({ error: 'Failed to update Copilot conversation.' });
    }
  });

  // Delete conversation (cascades to copilot_messages)
  router.delete('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const convId = String(req.params.id || '').trim();
      const check = await verifyCopilotConversationOwnership(convId, auth.userId, auth.workspaceId);
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }

      await db
        .delete(copilotConversations)
        .where(
          and(
            eq(copilotConversations.id, convId),
            eq(copilotConversations.ownerUserId, auth.userId),
            eq(copilotConversations.workspaceId, auth.workspaceId)
          )
        );

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'COPILOT_CONVERSATION_DELETED',
        resourceType: 'copilot_conversation',
        resourceId: convId,
        previousValue: { title: check.conversation.title, messageCount: check.conversation.messageCount },
        ipAddress: getClientIp(req),
      });

      res.json({ deleted: true, id: convId });
    } catch (err) {
      console.error('[ChromAI Copilot Delete Conversation Error]', err);
      res.status(500).json({ error: 'Failed to delete Copilot conversation.' });
    }
  });

  // Idempotent message append endpoint (for autosave & offline retry queue)
  router.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const convId = String(req.params.id || '').trim();
      const role = req.body?.role === 'assistant' ? 'assistant' : req.body?.role === 'user' ? 'user' : null;
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

      if (!role) {
        res.status(400).json({ error: 'Message role must be "user" or "assistant".' });
        return;
      }
      if (!text || text.length > MAX_MESSAGE_LEN) {
        res.status(400).json({ error: 'Message text is required and must be under 12,000 characters.' });
        return;
      }

      const result = await appendCopilotMessageIdempotent({
        conversationId: convId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        role,
        content: text,
        clientMessageId: typeof req.body?.clientMessageId === 'string' ? req.body.clientMessageId : null,
        structured:
          req.body?.structured && typeof req.body.structured === 'object'
            ? (req.body.structured as CopilotStructuredData)
            : null,
        contextSnapshotRef:
          typeof req.body?.contextSnapshotRef === 'string' ? req.body.contextSnapshotRef : null,
        autoTitleIfDefault: req.body?.autoTitleIfDefault !== false,
      });

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.status(result.deduplicated ? 200 : 201).json({
        deduplicated: result.deduplicated,
        message: result.message,
        conversation: result.conversation,
      });
    } catch (err) {
      console.error('[ChromAI Copilot Save Message Error]', err);
      res.status(500).json({ error: 'Failed to save Copilot message.' });
    }
  });

  return router;
}
