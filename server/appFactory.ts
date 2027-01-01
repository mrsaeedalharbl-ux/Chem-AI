import crypto from 'node:crypto';
import express from 'express';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { GoogleGenAI } from '@google/genai';
import { db, pool } from '../src/db/index.ts';
import {
  aiConsents,
  aiConversations,
  analyses,
  auditLogs,
  authSessions,
  copilotConversations,
  copilotMessages,
  generatedReports,
  labWorkspacesState,
  privateFiles,
  qcRecords,
  supportAccessGrants,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import {
  appendAuditLog,
  AuthRequest,
  clearSessionCookie,
  createPasswordSession,
  ensureUserWorkspaceAndConsent,
  requireAuth,
  requirePermission,
  resolveAuthFromRequest,
  setSessionCookie,
} from './authMiddleware.ts';
import {
  createDatabaseBackup,
  listDatabaseBackups,
  restoreDatabaseBackup,
} from './backupService.ts';
import { generatePdfReport, validatePdfPayload } from './pdfReport.ts';
import {
  buildTotpOtpAuthUri,
  CHROMAI_ALGORITHM_VERSION,
  CHROMAI_SOFTWARE_VERSION,
  createRateLimiter,
  createSignedDownloadToken,
  decryptAtRest,
  deletePrivateFileIfExists,
  encryptAtRest,
  generateTotpSecret,
  getPermissionsForRole,
  hashPassword,
  RbacRole,
  readPrivateFileBuffer,
  redactAndMinimizeForAi,
  ROLE_PERMISSION_MATRIX,
  sanitizeOriginalFilename,
  securityHeadersMiddleware,
  sha256Hex,
  VALID_RBAC_ROLES,
  validatePasswordStrength,
  validateUploadFile,
  verifyPassword,
  verifySignedDownloadToken,
  verifyTotpCode,
  writePrivateFileBuffer,
} from './securityCore.ts';
import { createV5OrgBillingRouter } from './v5OrgBillingRouter.ts';
import { createV5WorkflowsBiRouter } from './v5WorkflowsBiRouter.ts';
import { createMolecularRouter } from './molecularRouter.ts';
import { createWorkflowAgentRouter } from './workflowAgentRouter.ts';
import {
  appendCopilotMessageIdempotent,
  createCopilotConversationsRouter,
  verifyCopilotConversationOwnership,
} from './copilotConversationsRouter.ts';
import { dispatchOrgWebhookEvent } from './webhookDispatcher.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

type AiConsentCategory =
  | 'chromatogramMetrics'
  | 'calibrationSummary'
  | 'qcMetrics'
  | 'spectralPeaks'
  | 'troubleshootingSymptoms'
  | 'researchQueries'
  | 'imageDigitization';

const ANALYST_SYSTEM_INSTRUCTION = `You are ChromAI Analytical Chemistry Specialist — a rigorous analytical chemist and chromatography specialist (GC, HPLC, IC, CE).
You receive REAL computed numerical output from ChromAI's scientific signal processing & peak integration engine.

MANDATORY SCIENTIFIC RULES (NEVER VIOLATE):
1. NEVER invent or guess compound names. NEVER identify a chemical compound solely from Retention Time (RT). Explain that confirmation requires an authentic reference standard co-injection, spectral matching (PDA/DAD), or MS fragmentation (GC-MS/LC-MS).
2. NEVER calculate or alter peak areas, heights, resolutions, or regression parameters yourself — strictly cite and interpret the exact numbers provided in the JSON analysis context.
3. Explicitly distinguish between CONFIRMED OBSERVATIONS from the data and DIAGNOSTIC HYPOTHESES / POSSIBLE CAUSES.
4. NEVER compute or guess a compound concentration unless calibration curve data is provided in the context.
5. NEVER claim an analysis is "certified", "validated", or compliant with ISO/IEC 17025 / GMP / GLP / 21 CFR Part 11.
6. Link every conclusion directly to the supporting numerical metric (RT, Area, Area%, Height, FWHM, Tf, As, SNR, Rs, N, HETP, Noise RMS, Drift%).
7. Always include a concise Confidence & Limitations note (including if the data is synthetic or image-digitized).
8. Reference exact Peak IDs (like P1, P2, P3) in your text AND return them in citedPeakIds so the UI highlights those peaks on the chromatogram.
9. Respond in the requested language ("ar" for clear, accurate scientific Arabic or "en" for crisp scientific English).`;

const TUTOR_SYSTEM_INSTRUCTION = `You are ChromAI Analytical Chemistry Tutor — an experienced university professor of Analytical Chemistry & Instrumental Separation Science.
You teach using the user's ACTUAL analyzed chromatogram data (never fabricated numbers).
Adapt depth to the requested level (beginner, intermediate, advanced).
NEVER fabricate compound names from RT alone. Always ground explanations in the actual Peak IDs and numbers from the provided chromatogram.
Respond in the requested language ("ar" or "en").`;

function getClientIp(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || '').slice(0, 64);
}

/**
 * Enforces server-persisted Gemini AI consent + workspace/record ownership check (prevents cross-user AI context injection).
 */
async function enforceAiConsentAndOwnership(
  req: AuthRequest,
  res: express.Response,
  category: AiConsentCategory,
  referencedIds: {
    analysisId?: string;
    fileId?: string;
    workspaceId?: string;
    sessionId?: string;
  }
): Promise<{ allowed: false } | { allowed: true; redactPii: boolean }> {
  const auth = req.auth!;
  if (!auth.permissions.canUseAiWithConsent) {
    res.status(403).json({
      error: `Role "${auth.role}" is not permitted to invoke external AI analysis endpoints.`,
    });
    return { allowed: false };
  }

  // 1. Check server-persisted consent in PostgreSQL (never trust client-supplied boolean alone)
  const consentRows = await db
    .select()
    .from(aiConsents)
    .where(eq(aiConsents.userId, auth.userId))
    .limit(1);

  const consent = consentRows[0];
  const categories = (consent?.categoriesJson ?? {}) as Record<string, boolean>;
  if (!consent || !consent.enabled || categories[category] !== true) {
    await appendAuditLog({
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      workspaceId: auth.workspaceId,
      action: 'AI_REQUEST_DENIED_NO_CONSENT',
      resourceType: 'ai_endpoint',
      resourceId: req.path,
      dataOrigin: 'system',
      updatedValue: { category, consentEnabled: Boolean(consent?.enabled) },
      ipAddress: getClientIp(req),
    });
    res.status(403).json({
      error: `Explicit server-recorded AI data-sharing consent is required for "${category}" before transmitting laboratory data to Google Gemini. Configure your consent in Privacy & Security Center.`,
      consentRequired: true,
      category,
    });
    return { allowed: false };
  }

  // 2. Strict Cross-User Context Ownership Guard (blocks User A referencing User B's workspace/analysis/file/session)
  if (referencedIds.workspaceId && referencedIds.workspaceId !== auth.workspaceId) {
    await appendAuditLog({
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      workspaceId: auth.workspaceId,
      action: 'AI_CROSS_WORKSPACE_BLOCKED',
      resourceType: 'workspace',
      resourceId: referencedIds.workspaceId,
      dataOrigin: 'system',
      ipAddress: getClientIp(req),
    });
    res.status(403).json({
      error: 'Access denied: referenced workspace does not belong to the authenticated user.',
    });
    return { allowed: false };
  }

  if (referencedIds.analysisId && typeof referencedIds.analysisId === 'string') {
    const found = await db
      .select({ id: analyses.id, ownerUserId: analyses.ownerUserId })
      .from(analyses)
      .where(eq(analyses.id, referencedIds.analysisId))
      .limit(1);
    if (found.length > 0 && found[0].ownerUserId !== auth.userId) {
      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'AI_CROSS_USER_ANALYSIS_BLOCKED',
        resourceType: 'analysis',
        resourceId: referencedIds.analysisId,
        dataOrigin: 'system',
        ipAddress: getClientIp(req),
      });
      res.status(403).json({
        error: 'Access denied: referenced chromatogram/analysis belongs to another user.',
      });
      return { allowed: false };
    }
  }

  if (referencedIds.fileId && typeof referencedIds.fileId === 'string') {
    const found = await db
      .select({ id: privateFiles.id, ownerUserId: privateFiles.ownerUserId })
      .from(privateFiles)
      .where(eq(privateFiles.id, referencedIds.fileId))
      .limit(1);
    if (found.length > 0 && found[0].ownerUserId !== auth.userId) {
      res.status(403).json({
        error: 'Access denied: referenced file belongs to another user.',
      });
      return { allowed: false };
    }
  }

  if (referencedIds.sessionId && typeof referencedIds.sessionId === 'string') {
    const found = await db
      .select({ id: aiConversations.id, ownerUserId: aiConversations.ownerUserId })
      .from(aiConversations)
      .where(eq(aiConversations.id, referencedIds.sessionId))
      .limit(1);
    if (found.length > 0 && found[0].ownerUserId !== auth.userId) {
      res.status(403).json({
        error: 'Access denied: referenced AI session context belongs to another user.',
      });
      return { allowed: false };
    }
  }

  return { allowed: true, redactPii: consent.redactPii !== false };
}

export function createChromAiApiRouter(options?: { disableRateLimits?: boolean }): express.Router {
  const router = express.Router();

  const passThrough: express.RequestHandler = (_req, _res, next) => next();
  const authRateLimit = options?.disableRateLimits
    ? passThrough
    : createRateLimiter({
        bucketName: 'auth',
        windowMs: 15 * 60 * 1000,
        maxRequests: 40,
        message: 'Too many authentication attempts. Please try again shortly.',
      });

  const aiRateLimit = options?.disableRateLimits
    ? passThrough
    : createRateLimiter({
        bucketName: 'ai',
        windowMs: 60 * 1000,
        maxRequests: 25,
        message: 'AI request rate limit reached. Please wait a moment.',
      });

  const pdfRateLimit = options?.disableRateLimits
    ? passThrough
    : createRateLimiter({
        bucketName: 'pdf',
        windowMs: 60 * 1000,
        maxRequests: 15,
        message: 'PDF generation rate limit reached. Please wait a moment.',
      });

  // =========================================================================
  // HEALTH & READINESS CHECK (SAFE FOR CLOUD RUN & MONITORING — NO SECRETS)
  // =========================================================================
  router.get('/health', async (_req, res) => {
    let dbHealthy = false;
    try {
      await pool.query('SELECT 1');
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }
    res.status(200).json({
      status: dbHealthy ? 'ok' : 'degraded',
      service: 'chromai',
      version: CHROMAI_SOFTWARE_VERSION,
      algorithmVersion: CHROMAI_ALGORITHM_VERSION,
      database: dbHealthy ? 'connected' : 'unavailable',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // =========================================================================
  // PART 13 — SAFE ISOLATED DEMO ENDPOINT (ZERO PRODUCTION DB / USER ACCESS)
  // =========================================================================
  router.get('/demo/info', (_req, res) => {
    res.json({
      edition: 'ChromAI V4.0 — Safe Synthetic Demonstration Mode',
      softwareVersion: CHROMAI_SOFTWARE_VERSION,
      algorithmVersion: CHROMAI_ALGORITHM_VERSION,
      isolatedFromProduction: true,
      syntheticDataOnly: true,
      techniques: ['GC-FID / GC-MS', 'HPLC / UHPLC', 'IC', 'FTIR / UV-Vis / Raman', 'Chemometrics (PCA/PLS)'],
      privacyPrinciples: [
        'Each laboratory account has an isolated private workspace enforced server-side in PostgreSQL.',
        'Demo mode runs strictly in browser memory using labeled synthetic datasets with zero access to real user records.',
        'External AI (Google Gemini) is opt-in only, server-proxied, PII-redacted, and revocable at any time.',
        'Platform support personnel have zero automatic access to private analytical content without explicit time-limited user authorization.',
      ],
      contact: {
        securityEmail: 'security@chromai-lab.example',
        supportEmail: 'support@chromai-lab.example',
      },
    });
  });

  // =========================================================================
  // PART 3 — AUTHENTICATION & USER ACCOUNTS
  // =========================================================================
  router.post('/auth/register', authRateLimit, async (req, res) => {
    try {
      const { email, password, displayName } = req.body ?? {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }

      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.reason });
        return;
      }

      const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (existing.length > 0) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const uid = `local_${crypto.randomUUID()}`;
      const cleanName =
        typeof displayName === 'string' && displayName.trim().length > 0
          ? displayName.trim().slice(0, 80)
          : cleanEmail.split('@')[0];

      const verificationToken = crypto.randomBytes(24).toString('base64url');
      const verificationTokenHash = sha256Hex(verificationToken);

      // New self-registered users own ONLY their own private workspace (never platform-wide admin).
      const inserted = await db
        .insert(users)
        .values({
          uid,
          email: cleanEmail,
          displayName: cleanName,
          passwordHash: hashPassword(password),
          emailVerified: false,
          verificationTokenHash,
          role: 'Workspace Owner',
          retentionDays: 365,
          deletionPolicy: 'hard-delete',
        })
        .returning();

      const userRow = inserted[0];
      const tenant = await ensureUserWorkspaceAndConsent(
        userRow.id,
        userRow.displayName,
        'Organization Owner'
      );

      const { rawToken, sessionId, expiresAt } = await createPasswordSession(userRow.id, req, true);
      setSessionCookie(res, rawToken, req);

      await appendAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: tenant.effectiveRole,
        workspaceId: tenant.workspaceId,
        action: 'USER_REGISTERED',
        resourceType: 'user',
        resourceId: String(userRow.id),
        dataOrigin: 'system',
        ipAddress: getClientIp(req),
      });

      const isProd = process.env['NODE_ENV'] === 'production';
      res.status(201).json({
        ok: true,
        sessionToken: rawToken,
        sessionId,
        expiresAt: expiresAt.toISOString(),
        user: {
          id: userRow.id,
          email: userRow.email,
          displayName: userRow.displayName,
          role: tenant.effectiveRole,
          emailVerified: userRow.emailVerified,
          mfaEnabled: userRow.mfaEnabled,
          organizationId: tenant.organizationId,
          organizationName: tenant.organizationName,
          workspaceId: tenant.workspaceId,
          permissions: getPermissionsForRole(tenant.effectiveRole),
        },
        // Non-production helper so verification can be tested without external SMTP
        ...(isProd ? {} : { verificationTokenPreview: verificationToken }),
      });
    } catch (err) {
      console.error('[ChromAI Register Error]', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  router.post('/auth/verify-email', authRateLimit, async (req, res) => {
    try {
      const { token } = req.body ?? {};
      if (typeof token !== 'string' || token.length < 16) {
        res.status(400).json({ error: 'Invalid verification token.' });
        return;
      }
      const tokenHash = sha256Hex(token);
      const found = await db
        .select()
        .from(users)
        .where(eq(users.verificationTokenHash, tokenHash))
        .limit(1);

      if (found.length === 0) {
        res.status(400).json({ error: 'Verification token is invalid or already used.' });
        return;
      }

      const userRow = found[0];
      await db
        .update(users)
        .set({
          emailVerified: true,
          verificationTokenHash: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userRow.id));

      await appendAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: userRow.role,
        workspaceId: '',
        action: 'EMAIL_VERIFIED',
        resourceType: 'user',
        resourceId: String(userRow.id),
        dataOrigin: 'system',
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, emailVerified: true });
    } catch (err) {
      console.error('[ChromAI Verify Email Error]', err);
      res.status(500).json({ error: 'Email verification failed.' });
    }
  });

  router.post('/auth/login', authRateLimit, async (req, res) => {
    try {
      const { email, password, totpCode } = req.body ?? {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!cleanEmail || typeof password !== 'string') {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const rows = await db
        .select()
        .from(users)
        .where(and(eq(users.email, cleanEmail), eq(users.isActive, true)))
        .limit(1);

      const userRow = rows[0];
      if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (userRow.mfaEnabled && userRow.mfaSecretEncrypted) {
        const secret = decryptAtRest(userRow.mfaSecretEncrypted);
        if (!totpCode) {
          res.status(401).json({
            error: 'Multi-factor authentication code required.',
            mfaRequired: true,
          });
          return;
        }
        if (!verifyTotpCode(secret, String(totpCode))) {
          res.status(401).json({ error: 'Invalid TOTP verification code.', mfaRequired: true });
          return;
        }
      }

      const role = (userRow.role as RbacRole) || 'Laboratory Analyst';
      const tenant = await ensureUserWorkspaceAndConsent(userRow.id, userRow.displayName, role);
      const { rawToken, sessionId, expiresAt } = await createPasswordSession(userRow.id, req, true);
      setSessionCookie(res, rawToken, req);

      await appendAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: tenant.effectiveRole,
        workspaceId: tenant.workspaceId,
        action: 'USER_LOGIN',
        resourceType: 'auth_session',
        resourceId: sessionId,
        dataOrigin: 'system',
        ipAddress: getClientIp(req),
      });

      res.json({
        ok: true,
        sessionToken: rawToken,
        sessionId,
        expiresAt: expiresAt.toISOString(),
        user: {
          id: userRow.id,
          email: userRow.email,
          displayName: userRow.displayName,
          role: tenant.effectiveRole,
          emailVerified: userRow.emailVerified,
          mfaEnabled: userRow.mfaEnabled,
          organizationId: tenant.organizationId,
          organizationName: tenant.organizationName,
          workspaceId: tenant.workspaceId,
          permissions: getPermissionsForRole(tenant.effectiveRole),
        },
      });
    } catch (err) {
      console.error('[ChromAI Login Error]', err);
      res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  router.post('/auth/logout', async (req, res) => {
    try {
      const ctx = await resolveAuthFromRequest(req);
      if (ctx?.sessionId) {
        await db
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(authSessions.id, ctx.sessionId), eq(authSessions.userId, ctx.userId)));
        await appendAuditLog({
          actorUserId: ctx.userId,
          actorEmail: ctx.email,
          actorRole: ctx.role,
          workspaceId: ctx.workspaceId,
          action: 'USER_LOGOUT',
          resourceType: 'auth_session',
          resourceId: ctx.sessionId,
          dataOrigin: 'system',
          ipAddress: getClientIp(req),
        });
      }
      clearSessionCookie(res, req);
      res.json({ ok: true });
    } catch {
      clearSessionCookie(res, req);
      res.json({ ok: true });
    }
  });

  router.post('/auth/password-reset/request', authRateLimit, async (req, res) => {
    try {
      const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const found = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      let previewToken: string | undefined;
      if (found.length > 0 && found[0].passwordHash) {
        const rawReset = crypto.randomBytes(24).toString('base64url');
        await db
          .update(users)
          .set({
            resetTokenHash: sha256Hex(rawReset),
            resetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
            updatedAt: new Date(),
          })
          .where(eq(users.id, found[0].id));
        if (process.env['NODE_ENV'] !== 'production') {
          previewToken = rawReset;
        }
      }
      res.json({
        ok: true,
        message: 'If an email/password account exists for that address, a reset token has been generated.',
        ...(previewToken ? { resetTokenPreview: previewToken } : {}),
      });
    } catch (err) {
      console.error('[ChromAI Reset Request Error]', err);
      res.status(500).json({ error: 'Password reset request failed.' });
    }
  });

  router.post('/auth/password-reset/confirm', authRateLimit, async (req, res) => {
    try {
      const { token, newPassword } = req.body ?? {};
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.reason });
        return;
      }
      if (typeof token !== 'string' || token.length < 16) {
        res.status(400).json({ error: 'Invalid reset token.' });
        return;
      }
      const found = await db
        .select()
        .from(users)
        .where(eq(users.resetTokenHash, sha256Hex(token)))
        .limit(1);
      const userRow = found[0];
      if (!userRow || !userRow.resetTokenExpiresAt || userRow.resetTokenExpiresAt < new Date()) {
        res.status(400).json({ error: 'Reset token is invalid or expired.' });
        return;
      }

      await db
        .update(users)
        .set({
          passwordHash: hashPassword(newPassword),
          resetTokenHash: null,
          resetTokenExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userRow.id));

      // Revoke all existing sessions after password change
      await db
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, userRow.id), isNull(authSessions.revokedAt)));

      res.json({ ok: true, message: 'Password updated and all prior sessions revoked.' });
    } catch (err) {
      console.error('[ChromAI Reset Confirm Error]', err);
      res.status(500).json({ error: 'Password reset failed.' });
    }
  });

  router.get('/auth/session', async (req: AuthRequest, res) => {
    try {
      const auth = await resolveAuthFromRequest(req);
      if (!auth) {
        res.json({ authenticated: false, user: null, aiConsent: null });
        return;
      }
      const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      const [consentRow] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);
      const [wsRow] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, auth.workspaceId))
        .limit(1);

      res.json({
        authenticated: true,
        user: {
          id: auth.userId,
          email: auth.email,
          displayName: auth.displayName,
          role: auth.role,
          authMethod: auth.authMethod,
          emailVerified: auth.emailVerified,
          mfaEnabled: auth.mfaEnabled,
          retentionDays: userRow?.retentionDays ?? 365,
          deletionPolicy: userRow?.deletionPolicy ?? 'hard-delete',
          organizationId: auth.organizationId,
          organizationName: auth.organizationName,
          workspaceId: auth.workspaceId,
          workspaceName: wsRow?.name ?? 'Private Lab Workspace',
          permissions: auth.permissions,
        },
        aiConsent: consentRow
          ? {
              enabled: consentRow.enabled,
              provider: consentRow.provider,
              redactPii: consentRow.redactPii,
              categories: consentRow.categoriesJson,
              grantedAt: consentRow.grantedAt,
              withdrawnAt: consentRow.withdrawnAt,
            }
          : null,
      });
    } catch (err) {
      console.error('[ChromAI /auth/session Error]', err);
      res.json({ authenticated: false, user: null, aiConsent: null });
    }
  });

  router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      const [consentRow] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);
      const [wsRow] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, auth.workspaceId))
        .limit(1);

      res.json({
        user: {
          id: auth.userId,
          email: auth.email,
          displayName: auth.displayName,
          role: auth.role,
          authMethod: auth.authMethod,
          emailVerified: auth.emailVerified,
          mfaEnabled: auth.mfaEnabled,
          retentionDays: userRow?.retentionDays ?? 365,
          deletionPolicy: userRow?.deletionPolicy ?? 'hard-delete',
          organizationId: auth.organizationId,
          organizationName: auth.organizationName,
          workspaceId: auth.workspaceId,
          workspaceName: wsRow?.name ?? 'Private Lab Workspace',
          permissions: auth.permissions,
        },
        aiConsent: consentRow
          ? {
              enabled: consentRow.enabled,
              provider: consentRow.provider,
              redactPii: consentRow.redactPii,
              categories: consentRow.categoriesJson,
              grantedAt: consentRow.grantedAt,
              withdrawnAt: consentRow.withdrawnAt,
            }
          : null,
      });
    } catch (err) {
      console.error('[ChromAI /auth/me Error]', err);
      res.status(500).json({ error: 'Failed to load authenticated profile.' });
    }
  });

  router.post('/auth/mfa/setup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const secret = generateTotpSecret();
      await db
        .update(users)
        .set({ mfaSecretEncrypted: encryptAtRest(secret), updatedAt: new Date() })
        .where(eq(users.id, auth.userId));
      res.json({
        secret,
        otpAuthUri: buildTotpOtpAuthUri(auth.email, secret),
      });
    } catch (err) {
      console.error('[ChromAI MFA Setup Error]', err);
      res.status(500).json({ error: 'Failed to initialize MFA.' });
    }
  });

  router.post('/auth/mfa/enable', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { code } = req.body ?? {};
      const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      if (!userRow?.mfaSecretEncrypted) {
        res.status(400).json({ error: 'Initialize MFA setup first.' });
        return;
      }
      const secret = decryptAtRest(userRow.mfaSecretEncrypted);
      if (!verifyTotpCode(secret, String(code || ''))) {
        res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
        return;
      }
      await db
        .update(users)
        .set({ mfaEnabled: true, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'MFA_ENABLED',
        resourceType: 'user',
        resourceId: String(auth.userId),
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, mfaEnabled: true });
    } catch (err) {
      console.error('[ChromAI MFA Enable Error]', err);
      res.status(500).json({ error: 'Failed to enable MFA.' });
    }
  });

  router.post('/auth/mfa/disable', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      await db
        .update(users)
        .set({ mfaEnabled: false, mfaSecretEncrypted: null, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));
      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'MFA_DISABLED',
        resourceType: 'user',
        resourceId: String(auth.userId),
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true, mfaEnabled: false });
    } catch (err) {
      console.error('[ChromAI MFA Disable Error]', err);
      res.status(500).json({ error: 'Failed to disable MFA.' });
    }
  });

  router.get('/auth/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select({
          id: authSessions.id,
          authMethod: authSessions.authMethod,
          ipAddress: authSessions.ipAddress,
          userAgent: authSessions.userAgent,
          expiresAt: authSessions.expiresAt,
          revokedAt: authSessions.revokedAt,
          createdAt: authSessions.createdAt,
        })
        .from(authSessions)
        .where(eq(authSessions.userId, auth.userId))
        .orderBy(desc(authSessions.createdAt))
        .limit(20);
      res.json({ sessions: rows, currentSessionId: auth.sessionId ?? null });
    } catch (err) {
      console.error('[ChromAI Sessions List Error]', err);
      res.status(500).json({ error: 'Failed to load active sessions.' });
    }
  });

  router.post('/auth/sessions/:sessionId/revoke', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const sessionId = String(req.params.sessionId || '');
      const updated = await db
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, auth.userId)))
        .returning({ id: authSessions.id });
      if (updated.length === 0) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      res.json({ ok: true, revokedSessionId: sessionId });
    } catch (err) {
      console.error('[ChromAI Session Revoke Error]', err);
      res.status(500).json({ error: 'Failed to revoke session.' });
    }
  });

  // =========================================================================
  // PART 4 & PART 8 — PRIVACY DASHBOARD, CONSENT, EXPORT, RBAC, SUPPORT GRANTS
  // =========================================================================
  router.get('/privacy/overview', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      const [consentRow] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);
      const grants = await db
        .select()
        .from(supportAccessGrants)
        .where(eq(supportAccessGrants.ownerUserId, auth.userId))
        .orderBy(desc(supportAccessGrants.createdAt))
        .limit(25);
      const myAnalyses = await db
        .select({ id: analyses.id })
        .from(analyses)
        .where(eq(analyses.ownerUserId, auth.userId));
      const myFiles = await db
        .select({ id: privateFiles.id })
        .from(privateFiles)
        .where(eq(privateFiles.ownerUserId, auth.userId));
      const myReports = await db
        .select({ id: generatedReports.id })
        .from(generatedReports)
        .where(eq(generatedReports.ownerUserId, auth.userId));
      const myAiConvs = await db
        .select()
        .from(aiConversations)
        .where(eq(aiConversations.ownerUserId, auth.userId))
        .orderBy(desc(aiConversations.createdAt))
        .limit(20);

      res.json({
        retentionDays: userRow?.retentionDays ?? 365,
        deletionPolicy: userRow?.deletionPolicy ?? 'hard-delete',
        aiConsent: consentRow
          ? {
              enabled: consentRow.enabled,
              provider: consentRow.provider,
              redactPii: consentRow.redactPii,
              categories: consentRow.categoriesJson,
              grantedAt: consentRow.grantedAt,
              withdrawnAt: consentRow.withdrawnAt,
            }
          : null,
        counts: {
          analyses: myAnalyses.length,
          privateFiles: myFiles.length,
          reports: myReports.length,
          aiEvents: myAiConvs.length,
        },
        supportGrants: grants,
        aiSharingHistory: myAiConvs,
        privacyGuarantees: {
          tenantIsolation: 'Strict server-derived owner_user_id filtering on every PostgreSQL query',
          supportAccessPolicy:
            'Platform Support Administrators have zero automatic access to private analytical content unless explicitly authorized via a revocable time-limited Support Access Grant.',
          aiDisclosure:
            'External AI features send minimized, PII-redacted numerical metrics to Google Gemini API only when explicit consent is enabled.',
          complianceNotice:
            'ChromAI provides security engineering controls and append-only audit logging, but does not claim formal 21 CFR Part 11 or ISO/IEC 17025 certification.',
        },
      });
    } catch (err) {
      console.error('[ChromAI Privacy Overview Error]', err);
      res.status(500).json({ error: 'Failed to load privacy overview.' });
    }
  });

  router.put('/privacy/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const retentionDays = Number(req.body?.retentionDays);
      const deletionPolicy = req.body?.deletionPolicy;
      if (!Number.isInteger(retentionDays) || retentionDays < 7 || retentionDays > 3650) {
        res.status(400).json({ error: 'Retention period must be between 7 and 3650 days.' });
        return;
      }
      if (deletionPolicy !== 'hard-delete' && deletionPolicy !== 'anonymize-audit') {
        res.status(400).json({ error: 'Invalid deletion policy.' });
        return;
      }
      const [prev] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      await db
        .update(users)
        .set({ retentionDays, deletionPolicy, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'PRIVACY_SETTINGS_UPDATED',
        resourceType: 'user_privacy',
        resourceId: String(auth.userId),
        previousValue: { retentionDays: prev?.retentionDays, deletionPolicy: prev?.deletionPolicy },
        updatedValue: { retentionDays, deletionPolicy },
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, retentionDays, deletionPolicy });
    } catch (err) {
      console.error('[ChromAI Privacy Settings Error]', err);
      res.status(500).json({ error: 'Failed to update privacy settings.' });
    }
  });

  router.get('/privacy/consent', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [row] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, req.auth!.userId))
        .limit(1);
      res.json({
        consent: row
          ? {
              enabled: row.enabled,
              provider: row.provider,
              redactPii: row.redactPii,
              categories: row.categoriesJson,
              grantedAt: row.grantedAt,
              withdrawnAt: row.withdrawnAt,
            }
          : null,
      });
    } catch (err) {
      console.error('[ChromAI Consent Get Error]', err);
      res.status(500).json({ error: 'Failed to load AI consent status.' });
    }
  });

  router.put('/privacy/consent', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const enabled = Boolean(req.body?.enabled);
      const redactPii = req.body?.redactPii !== false;
      const incomingCats = (req.body?.categories ?? {}) as Record<string, unknown>;
      const normalizedCategories: Record<AiConsentCategory, boolean> = {
        chromatogramMetrics: Boolean(incomingCats.chromatogramMetrics ?? enabled),
        calibrationSummary: Boolean(incomingCats.calibrationSummary ?? enabled),
        qcMetrics: Boolean(incomingCats.qcMetrics ?? enabled),
        spectralPeaks: Boolean(incomingCats.spectralPeaks ?? enabled),
        troubleshootingSymptoms: Boolean(incomingCats.troubleshootingSymptoms ?? enabled),
        researchQueries: Boolean(incomingCats.researchQueries ?? enabled),
        imageDigitization: Boolean(incomingCats.imageDigitization ?? enabled),
      };

      const now = new Date();
      const [prev] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);

      const updated = await db
        .insert(aiConsents)
        .values({
          userId: auth.userId,
          enabled,
          redactPii,
          categoriesJson: normalizedCategories,
          grantedAt: enabled ? now : null,
          withdrawnAt: enabled ? null : now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: aiConsents.userId,
          set: {
            enabled,
            redactPii,
            categoriesJson: normalizedCategories,
            grantedAt: enabled ? now : prev?.grantedAt ?? null,
            withdrawnAt: enabled ? null : now,
            updatedAt: now,
          },
        })
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: enabled ? 'AI_CONSENT_GRANTED' : 'AI_CONSENT_WITHDRAWN',
        resourceType: 'ai_consent',
        resourceId: String(auth.userId),
        previousValue: prev
          ? { enabled: prev.enabled, redactPii: prev.redactPii, categories: prev.categoriesJson }
          : null,
        updatedValue: { enabled, redactPii, categories: normalizedCategories },
        ipAddress: getClientIp(req),
      });

      res.json({
        ok: true,
        consent: {
          enabled: updated[0].enabled,
          provider: updated[0].provider,
          redactPii: updated[0].redactPii,
          categories: updated[0].categoriesJson,
          grantedAt: updated[0].grantedAt,
          withdrawnAt: updated[0].withdrawnAt,
        },
      });
    } catch (err) {
      console.error('[ChromAI Consent Update Error]', err);
      res.status(500).json({ error: 'Failed to save AI consent preference.' });
    }
  });

  router.post('/privacy/support-grants', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const supportEmail = typeof req.body?.supportEmail === 'string' ? req.body.supportEmail.trim().toLowerCase() : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const durationHours = Math.max(1, Math.min(72, Number(req.body?.durationHours) || 4));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
        res.status(400).json({ error: 'Valid support engineer email is required.' });
        return;
      }

      const grantId = `sup_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const expiresAt = new Date(Date.now() + durationHours * 3600 * 1000);
      const inserted = await db
        .insert(supportAccessGrants)
        .values({
          id: grantId,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          supportEmail,
          scope: 'read-only-diagnostics',
          reason: reason || 'User-authorized diagnostic assistance',
          expiresAt,
        })
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'SUPPORT_ACCESS_GRANTED',
        resourceType: 'support_access_grant',
        resourceId: grantId,
        updatedValue: { supportEmail, durationHours, expiresAt: expiresAt.toISOString() },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ ok: true, grant: inserted[0] });
    } catch (err) {
      console.error('[ChromAI Support Grant Error]', err);
      res.status(500).json({ error: 'Failed to create support access grant.' });
    }
  });

  router.post('/privacy/support-grants/:grantId/revoke', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const grantId = String(req.params.grantId || '');
      const updated = await db
        .update(supportAccessGrants)
        .set({ revokedAt: new Date() })
        .where(and(eq(supportAccessGrants.id, grantId), eq(supportAccessGrants.ownerUserId, auth.userId)))
        .returning();

      if (updated.length === 0) {
        res.status(404).json({ error: 'Support access grant not found.' });
        return;
      }

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'SUPPORT_ACCESS_REVOKED',
        resourceType: 'support_access_grant',
        resourceId: grantId,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, grant: updated[0] });
    } catch (err) {
      console.error('[ChromAI Support Revoke Error]', err);
      res.status(500).json({ error: 'Failed to revoke support access grant.' });
    }
  });

  router.get('/privacy/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const [
        userRows,
        wsRows,
        analysisRows,
        qcRows,
        labRows,
        fileRows,
        reportRows,
        consentRows,
        convRows,
        copilotConvRows,
        copilotMsgRows,
        grantRows,
        auditRows,
      ] = await Promise.all([
        db
          .select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            role: users.role,
            emailVerified: users.emailVerified,
            mfaEnabled: users.mfaEnabled,
            retentionDays: users.retentionDays,
            deletionPolicy: users.deletionPolicy,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.id, auth.userId)),
        db.select().from(workspaces).where(eq(workspaces.ownerUserId, auth.userId)),
        db.select().from(analyses).where(eq(analyses.ownerUserId, auth.userId)),
        db.select().from(qcRecords).where(eq(qcRecords.ownerUserId, auth.userId)),
        db.select().from(labWorkspacesState).where(eq(labWorkspacesState.ownerUserId, auth.userId)),
        db.select().from(privateFiles).where(eq(privateFiles.ownerUserId, auth.userId)),
        db.select().from(generatedReports).where(eq(generatedReports.ownerUserId, auth.userId)),
        db.select().from(aiConsents).where(eq(aiConsents.userId, auth.userId)),
        db.select().from(aiConversations).where(eq(aiConversations.ownerUserId, auth.userId)),
        db.select().from(copilotConversations).where(eq(copilotConversations.ownerUserId, auth.userId)),
        db.select().from(copilotMessages).where(eq(copilotMessages.ownerUserId, auth.userId)),
        db.select().from(supportAccessGrants).where(eq(supportAccessGrants.ownerUserId, auth.userId)),
        db.select().from(auditLogs).where(eq(auditLogs.actorUserId, auth.userId)),
      ]);

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'USER_DATA_EXPORTED',
        resourceType: 'user_export',
        resourceId: String(auth.userId),
        ipAddress: getClientIp(req),
      });

      res.setHeader('Content-Disposition', `attachment; filename="ChromAI_UserExport_${auth.userId}.json"`);
      res.json({
        exportedAt: new Date().toISOString(),
        softwareVersion: CHROMAI_SOFTWARE_VERSION,
        profile: userRows[0] ?? null,
        workspaces: wsRows,
        analyses: analysisRows,
        qcRecords: qcRows,
        labWorkspaceState: labRows,
        privateFiles: fileRows,
        generatedReports: reportRows,
        aiConsent: consentRows[0] ?? null,
        aiConversations: convRows,
        copilotConversations: copilotConvRows,
        copilotMessages: copilotMsgRows,
        supportAccessGrants: grantRows,
        auditLogs: auditRows,
      });
    } catch (err) {
      console.error('[ChromAI Export Data Error]', err);
      res.status(500).json({ error: 'Failed to export user data.' });
    }
  });

  router.delete('/privacy/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const policy =
        req.body?.deletionPolicy === 'anonymize-audit' || req.body?.deletionPolicy === 'hard-delete'
          ? req.body.deletionPolicy
          : userRow.deletionPolicy;

      // 1. Delete all private files owned by this user from disk
      const userFiles = await db
        .select({ storedRelPath: privateFiles.storedRelPath })
        .from(privateFiles)
        .where(eq(privateFiles.ownerUserId, auth.userId));
      for (const f of userFiles) {
        await deletePrivateFileIfExists(f.storedRelPath);
      }

      // 2. Apply configured audit log deletion policy
      if (policy === 'anonymize-audit') {
        const anonEmail = `deleted_${sha256Hex(auth.email).slice(0, 12)}@redacted.local`;
        await db
          .update(auditLogs)
          .set({ actorUserId: null, actorEmail: anonEmail, ipAddress: '' })
          .where(eq(auditLogs.actorUserId, auth.userId));
      } else {
        await db.delete(auditLogs).where(eq(auditLogs.actorUserId, auth.userId));
      }

      // 3. Delete user row (PostgreSQL ON DELETE CASCADE removes workspaces, sessions, analyses, QC, lab state, files, reports, consents, AI conversations, support grants)
      await db.delete(users).where(eq(users.id, auth.userId));
      clearSessionCookie(res, req);

      res.json({
        ok: true,
        deletedUserId: auth.userId,
        appliedPolicy: policy,
        deletedFilesCount: userFiles.length,
      });
    } catch (err) {
      console.error('[ChromAI Account Deletion Error]', err);
      res.status(500).json({ error: 'Account deletion failed.' });
    }
  });

  // --- RBAC Roles Configuration (Part 8) ---
  router.get('/workspace/roles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const members = await db
        .select({
          userId: workspaceMembers.userId,
          role: workspaceMembers.role,
          email: users.email,
          displayName: users.displayName,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, auth.workspaceId));

      res.json({
        currentRole: auth.role,
        currentPermissions: auth.permissions,
        availableRoles: VALID_RBAC_ROLES,
        permissionMatrix: ROLE_PERMISSION_MATRIX,
        members,
      });
    } catch (err) {
      console.error('[ChromAI Workspace Roles Error]', err);
      res.status(500).json({ error: 'Failed to load workspace roles.' });
    }
  });

  router.put('/workspace/my-role', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const nextRole = req.body?.role as RbacRole;
      if (!VALID_RBAC_ROLES.includes(nextRole)) {
        res.status(400).json({ error: 'Invalid RBAC role.' });
        return;
      }
      // Verify the authenticated user owns this personal workspace before switching persona role within their own workspace
      const [ws] = await db
        .select()
        .from(workspaces)
        .where(and(eq(workspaces.id, auth.workspaceId), eq(workspaces.ownerUserId, auth.userId)))
        .limit(1);
      if (!ws) {
        res.status(403).json({ error: 'Only workspace owners can modify workspace role configuration.' });
        return;
      }

      await db
        .update(users)
        .set({ role: nextRole, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));
      await db
        .update(workspaceMembers)
        .set({ role: nextRole })
        .where(and(eq(workspaceMembers.workspaceId, auth.workspaceId), eq(workspaceMembers.userId, auth.userId)));

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKSPACE_ROLE_CHANGED',
        resourceType: 'workspace_member',
        resourceId: String(auth.userId),
        previousValue: { role: auth.role },
        updatedValue: { role: nextRole },
        ipAddress: getClientIp(req),
      });

      res.json({
        ok: true,
        role: nextRole,
        permissions: getPermissionsForRole(nextRole),
      });
    } catch (err) {
      console.error('[ChromAI Role Change Error]', err);
      res.status(500).json({ error: 'Failed to update workspace role.' });
    }
  });

  // =========================================================================
  // PART 2 — PRIVATE OWNER-SCOPED ANALYSES, QC & LAB WORKSPACE STATE
  // =========================================================================
  router.get('/analyses', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(analyses)
        .where(and(eq(analyses.ownerUserId, auth.userId), eq(analyses.workspaceId, auth.workspaceId)))
        .orderBy(desc(analyses.updatedAt))
        .limit(100);

      res.json({
        records: rows.map((r) => ({
          ...(r.payloadJson as Record<string, unknown>),
          id: r.id,
          name: r.name,
          sampleId: r.sampleId,
          reviewStatus: r.reviewStatus,
          dataClassification: r.dataClassification,
        })),
      });
    } catch (err) {
      console.error('[ChromAI GET /analyses Error]', err);
      res.status(500).json({ error: 'Failed to load analyses.' });
    }
  });

  router.get('/analyses/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id || '');
      const rows = await db.select().from(analyses).where(eq(analyses.id, id)).limit(1);
      if (rows.length === 0) {
        res.status(404).json({ error: 'Analysis record not found.' });
        return;
      }
      if (rows[0].ownerUserId !== auth.userId) {
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'UNAUTHORIZED_ANALYSIS_ACCESS_BLOCKED',
          resourceType: 'analysis',
          resourceId: id,
          ipAddress: getClientIp(req),
        });
        res.status(403).json({ error: 'Access denied: you do not own this analysis record.' });
        return;
      }
      const r = rows[0];
      res.json({
        record: {
          ...(r.payloadJson as Record<string, unknown>),
          id: r.id,
          name: r.name,
          sampleId: r.sampleId,
          reviewStatus: r.reviewStatus,
          dataClassification: r.dataClassification,
        },
      });
    } catch (err) {
      console.error('[ChromAI GET /analyses/:id Error]', err);
      res.status(500).json({ error: 'Failed to retrieve analysis.' });
    }
  });

  router.post(
    '/analyses',
    requireAuth,
    requirePermission((p) => p.canCreateEditAnalyses, 'Your role does not permit creating or editing analyses.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const record = req.body;
        if (!record || typeof record.id !== 'string' || !record.raw) {
          res.status(400).json({ error: 'Invalid analysis record payload.' });
          return;
        }
        const safeId = record.id.trim().slice(0, 120);
        const existing = await db.select().from(analyses).where(eq(analyses.id, safeId)).limit(1);

        // Strict IDOR protection: NEVER overwrite another user's analysis ID
        if (existing.length > 0 && existing[0].ownerUserId !== auth.userId) {
          res.status(403).json({ error: 'Access denied: cannot modify another user’s analysis.' });
          return;
        }
        // Part 5 Scientific Governance: Approved results are immutable without a new documented version
        if (existing.length > 0 && existing[0].isLocked) {
          res.status(409).json({
            error:
              'Approved analysis is locked and cannot be overwritten directly. Create a new documented version via Scientific Review & Approval.',
            code: 'APPROVED_RESULT_LOCKED',
          });
          return;
        }

        const name = String(record.name || record.raw?.name || 'Untitled Analysis').slice(0, 160);
        const sampleId = String(record.sampleId || record.raw?.sampleId || record.raw?.name || '').slice(0, 120);
        const technique = String(record.raw?.technique || 'HPLC').slice(0, 40);
        const now = new Date();

        if (existing.length > 0) {
          await db
            .update(analyses)
            .set({
              name,
              sampleId,
              technique,
              organizationId: auth.organizationId,
              payloadJson: record,
              updatedAt: now,
            })
            .where(and(eq(analyses.id, safeId), eq(analyses.ownerUserId, auth.userId)));
        } else {
          await db.insert(analyses).values({
            id: safeId,
            ownerUserId: auth.userId,
            workspaceId: auth.workspaceId,
            organizationId: auth.organizationId,
            name,
            sampleId,
            technique,
            dataClassification: record.raw?.isSynthetic ? 'processed' : 'raw',
            reviewStatus: 'draft',
            currentVersion: 1,
            isLocked: false,
            payloadJson: record,
            createdAt: now,
            updatedAt: now,
          });
          await dispatchOrgWebhookEvent(auth.organizationId, 'analysis.completed', {
            analysisId: safeId,
            sampleId,
            technique,
          });
        }

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: existing.length > 0 ? 'ANALYSIS_UPDATED' : 'ANALYSIS_CREATED',
          resourceType: 'analysis',
          resourceId: safeId,
          dataOrigin: 'raw',
          previousValue: existing.length > 0 ? { name: existing[0].name, sampleId: existing[0].sampleId } : null,
          updatedValue: { name, sampleId, technique },
          ipAddress: getClientIp(req),
        });

        res.json({ ok: true, id: safeId, sampleId });
      } catch (err) {
        console.error('[ChromAI POST /analyses Error]', err);
        res.status(500).json({ error: 'Failed to save analysis.' });
      }
    }
  );

  router.patch('/analyses/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id || '');
      const existing = await db.select().from(analyses).where(eq(analyses.id, id)).limit(1);
      if (existing.length === 0) {
        res.status(404).json({ error: 'Analysis record not found.' });
        return;
      }
      if (existing[0].ownerUserId !== auth.userId) {
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'UNAUTHORIZED_ANALYSIS_MODIFY_BLOCKED',
          resourceType: 'analysis',
          resourceId: id,
          ipAddress: getClientIp(req),
        });
        res.status(403).json({ error: 'Access denied: cannot modify another user’s sample or analysis.' });
        return;
      }
      if (existing[0].isLocked) {
        res.status(409).json({
          error:
            'Approved analysis is locked and immutable. Create a new version with a documented change reason instead.',
          code: 'APPROVED_RESULT_LOCKED',
        });
        return;
      }

      const patch = req.body ?? {};
      const nextReviewStatus =
        typeof patch.reviewStatus === 'string' && ['draft', 'in-review', 'approved', 'rejected'].includes(patch.reviewStatus)
          ? patch.reviewStatus
          : existing[0].reviewStatus;

      if (
        (nextReviewStatus === 'approved' || nextReviewStatus === 'rejected') &&
        !auth.permissions.canReviewApproveRuns
      ) {
        res.status(403).json({
          error: `Role "${auth.role}" cannot approve or reject analytical runs. Requires Laboratory Reviewer, QA Manager, or Workspace Owner.`,
        });
        return;
      }

      const nextName = typeof patch.name === 'string' ? patch.name.trim().slice(0, 160) : existing[0].name;
      const nextSampleId =
        typeof patch.sampleId === 'string' ? patch.sampleId.trim().slice(0, 120) : existing[0].sampleId;

      if (
        (nextName !== existing[0].name || nextSampleId !== existing[0].sampleId) &&
        !auth.permissions.canCreateEditAnalyses
      ) {
        res.status(403).json({
          error: `Role "${auth.role}" does not permit modifying analysis metadata.`,
        });
        return;
      }

      const updatedPayload = {
        ...(existing[0].payloadJson as Record<string, unknown>),
        name: nextName,
        sampleId: nextSampleId,
        reviewStatus: nextReviewStatus,
      };

      await db
        .update(analyses)
        .set({
          name: nextName,
          sampleId: nextSampleId,
          reviewStatus: nextReviewStatus,
          payloadJson: updatedPayload,
          updatedAt: new Date(),
        })
        .where(and(eq(analyses.id, id), eq(analyses.ownerUserId, auth.userId)));

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'ANALYSIS_METADATA_MODIFIED',
        resourceType: 'analysis',
        resourceId: id,
        dataOrigin: 'processed',
        reviewStatus: nextReviewStatus,
        previousValue: {
          name: existing[0].name,
          sampleId: existing[0].sampleId,
          reviewStatus: existing[0].reviewStatus,
        },
        updatedValue: {
          name: nextName,
          sampleId: nextSampleId,
          reviewStatus: nextReviewStatus,
        },
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, id, name: nextName, sampleId: nextSampleId, reviewStatus: nextReviewStatus });
    } catch (err) {
      console.error('[ChromAI PATCH /analyses/:id Error]', err);
      res.status(500).json({ error: 'Failed to update analysis metadata.' });
    }
  });

  router.delete(
    '/analyses/:id',
    requireAuth,
    requirePermission((p) => p.canDeleteOwnAnalyses, 'Your role does not permit deleting analyses.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const existing = await db.select().from(analyses).where(eq(analyses.id, id)).limit(1);
        if (existing.length === 0) {
          res.status(404).json({ error: 'Analysis record not found.' });
          return;
        }
        if (existing[0].ownerUserId !== auth.userId) {
          res.status(403).json({ error: 'Access denied: cannot delete another user’s analysis.' });
          return;
        }
        await db.delete(analyses).where(and(eq(analyses.id, id), eq(analyses.ownerUserId, auth.userId)));
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'ANALYSIS_DELETED',
          resourceType: 'analysis',
          resourceId: id,
          previousValue: { name: existing[0].name, sampleId: existing[0].sampleId },
          ipAddress: getClientIp(req),
        });
        res.json({ ok: true });
      } catch (err) {
        console.error('[ChromAI DELETE /analyses/:id Error]', err);
        res.status(500).json({ error: 'Failed to delete analysis.' });
      }
    }
  );

  // --- Quality Control (Strictly Owner-Scoped) ---
  router.get('/qc', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(qcRecords)
        .where(and(eq(qcRecords.ownerUserId, auth.userId), eq(qcRecords.workspaceId, auth.workspaceId)))
        .limit(1);
      res.json({ records: Array.isArray(rows[0]?.recordsJson) ? rows[0].recordsJson : [] });
    } catch (err) {
      console.error('[ChromAI GET /qc Error]', err);
      res.status(500).json({ error: 'Failed to load QC records.' });
    }
  });

  router.post('/qc', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { records } = req.body ?? {};
      if (!Array.isArray(records)) {
        res.status(400).json({ error: 'QC records array is required.' });
        return;
      }
      const trimmed = records.slice(0, 250);
      await db
        .insert(qcRecords)
        .values({
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          recordsJson: trimmed,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [qcRecords.ownerUserId, qcRecords.workspaceId],
          set: { recordsJson: trimmed, updatedAt: new Date() },
        });
      res.json({ ok: true, count: trimmed.length });
    } catch (err) {
      console.error('[ChromAI POST /qc Error]', err);
      res.status(500).json({ error: 'Failed to save QC records.' });
    }
  });

  // --- Laboratory Workspace State (LIMS/ELN/Workflows — Strictly Owner-Scoped) ---
  router.get('/lab-state', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(labWorkspacesState)
        .where(
          and(
            eq(labWorkspacesState.ownerUserId, auth.userId),
            eq(labWorkspacesState.workspaceId, auth.workspaceId)
          )
        )
        .limit(1);
      const state = rows[0]?.stateJson ?? null;
      res.json({ state, labState: state });
    } catch (err) {
      console.error('[ChromAI GET /lab-state Error]', err);
      res.status(500).json({ error: 'Failed to load lab workspace state.' });
    }
  });

  router.post('/lab-state', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const state = req.body?.state ?? req.body?.labState;
      if (
        !state ||
        typeof state !== 'object' ||
        !Array.isArray(state.samples) ||
        !Array.isArray(state.reagents) ||
        !Array.isArray(state.standards)
      ) {
        res.status(400).json({ error: 'Invalid laboratory workspace state payload.' });
        return;
      }
      await db
        .insert(labWorkspacesState)
        .values({
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          stateJson: state,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [labWorkspacesState.ownerUserId, labWorkspacesState.workspaceId],
          set: { stateJson: state, updatedAt: new Date() },
        });
      res.json({ ok: true });
    } catch (err) {
      console.error('[ChromAI POST /lab-state Error]', err);
      res.status(500).json({ error: 'Failed to save lab workspace state.' });
    }
  });

  // =========================================================================
  // PART 6 — PRIVATE FILE STORAGE & OWNER-RESTRICTED SIGNED DOWNLOADS
  // =========================================================================
  router.post('/files/upload', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { fileName, mimeType, category = 'spectrum', dataBase64, metadata = {} } = req.body ?? {};
      const validCategories = ['chromatogram', 'spectrum', 'attachment'] as const;
      if (!validCategories.includes(category)) {
        res.status(400).json({ error: 'Invalid file category.' });
        return;
      }
      if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
        res.status(400).json({ error: 'File content (base64) is required.' });
        return;
      }
      const buffer = Buffer.from(dataBase64, 'base64');
      const safeName = sanitizeOriginalFilename(fileName || 'upload.csv');
      const check = validateUploadFile(safeName, String(mimeType || 'text/plain'), buffer);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const stored = await writePrivateFileBuffer(auth.userId, category, check.ext, buffer);
      const fileId = `file_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      const [inserted] = await db
        .insert(privateFiles)
        .values({
          id: fileId,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          category,
          originalFilename: safeName,
          storedRelPath: stored.storedRelPath,
          mimeType: check.normalizedMime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          metadataJson: typeof metadata === 'object' && metadata ? metadata : {},
        })
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'PRIVATE_FILE_UPLOADED',
        resourceType: category,
        resourceId: fileId,
        dataOrigin: 'raw',
        updatedValue: { originalFilename: safeName, sizeBytes: stored.sizeBytes, sha256: stored.sha256 },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        ok: true,
        file: {
          id: inserted.id,
          category: inserted.category,
          originalFilename: inserted.originalFilename,
          mimeType: inserted.mimeType,
          sizeBytes: inserted.sizeBytes,
          sha256: inserted.sha256,
          createdAt: inserted.createdAt,
        },
      });
    } catch (err) {
      console.error('[ChromAI File Upload Error]', err);
      res.status(500).json({ error: 'Private file upload failed.' });
    }
  });

  router.get('/files', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select({
          id: privateFiles.id,
          category: privateFiles.category,
          originalFilename: privateFiles.originalFilename,
          mimeType: privateFiles.mimeType,
          sizeBytes: privateFiles.sizeBytes,
          sha256: privateFiles.sha256,
          createdAt: privateFiles.createdAt,
        })
        .from(privateFiles)
        .where(eq(privateFiles.ownerUserId, auth.userId))
        .orderBy(desc(privateFiles.createdAt))
        .limit(100);
      res.json({ files: rows });
    } catch (err) {
      console.error('[ChromAI Files List Error]', err);
      res.status(500).json({ error: 'Failed to list private files.' });
    }
  });

  router.post('/files/:fileId/sign', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const fileId = String(req.params.fileId || '');
      const rows = await db.select().from(privateFiles).where(eq(privateFiles.id, fileId)).limit(1);
      if (rows.length === 0) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      if (rows[0].ownerUserId !== auth.userId) {
        res.status(403).json({ error: 'Access denied: cannot sign download URL for another user’s file.' });
        return;
      }
      const signed = createSignedDownloadToken(fileId, auth.userId, 180);
      res.json({
        downloadUrl: `/api/files/${encodeURIComponent(fileId)}/download?token=${encodeURIComponent(signed.token)}`,
        expiresAt: signed.expiresAt,
      });
    } catch (err) {
      console.error('[ChromAI File Sign Error]', err);
      res.status(500).json({ error: 'Failed to generate signed download URL.' });
    }
  });

  router.get('/files/:fileId/download', async (req, res) => {
    try {
      const fileId = String(req.params.fileId || '');
      const rows = await db.select().from(privateFiles).where(eq(privateFiles.id, fileId)).limit(1);
      if (rows.length === 0) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      const fileRow = rows[0];

      // Authorize either via authenticated owner OR valid short-lived HMAC signed URL token for this exact file & owner
      const signedToken =
        typeof req.query.token === 'string'
          ? req.query.token
          : typeof req.query.sig === 'string'
          ? req.query.sig
          : '';
      const authCtx = await resolveAuthFromRequest(req);

      let authorized = false;
      if (signedToken) {
        const verified = verifySignedDownloadToken(signedToken);
        if (verified.valid && verified.fileId === fileRow.id && verified.ownerUserId === fileRow.ownerUserId) {
          // If a different user is also authenticated on this request, reject cross-user token replay
          if (!authCtx || authCtx.userId === fileRow.ownerUserId) {
            authorized = true;
          }
        }
      } else if (authCtx && authCtx.userId === fileRow.ownerUserId) {
        authorized = true;
      }

      if (!authorized) {
        res.status(authCtx ? 403 : 401).json({
          error: authCtx
            ? 'Access denied: you do not have permission to download this private file.'
            : 'Authentication or valid signed download URL required.',
        });
        return;
      }

      const buf = await readPrivateFileBuffer(fileRow.storedRelPath);
      await appendAuditLog({
        actorUserId: authCtx?.userId ?? fileRow.ownerUserId,
        actorEmail: authCtx?.email ?? `owner_${fileRow.ownerUserId}`,
        actorRole: authCtx?.role ?? 'Workspace Owner',
        workspaceId: fileRow.workspaceId,
        action: 'PRIVATE_FILE_DOWNLOADED',
        resourceType: fileRow.category,
        resourceId: fileRow.id,
        ipAddress: getClientIp(req),
      });

      res.setHeader('Content-Type', fileRow.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeOriginalFilename(fileRow.originalFilename)}"`);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buf);
    } catch (err) {
      console.error('[ChromAI File Download Error]', err);
      res.status(500).json({ error: 'Failed to download private file.' });
    }
  });

  // --- Server-Side A4 Scientific PDF Reports (Owner-Isolated & Stored Privately) ---
  router.post('/reports/pdf', requireAuth, pdfRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const check = validatePdfPayload(req.body);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const output = await generatePdfReport(check.data);
      const stored = await writePrivateFileBuffer(auth.userId, 'pdf_report', '.pdf', output.buffer);
      const fileId = `file_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      await db.insert(privateFiles).values({
        id: fileId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        category: 'pdf_report',
        originalFilename: output.filename,
        storedRelPath: stored.storedRelPath,
        mimeType: 'application/pdf',
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        metadataJson: { reportId: output.reportId },
      });

      await db.insert(generatedReports).values({
        id: output.reportId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        fileId,
        title: check.data.reportTitle || `Report ${output.reportId}`,
        sampleName: check.data.processed.raw.name,
        instrumentLabel: `${check.data.instrument.manufacturer} ${check.data.instrument.model}`,
        language: check.data.language || 'en',
        peakCount: check.data.processed.peaks.length,
        fileSizeBytes: output.buffer.length,
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'PDF_REPORT_GENERATED',
        resourceType: 'pdf_report',
        resourceId: output.reportId,
        dataOrigin: 'calculated',
        updatedValue: { fileId, filename: output.filename, fileSizeBytes: output.buffer.length },
        ipAddress: getClientIp(req),
      });

      const signed = createSignedDownloadToken(fileId, auth.userId, 300);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${output.filename}"`);
      res.setHeader('Content-Length', String(output.buffer.length));
      res.setHeader('X-Report-Id', output.reportId);
      res.setHeader('X-File-Id', fileId);
      res.setHeader('X-PDF-Engine', output.engine);
      res.setHeader(
        'X-Signed-Download-Url',
        `/api/files/${encodeURIComponent(fileId)}/download?token=${encodeURIComponent(signed.token)}`
      );
      res.status(200).send(output.buffer);
    } catch (err) {
      console.error('[ChromAI PDF Report Error]', err);
      res.status(500).json({ error: 'Failed to generate scientific PDF report.' });
    }
  });

  router.get('/reports/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(generatedReports)
        .where(eq(generatedReports.ownerUserId, auth.userId))
        .orderBy(desc(generatedReports.generatedAt))
        .limit(50);

      res.json({
        reports: rows.map((r) => ({
          reportId: r.id,
          fileId: r.fileId,
          title: r.title,
          sampleName: r.sampleName,
          instrumentLabel: r.instrumentLabel,
          language: r.language,
          generatedAt: r.generatedAt.toISOString(),
          peakCount: r.peakCount,
          fileSizeBytes: r.fileSizeBytes,
        })),
      });
    } catch (err) {
      console.error('[ChromAI Reports History Error]', err);
      res.status(500).json({ error: 'Failed to load report history.' });
    }
  });

  router.get('/reports/:reportId/download', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const reportId = String(req.params.reportId || '');
      const rows = await db
        .select()
        .from(generatedReports)
        .where(eq(generatedReports.id, reportId))
        .limit(1);

      if (rows.length === 0) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (rows[0].ownerUserId !== auth.userId) {
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'UNAUTHORIZED_PDF_DOWNLOAD_BLOCKED',
          resourceType: 'pdf_report',
          resourceId: reportId,
          ipAddress: getClientIp(req),
        });
        res.status(403).json({ error: 'Access denied: you do not own this PDF report.' });
        return;
      }
      if (!rows[0].fileId) {
        res.status(404).json({ error: 'Stored PDF file missing.' });
        return;
      }
      const [fileRow] = await db
        .select()
        .from(privateFiles)
        .where(and(eq(privateFiles.id, rows[0].fileId), eq(privateFiles.ownerUserId, auth.userId)))
        .limit(1);
      if (!fileRow) {
        res.status(404).json({ error: 'Stored PDF file not found.' });
        return;
      }
      const buf = await readPrivateFileBuffer(fileRow.storedRelPath);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeOriginalFilename(fileRow.originalFilename)}"`);
      res.status(200).send(buf);
    } catch (err) {
      console.error('[ChromAI Report Download Error]', err);
      res.status(500).json({ error: 'Failed to download PDF report.' });
    }
  });

  // =========================================================================
  // PART 5 — GEMINI AI ENDPOINTS (CONSENT + WORKSPACE ISOLATION + PII REDACTION)
  // =========================================================================
  router.post('/ai/analyst', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { question, analysisContext, history = [], language = 'en', analysisId, sessionId, workspaceId } =
        req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'chromatogramMetrics', {
        analysisId: analysisId || analysisContext?.id,
        sessionId,
        workspaceId,
      });
      if (!guard.allowed) return;

      if (!question || typeof question !== 'string' || question.trim().length > 4000) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }

      const { sanitized: cleanCtx, redactedFieldsCount } = redactAndMinimizeForAi(
        analysisContext ?? {},
        guard.redactPii
      );
      const { sanitized: cleanQuestion } = redactAndMinimizeForAi(question, guard.redactPii);

      const ai = getGeminiClient();
      const historyText =
        Array.isArray(history) && history.length > 0
          ? `\nPrevious conversation turns:\n${history
              .slice(-6)
              .map((m: { role: string; text: string }) => `${String(m.role).toUpperCase()}: ${String(m.text).slice(0, 600)}`)
              .join('\n')}\n`
          : '';

      const prompt = `Language: ${language === 'ar' ? 'Arabic (العربية العلمية الدقيقة)' : 'English'}

ACTIVE CHROMATOGRAM COMPUTED DATA (Minimized & PII-Redacted Source of Truth):
${JSON.stringify(cleanCtx, null, 2).slice(0, 18000)}
${historyText}
USER QUESTION:
${cleanQuestion}

Provide a clear, structured, scientifically rigorous response strictly adhering to analytical chemistry rules.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: ANALYST_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              citedPeakIds: { type: 'array', items: { type: 'string' } },
              confirmedObservations: { type: 'array', items: { type: 'string' } },
              hypothesesAndTroubleshooting: { type: 'array', items: { type: 'string' } },
              confidenceAndLimitations: { type: 'string' },
              suggestedFollowUps: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'answer',
              'citedPeakIds',
              'confirmedObservations',
              'hypothesesAndTroubleshooting',
              'confidenceAndLimitations',
              'suggestedFollowUps',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      const convId = `aiconv_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await db.insert(aiConversations).values({
        id: convId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        endpoint: '/api/ai/analyst',
        redactedFieldsCount,
        promptPreview: String(cleanQuestion).slice(0, 160),
        responseSummary: String(parsed.answer || '').slice(0, 240),
      });

      res.json({ ...parsed, sessionId: convId, redactedFieldsCount });
    } catch (err) {
      console.error('[ChromAI Analyst Error]', err);
      res.status(502).json({ error: 'AI Analyst request failed.' });
    }
  });

  router.post('/ai/tutor', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { mode = 'explain-chromatogram', level = 'intermediate', language = 'en', analysisContext, analysisId, workspaceId } =
        req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'chromatogramMetrics', {
        analysisId: analysisId || analysisContext?.id,
        workspaceId,
      });
      if (!guard.allowed) return;

      const { sanitized: cleanCtx, redactedFieldsCount } = redactAndMinimizeForAi(
        analysisContext ?? {},
        guard.redactPii
      );
      const ai = getGeminiClient();

      if (mode === 'quiz') {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: `Language: ${language === 'ar' ? 'Arabic (العربية)' : 'English'}\nLevel: ${level}\nACTIVE CHROMATOGRAM DATA:\n${JSON.stringify(cleanCtx, null, 2).slice(0, 14000)}\nCreate 4 analytical chemistry multiple-choice questions grounded in these peaks.`,
          system_instruction: TUTOR_SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      question: { type: 'string' },
                      relatedPeakId: { type: 'string' },
                      options: { type: 'array', items: { type: 'string' } },
                      correctIndex: { type: 'integer' },
                      explanation: { type: 'string' },
                    },
                    required: ['id', 'question', 'options', 'correctIndex', 'explanation'],
                  },
                },
              },
              required: ['title', 'questions'],
            },
          },
        });
        const parsed = JSON.parse(interaction.output_text?.trim() || '{"title":"Quiz","questions":[]}');
        await db.insert(aiConversations).values({
          id: `aiconv_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          endpoint: '/api/ai/tutor',
          redactedFieldsCount,
          promptPreview: `Quiz (${level})`,
          responseSummary: String(parsed.title || 'Quiz'),
        });
        res.json({ mode: 'quiz', ...parsed });
        return;
      }

      const modeInstructions: Record<string, string> = {
        'explain-chromatogram': 'Explain the entire chromatogram step by step.',
        'explain-peaks': 'Walk through each detected peak, RT, Area %, shape, and efficiency.',
        'teach-integration': 'Teach peak integration strategies on this chromatogram.',
        'explain-separation': 'Explain Resolution (Rs), Selectivity, N, and HETP from this run.',
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic (العربية)' : 'English'}\nLevel: ${level}\nTask: ${modeInstructions[mode] ?? modeInstructions['explain-chromatogram']}\nDATA:\n${JSON.stringify(cleanCtx, null, 2).slice(0, 14000)}`,
        system_instruction: TUTOR_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    heading: { type: 'string' },
                    content: { type: 'string' },
                    keyTakeaway: { type: 'string' },
                    citedPeakIds: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['heading', 'content', 'keyTakeaway'],
                },
              },
              practicePrompt: { type: 'string' },
            },
            required: ['title', 'summary', 'sections', 'practicePrompt'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({ mode, ...parsed });
    } catch (err) {
      console.error('[ChromAI Tutor Error]', err);
      res.status(502).json({ error: 'AI Tutor request failed.' });
    }
  });

  router.post('/ai/digitize-image', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { dataBase64, mimeType, fileName = 'chromatogram.png', fileId, workspaceId } = req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'imageDigitization', {
        fileId,
        workspaceId,
      });
      if (!guard.allowed) return;

      if (!dataBase64 || !mimeType) {
        res.status(400).json({ error: 'Base64 file data and mimeType are required.' });
        return;
      }
      const allowedImageMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
      if (!allowedImageMimes.has(String(mimeType))) {
        res.status(400).json({ error: 'Unsupported media type for digitization.' });
        return;
      }

      const ai = getGeminiClient();
      const isPdf = mimeType === 'application/pdf';
      const contentBlock = isPdf
        ? { type: 'document' as const, mime_type: 'application/pdf', data: dataBase64 }
        : { type: 'image' as const, mime_type: mimeType, data: dataBase64 };

      const digitizePrompt = `You are a scientific chromatogram image digitizer (OCR + Computer Vision).
Examine this chromatogram image/document (${sanitizeOriginalFilename(fileName)}) carefully:
1. Detect X-axis range (xMin, xMax) and unit ("min" or "s").
2. Detect Y-axis range (yMin, yMax) and unit.
3. Read visible instrument/detector labels via OCR (never invent unseen labels).
4. Extract 45 to 90 ordered (time, signal) points tracing the baseline and every visible peak apex, shoulders, and valleys from xMin to xMax.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [contentBlock, { type: 'text', text: digitizePrompt }],
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedTitle: { type: 'string' },
              detectedInstrument: { type: 'string' },
              detectedDetector: { type: 'string' },
              xMin: { type: 'number' },
              xMax: { type: 'number' },
              timeUnit: { type: 'string' },
              yMin: { type: 'number' },
              yMax: { type: 'number' },
              signalUnit: { type: 'string' },
              ocrNotes: { type: 'string' },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { time: { type: 'number' }, signal: { type: 'number' } },
                  required: ['time', 'signal'],
                },
              },
            },
            required: ['xMin', 'xMax', 'timeUnit', 'yMin', 'yMax', 'signalUnit', 'points'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      const rawPoints: { time: number; signal: number }[] = Array.isArray(parsed.points)
        ? parsed.points
            .filter((pt: { time: number; signal: number }) => Number.isFinite(pt?.time) && Number.isFinite(pt?.signal))
            .sort((a: { time: number }, b: { time: number }) => a.time - b.time)
        : [];

      if (rawPoints.length < 5) {
        res.status(422).json({
          error: 'Could not extract enough chromatogram curve points from the uploaded image.',
        });
        return;
      }

      const tStart = rawPoints[0].time;
      const tEnd = rawPoints[rawPoints.length - 1].time;
      const denseCount = 400;
      const times: number[] = [];
      const signals: number[] = [];
      let segIdx = 0;
      for (let i = 0; i < denseCount; i++) {
        const t = tStart + (i / (denseCount - 1)) * Math.max(tEnd - tStart, 1e-6);
        while (segIdx < rawPoints.length - 2 && rawPoints[segIdx + 1].time < t) segIdx++;
        const p0 = rawPoints[segIdx];
        const p1 = rawPoints[Math.min(segIdx + 1, rawPoints.length - 1)];
        const dt = p1.time - p0.time;
        const frac = dt > 1e-9 ? Math.max(0, Math.min(1, (t - p0.time) / dt)) : 0;
        times.push(Number(t.toFixed(4)));
        signals.push(Number((p0.signal + frac * (p1.signal - p0.signal)).toFixed(4)));
      }

      res.json({
        detectedTitle: parsed.detectedTitle || sanitizeOriginalFilename(fileName),
        detectedInstrument: parsed.detectedInstrument || '',
        detectedDetector: parsed.detectedDetector || '',
        timeUnit: parsed.timeUnit === 's' ? 's' : 'min',
        signalUnit: parsed.signalUnit || 'mAU',
        ocrNotes: parsed.ocrNotes || 'Curve digitized via OCR & Vision (approximate).',
        times,
        signals,
      });
    } catch (err) {
      console.error('[ChromAI Vision Digitize Error]', err);
      res.status(502).json({ error: 'Image chromatogram digitization failed.' });
    }
  });

  router.post('/ai/copilot', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const {
        question,
        labContext,
        history = [],
        language = 'en',
        analysisId,
        sessionId,
        workspaceId,
        conversationId,
        clientMessageId,
        assistantClientMessageId,
      } = req.body ?? {};

      // Enforce strict conversation ownership before consent/Gemini when conversationId is provided
      let verifiedConv: typeof copilotConversations.$inferSelect | null = null;
      if (typeof conversationId === 'string' && conversationId.trim().length > 0) {
        const ownership = await verifyCopilotConversationOwnership(
          conversationId.trim(),
          auth.userId,
          auth.workspaceId
        );
        if (!ownership.ok) {
          res.status(ownership.status).json({ error: ownership.error });
          return;
        }
        verifiedConv = ownership.conversation;
      }

      const guard = await enforceAiConsentAndOwnership(req, res, 'chromatogramMetrics', {
        analysisId: analysisId || labContext?.chromatogram?.id,
        sessionId,
        workspaceId,
      });
      if (!guard.allowed) return;

      if (!question || typeof question !== 'string' || question.trim().length > 4000) {
        res.status(400).json({ error: 'A valid scientific question is required.' });
        return;
      }

      // Persist the user message idempotently BEFORE invoking Gemini so a model or
      // transient network failure never causes the user's question to be lost.
      let savedUserTurn: Awaited<ReturnType<typeof appendCopilotMessageIdempotent>> | null = null;
      if (verifiedConv) {
        savedUserTurn = await appendCopilotMessageIdempotent({
          conversationId: verifiedConv.id,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          role: 'user',
          content: question.trim(),
          clientMessageId: typeof clientMessageId === 'string' ? clientMessageId : null,
          contextSnapshotRef:
            labContext?.chromatogram?.id ||
            (verifiedConv.pinnedContextJson as { chromatogram?: { id?: string } })?.chromatogram?.id ||
            null,
          autoTitleIfDefault: true,
        });
      }

      // Use the conversation's pinned context as authoritative baseline when bound to a conversation
      const effectiveLabContext =
        labContext && typeof labContext === 'object' && Object.keys(labContext).length > 0
          ? labContext
          : verifiedConv?.pinnedContextJson ?? {};

      const { sanitized: cleanCtx, redactedFieldsCount } = redactAndMinimizeForAi(
        effectiveLabContext,
        guard.redactPii
      );
      const { sanitized: cleanQ } = redactAndMinimizeForAi(question, guard.redactPii);

      const ai = getGeminiClient();
      const historyText =
        Array.isArray(history) && history.length > 0
          ? `\nPrevious turns:\n${history
              .slice(-8)
              .map((m: { role: string; text: string }) => `${String(m.role).toUpperCase()}: ${String(m.text).slice(0, 700)}`)
              .join('\n')}\n`
          : '';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `PINNED LABORATORY CONVERSATION CONTEXT (Minimized & PII-Redacted):\n${JSON.stringify(cleanCtx, null, 2).slice(0, 20000)}\n${historyText}\nANALYST QUESTION:\n${cleanQ}`,
        system_instruction: `You are ChromAI Laboratory Copilot. NEVER fabricate identities or values. Cite only exact deterministic metrics from the conversation's pinned scientific context. Distinguish measured facts from diagnostic hypotheses. Never auto-approve QA decisions. Respond in ${language === 'ar' ? 'scientific Arabic' : 'scientific English'}.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summaryAnswer: { type: 'string' },
              measuredValuesUsed: { type: 'array', items: { type: 'string' } },
              calculationStepsAudited: { type: 'array', items: { type: 'string' } },
              possibleCauses: { type: 'array', items: { type: 'string' } },
              verificationExperiments: { type: 'array', items: { type: 'string' } },
              confidenceAndUncertainty: { type: 'string' },
              citedPeakIds: { type: 'array', items: { type: 'string' } },
              suggestedFollowUps: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'summaryAnswer',
              'measuredValuesUsed',
              'calculationStepsAudited',
              'possibleCauses',
              'verificationExperiments',
              'confidenceAndUncertainty',
              'citedPeakIds',
              'suggestedFollowUps',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      const auditConvId = `aiconv_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await db.insert(aiConversations).values({
        id: auditConvId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        endpoint: '/api/ai/copilot',
        redactedFieldsCount,
        promptPreview: String(cleanQ).slice(0, 160),
        responseSummary: String(parsed.summaryAnswer || '').slice(0, 240),
      });

      let savedAssistantTurn: Awaited<ReturnType<typeof appendCopilotMessageIdempotent>> | null = null;
      if (verifiedConv) {
        savedAssistantTurn = await appendCopilotMessageIdempotent({
          conversationId: verifiedConv.id,
          ownerUserId: auth.userId,
          workspaceId: auth.workspaceId,
          role: 'assistant',
          content: String(parsed.summaryAnswer || 'No summary returned.'),
          clientMessageId:
            typeof assistantClientMessageId === 'string'
              ? assistantClientMessageId
              : typeof clientMessageId === 'string'
                ? `${clientMessageId}:assistant`
                : null,
          structured: parsed,
          contextSnapshotRef:
            labContext?.chromatogram?.id ||
            (verifiedConv.pinnedContextJson as { chromatogram?: { id?: string } })?.chromatogram?.id ||
            null,
          autoTitleIfDefault: false,
        });
      }

      res.json({
        ...parsed,
        sessionId: auditConvId,
        conversationId: verifiedConv?.id ?? null,
        userMessage: savedUserTurn && savedUserTurn.ok ? savedUserTurn.message : null,
        assistantMessage: savedAssistantTurn && savedAssistantTurn.ok ? savedAssistantTurn.message : null,
        conversation:
          savedAssistantTurn && savedAssistantTurn.ok
            ? savedAssistantTurn.conversation
            : savedUserTurn && savedUserTurn.ok
              ? savedUserTurn.conversation
              : null,
        redactedFieldsCount,
      });
    } catch (err) {
      console.error('[ChromAI Copilot Error]', err);
      res.status(502).json({ error: 'AI Laboratory Copilot failed.' });
    }
  });

  router.post('/ai/spectrum', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { spectrumContext, question, language = 'en', fileId, workspaceId } = req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'spectralPeaks', {
        fileId,
        workspaceId,
      });
      if (!guard.allowed) return;
      if (!spectrumContext || typeof spectrumContext !== 'object') {
        res.status(400).json({ error: 'Processed spectrum context is required.' });
        return;
      }
      const { sanitized: cleanCtx, redactedFieldsCount } = redactAndMinimizeForAi(
        spectrumContext,
        guard.redactPii
      );
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic' : 'English'}\nPROCESSED SPECTRUM:\n${JSON.stringify(cleanCtx, null, 2).slice(0, 14000)}\nREQUEST:\n${typeof question === 'string' && question.trim() ? question : 'Interpret major spectral bands and limitations.'}`,
        system_instruction: `You are an Analytical Spectroscopy Specialist. Never claim conclusive identification from a single spectrum alone.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overview: { type: 'string' },
              regionAssignments: { type: 'array', items: { type: 'string' } },
              overlappingOrArtifactNotes: { type: 'array', items: { type: 'string' } },
              candidateAssessment: { type: 'string' },
              limitationsAndNextChecks: { type: 'string' },
            },
            required: [
              'overview',
              'regionAssignments',
              'overlappingOrArtifactNotes',
              'candidateAssessment',
              'limitationsAndNextChecks',
            ],
          },
        },
      });
      await db.insert(aiConversations).values({
        id: `aiconv_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        endpoint: '/api/ai/spectrum',
        redactedFieldsCount,
        promptPreview: 'Spectral interpretation',
        responseSummary: 'Completed spectral interpretation',
      });
      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      console.error('[ChromAI Spectrum AI Error]', err);
      res.status(502).json({ error: 'AI Spectral Interpretation failed.' });
    }
  });

  router.post('/ai/doe-advisor', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { doeContext, language = 'en', workspaceId } = req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'calibrationSummary', { workspaceId });
      if (!guard.allowed) return;

      const { sanitized: cleanCtx } = redactAndMinimizeForAi(doeContext ?? {}, guard.redactPii);
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic' : 'English'}\nDoE DATA:\n${JSON.stringify(cleanCtx, null, 2).slice(0, 14000)}`,
        system_instruction: `You are a Chromatography Method Development & ICH Q14 DoE Specialist. Never claim predicted optima are validated until experimentally confirmed.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              modelInterpretation: { type: 'string' },
              whyRecommendedExperiments: { type: 'array', items: { type: 'string' } },
              risksAndAssumptions: { type: 'string' },
            },
            required: ['modelInterpretation', 'whyRecommendedExperiments', 'risksAndAssumptions'],
          },
        },
      });
      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      console.error('[ChromAI DoE AI Error]', err);
      res.status(502).json({ error: 'AI DoE Advisor failed.' });
    }
  });

  router.post('/ai/qc-assistant', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { qcContext, language = 'en', workspaceId } = req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'qcMetrics', { workspaceId });
      if (!guard.allowed) return;

      const { sanitized: cleanCtx } = redactAndMinimizeForAi(qcContext ?? {}, guard.redactPii);
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic' : 'English'}\nQC SERIES:\n${JSON.stringify(cleanCtx, null, 2).slice(0, 14000)}`,
        system_instruction: `You are a Laboratory QA & SPC Specialist. Never auto-approve or auto-reject batches.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              whatChanged: { type: 'string' },
              whenItChanged: { type: 'string' },
              contributingRuns: { type: 'array', items: { type: 'string' } },
              possibleCauses: { type: 'array', items: { type: 'string' } },
              analystVerificationChecklist: { type: 'array', items: { type: 'string' } },
              reviewDisclaimer: { type: 'string' },
            },
            required: [
              'whatChanged',
              'whenItChanged',
              'contributingRuns',
              'possibleCauses',
              'analystVerificationChecklist',
              'reviewDisclaimer',
            ],
          },
        },
      });
      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      console.error('[ChromAI QC AI Error]', err);
      res.status(502).json({ error: 'AI QC Assistant failed.' });
    }
  });

  router.post('/ai/troubleshoot', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { technique, symptom, observedDetails, activeMetrics, language = 'en', workspaceId } = req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'troubleshootingSymptoms', { workspaceId });
      if (!guard.allowed) return;
      if (!technique || !symptom) {
        res.status(400).json({ error: 'Technique and symptom description are required.' });
        return;
      }

      const { sanitized: cleanMetrics } = redactAndMinimizeForAi(activeMetrics ?? {}, guard.redactPii);
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic' : 'English'}\nTECHNIQUE: ${technique}\nSYMPTOM: ${symptom}\nDETAILS: ${observedDetails || 'None'}\nMETRICS:\n${JSON.stringify(cleanMetrics, null, 2).slice(0, 8000)}`,
        system_instruction: `You are a Senior Analytical Instrument Troubleshooting Specialist. Always include safety warnings and evidence-ranked causes without fabricated probabilities.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              safetyWarnings: { type: 'array', items: { type: 'string' } },
              rankedCauses: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    cause: { type: 'string' },
                    evidenceBasis: { type: 'string' },
                    safeVerificationStep: { type: 'string' },
                    distinguishingObservation: { type: 'string' },
                  },
                  required: ['cause', 'evidenceBasis', 'safeVerificationStep', 'distinguishingObservation'],
                },
              },
              recommendedDocumentation: { type: 'array', items: { type: 'string' } },
            },
            required: ['safetyWarnings', 'rankedCauses', 'recommendedDocumentation'],
          },
        },
      });
      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      console.error('[ChromAI Troubleshoot AI Error]', err);
      res.status(502).json({ error: 'AI Troubleshooting failed.' });
    }
  });

  router.post('/ai/research', requireAuth, aiRateLimit, async (req: AuthRequest, res) => {
    try {
      const { query, topic = 'Analytical Chemistry', useWebSearch = true, language = 'en', workspaceId } =
        req.body ?? {};
      const guard = await enforceAiConsentAndOwnership(req, res, 'researchQueries', { workspaceId });
      if (!guard.allowed) return;
      if (!query || typeof query !== 'string' || query.trim().length > 3000) {
        res.status(400).json({ error: 'A valid scientific research query is required.' });
        return;
      }

      const { sanitized: cleanQuery } = redactAndMinimizeForAi(query, guard.redactPii);
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Topic Domain: ${topic}\nResearch Question: ${cleanQuery}`,
        system_instruction: `You are ChromAI Scientific Knowledge Assistant (${topic}). NEVER fabricate DOIs or citations. Separate retrieved literature from general principles. Respond in ${language === 'ar' ? 'scientific Arabic' : 'scientific English'}.`,
        tools: useWebSearch ? [{ type: 'google_search' }] : undefined,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const sourcesMap = new Map<string, { url: string; title: string }>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                  sourcesMap.set(ann.url, { url: ann.url, title: ann.title || ann.url });
                }
              }
            }
          }
        }
      }
      const sources = Array.from(sourcesMap.values());
      res.json({
        answer: interaction.output_text?.trim() || '',
        sources,
        groundedSearchUsed: Boolean(useWebSearch),
        citationNote:
          sources.length > 0
            ? `Grounded with ${sources.length} retrieved web source(s). Verify primary peer-reviewed articles before citation.`
            : 'General analytical chemistry explanation (verify against primary peer-reviewed literature).',
      });
    } catch (err) {
      console.error('[ChromAI Research AI Error]', err);
      res.status(502).json({ error: 'Scientific Knowledge Assistant failed.' });
    }
  });

  // =========================================================================
  // PART 7 — BACKUPS & VERIFIED RESTORATION
  // =========================================================================
  router.get(
    '/backups',
    requireAuth,
    requirePermission((p) => p.canManageBackups, 'Backup management requires QA Manager or Workspace Owner role.'),
    async (req: AuthRequest, res) => {
      try {
        const backups = await listDatabaseBackups(req.auth!.userId);
        res.json({ backups });
      } catch (err) {
        console.error('[ChromAI List Backups Error]', err);
        res.status(500).json({ error: 'Failed to list database backups.' });
      }
    }
  );

  router.post(
    '/backups',
    requireAuth,
    requirePermission((p) => p.canManageBackups, 'Backup creation requires QA Manager or Workspace Owner role.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const manifest = await createDatabaseBackup(auth.email, auth.userId);
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'DATABASE_BACKUP_CREATED',
          resourceType: 'backup',
          resourceId: manifest.backupId,
          updatedValue: { rowCounts: manifest.rowCounts, dataSha256: manifest.dataSha256 },
          ipAddress: getClientIp(req),
        });
        res.status(201).json({ ok: true, manifest });
      } catch (err) {
        console.error('[ChromAI Create Backup Error]', err);
        res.status(500).json({ error: 'Failed to create database backup.' });
      }
    }
  );

  router.post(
    '/backups/:backupId/restore',
    requireAuth,
    requirePermission((p) => p.canManageBackups, 'Backup restoration requires QA Manager or Workspace Owner role.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const backupId = String(req.params.backupId || '');
        const result = await restoreDatabaseBackup(backupId, auth.userId);
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'DATABASE_BACKUP_RESTORED',
          resourceType: 'backup',
          resourceId: backupId,
          updatedValue: result.restoredCounts,
          ipAddress: getClientIp(req),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to restore database backup.';
        if (message.startsWith('Access denied')) {
          res.status(403).json({ error: message });
          return;
        }
        console.error('[ChromAI Restore Backup Error]', err);
        res.status(400).json({ error: message });
      }
    }
  );

  // =========================================================================
  // PART 9 — IMMUTABLE SCIENTIFIC AUDIT TRAIL (WORKSPACE-SCOPED)
  // =========================================================================
  router.get('/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.workspaceId, auth.workspaceId))
        .orderBy(desc(auditLogs.id))
        .limit(100);

      res.json({
        softwareVersion: CHROMAI_SOFTWARE_VERSION,
        algorithmVersion: CHROMAI_ALGORITHM_VERSION,
        complianceNotice:
          'Append-only cryptographic hash-chained audit trail for internal laboratory integrity. Not formally certified under 21 CFR Part 11 or ISO/IEC 17025.',
        logs: rows,
      });
    } catch (err) {
      console.error('[ChromAI Audit Logs Error]', err);
      res.status(500).json({ error: 'Failed to load audit logs.' });
    }
  });

  // =========================================================================
  // CHROMAI 5.0 — COMMERCIAL SAAS ROUTERS (ORGS, BILLING, PORTAL, REVIEWS,
  // METHOD LIBRARY, LAB BI, API/WEBHOOKS, ONBOARDING, PLATFORM ADMIN)
  // =========================================================================
  router.use(createV5OrgBillingRouter(options));
  router.use(createV5WorkflowsBiRouter());
  router.use('/molecules', createMolecularRouter(options));
  router.use('/workflow-agent', createWorkflowAgentRouter(options));
  router.use('/copilot', createCopilotConversationsRouter());

  return router;
}

export function createChromAiExpressApp(options?: { disableRateLimits?: boolean }): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '16mb' }));
  app.use('/api', createChromAiApiRouter(options));
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload exceeds the 16 MB limit.' });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      next(err);
    }
  );
  return app;
}
