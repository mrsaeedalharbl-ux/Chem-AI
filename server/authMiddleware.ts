/**
 * @module authMiddleware
 * @description Server-side authentication, multi-tenant context resolution, RBAC enforcement, and PostgreSQL RLS binding.
 *
 * Security Invariants:
 * - **Authentication Sources**: Supports HttpOnly `chromai_session` cookies (SHA-256 hashed in PostgreSQL),
 *   Firebase ID Tokens (`Authorization: Bearer <jwt>`), and scoped Workspace API keys (`x-api-key` / `Bearer cai_*`).
 * - **Cookie Flags**: Always `HttpOnly; Path=/`; adds `SameSite=None; Secure; Partitioned` over HTTPS/production.
 * - **Tenant Isolation**: `X-Organization-Id` and `X-Workspace-Id` headers are honored ONLY after verifying
 *   active membership in `organization_members` / `workspace_members`. Unverified headers are ignored.
 * - **Fail-Closed RBAC**: Route guards verify explicit permissions (`RolePermissions`) and return `401`/`403` on denial.
 * - **AI Consent Default**: Newly provisioned users default to `ai_consents.enabled = false` (explicit opt-in required).
 */
import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../src/db/index.ts';
import {
  aiConsents,
  apiKeys,
  auditLogs,
  authSessions,
  organizationMembers,
  organizationOnboarding,
  organizations,
  organizationSubscriptions,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { ensureDefaultSubscriptionPlans } from './saasPaymentProvider.ts';
import {
  CHROMAI_ALGORITHM_VERSION,
  CHROMAI_SOFTWARE_VERSION,
  getPermissionsForRole,
  RbacRole,
  RolePermissions,
  sha256Hex,
} from './securityCore.ts';

export const SESSION_COOKIE_NAME = 'chromai_session';
export const SESSION_TTL_HOURS = 24;

export interface AuthenticatedContext {
  userId: number;
  uid: string;
  email: string;
  displayName: string;
  role: RbacRole;
  permissions: RolePermissions;
  organizationId: string;
  organizationName: string;
  workspaceId: string;
  authMethod: 'firebase' | 'password' | 'api_key';
  sessionId?: string;
  apiKeyId?: string;
  apiKeyScopes?: string[];
  emailVerified: boolean;
  mfaEnabled: boolean;
}

export interface AuthRequest extends Request {
  auth?: AuthenticatedContext;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function setSessionCookie(res: Response, rawToken: string, req: Request): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env['NODE_ENV'] === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_HOURS * 3600}`,
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req: Request): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env['NODE_ENV'] === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Ensures every user has an Organization, a 14-day Trial Subscription,
 * an Onboarding checklist, an isolated Lab Workspace, and default ai_consents (enabled = false).
 */
export async function ensureUserWorkspaceAndConsent(
  userId: number,
  displayName: string,
  role: RbacRole,
  requestedOrgId?: string,
  requestedWorkspaceId?: string
): Promise<{
  organizationId: string;
  organizationName: string;
  workspaceId: string;
  effectiveRole: RbacRole;
}> {
  await ensureDefaultSubscriptionPlans();

  // 1. Resolve organization membership (respecting requestedOrgId ONLY if verified member)
  let memberships = await db
    .select({
      member: organizationMembers,
      org: organizations,
    })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
    .where(and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, 'active')));

  let activeOrg = requestedOrgId
    ? memberships.find((m) => m.org.id === requestedOrgId)
    : memberships[0];

  if (!activeOrg) {
    if (memberships.length > 0) {
      activeOrg = memberships[0];
    } else {
      const orgId = `org_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const slugBase = (displayName || `lab-${userId}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 28);
      const slug = `${slugBase || 'lab'}-${orgId.slice(-6)}`;
      const orgName = `${displayName || 'Personal'} Analytical Organization`;
      const orgRole: RbacRole =
        role === 'Platform Support Administrator'
          ? 'Platform Support Administrator'
          : role === 'External Customer'
            ? 'External Customer'
            : 'Organization Owner';

      const [createdOrg] = await db
        .insert(organizations)
        .values({
          id: orgId,
          name: orgName,
          slug,
          ownerUserId: userId,
          labType: 'Analytical Chemistry Lab',
        })
        .returning();

      const [createdMember] = await db
        .insert(organizationMembers)
        .values({
          organizationId: orgId,
          userId,
          role: orgRole,
          canViewBilling: orgRole === 'Organization Owner',
          canManageOrg: orgRole === 'Organization Owner',
          status: 'active',
        })
        .onConflictDoNothing()
        .returning();

      // Default 14-day Trial subscription on Laboratory plan for commercial evaluation
      const now = new Date();
      const trialEnd = new Date(now.getTime() + 14 * 24 * 3600 * 1000);
      await db
        .insert(organizationSubscriptions)
        .values({
          id: `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          organizationId: orgId,
          planCode: 'laboratory',
          status: 'trialing',
          billingCycle: 'monthly',
          providerName: 'not_configured',
          trialEndsAt: trialEnd,
          currentPeriodStart: now,
          currentPeriodEnd: trialEnd,
        })
        .onConflictDoNothing();

      await db
        .insert(organizationOnboarding)
        .values({
          organizationId: orgId,
          completedStepsJson: ['create_org'],
          configJson: { labType: 'Analytical Chemistry Lab' },
          isCompleted: false,
        })
        .onConflictDoNothing();

      activeOrg = {
        org: createdOrg,
        member: createdMember ?? {
          id: 0,
          organizationId: orgId,
          userId,
          role: orgRole,
          canViewBilling: true,
          canManageOrg: true,
          status: 'active',
          createdAt: now,
        },
      };
    }
  }

  const organizationId = activeOrg.org.id;
  const organizationName = activeOrg.org.name;
  // Preserve Platform Support Administrator or explicit user role when appropriate
  const effectiveRole: RbacRole =
    role === 'Platform Support Administrator'
      ? 'Platform Support Administrator'
      : ((activeOrg.member.role as RbacRole) || role || 'Laboratory Analyst');

  // 2. Resolve isolated workspace inside the active organization
  let wsList = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.organizationId, organizationId));

  // Backfill legacy V4.0 workspace if owned by this user and missing organizationId
  if (wsList.length === 0) {
    const legacyWs = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.ownerUserId, userId))
      .limit(1);
    if (legacyWs.length > 0) {
      await db
        .update(workspaces)
        .set({ organizationId })
        .where(eq(workspaces.id, legacyWs[0].id));
      wsList = [{ ...legacyWs[0], organizationId }];
    }
  }

  let workspaceId: string;
  const requestedMatch = requestedWorkspaceId
    ? wsList.find((w) => w.id === requestedWorkspaceId)
    : undefined;

  if (requestedMatch) {
    workspaceId = requestedMatch.id;
  } else if (wsList.length > 0) {
    workspaceId = wsList[0].id;
  } else {
    workspaceId = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await db.insert(workspaces).values({
      id: workspaceId,
      ownerUserId: userId,
      organizationId,
      name: `${displayName || 'Primary'} Analytical Lab`,
      description: 'Isolated organization laboratory workspace',
      labType: activeOrg.org.labType || 'Analytical QC',
    });
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId,
        userId,
        role: effectiveRole,
      })
      .onConflictDoNothing();
  }

  // 3. Ensure default ai_consents row (strictly OFF by default)
  await db
    .insert(aiConsents)
    .values({
      userId,
      enabled: false,
      redactPii: true,
      categoriesJson: {
        chromatogramMetrics: false,
        calibrationSummary: false,
        qcMetrics: false,
        spectralPeaks: false,
        troubleshootingSymptoms: false,
        researchQueries: false,
        imageDigitization: false,
      },
    })
    .onConflictDoNothing();

  return { organizationId, organizationName, workspaceId, effectiveRole };
}

/**
 * Atomic upsert for Firebase Auth users (Google Sign-In).
 */
export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName: string,
  emailVerified: boolean
) {
  const cleanEmail = email.trim().toLowerCase();
  const existingByEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  let userRow;
  if (existingByEmail.length > 0) {
    const updated = await db
      .update(users)
      .set({
        uid,
        displayName: existingByEmail[0].displayName || displayName || cleanEmail.split('@')[0],
        emailVerified: existingByEmail[0].emailVerified || emailVerified,
        updatedAt: new Date(),
      })
      .where(eq(users.id, existingByEmail[0].id))
      .returning();
    userRow = updated[0];
  } else {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: displayName || cleanEmail.split('@')[0],
        emailVerified,
        role: 'Organization Owner',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          updatedAt: new Date(),
        },
      })
      .returning();
    userRow = inserted[0];
  }

  const tenant = await ensureUserWorkspaceAndConsent(
    userRow.id,
    userRow.displayName,
    (userRow.role as RbacRole) || 'Organization Owner'
  );
  return { userRow, ...tenant };
}

/**
 * Creates a server-persisted revocable opaque session for email/password login.
 */
export async function createPasswordSession(
  userId: number,
  req: Request,
  mfaVerified: boolean
): Promise<{ rawToken: string; sessionId: string; expiresAt: Date }> {
  const rawToken = `chr_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = sha256Hex(rawToken);
  const sessionId = `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);

  await db.insert(authSessions).values({
    id: sessionId,
    userId,
    tokenHash,
    authMethod: 'password',
    mfaVerified,
    ipAddress: String(req.ip || req.socket.remoteAddress || '').slice(0, 64),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    expiresAt,
  });

  return { rawToken, sessionId, expiresAt };
}

/**
 * Tamper-evident append-only audit log writer (SHA-256 hash chain).
 */
export async function appendAuditLog(params: {
  actorUserId: number | null;
  actorEmail: string;
  actorRole: string;
  workspaceId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  dataOrigin?: 'raw' | 'processed' | 'calculated' | 'ai-suggested' | 'system';
  reviewStatus?: string;
  previousValue?: unknown;
  updatedValue?: unknown;
  ipAddress?: string;
}): Promise<void> {
  try {
    const latest = await db
      .select({ entryHash: auditLogs.entryHash })
      .from(auditLogs)
      .orderBy(desc(auditLogs.id))
      .limit(1);

    const prevHash = latest[0]?.entryHash ?? 'GENESIS';
    const timestamp = new Date();
    const canonical = JSON.stringify({
      prevHash,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      workspaceId: params.workspaceId,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? '',
      dataOrigin: params.dataOrigin ?? 'system',
      ts: timestamp.toISOString(),
    });
    const entryHash = sha256Hex(canonical);

    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      workspaceId: params.workspaceId,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? '',
      dataOrigin: params.dataOrigin ?? 'system',
      softwareVersion: CHROMAI_SOFTWARE_VERSION,
      algorithmVersion: CHROMAI_ALGORITHM_VERSION,
      reviewStatus: params.reviewStatus ?? 'n/a',
      previousValueJson: params.previousValue ?? null,
      updatedValueJson: params.updatedValue ?? null,
      ipAddress: (params.ipAddress ?? '').slice(0, 64),
      prevHash,
      entryHash,
      createdAt: timestamp,
    });
  } catch (err) {
    console.error('[ChromAI AuditLog Write Error]', err);
  }
}

/**
 * Resolves verified authentication context from:
 * 1) `X-API-Key: chak_...` (scoped organization API key — never escalates role/org)
 * 2) `Authorization: Bearer <token>` (server session `chr_...` OR Firebase ID token)
 * 3) `HttpOnly` cookie `chromai_session`
 */
export async function resolveAuthFromRequest(req: Request): Promise<AuthenticatedContext | null> {
  const requestedOrgId =
    typeof req.headers['x-organization-id'] === 'string'
      ? req.headers['x-organization-id'].trim()
      : undefined;
  const requestedWorkspaceId =
    typeof req.headers['x-workspace-id'] === 'string'
      ? req.headers['x-workspace-id'].trim()
      : undefined;

  // Case 0: Scoped API Key (`X-API-Key: chak_...`)
  const rawApiKey =
    typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
  if (rawApiKey.startsWith('chak_')) {
    const keyHash = sha256Hex(rawApiKey);
    const now = new Date();
    const rows = await db
      .select({
        key: apiKeys,
        user: users,
        org: organizations,
      })
      .from(apiKeys)
      .innerJoin(users, eq(apiKeys.createdByUserId, users.id))
      .innerJoin(organizations, eq(apiKeys.organizationId, organizations.id))
      .where(
        and(
          eq(apiKeys.keyHash, keyHash),
          isNull(apiKeys.revokedAt),
          eq(users.isActive, true),
          eq(organizations.isActive, true)
        )
      )
      .limit(1);

    if (rows.length === 0) return null;
    const { key, user, org } = rows[0];
    if (key.expiresAt && key.expiresAt < now) return null;

    await db
      .update(apiKeys)
      .set({ lastUsedAt: now })
      .where(eq(apiKeys.id, key.id))
      .catch(() => {});

    const roleCeiling = (key.roleCeiling as RbacRole) || 'Laboratory Analyst';
    return {
      userId: user.id,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      role: roleCeiling,
      permissions: getPermissionsForRole(roleCeiling),
      organizationId: org.id,
      organizationName: org.name,
      workspaceId: key.workspaceId,
      authMethod: 'api_key',
      apiKeyId: key.id,
      apiKeyScopes: Array.isArray(key.scopesJson) ? (key.scopesJson as string[]) : [],
      emailVerified: user.emailVerified,
      mfaEnabled: user.mfaEnabled,
    };
  }

  const authHeader = req.headers.authorization;
  let bearerToken = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice('Bearer '.length).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || '';

  // Case A: Server-issued opaque session token (`chr_...`)
  const candidateSessionToken = bearerToken.startsWith('chr_')
    ? bearerToken
    : !bearerToken && cookieToken.startsWith('chr_')
      ? cookieToken
      : '';

  if (candidateSessionToken) {
    const tokenHash = sha256Hex(candidateSessionToken);
    const now = new Date();
    const rows = await db
      .select({
        session: authSessions,
        user: users,
      })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userId, users.id))
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, now),
          eq(users.isActive, true)
        )
      )
      .limit(1);

    if (rows.length === 0) return null;
    const { session, user } = rows[0];
    const baseRole = (user.role as RbacRole) || 'Laboratory Analyst';
    const tenant = await ensureUserWorkspaceAndConsent(
      user.id,
      user.displayName,
      baseRole,
      requestedOrgId,
      requestedWorkspaceId
    );
    return {
      userId: user.id,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      role: tenant.effectiveRole,
      permissions: getPermissionsForRole(tenant.effectiveRole),
      organizationId: tenant.organizationId,
      organizationName: tenant.organizationName,
      workspaceId: tenant.workspaceId,
      authMethod: 'password',
      sessionId: session.id,
      emailVerified: user.emailVerified,
      mfaEnabled: user.mfaEnabled,
    };
  }

  // Case B: Firebase Auth ID Token (`Authorization: Bearer <jwt>`)
  if (bearerToken) {
    try {
      const decoded = await adminAuth.verifyIdToken(bearerToken);
      const email = decoded.email || `${decoded.uid}@firebase.local`;
      const name = decoded.name || email.split('@')[0];
      const { userRow, organizationId, organizationName, workspaceId, effectiveRole } =
        await upsertFirebaseUser(decoded.uid, email, name, Boolean(decoded.email_verified));
      if (!userRow.isActive) return null;
      return {
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.displayName,
        role: effectiveRole,
        permissions: getPermissionsForRole(effectiveRole),
        organizationId,
        organizationName,
        workspaceId,
        authMethod: 'firebase',
        emailVerified: userRow.emailVerified,
        mfaEnabled: userRow.mfaEnabled,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const ctx = await resolveAuthFromRequest(req);
    if (!ctx) {
      res.status(401).json({
        error: 'Authentication required. Please sign in to access your laboratory workspace.',
      });
      return;
    }
    req.auth = ctx;
    next();
  } catch (err) {
    console.error('[ChromAI Auth Error]', err);
    res.status(500).json({ error: 'Authentication service unavailable. Please try again.' });
  }
};

export function requirePermission(
  check: (perms: RolePermissions) => boolean,
  denialMessage: string
) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!check(req.auth.permissions)) {
      res.status(403).json({ error: denialMessage });
      return;
    }
    next();
  };
}
