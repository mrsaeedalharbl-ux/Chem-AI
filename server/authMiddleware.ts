import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../src/db/index.ts';
import {
  aiConsents,
  auditLogs,
  authSessions,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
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
  workspaceId: string;
  authMethod: 'firebase' | 'password';
  sessionId?: string;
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
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env['NODE_ENV'] === 'production';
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
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env['NODE_ENV'] === 'production';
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
 * Ensures every user has a personal isolated workspace + default ai_consents row (enabled = false).
 */
export async function ensureUserWorkspaceAndConsent(
  userId: number,
  displayName: string,
  role: RbacRole
): Promise<string> {
  const existingWs = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerUserId, userId))
    .limit(1);

  let workspaceId: string;
  if (existingWs.length > 0) {
    workspaceId = existingWs[0].id;
  } else {
    workspaceId = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await db.insert(workspaces).values({
      id: workspaceId,
      ownerUserId: userId,
      name: `${displayName || 'Personal'} Private Lab Workspace`,
      description: 'Isolated multi-user analytical chemistry workspace',
    });
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId,
        userId,
        role,
      })
      .onConflictDoNothing();
  }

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

  return workspaceId;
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
        role: 'Workspace Owner',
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

  const workspaceId = await ensureUserWorkspaceAndConsent(
    userRow.id,
    userRow.displayName,
    (userRow.role as RbacRole) || 'Workspace Owner'
  );
  return { userRow, workspaceId };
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
 * 1) `Authorization: Bearer <token>` (either `chr_...` server session OR Firebase ID token)
 * 2) `HttpOnly` cookie `chromai_session` (server session)
 * Never trusts client-supplied userId/workspaceId/role.
 */
export async function resolveAuthFromRequest(req: Request): Promise<AuthenticatedContext | null> {
  const authHeader = req.headers.authorization;
  let bearerToken = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice('Bearer '.length).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || '';

  // Case A: Server-issued opaque session token (`chr_...`) via Bearer or HttpOnly cookie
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
    const role = (user.role as RbacRole) || 'Laboratory Analyst';
    const workspaceId = await ensureUserWorkspaceAndConsent(user.id, user.displayName, role);
    return {
      userId: user.id,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      role,
      permissions: getPermissionsForRole(role),
      workspaceId,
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
      const { userRow, workspaceId } = await upsertFirebaseUser(
        decoded.uid,
        email,
        name,
        Boolean(decoded.email_verified)
      );
      if (!userRow.isActive) return null;
      const role = (userRow.role as RbacRole) || 'Workspace Owner';
      return {
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.displayName,
        role,
        permissions: getPermissionsForRole(role),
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
      res.status(401).json({ error: 'Authentication required. Please sign in to access your private laboratory workspace.' });
      return;
    }
    req.auth = ctx;
    next();
  } catch (err) {
    console.error('[ChromAI Auth Error]', err);
    res.status(500).json({ error: 'Authentication service unavailable. Please try again.' });
  }
};

export function requirePermission(check: (perms: RolePermissions) => boolean, denialMessage: string) {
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
