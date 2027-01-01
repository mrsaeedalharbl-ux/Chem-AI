import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { and, count, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  aiConversations,
  analyses,
  analyticalMethods,
  apiKeys,
  auditLogs,
  billingEvents,
  billingInvoices,
  customerOrders,
  generatedReports,
  organizationInvitations,
  organizationMembers,
  organizationOnboarding,
  organizations,
  organizationSubscriptions,
  privateFiles,
  salesInquiries,
  subscriptionPlans,
  supportAccessGrants,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import {
  appendAuditLog,
  AuthRequest,
  requireAuth,
  requirePermission,
} from './authMiddleware.ts';
import {
  ensureDefaultSubscriptionPlans,
  getEffectivePlanLimits,
  getPaymentProviderStatus,
  PlanLimits,
  verifyPaymentWebhookSignature,
} from './saasPaymentProvider.ts';
import {
  CHROMAI_SOFTWARE_VERSION,
  createRateLimiter,
  RbacRole,
  sha256Hex,
  VALID_RBAC_ROLES,
} from './securityCore.ts';
import { dispatchOrgWebhookEvent } from './webhookDispatcher.ts';
import { generatePlatformGuidePdfBuffer } from './platformGuidePdf.ts';

function getClientIp(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || '').slice(0, 64);
}

export async function getOrgSubscriptionAndUsage(organizationId: string): Promise<{
  subscription: typeof organizationSubscriptions.$inferSelect | null;
  plan: typeof subscriptionPlans.$inferSelect | null;
  limits: PlanLimits;
  usage: {
    labsCount: number;
    membersCount: number;
    analysesThisMonth: number;
    storageUsedMb: number;
    aiCallsThisMonth: number;
    activeApiKeys: number;
  };
  warnings: string[];
}> {
  await ensureDefaultSubscriptionPlans();
  const [subRow] = await db
    .select()
    .from(organizationSubscriptions)
    .where(eq(organizationSubscriptions.organizationId, organizationId))
    .limit(1);

  const planCode = subRow?.planCode || 'individual';
  const [planRow] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.code, planCode))
    .limit(1);

  const limits = getEffectivePlanLimits(planRow?.limitsJson, subRow?.customLimitsJson);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const orgWs = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.organizationId, organizationId));
  const wsIds = orgWs.map((w) => w.id);

  const [memberAgg] = await db
    .select({ cnt: count() })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.status, 'active')
      )
    );

  const [analysisAgg] = await db
    .select({ cnt: count() })
    .from(analyses)
    .where(
      and(eq(analyses.organizationId, organizationId), gte(analyses.createdAt, monthStart))
    );

  let storageBytes = 0;
  let aiCallsThisMonth = 0;
  for (const wid of wsIds) {
    const [fAgg] = await db
      .select({ total: sql<number>`COALESCE(SUM(${privateFiles.sizeBytes}), 0)` })
      .from(privateFiles)
      .where(eq(privateFiles.workspaceId, wid));
    storageBytes += Number(fAgg?.total ?? 0);

    const [aiAgg] = await db
      .select({ cnt: count() })
      .from(aiConversations)
      .where(and(eq(aiConversations.workspaceId, wid), gte(aiConversations.createdAt, monthStart)));
    aiCallsThisMonth += Number(aiAgg?.cnt ?? 0);
  }

  const [keyAgg] = await db
    .select({ cnt: count() })
    .from(apiKeys)
    .where(and(eq(apiKeys.organizationId, organizationId), isNull(apiKeys.revokedAt)));

  const usage = {
    labsCount: wsIds.length,
    membersCount: Number(memberAgg?.cnt ?? 1),
    analysesThisMonth: Number(analysisAgg?.cnt ?? 0),
    storageUsedMb: Number((storageBytes / (1024 * 1024)).toFixed(2)),
    aiCallsThisMonth,
    activeApiKeys: Number(keyAgg?.cnt ?? 0),
  };

  const warnings: string[] = [];
  if (usage.labsCount >= limits.maxLabs) {
    warnings.push(`Lab workspace limit reached (${usage.labsCount}/${limits.maxLabs}).`);
  }
  if (usage.membersCount >= limits.maxMembers) {
    warnings.push(`Team member seat limit reached (${usage.membersCount}/${limits.maxMembers}).`);
  }
  if (limits.maxAnalysesPerMonth > 0 && usage.analysesThisMonth / limits.maxAnalysesPerMonth >= 0.8) {
    warnings.push(
      `Monthly analyses usage is above 80% (${usage.analysesThisMonth}/${limits.maxAnalysesPerMonth}).`
    );
  }
  if (limits.maxStorageMb > 0 && usage.storageUsedMb / limits.maxStorageMb >= 0.8) {
    warnings.push(`Storage quota is above 80% (${usage.storageUsedMb}/${limits.maxStorageMb} MB).`);
  }
  if (limits.maxAiCallsPerMonth > 0 && usage.aiCallsThisMonth / limits.maxAiCallsPerMonth >= 0.8) {
    warnings.push(
      `Monthly AI usage is above 80% (${usage.aiCallsThisMonth}/${limits.maxAiCallsPerMonth}).`
    );
  }

  return { subscription: subRow ?? null, plan: planRow ?? null, limits, usage, warnings };
}

export function createV5OrgBillingRouter(options?: {
  disableRateLimits?: boolean;
}): express.Router {
  const router = express.Router();
  const passThrough: express.RequestHandler = (_req, _res, next) => next();
  const publicFormRateLimit = options?.disableRateLimits
    ? passThrough
    : createRateLimiter({
        bucketName: 'public_sales_inquiry',
        windowMs: 15 * 60 * 1000,
        maxRequests: 15,
        message: 'Too many inquiry submissions. Please wait a few minutes and try again.',
      });

  // =========================================================================
  // PUBLIC PRICING & COMMERCIAL SALES REQUESTS (NO PRIVATE LAB DATA)
  // =========================================================================
  router.get('/public/plans', async (_req, res) => {
    try {
      await ensureDefaultSubscriptionPlans();
      const plans = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true));
      const order = { individual: 0, laboratory: 1, enterprise: 2 } as Record<string, number>;
      plans.sort((a, b) => (order[a.code] ?? 9) - (order[b.code] ?? 9));
      res.json({
        plans,
        paymentProvider: getPaymentProviderStatus(),
        pricingNotice:
          'Displayed prices are configurable trial/indicative rates editable from the Platform Admin Dashboard. No live card charges occur until an external payment provider is configured.',
      });
    } catch (err) {
      console.error('[ChromAI Public Plans Error]', err);
      res.status(500).json({ error: 'Failed to load subscription plans.' });
    }
  });

  router.post('/public/sales-inquiry', publicFormRateLimit, async (req, res) => {
    try {
      const { organizationName, contactName, contactEmail, planInterest, labCount, message } =
        req.body ?? {};
      const cleanEmail = typeof contactEmail === 'string' ? contactEmail.trim().toLowerCase() : '';
      if (!organizationName || !contactName || !cleanEmail.includes('@')) {
        res.status(400).json({
          error: 'Organization name, contact name, and valid work email are required.',
        });
        return;
      }
      const id = `inq_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const [inserted] = await db
        .insert(salesInquiries)
        .values({
          id,
          organizationName: String(organizationName).trim().slice(0, 120),
          contactName: String(contactName).trim().slice(0, 120),
          contactEmail: cleanEmail.slice(0, 160),
          planInterest: ['individual', 'laboratory', 'enterprise'].includes(String(planInterest))
            ? String(planInterest)
            : 'enterprise',
          labCount: Math.max(1, Math.min(500, Number(labCount) || 1)),
          message: String(message || '').trim().slice(0, 2000),
          status: 'new',
        })
        .returning();
      res.status(201).json({ ok: true, inquiry: inserted });
    } catch (err) {
      console.error('[ChromAI Sales Inquiry Error]', err);
      res.status(500).json({ error: 'Failed to submit sales request.' });
    }
  });

  router.get('/public/platform-guide.pdf', async (_req, res) => {
    try {
      const staticPdfPath = path.resolve(process.cwd(), 'public', 'ChromAI-5.0-Platform-Guide-AR.pdf');
      let pdfBuffer: Buffer;
      try {
        pdfBuffer = await fs.readFile(staticPdfPath);
      } catch {
        pdfBuffer = await generatePlatformGuidePdfBuffer();
        await fs.mkdir(path.dirname(staticPdfPath), { recursive: true }).catch(() => {});
        await fs.writeFile(staticPdfPath, pdfBuffer).catch(() => {});
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="ChromAI-5.0-Platform-Guide-AR.pdf"');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(pdfBuffer);
    } catch (err) {
      console.error('[ChromAI Platform Guide PDF Error]', err);
      res.status(500).json({ error: 'Failed to serve ChromAI Platform Guide PDF.' });
    }
  });

  // =========================================================================
  // PART 2 — MULTI-ORGANIZATION & INDEPENDENT LAB WORKSPACE MANAGEMENT
  // =========================================================================
  router.get('/orgs/current', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const myOrgs = await db
        .select({
          organization: organizations,
          membership: organizationMembers,
        })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .where(
          and(
            eq(organizationMembers.userId, auth.userId),
            eq(organizationMembers.status, 'active')
          )
        );

      const [activeOrg] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, auth.organizationId))
        .limit(1);

      const orgWorkspaces = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.organizationId, auth.organizationId))
        .orderBy(workspaces.createdAt);

      const members = await db
        .select({
          userId: users.id,
          email: users.email,
          displayName: users.displayName,
          role: organizationMembers.role,
          canViewBilling: organizationMembers.canViewBilling,
          canManageOrg: organizationMembers.canManageOrg,
          status: organizationMembers.status,
          joinedAt: organizationMembers.createdAt,
        })
        .from(organizationMembers)
        .innerJoin(users, eq(organizationMembers.userId, users.id))
        .where(eq(organizationMembers.organizationId, auth.organizationId));

      const invites = auth.permissions.canManageOrganization
        ? await db
            .select({
              id: organizationInvitations.id,
              email: organizationInvitations.email,
              role: organizationInvitations.role,
              status: organizationInvitations.status,
              expiresAt: organizationInvitations.expiresAt,
              createdAt: organizationInvitations.createdAt,
            })
            .from(organizationInvitations)
            .where(eq(organizationInvitations.organizationId, auth.organizationId))
            .orderBy(desc(organizationInvitations.createdAt))
        : [];

      const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);

      res.json({
        activeOrganization: activeOrg ?? null,
        activeWorkspaceId: auth.workspaceId,
        activeRole: auth.role,
        organizations: myOrgs.map((r) => ({
          id: r.organization.id,
          name: r.organization.name,
          slug: r.organization.slug,
          labType: r.organization.labType,
          role: r.membership.role,
        })),
        workspaces: orgWorkspaces,
        members,
        invitations: invites,
        subscription: subInfo.subscription,
        plan: subInfo.plan,
        limits: subInfo.limits,
        usage: subInfo.usage,
        quotaWarnings: subInfo.warnings,
      });
    } catch (err) {
      console.error('[ChromAI Org Current Error]', err);
      res.status(500).json({ error: 'Failed to load organization details.' });
    }
  });

  router.post('/orgs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { name, labType, country } = req.body ?? {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Organization name must be at least 2 characters.' });
        return;
      }

      await ensureDefaultSubscriptionPlans();
      const orgId = `org_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const slugBase = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 28);
      const slug = `${slugBase || 'org'}-${orgId.slice(-6)}`;

      const [org] = await db
        .insert(organizations)
        .values({
          id: orgId,
          name: cleanName,
          slug,
          ownerUserId: auth.userId,
          labType: String(labType || 'Analytical Chemistry Lab').slice(0, 80),
          country: String(country || '').slice(0, 80),
        })
        .returning();

      await db.insert(organizationMembers).values({
        organizationId: orgId,
        userId: auth.userId,
        role: 'Organization Owner',
        canViewBilling: true,
        canManageOrg: true,
        status: 'active',
      });

      const wsId = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const [ws] = await db
        .insert(workspaces)
        .values({
          id: wsId,
          ownerUserId: auth.userId,
          organizationId: orgId,
          name: `${cleanName} — Main Lab`,
          description: 'Primary analytical workspace',
          labType: org.labType,
        })
        .returning();

      await db.insert(workspaceMembers).values({
        workspaceId: wsId,
        userId: auth.userId,
        role: 'Organization Owner',
      });

      const now = new Date();
      const trialEnd = new Date(now.getTime() + 14 * 24 * 3600 * 1000);
      await db.insert(organizationSubscriptions).values({
        id: `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        organizationId: orgId,
        planCode: 'laboratory',
        status: 'trialing',
        billingCycle: 'monthly',
        providerName: 'not_configured',
        trialEndsAt: trialEnd,
        currentPeriodStart: now,
        currentPeriodEnd: trialEnd,
      });

      await db.insert(organizationOnboarding).values({
        organizationId: orgId,
        completedStepsJson: ['create_org'],
        configJson: { labType: org.labType, country: org.country },
        isCompleted: false,
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: wsId,
        action: 'ORGANIZATION_CREATED',
        resourceType: 'organization',
        resourceId: orgId,
        updatedValue: { name: org.name, labType: org.labType },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ ok: true, organization: org, workspace: ws });
    } catch (err) {
      console.error('[ChromAI Create Org Error]', err);
      res.status(500).json({ error: 'Failed to create organization.' });
    }
  });

  router.patch(
    '/orgs/current',
    requireAuth,
    requirePermission(
      (p) => p.canManageOrganization,
      'Organization settings require Organization Owner or Laboratory Administrator role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const { name, labType, country, aiPolicyMode } = req.body ?? {};
        const updates: Partial<typeof organizations.$inferInsert> = { updatedAt: new Date() };
        if (typeof name === 'string' && name.trim().length >= 2) {
          updates.name = name.trim().slice(0, 120);
        }
        if (typeof labType === 'string' && labType.trim()) {
          updates.labType = labType.trim().slice(0, 80);
        }
        if (typeof country === 'string') {
          updates.country = country.trim().slice(0, 80);
        }
        if (
          typeof aiPolicyMode === 'string' &&
          ['opt-in-per-user', 'org-disabled', 'org-approved-opt-in'].includes(aiPolicyMode)
        ) {
          updates.aiPolicyMode = aiPolicyMode;
        }
        const [updated] = await db
          .update(organizations)
          .set(updates)
          .where(eq(organizations.id, auth.organizationId))
          .returning();
        res.json({ ok: true, organization: updated });
      } catch (err) {
        console.error('[ChromAI Update Org Error]', err);
        res.status(500).json({ error: 'Failed to update organization settings.' });
      }
    }
  );

  router.post(
    '/orgs/workspaces',
    requireAuth,
    requirePermission(
      (p) => p.canManageOrganization,
      'Creating laboratory workspaces requires Organization Owner or Laboratory Administrator role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const { name, description, labType } = req.body ?? {};
        const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
        if (cleanName.length < 2) {
          res.status(400).json({ error: 'Workspace name is required.' });
          return;
        }

        // Server-side Subscription Quota Enforcement (Part 3)
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        if (subInfo.usage.labsCount >= subInfo.limits.maxLabs) {
          res.status(403).json({
            error: `Subscription plan limit reached: your "${subInfo.plan?.name ?? 'current'}" plan allows up to ${subInfo.limits.maxLabs} laboratory workspace(s). Upgrade your plan to add more labs.`,
            code: 'PLAN_QUOTA_EXCEEDED',
            limit: subInfo.limits.maxLabs,
            current: subInfo.usage.labsCount,
          });
          return;
        }

        const wsId = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const [ws] = await db
          .insert(workspaces)
          .values({
            id: wsId,
            ownerUserId: auth.userId,
            organizationId: auth.organizationId,
            name: cleanName,
            description: String(description || '').slice(0, 400),
            labType: String(labType || 'Analytical QC').slice(0, 80),
          })
          .returning();

        await db.insert(workspaceMembers).values({
          workspaceId: wsId,
          userId: auth.userId,
          role: auth.role,
        });

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: wsId,
          action: 'LAB_WORKSPACE_CREATED',
          resourceType: 'workspace',
          resourceId: wsId,
          updatedValue: { name: ws.name, labType: ws.labType },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ ok: true, workspace: ws });
      } catch (err) {
        console.error('[ChromAI Create Lab Workspace Error]', err);
        res.status(500).json({ error: 'Failed to create laboratory workspace.' });
      }
    }
  );

  router.post(
    '/orgs/invitations',
    requireAuth,
    requirePermission(
      (p) => p.canManageOrganization,
      'Inviting organization members requires Organization Owner or Laboratory Administrator role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const { email, role, workspaceId } = req.body ?? {};
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!cleanEmail || !cleanEmail.includes('@')) {
          res.status(400).json({ error: 'Valid invitee email address is required.' });
          return;
        }
        const assignedRole = VALID_RBAC_ROLES.includes(role as RbacRole)
          ? (role as RbacRole)
          : 'Laboratory Analyst';
        if (assignedRole === 'Platform Support Administrator') {
          res.status(403).json({
            error: 'Platform Support Administrator role cannot be granted via organization invite.',
          });
          return;
        }

        // Server-side seat quota enforcement
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        if (subInfo.usage.membersCount >= subInfo.limits.maxMembers) {
          res.status(403).json({
            error: `Member seat quota reached (${subInfo.usage.membersCount}/${subInfo.limits.maxMembers}). Upgrade plan to invite more team members.`,
            code: 'PLAN_QUOTA_EXCEEDED',
          });
          return;
        }

        const rawToken = `inv_${crypto.randomBytes(24).toString('base64url')}`;
        const inviteId = `invi_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);

        const [invite] = await db
          .insert(organizationInvitations)
          .values({
            id: inviteId,
            organizationId: auth.organizationId,
            workspaceId: typeof workspaceId === 'string' && workspaceId ? workspaceId : auth.workspaceId,
            email: cleanEmail,
            role: assignedRole,
            invitedByUserId: auth.userId,
            tokenHash: sha256Hex(rawToken),
            status: 'pending',
            expiresAt,
          })
          .returning();

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'ORG_MEMBER_INVITED',
          resourceType: 'organization_invitation',
          resourceId: inviteId,
          updatedValue: { email: cleanEmail, role: assignedRole },
          ipAddress: getClientIp(req),
        });

        const isProd = process.env['NODE_ENV'] === 'production';
        res.status(201).json({
          ok: true,
          invitation: {
            id: invite.id,
            email: invite.email,
            role: invite.role,
            status: invite.status,
            expiresAt: invite.expiresAt,
          },
          deliveryNotice:
            'SMTP transactional email provider is Not Configured. Share the secure invitation token directly or configure SMTP in production.',
          ...(isProd ? {} : { inviteTokenPreview: rawToken }),
        });
      } catch (err) {
        console.error('[ChromAI Org Invite Error]', err);
        res.status(500).json({ error: 'Failed to create organization invitation.' });
      }
    }
  );

  router.post('/orgs/invitations/accept', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { token } = req.body ?? {};
      if (typeof token !== 'string' || token.length < 16) {
        res.status(400).json({ error: 'Invalid invitation token.' });
        return;
      }
      const [invite] = await db
        .select()
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.tokenHash, sha256Hex(token)),
            eq(organizationInvitations.status, 'pending')
          )
        )
        .limit(1);

      if (!invite || invite.expiresAt < new Date()) {
        res.status(404).json({ error: 'Invitation is invalid or expired.' });
        return;
      }
      if (invite.email.toLowerCase() !== auth.email.toLowerCase()) {
        res.status(403).json({
          error: 'This invitation was issued to a different email address.',
        });
        return;
      }

      const role = invite.role as RbacRole;
      const canBilling = role === 'Organization Owner' || role === 'Laboratory Administrator';

      await db
        .insert(organizationMembers)
        .values({
          organizationId: invite.organizationId,
          userId: auth.userId,
          role,
          canViewBilling: canBilling,
          canManageOrg: canBilling,
          status: 'active',
        })
        .onConflictDoUpdate({
          target: [organizationMembers.organizationId, organizationMembers.userId],
          set: { role, canViewBilling: canBilling, canManageOrg: canBilling, status: 'active' },
        });

      if (invite.workspaceId) {
        await db
          .insert(workspaceMembers)
          .values({
            workspaceId: invite.workspaceId,
            userId: auth.userId,
            role,
          })
          .onConflictDoNothing();
      }

      await db
        .update(organizationInvitations)
        .set({ status: 'accepted', acceptedAt: new Date() })
        .where(eq(organizationInvitations.id, invite.id));

      res.json({
        ok: true,
        organizationId: invite.organizationId,
        workspaceId: invite.workspaceId,
        role,
      });
    } catch (err) {
      console.error('[ChromAI Accept Invite Error]', err);
      res.status(500).json({ error: 'Failed to accept organization invitation.' });
    }
  });

  router.patch(
    '/orgs/members/:userId/role',
    requireAuth,
    requirePermission(
      (p) => p.canManageOrganization,
      'Updating organization member roles requires Organization Owner or Laboratory Administrator.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const targetUserId = Number(req.params.userId);
        const { role, canViewBilling } = req.body ?? {};
        if (!Number.isInteger(targetUserId) || !VALID_RBAC_ROLES.includes(role as RbacRole)) {
          res.status(400).json({ error: 'Invalid target user or role.' });
          return;
        }
        if (role === 'Platform Support Administrator') {
          res.status(403).json({ error: 'Platform Support Administrator cannot be assigned by tenants.' });
          return;
        }
        const [updated] = await db
          .update(organizationMembers)
          .set({
            role,
            canViewBilling:
              typeof canViewBilling === 'boolean'
                ? canViewBilling
                : role === 'Organization Owner' || role === 'Laboratory Administrator',
            canManageOrg: role === 'Organization Owner' || role === 'Laboratory Administrator',
          })
          .where(
            and(
              eq(organizationMembers.organizationId, auth.organizationId),
              eq(organizationMembers.userId, targetUserId)
            )
          )
          .returning();

        if (!updated) {
          res.status(404).json({ error: 'Member not found in this organization.' });
          return;
        }
        res.json({ ok: true, member: updated });
      } catch (err) {
        console.error('[ChromAI Update Member Role Error]', err);
        res.status(500).json({ error: 'Failed to update member role.' });
      }
    }
  );

  // =========================================================================
  // PART 3 — SAAS SUBSCRIPTION & BILLING DASHBOARD (RESTRICTED BY ROLE)
  // =========================================================================
  router.get(
    '/billing/overview',
    requireAuth,
    requirePermission(
      (p) => p.canManageBilling,
      'Financial & billing records require Organization Owner or Laboratory Administrator authorization.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        const plans = await db
          .select()
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.isActive, true));
        const invoices = await db
          .select()
          .from(billingInvoices)
          .where(eq(billingInvoices.organizationId, auth.organizationId))
          .orderBy(desc(billingInvoices.issuedAt))
          .limit(50);
        const events = await db
          .select()
          .from(billingEvents)
          .where(eq(billingEvents.organizationId, auth.organizationId))
          .orderBy(desc(billingEvents.createdAt))
          .limit(50);

        res.json({
          organizationId: auth.organizationId,
          subscription: subInfo.subscription,
          plan: subInfo.plan,
          limits: subInfo.limits,
          usage: subInfo.usage,
          warnings: subInfo.warnings,
          availablePlans: plans,
          invoices,
          billingEvents: events,
          paymentProvider: getPaymentProviderStatus(),
        });
      } catch (err) {
        console.error('[ChromAI Billing Overview Error]', err);
        res.status(500).json({ error: 'Failed to load billing overview.' });
      }
    }
  );

  router.post(
    '/billing/subscribe',
    requireAuth,
    requirePermission(
      (p) => p.canManageBilling,
      'Changing subscription plans requires Organization Owner or Laboratory Administrator role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const { planCode, billingCycle } = req.body ?? {};
        await ensureDefaultSubscriptionPlans();
        const [targetPlan] = await db
          .select()
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.code, String(planCode || '')))
          .limit(1);
        if (!targetPlan) {
          res.status(400).json({ error: 'Invalid subscription plan code.' });
          return;
        }
        const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
        const provider = getPaymentProviderStatus();

        const [existing] = await db
          .select()
          .from(organizationSubscriptions)
          .where(eq(organizationSubscriptions.organizationId, auth.organizationId))
          .limit(1);

        const prevPlan = existing?.planCode || 'none';
        const now = new Date();
        const periodDays = cycle === 'annual' ? 365 : 30;
        const periodEnd = new Date(now.getTime() + periodDays * 24 * 3600 * 1000);
        const amountCents =
          cycle === 'annual' ? targetPlan.annualPriceCents : targetPlan.monthlyPriceCents;

        // Honest billing rule: if no real payment provider is configured, keep status 'trialing' (no fake paid charge)
        const nextStatus = provider.configured ? 'active' : 'trialing';
        const subId = existing?.id || `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

        const [sub] = await db
          .insert(organizationSubscriptions)
          .values({
            id: subId,
            organizationId: auth.organizationId,
            planCode: targetPlan.code,
            status: nextStatus,
            billingCycle: cycle,
            providerName: provider.provider,
            trialEndsAt: provider.configured ? null : periodEnd,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: organizationSubscriptions.organizationId,
            set: {
              planCode: targetPlan.code,
              status: nextStatus,
              billingCycle: cycle,
              providerName: provider.provider,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              cancelAtPeriodEnd: false,
              updatedAt: now,
            },
          })
          .returning();

        const invId = `inv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const invoiceNumber = `CHR-${now.getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const [invoice] = await db
          .insert(billingInvoices)
          .values({
            id: invId,
            organizationId: auth.organizationId,
            subscriptionId: sub.id,
            invoiceNumber,
            planCode: targetPlan.code,
            amountCents,
            currency: targetPlan.currency,
            status: provider.configured ? 'open' : 'trial',
            providerMode: provider.mode,
            periodStart: now,
            periodEnd,
            notes: provider.configured
              ? `Pending external checkout confirmation via ${provider.provider}.`
              : 'Trial / sandbox invoice record — payment provider Not Configured; no monetary charge executed.',
          })
          .returning();

        await db.insert(billingEvents).values({
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          eventType: prevPlan === targetPlan.code ? 'SUBSCRIPTION_RENEWED' : 'PLAN_CHANGED',
          previousPlan: prevPlan,
          newPlan: targetPlan.code,
          amountCents,
          currency: targetPlan.currency,
          providerStatus: provider.mode,
          detailsJson: { billingCycle: cycle, invoiceNumber },
        });

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'SUBSCRIPTION_PLAN_UPDATED',
          resourceType: 'subscription',
          resourceId: sub.id,
          previousValue: { planCode: prevPlan },
          updatedValue: { planCode: targetPlan.code, cycle, providerMode: provider.mode },
          ipAddress: getClientIp(req),
        });

        await dispatchOrgWebhookEvent(auth.organizationId, 'subscription.changed', {
          subscriptionId: sub.id,
          previousPlan: prevPlan,
          newPlan: targetPlan.code,
          status: sub.status,
          billingCycle: cycle,
        });

        res.json({
          ok: true,
          subscription: sub,
          invoice,
          paymentProvider: provider,
        });
      } catch (err) {
        console.error('[ChromAI Subscribe Error]', err);
        res.status(500).json({ error: 'Failed to update subscription.' });
      }
    }
  );

  router.post(
    '/billing/cancel',
    requireAuth,
    requirePermission((p) => p.canManageBilling, 'Billing cancellation requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const [updated] = await db
          .update(organizationSubscriptions)
          .set({ cancelAtPeriodEnd: true, status: 'canceled', updatedAt: new Date() })
          .where(eq(organizationSubscriptions.organizationId, auth.organizationId))
          .returning();

        await db.insert(billingEvents).values({
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          eventType: 'SUBSCRIPTION_CANCELED',
          previousPlan: updated?.planCode ?? '',
          newPlan: updated?.planCode ?? '',
          providerStatus: getPaymentProviderStatus().mode,
          detailsJson: { cancelAtPeriodEnd: true },
        });

        await dispatchOrgWebhookEvent(auth.organizationId, 'subscription.changed', {
          subscriptionId: updated?.id ?? '',
          status: 'canceled',
          cancelAtPeriodEnd: true,
        });

        res.json({ ok: true, subscription: updated });
      } catch (err) {
        console.error('[ChromAI Cancel Subscription Error]', err);
        res.status(500).json({ error: 'Failed to cancel subscription.' });
      }
    }
  );

  router.post('/billing/webhook/:provider', async (req, res) => {
    const providerParam = String(req.params.provider || '').toLowerCase();
    if (!['stripe', 'moyasar', 'hyperpay', 'tap'].includes(providerParam)) {
      res.status(400).json({ error: 'Unsupported payment provider.' });
      return;
    }
    const rawBody = JSON.stringify(req.body ?? {});
    const sig =
      (req.headers['x-webhook-signature'] as string | undefined) ||
      (req.headers['stripe-signature'] as string | undefined);
    const check = verifyPaymentWebhookSignature(
      rawBody,
      sig,
      providerParam as 'stripe' | 'moyasar' | 'hyperpay' | 'tap'
    );
    if (!check.valid) {
      res.status(check.reason.includes('Not Configured') ? 503 : 401).json({
        error: check.reason,
        configured: false,
      });
      return;
    }
    res.json({ ok: true, verified: true, provider: providerParam });
  });

  // =========================================================================
  // PART 9 — SMART 10-STEP ORGANIZATION ONBOARDING ASSISTANT
  // =========================================================================
  const ONBOARDING_STEPS = [
    'create_org',
    'lab_type',
    'techniques',
    'instruments',
    'roles',
    'qc_settings',
    'methods',
    'invite_team',
    'synthetic_trial',
    'complete',
  ] as const;

  router.get('/onboarding', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const [row] = await db
        .select()
        .from(organizationOnboarding)
        .where(eq(organizationOnboarding.organizationId, auth.organizationId))
        .limit(1);

      const completed = Array.isArray(row?.completedStepsJson)
        ? (row.completedStepsJson as string[])
        : ['create_org'];

      res.json({
        organizationId: auth.organizationId,
        steps: ONBOARDING_STEPS,
        completedSteps: completed,
        config: row?.configJson ?? {},
        isCompleted: Boolean(row?.isCompleted),
        completionPct: Math.round((completed.length / ONBOARDING_STEPS.length) * 100),
      });
    } catch (err) {
      console.error('[ChromAI Get Onboarding Error]', err);
      res.status(500).json({ error: 'Failed to load onboarding progress.' });
    }
  });

  router.put('/onboarding', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const { completedSteps, config, isCompleted } = req.body ?? {};
      const validSet = new Set<string>(ONBOARDING_STEPS);
      const cleanSteps = Array.isArray(completedSteps)
        ? Array.from(new Set(completedSteps.map(String).filter((s) => validSet.has(s))))
        : ['create_org'];
      const done = Boolean(isCompleted) || cleanSteps.includes('complete');

      const [saved] = await db
        .insert(organizationOnboarding)
        .values({
          organizationId: auth.organizationId,
          completedStepsJson: cleanSteps,
          configJson: config && typeof config === 'object' ? config : {},
          isCompleted: done,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: organizationOnboarding.organizationId,
          set: {
            completedStepsJson: cleanSteps,
            configJson: config && typeof config === 'object' ? config : {},
            isCompleted: done,
            updatedAt: new Date(),
          },
        })
        .returning();

      res.json({
        ok: true,
        completedSteps: saved.completedStepsJson,
        config: saved.configJson,
        isCompleted: saved.isCompleted,
        completionPct: Math.round((cleanSteps.length / ONBOARDING_STEPS.length) * 100),
      });
    } catch (err) {
      console.error('[ChromAI Save Onboarding Error]', err);
      res.status(500).json({ error: 'Failed to update onboarding progress.' });
    }
  });

  // =========================================================================
  // PART 13 — PLATFORM ADMIN DASHBOARD (AGGREGATE ONLY — ZERO PRIVATE LAB DATA)
  // =========================================================================
  router.get(
    '/platform-admin/overview',
    requireAuth,
    requirePermission(
      (p) => p.canAccessPlatformAdmin,
      'Platform Admin Dashboard is restricted strictly to Platform Support Administrator accounts.'
    ),
    async (_req, res) => {
      try {
        await ensureDefaultSubscriptionPlans();
        const [orgCount] = await db.select({ cnt: count() }).from(organizations);
        const [userCount] = await db
          .select({ cnt: count() })
          .from(users)
          .where(eq(users.isActive, true));
        const [storageAgg] = await db
          .select({ total: sql<number>`COALESCE(SUM(${privateFiles.sizeBytes}), 0)` })
          .from(privateFiles);
        const [aiCount] = await db.select({ cnt: count() }).from(aiConversations);
        const [activeGrantsCount] = await db
          .select({ cnt: count() })
          .from(supportAccessGrants)
          .where(isNull(supportAccessGrants.revokedAt));

        const subRows = await db
          .select({
            planCode: organizationSubscriptions.planCode,
            status: organizationSubscriptions.status,
          })
          .from(organizationSubscriptions);

        const subscriptionsByPlan: Record<string, number> = {
          individual: 0,
          laboratory: 0,
          enterprise: 0,
        };
        const subscriptionsByStatus: Record<string, number> = {};
        for (const r of subRows) {
          subscriptionsByPlan[r.planCode] = (subscriptionsByPlan[r.planCode] || 0) + 1;
          subscriptionsByStatus[r.status] = (subscriptionsByStatus[r.status] || 0) + 1;
        }

        const plans = await db.select().from(subscriptionPlans);
        const inquiries = await db
          .select()
          .from(salesInquiries)
          .orderBy(desc(salesInquiries.createdAt))
          .limit(30);

        // NOTE: Intentionally returns ZERO chromatogram records, sample IDs, spectra, or private files.
        res.json({
          softwareVersion: CHROMAI_SOFTWARE_VERSION,
          privacyIsolationNotice:
            'Platform Support Administrator view contains aggregate telemetry, subscription status, and support inquiries ONLY. Private laboratory analytical records remain inaccessible without an explicit, time-limited, user-authorized Support Access Grant.',
          metrics: {
            registeredOrganizations: Number(orgCount?.cnt ?? 0),
            activeAccounts: Number(userCount?.cnt ?? 0),
            subscriptionsByPlan,
            subscriptionsByStatus,
            totalStorageMb: Number((Number(storageAgg?.total ?? 0) / (1024 * 1024)).toFixed(2)),
            totalAiCalls: Number(aiCount?.cnt ?? 0),
            activeSupportGrants: Number(activeGrantsCount?.cnt ?? 0),
          },
          serviceHealth: {
            apiStatus: 'operational',
            databaseStatus: 'connected',
            geminiConfigured: Boolean(process.env['GEMINI_API_KEY']),
            paymentProvider: getPaymentProviderStatus(),
          },
          plans,
          salesInquiries: inquiries,
        });
      } catch (err) {
        console.error('[ChromAI Platform Admin Overview Error]', err);
        res.status(500).json({ error: 'Failed to load platform admin overview.' });
      }
    }
  );

  router.patch(
    '/platform-admin/plans/:code',
    requireAuth,
    requirePermission(
      (p) => p.canAccessPlatformAdmin,
      'Editing subscription plans and limits requires Platform Support Administrator role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const code = String(req.params.code || '');
        const { monthlyPriceCents, annualPriceCents, trialDays, limits, isActive } = req.body ?? {};
        const updates: Partial<typeof subscriptionPlans.$inferInsert> = { updatedAt: new Date() };
        if (typeof monthlyPriceCents === 'number' && monthlyPriceCents >= 0) {
          updates.monthlyPriceCents = Math.round(monthlyPriceCents);
        }
        if (typeof annualPriceCents === 'number' && annualPriceCents >= 0) {
          updates.annualPriceCents = Math.round(annualPriceCents);
        }
        if (typeof trialDays === 'number' && trialDays >= 0 && trialDays <= 90) {
          updates.trialDays = Math.round(trialDays);
        }
        if (limits && typeof limits === 'object') {
          updates.limitsJson = limits;
        }
        if (typeof isActive === 'boolean') {
          updates.isActive = isActive;
        }
        const [updated] = await db
          .update(subscriptionPlans)
          .set(updates)
          .where(eq(subscriptionPlans.code, code))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Subscription plan not found.' });
          return;
        }
        res.json({ ok: true, plan: updated });
      } catch (err) {
        console.error('[ChromAI Update Plan Error]', err);
        res.status(500).json({ error: 'Failed to update subscription plan.' });
      }
    }
  );

  router.patch(
    '/platform-admin/sales-inquiries/:id',
    requireAuth,
    requirePermission(
      (p) => p.canAccessPlatformAdmin,
      'Managing support & sales inquiries requires Platform Support Administrator role.'
    ),
    async (req, res) => {
      try {
        const id = String(req.params.id || '');
        const status = String(req.body?.status || 'contacted');
        if (!['new', 'contacted', 'resolved'].includes(status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        const [updated] = await db
          .update(salesInquiries)
          .set({ status })
          .where(eq(salesInquiries.id, id))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Inquiry not found.' });
          return;
        }
        res.json({ ok: true, inquiry: updated });
      } catch (err) {
        console.error('[ChromAI Update Inquiry Error]', err);
        res.status(500).json({ error: 'Failed to update inquiry.' });
      }
    }
  );

  return router;
}
