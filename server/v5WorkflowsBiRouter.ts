import crypto from 'node:crypto';
import express from 'express';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  aiConversations,
  analyses,
  analysisReviewEvents,
  analysisVersions,
  analyticalMethods,
  apiKeys,
  apiUsageLogs,
  customerOrders,
  generatedReports,
  labWorkspacesState,
  methodVersions,
  organizations,
  privateFiles,
  qcRecords,
  sharedResultLinks,
  webhookDeliveries,
  webhookEndpoints,
  workspaces,
} from '../src/db/schema.ts';
import {
  appendAuditLog,
  AuthRequest,
  requireAuth,
  requirePermission,
} from './authMiddleware.ts';
import { buildOpenApiSpec } from './openapiSpec.ts';
import {
  createSignedDownloadToken,
  encryptAtRest,
  RbacRole,
  sha256Hex,
  VALID_RBAC_ROLES,
} from './securityCore.ts';
import { getOrgSubscriptionAndUsage } from './v5OrgBillingRouter.ts';
import {
  dispatchOrgWebhookEvent,
  validateWebhookTargetUrl,
  WEBHOOK_EVENTS,
  WebhookEventType,
} from './webhookDispatcher.ts';

function getClientIp(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || '').slice(0, 64);
}

export const ORDER_STATUSES = [
  'Submitted',
  'Received',
  'In Progress',
  'Under Review',
  'Approved',
  'Completed',
] as const;

export const REVIEW_STAGES = [
  'Analyst Processing',
  'Automated Scientific Checks',
  'Reviewer Inspection',
  'QA Review',
  'Final Approval',
  'Report Release',
] as const;

export const METHOD_TECHNIQUES = [
  'HPLC',
  'UHPLC',
  'GC',
  'GC-MS',
  'IC',
  'UV-Vis',
  'FTIR',
  'Raman',
] as const;

export const METHOD_TEMPLATES = [
  {
    templateId: 'tpl-hplc-assay',
    name: 'Reverse-Phase HPLC-UV Assay Template (C18)',
    technique: 'HPLC',
    analyticalTarget: 'Active Pharmaceutical Ingredient Assay',
    sampleType: 'Solid Dosage / Liquid Extract',
    provenance: 'Published Reference Method',
    conditions: {
      mobilePhase: 'Acetonitrile : 0.1% Phosphoric Acid (40:60 v/v)',
      flowRateMlMin: 1.0,
      columnTempC: 30,
      injectionVolumeUl: 10,
      runTimeMin: 15,
    },
    columnsReagents: {
      column: 'C18, 150 x 4.6 mm, 5 µm',
      reagents: ['HPLC-grade Acetonitrile', 'Ultrapure Water (18.2 MΩ·cm)', 'Phosphoric Acid 85%'],
    },
    wavelengths: ['254 nm', '280 nm'],
    acceptanceLimits: { minResolutionRs: 2.0, maxTailingTf: 1.5, maxInjectionRsdPct: 2.0, minR2: 0.999 },
    samplePrepSteps: [
      'Accurately weigh nominal sample mass into 50 mL Class A volumetric flask.',
      'Sonicate 10 min in diluent, cool to ambient temperature, dilute to mark.',
      'Filter through 0.22 µm PTFE syringe filter prior to vial transfer.',
    ],
    qcRequirements: { blankCheck: true, bracketStandardFreq: 6, controlRecoveryRangePct: [98, 102] },
  },
  {
    templateId: 'tpl-gc-fid-volatiles',
    name: 'Capillary GC-FID Residual Solvents / Volatiles Template',
    technique: 'GC',
    analyticalTarget: 'Volatile Organic Compounds',
    sampleType: 'Liquid / Headspace Vial',
    provenance: 'Published Reference Method',
    conditions: {
      carrierGas: 'Helium (1.5 mL/min constant flow)',
      inletTempC: 250,
      splitRatio: '20:1',
      ovenProgram: '40°C (2 min) -> 10°C/min -> 240°C (5 min)',
      detectorTempC: 280,
    },
    columnsReagents: {
      column: 'DB-624 / 6% Cyanopropylphenyl 94% Dimethylpolysiloxane, 30 m x 0.32 mm, 1.8 µm',
      reagents: ['GC-grade DMSO / Diluent', 'Certified Reference Standard Mix'],
    },
    wavelengths: [],
    acceptanceLimits: { minResolutionRs: 1.5, maxTailingTf: 1.8, maxInjectionRsdPct: 3.0, minR2: 0.995 },
    samplePrepSteps: [
      'Transfer accurately measured aliquot into crimp-top headspace vial.',
      'Add internal standard solution and seal immediately with PTFE/silicone septum.',
    ],
    qcRequirements: { blankCheck: true, internalStandardRsdMaxPct: 3.0 },
  },
  {
    templateId: 'tpl-ftir-id',
    name: 'ATR-FTIR Identity Verification Template',
    technique: 'FTIR',
    analyticalTarget: 'Functional Group & Compound Identity Confirmation',
    sampleType: 'Raw Material Powder / Film',
    provenance: 'Published Reference Method',
    conditions: {
      spectralRangeCm1: '4000 – 400 cm⁻¹',
      resolutionCm1: 4,
      coAddedScans: 32,
      backgroundScan: 'Air background before each sample',
    },
    columnsReagents: { column: 'Diamond ATR Crystal', reagents: ['Isopropanol (crystal cleaning)'] },
    wavelengths: ['4000–400 cm⁻¹'],
    acceptanceLimits: { minSpectralCorrelation: 0.95 },
    samplePrepSteps: [
      'Clean ATR diamond crystal with isopropanol and allow to dry completely.',
      'Acquire air background spectrum, apply powder onto crystal, engage uniform anvil pressure.',
    ],
    qcRequirements: { polystyreneCheckRequired: true },
  },
];

export function createV5WorkflowsBiRouter(): express.Router {
  const router = express.Router();

  // =========================================================================
  // PART 4 — CUSTOMER PORTAL & SECURE RESULT SHARING
  // =========================================================================
  router.get('/portal/orders', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows =
        auth.role === 'External Customer'
          ? await db
              .select()
              .from(customerOrders)
              .where(
                and(
                  eq(customerOrders.organizationId, auth.organizationId),
                  eq(customerOrders.customerEmail, auth.email)
                )
              )
              .orderBy(desc(customerOrders.createdAt))
          : await db
              .select()
              .from(customerOrders)
              .where(eq(customerOrders.organizationId, auth.organizationId))
              .orderBy(desc(customerOrders.createdAt));

      res.json({ orders: rows, statuses: ORDER_STATUSES });
    } catch (err) {
      console.error('[ChromAI List Portal Orders Error]', err);
      res.status(500).json({ error: 'Failed to load customer orders.' });
    }
  });

  router.post('/portal/orders', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
      if (!subInfo.limits.customerPortalEnabled) {
        res.status(403).json({
          error:
            'Customer Portal is available on Laboratory and Enterprise plans. Upgrade your subscription to enable external sample order intake.',
          code: 'PLAN_FEATURE_LOCKED',
        });
        return;
      }

      const {
        sampleCode,
        sampleName,
        sampleMatrix,
        requestedAnalysisType,
        methodId,
        priority,
        customerName,
        customerEmail,
        customerNotes,
        dueDays,
      } = req.body ?? {};

      if (!sampleCode || !sampleName) {
        res.status(400).json({ error: 'Sample code and sample name are required.' });
        return;
      }

      const id = `ord_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const orderCode = `ORD-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const now = new Date();
      const dueAt = new Date(now.getTime() + Math.max(1, Number(dueDays) || 5) * 24 * 3600 * 1000);

      const finalCustomerEmail =
        auth.role === 'External Customer'
          ? auth.email
          : String(customerEmail || auth.email).trim().toLowerCase();
      const finalCustomerName =
        auth.role === 'External Customer'
          ? auth.displayName
          : String(customerName || auth.displayName).trim();

      const [order] = await db
        .insert(customerOrders)
        .values({
          id,
          organizationId: auth.organizationId,
          workspaceId: auth.workspaceId,
          customerUserId: auth.role === 'External Customer' ? auth.userId : null,
          customerName: finalCustomerName.slice(0, 120),
          customerEmail: finalCustomerEmail.slice(0, 160),
          orderCode,
          sampleCode: String(sampleCode).trim().slice(0, 80),
          sampleName: String(sampleName).trim().slice(0, 160),
          sampleMatrix: String(sampleMatrix || 'Liquid Extract').slice(0, 80),
          requestedAnalysisType: String(requestedAnalysisType || 'HPLC Assay').slice(0, 120),
          methodId: String(methodId || '').slice(0, 64),
          status: 'Submitted',
          priority: ['Normal', 'High', 'Urgent'].includes(String(priority))
            ? String(priority)
            : 'Normal',
          customerNotes: String(customerNotes || '').slice(0, 1000),
          dueAt,
          statusHistoryJson: [
            { status: 'Submitted', at: now.toISOString(), by: auth.email, note: 'Order submitted' },
          ],
          notificationsJson: [
            {
              id: `ntf_${Date.now()}`,
              at: now.toISOString(),
              message: `Order ${orderCode} submitted for ${sampleName}.`,
              read: false,
            },
          ],
        })
        .returning();

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'CUSTOMER_ORDER_SUBMITTED',
        resourceType: 'customer_order',
        resourceId: order.id,
        updatedValue: { orderCode: order.orderCode, sampleCode: order.sampleCode },
        ipAddress: getClientIp(req),
      });

      await dispatchOrgWebhookEvent(auth.organizationId, 'sample.created', {
        orderId: order.id,
        orderCode: order.orderCode,
        sampleCode: order.sampleCode,
        status: order.status,
      });

      res.status(201).json({ ok: true, order });
    } catch (err) {
      console.error('[ChromAI Create Portal Order Error]', err);
      res.status(500).json({ error: 'Failed to create customer sample order.' });
    }
  });

  router.patch(
    '/portal/orders/:id/status',
    requireAuth,
    requirePermission(
      (p) => p.canManageCustomerOrders || p.canCreateEditAnalyses,
      'Updating sample order lifecycle requires laboratory staff role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const { status, note, linkedAnalysisId, linkedReportId } = req.body ?? {};
        if (!ORDER_STATUSES.includes(status)) {
          res.status(400).json({ error: `Status must be one of: ${ORDER_STATUSES.join(', ')}` });
          return;
        }

        const [existing] = await db
          .select()
          .from(customerOrders)
          .where(eq(customerOrders.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Customer order not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied: order belongs to another organization.' });
          return;
        }

        const now = new Date();
        const prevHist = Array.isArray(existing.statusHistoryJson)
          ? (existing.statusHistoryJson as Array<Record<string, unknown>>)
          : [];
        const prevNotif = Array.isArray(existing.notificationsJson)
          ? (existing.notificationsJson as Array<Record<string, unknown>>)
          : [];

        const [updated] = await db
          .update(customerOrders)
          .set({
            status,
            linkedAnalysisId:
              typeof linkedAnalysisId === 'string' && linkedAnalysisId
                ? linkedAnalysisId
                : existing.linkedAnalysisId,
            linkedReportId:
              typeof linkedReportId === 'string' && linkedReportId
                ? linkedReportId
                : existing.linkedReportId,
            completedAt: status === 'Completed' ? now : existing.completedAt,
            statusHistoryJson: [
              ...prevHist,
              { status, at: now.toISOString(), by: auth.email, note: String(note || '') },
            ],
            notificationsJson: [
              {
                id: `ntf_${Date.now()}`,
                at: now.toISOString(),
                message: `Order ${existing.orderCode} status updated to ${status}.`,
                read: false,
              },
              ...prevNotif.slice(0, 29),
            ],
            updatedAt: now,
          })
          .where(eq(customerOrders.id, id))
          .returning();

        if (status === 'Received') {
          await dispatchOrgWebhookEvent(auth.organizationId, 'sample.received', {
            orderId: updated.id,
            orderCode: updated.orderCode,
          });
        } else if (status === 'Approved') {
          await dispatchOrgWebhookEvent(auth.organizationId, 'result.approved', {
            orderId: updated.id,
            orderCode: updated.orderCode,
          });
        } else if (status === 'Completed') {
          await dispatchOrgWebhookEvent(auth.organizationId, 'analysis.completed', {
            orderId: updated.id,
            orderCode: updated.orderCode,
          });
        }

        res.json({ ok: true, order: updated });
      } catch (err) {
        console.error('[ChromAI Update Order Status Error]', err);
        res.status(500).json({ error: 'Failed to update customer order status.' });
      }
    }
  );

  router.post('/portal/orders/:id/reanalysis', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id || '');
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 4) {
        res.status(400).json({ error: 'Please specify a reason or inquiry for reanalysis.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(customerOrders)
        .where(eq(customerOrders.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (
        existing.organizationId !== auth.organizationId ||
        (auth.role === 'External Customer' && existing.customerEmail !== auth.email)
      ) {
        res.status(403).json({ error: 'Access denied to this order.' });
        return;
      }

      const now = new Date();
      const prevNotif = Array.isArray(existing.notificationsJson)
        ? (existing.notificationsJson as Array<Record<string, unknown>>)
        : [];
      const [updated] = await db
        .update(customerOrders)
        .set({
          reanalysisRequested: true,
          reanalysisReason: reason.slice(0, 1000),
          notificationsJson: [
            {
              id: `ntf_${Date.now()}`,
              at: now.toISOString(),
              message: `Reanalysis/inquiry requested by ${auth.email}: ${reason.slice(0, 140)}`,
              read: false,
            },
            ...prevNotif.slice(0, 29),
          ],
          updatedAt: now,
        })
        .where(eq(customerOrders.id, id))
        .returning();

      res.json({ ok: true, order: updated });
    } catch (err) {
      console.error('[ChromAI Reanalysis Request Error]', err);
      res.status(500).json({ error: 'Failed to submit reanalysis request.' });
    }
  });

  // --- Secure Temporary Result Sharing ---
  router.get('/portal/shares', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(sharedResultLinks)
        .where(eq(sharedResultLinks.organizationId, auth.organizationId))
        .orderBy(desc(sharedResultLinks.createdAt));
      res.json({ shares: rows });
    } catch (err) {
      console.error('[ChromAI List Shares Error]', err);
      res.status(500).json({ error: 'Failed to load shared result links.' });
    }
  });

  router.post(
    '/portal/shares',
    requireAuth,
    requirePermission(
      (p) => p.canManageCustomerOrders || p.canReviewApproveRuns,
      'Creating external result share links requires Reviewer, QA Manager, Lab Admin, or Org Owner role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const {
          title,
          orderId,
          recipientEmail,
          allowedFileIds,
          allowedReportIds,
          publicSummary,
          expiresInHours,
        } = req.body ?? {};
        const cleanTitle = String(title || 'Authorized Analytical Result Package').slice(0, 160);
        const hours = Math.max(1, Math.min(720, Number(expiresInHours) || 72));
        const expiresAt = new Date(Date.now() + hours * 3600 * 1000);

        // Verify every referenced report/file belongs to the caller's workspace/organization
        const safeFileIds: string[] = [];
        if (Array.isArray(allowedFileIds)) {
          for (const fid of allowedFileIds.slice(0, 10)) {
            const [f] = await db
              .select({ id: privateFiles.id, workspaceId: privateFiles.workspaceId })
              .from(privateFiles)
              .where(eq(privateFiles.id, String(fid)))
              .limit(1);
            if (f && f.workspaceId === auth.workspaceId) safeFileIds.push(f.id);
          }
        }
        const safeReportIds: string[] = [];
        if (Array.isArray(allowedReportIds)) {
          for (const rid of allowedReportIds.slice(0, 10)) {
            const [r] = await db
              .select({ id: generatedReports.id, workspaceId: generatedReports.workspaceId })
              .from(generatedReports)
              .where(eq(generatedReports.id, String(rid)))
              .limit(1);
            if (r && r.workspaceId === auth.workspaceId) safeReportIds.push(r.id);
          }
        }

        const rawToken = `shr_${crypto.randomBytes(24).toString('base64url')}`;
        const id = `shl_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

        const [created] = await db
          .insert(sharedResultLinks)
          .values({
            id,
            organizationId: auth.organizationId,
            workspaceId: auth.workspaceId,
            orderId: typeof orderId === 'string' && orderId ? orderId : null,
            createdByUserId: auth.userId,
            tokenHash: sha256Hex(rawToken),
            recipientEmail: String(recipientEmail || '').trim().toLowerCase().slice(0, 160),
            title: cleanTitle,
            allowedFileIdsJson: safeFileIds,
            allowedReportIdsJson: safeReportIds,
            publicSummaryJson:
              publicSummary && typeof publicSummary === 'object' ? publicSummary : {},
            expiresAt,
          })
          .returning();

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'RESULT_SHARE_LINK_CREATED',
          resourceType: 'shared_result_link',
          resourceId: id,
          updatedValue: {
            recipientEmail: created.recipientEmail,
            allowedFileCount: safeFileIds.length,
            allowedReportCount: safeReportIds.length,
            expiresAt: expiresAt.toISOString(),
          },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({
          ok: true,
          share: created,
          shareToken: rawToken,
          sharePath: `/api/share/${rawToken}`,
        });
      } catch (err) {
        console.error('[ChromAI Create Share Error]', err);
        res.status(500).json({ error: 'Failed to create secure result share link.' });
      }
    }
  );

  router.delete(
    '/portal/shares/:id',
    requireAuth,
    requirePermission(
      (p) => p.canManageCustomerOrders || p.canReviewApproveRuns,
      'Revoking share links requires authorized laboratory role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const [existing] = await db
          .select()
          .from(sharedResultLinks)
          .where(eq(sharedResultLinks.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Share link not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied: share link belongs to another organization.' });
          return;
        }
        await db
          .update(sharedResultLinks)
          .set({ revokedAt: new Date() })
          .where(eq(sharedResultLinks.id, id));
        res.json({ ok: true, revokedId: id });
      } catch (err) {
        console.error('[ChromAI Revoke Share Error]', err);
        res.status(500).json({ error: 'Failed to revoke share link.' });
      }
    }
  );

  // Public read-only resolution of temporary shared result link (zero internal lab metadata leaked)
  router.get('/share/:token', async (req, res) => {
    try {
      const rawToken = String(req.params.token || '');
      if (!rawToken.startsWith('shr_')) {
        res.status(404).json({ error: 'Shared result link not found.' });
        return;
      }
      const [link] = await db
        .select()
        .from(sharedResultLinks)
        .where(eq(sharedResultLinks.tokenHash, sha256Hex(rawToken)))
        .limit(1);

      if (!link) {
        res.status(404).json({ error: 'Shared result link not found.' });
        return;
      }
      if (link.revokedAt) {
        res.status(410).json({ error: 'This shared result link has been revoked by the laboratory.' });
        return;
      }
      if (link.expiresAt < new Date()) {
        res.status(410).json({ error: 'This shared result link has expired.' });
        return;
      }

      const allowedFileIds = Array.isArray(link.allowedFileIdsJson)
        ? (link.allowedFileIdsJson as string[])
        : [];
      const allowedReportIds = Array.isArray(link.allowedReportIdsJson)
        ? (link.allowedReportIdsJson as string[])
        : [];

      const authorizedDownloads: Array<{
        type: 'file' | 'report';
        id: string;
        name: string;
        downloadUrl: string;
        expiresAt: string;
      }> = [];

      for (const fid of allowedFileIds) {
        const [f] = await db.select().from(privateFiles).where(eq(privateFiles.id, fid)).limit(1);
        if (f && f.workspaceId === link.workspaceId) {
          const signed = createSignedDownloadToken(f.id, f.ownerUserId, 180);
          authorizedDownloads.push({
            type: 'file',
            id: f.id,
            name: f.originalFilename,
            downloadUrl: `/api/files/${encodeURIComponent(f.id)}/download?token=${encodeURIComponent(signed.token)}`,
            expiresAt: signed.expiresAt,
          });
        }
      }

      for (const rid of allowedReportIds) {
        const [r] = await db
          .select()
          .from(generatedReports)
          .where(eq(generatedReports.id, rid))
          .limit(1);
        if (r && r.workspaceId === link.workspaceId && r.fileId) {
          const signed = createSignedDownloadToken(r.fileId, r.ownerUserId, 180);
          authorizedDownloads.push({
            type: 'report',
            id: r.id,
            name: `${r.title}.pdf`,
            downloadUrl: `/api/files/${encodeURIComponent(r.fileId)}/download?token=${encodeURIComponent(signed.token)}`,
            expiresAt: signed.expiresAt,
          });
        }
      }

      const now = new Date();
      const prevLogs = Array.isArray(link.accessLogsJson)
        ? (link.accessLogsJson as Array<Record<string, unknown>>)
        : [];
      await db
        .update(sharedResultLinks)
        .set({
          accessCount: link.accessCount + 1,
          accessLogsJson: [
            { at: now.toISOString(), ip: getClientIp(req), downloadsIssued: authorizedDownloads.length },
            ...prevLogs.slice(0, 49),
          ],
        })
        .where(eq(sharedResultLinks.id, link.id));

      res.json({
        title: link.title,
        expiresAt: link.expiresAt,
        publicSummary: link.publicSummaryJson,
        authorizedDownloads,
        privacyNotice:
          'Authorized external result package. Internal laboratory audit logs, unrelated samples, and tenant records are strictly excluded.',
      });
    } catch (err) {
      console.error('[ChromAI Resolve Share Link Error]', err);
      res.status(500).json({ error: 'Failed to load shared result package.' });
    }
  });

  // =========================================================================
  // PART 5 — SCIENTIFIC REVIEW & APPROVAL WORKFLOW (6 STAGES + VERSION LOCK)
  // =========================================================================
  router.get('/reviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select({
          id: analyses.id,
          name: analyses.name,
          sampleId: analyses.sampleId,
          technique: analyses.technique,
          reviewStatus: analyses.reviewStatus,
          currentVersion: analyses.currentVersion,
          isLocked: analyses.isLocked,
          updatedAt: analyses.updatedAt,
          createdAt: analyses.createdAt,
        })
        .from(analyses)
        .where(
          and(eq(analyses.workspaceId, auth.workspaceId), eq(analyses.ownerUserId, auth.userId))
        )
        .orderBy(desc(analyses.updatedAt))
        .limit(100);

      res.json({
        stages: REVIEW_STAGES,
        complianceDisclosure:
          'Internal documented approval signatures capture authenticated user identity, role, UTC timestamp, and SHA-256 record hash for laboratory traceability. They do NOT represent formal FDA 21 CFR Part 11 or ISO/IEC 17025 regulatory validation.',
        items: rows,
      });
    } catch (err) {
      console.error('[ChromAI List Reviews Error]', err);
      res.status(500).json({ error: 'Failed to load review queue.' });
    }
  });

  router.get('/reviews/:analysisId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const analysisId = String(req.params.analysisId || '');
      const [analysisRow] = await db
        .select()
        .from(analyses)
        .where(eq(analyses.id, analysisId))
        .limit(1);

      if (!analysisRow) {
        res.status(404).json({ error: 'Analysis record not found.' });
        return;
      }
      if (
        analysisRow.ownerUserId !== auth.userId &&
        (!analysisRow.organizationId || analysisRow.organizationId !== auth.organizationId)
      ) {
        res.status(403).json({ error: 'Access denied: analysis belongs to another organization.' });
        return;
      }

      // Ensure Version 1 exists
      let versions = await db
        .select()
        .from(analysisVersions)
        .where(eq(analysisVersions.analysisId, analysisId))
        .orderBy(desc(analysisVersions.versionNumber));

      if (versions.length === 0) {
        const vId = `av_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const [v1] = await db
          .insert(analysisVersions)
          .values({
            id: vId,
            analysisId,
            organizationId: auth.organizationId,
            workspaceId: analysisRow.workspaceId,
            versionNumber: 1,
            stage: 'Analyst Processing',
            changeReason: 'Initial analytical run',
            snapshotJson: analysisRow.payloadJson,
            automatedChecksJson: {
              baselineCheck: 'evaluated',
              peakCount: Array.isArray((analysisRow.payloadJson as Record<string, unknown>)?.peaks)
                ? ((analysisRow.payloadJson as Record<string, unknown>).peaks as unknown[]).length
                : 0,
              qcStatus: 'checked',
            },
            createdByUserId: auth.userId,
            createdByEmail: auth.email,
          })
          .returning();
        versions = [v1];
      }

      const events = await db
        .select()
        .from(analysisReviewEvents)
        .where(eq(analysisReviewEvents.analysisId, analysisId))
        .orderBy(desc(analysisReviewEvents.createdAt));

      res.json({
        analysis: {
          id: analysisRow.id,
          name: analysisRow.name,
          sampleId: analysisRow.sampleId,
          technique: analysisRow.technique,
          reviewStatus: analysisRow.reviewStatus,
          currentVersion: analysisRow.currentVersion,
          isLocked: analysisRow.isLocked,
        },
        stages: REVIEW_STAGES,
        versions,
        events,
        complianceDisclosure:
          'Internal documented approval signature (non-21 CFR Part 11). Approved versions are immutable; modifications require creating a new documented version.',
      });
    } catch (err) {
      console.error('[ChromAI Get Review Detail Error]', err);
      res.status(500).json({ error: 'Failed to load analysis review details.' });
    }
  });

  router.post('/reviews/:analysisId/advance', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const analysisId = String(req.params.analysisId || '');
      const { targetStage, comment, acceptanceSummary } = req.body ?? {};

      if (!REVIEW_STAGES.includes(targetStage)) {
        res.status(400).json({ error: `Invalid stage. Allowed: ${REVIEW_STAGES.join(', ')}` });
        return;
      }

      const [analysisRow] = await db
        .select()
        .from(analyses)
        .where(eq(analyses.id, analysisId))
        .limit(1);
      if (!analysisRow) {
        res.status(404).json({ error: 'Analysis not found.' });
        return;
      }
      if (
        analysisRow.ownerUserId !== auth.userId &&
        (!analysisRow.organizationId || analysisRow.organizationId !== auth.organizationId)
      ) {
        res.status(403).json({ error: 'Access denied: cross-organization review blocked.' });
        return;
      }

      // Enforce Reviewer/QA privileges for inspection, QA, Final Approval, and Report Release
      const requiresReviewer = [
        'Reviewer Inspection',
        'QA Review',
        'Final Approval',
        'Report Release',
      ].includes(targetStage);
      if (requiresReviewer && !auth.permissions.canReviewApproveRuns) {
        res.status(403).json({
          error: `Stage "${targetStage}" requires Laboratory Reviewer, QA Manager, Laboratory Administrator, or Organization Owner role.`,
        });
        return;
      }

      let [latestVersion] = await db
        .select()
        .from(analysisVersions)
        .where(eq(analysisVersions.analysisId, analysisId))
        .orderBy(desc(analysisVersions.versionNumber))
        .limit(1);

      if (!latestVersion) {
        const [v1] = await db
          .insert(analysisVersions)
          .values({
            id: `av_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            analysisId,
            organizationId: auth.organizationId,
            workspaceId: analysisRow.workspaceId,
            versionNumber: 1,
            stage: 'Analyst Processing',
            changeReason: 'Initial analytical run',
            snapshotJson: analysisRow.payloadJson,
            createdByUserId: auth.userId,
            createdByEmail: auth.email,
          })
          .returning();
        latestVersion = v1;
      }

      // Block modifying an already Final-Approved/Locked version except advancing to Report Release
      if (latestVersion.isApprovedLocked && targetStage !== 'Report Release') {
        res.status(409).json({
          error:
            'Approved analysis version is immutable and locked. Create a new version with a documented change reason to make modifications.',
          code: 'APPROVED_VERSION_LOCKED',
        });
        return;
      }

      const now = new Date();
      const fromStage = latestVersion.stage;
      const isFinalApproval = targetStage === 'Final Approval' || targetStage === 'Report Release';
      const sigHash = isFinalApproval
        ? sha256Hex(
            JSON.stringify({
              analysisId,
              versionNumber: latestVersion.versionNumber,
              actorUserId: auth.userId,
              actorEmail: auth.email,
              actorRole: auth.role,
              targetStage,
              timestamp: now.toISOString(),
            })
          )
        : '';

      const [updatedVersion] = await db
        .update(analysisVersions)
        .set({
          stage: targetStage,
          acceptanceSummaryJson:
            acceptanceSummary && typeof acceptanceSummary === 'object'
              ? acceptanceSummary
              : latestVersion.acceptanceSummaryJson,
          approvedByUserId: isFinalApproval ? auth.userId : latestVersion.approvedByUserId,
          approvedByEmail: isFinalApproval ? auth.email : latestVersion.approvedByEmail,
          approvedAt: isFinalApproval ? now : latestVersion.approvedAt,
          internalSignatureHash: sigHash || latestVersion.internalSignatureHash,
          isApprovedLocked: isFinalApproval ? true : latestVersion.isApprovedLocked,
        })
        .where(eq(analysisVersions.id, latestVersion.id))
        .returning();

      await db
        .update(analyses)
        .set({
          reviewStatus: targetStage,
          isLocked: isFinalApproval ? true : analysisRow.isLocked,
          organizationId: auth.organizationId,
          updatedAt: now,
        })
        .where(eq(analyses.id, analysisId));

      await db.insert(analysisReviewEvents).values({
        analysisId,
        versionId: updatedVersion.id,
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        fromStage,
        toStage: targetStage,
        decision: isFinalApproval ? 'approve' : 'advance',
        comment: String(comment || '').slice(0, 1000),
        signatureHash: sigHash,
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: analysisRow.workspaceId,
        action: isFinalApproval ? 'ANALYSIS_APPROVED_LOCKED' : 'ANALYSIS_REVIEW_ADVANCED',
        resourceType: 'analysis_version',
        resourceId: updatedVersion.id,
        reviewStatus: targetStage,
        previousValue: { stage: fromStage },
        updatedValue: { stage: targetStage, signatureHash: sigHash },
        ipAddress: getClientIp(req),
      });

      if (targetStage === 'Reviewer Inspection') {
        await dispatchOrgWebhookEvent(auth.organizationId, 'review.requested', {
          analysisId,
          versionNumber: updatedVersion.versionNumber,
        });
      } else if (targetStage === 'Final Approval') {
        await dispatchOrgWebhookEvent(auth.organizationId, 'result.approved', {
          analysisId,
          versionNumber: updatedVersion.versionNumber,
          approvedBy: auth.email,
          signatureHash: sigHash,
        });
      }

      res.json({ ok: true, version: updatedVersion, signatureHash: sigHash });
    } catch (err) {
      console.error('[ChromAI Advance Review Error]', err);
      res.status(500).json({ error: 'Failed to advance scientific review stage.' });
    }
  });

  router.post('/reviews/:analysisId/request-reanalysis', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const analysisId = String(req.params.analysisId || '');
      const comment = String(req.body?.comment || '').trim();
      if (comment.length < 4) {
        res.status(400).json({ error: 'A documented comment explaining reanalysis is required.' });
        return;
      }
      const [analysisRow] = await db
        .select()
        .from(analyses)
        .where(eq(analyses.id, analysisId))
        .limit(1);
      if (!analysisRow) {
        res.status(404).json({ error: 'Analysis not found.' });
        return;
      }
      if (
        analysisRow.ownerUserId !== auth.userId &&
        (!analysisRow.organizationId || analysisRow.organizationId !== auth.organizationId)
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      await db.insert(analysisReviewEvents).values({
        analysisId,
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        fromStage: analysisRow.reviewStatus,
        toStage: 'Analyst Processing',
        decision: 'request-reanalysis',
        comment: comment.slice(0, 1000),
      });

      await db
        .update(analyses)
        .set({ reviewStatus: 'Reanalysis Requested', updatedAt: new Date() })
        .where(eq(analyses.id, analysisId));

      res.json({ ok: true, status: 'Reanalysis Requested' });
    } catch (err) {
      console.error('[ChromAI Review Reanalysis Error]', err);
      res.status(500).json({ error: 'Failed to request reanalysis.' });
    }
  });

  router.post('/reviews/:analysisId/new-version', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const analysisId = String(req.params.analysisId || '');
      const { changeReason, updatedPayload } = req.body ?? {};
      const cleanReason = String(changeReason || '').trim();
      if (cleanReason.length < 5) {
        res.status(400).json({
          error: 'Creating a new analysis version requires a documented change reason (min 5 chars).',
        });
        return;
      }

      const [analysisRow] = await db
        .select()
        .from(analyses)
        .where(eq(analyses.id, analysisId))
        .limit(1);
      if (!analysisRow) {
        res.status(404).json({ error: 'Analysis not found.' });
        return;
      }
      if (
        analysisRow.ownerUserId !== auth.userId &&
        (!analysisRow.organizationId || analysisRow.organizationId !== auth.organizationId)
      ) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const nextVerNum = (analysisRow.currentVersion || 1) + 1;
      const vId = `av_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const nextSnapshot =
        updatedPayload && typeof updatedPayload === 'object'
          ? updatedPayload
          : analysisRow.payloadJson;

      const [newVer] = await db
        .insert(analysisVersions)
        .values({
          id: vId,
          analysisId,
          organizationId: auth.organizationId,
          workspaceId: analysisRow.workspaceId,
          versionNumber: nextVerNum,
          stage: 'Analyst Processing',
          changeReason: cleanReason.slice(0, 500),
          snapshotJson: nextSnapshot,
          createdByUserId: auth.userId,
          createdByEmail: auth.email,
          isApprovedLocked: false,
        })
        .returning();

      await db
        .update(analyses)
        .set({
          currentVersion: nextVerNum,
          reviewStatus: 'Analyst Processing',
          isLocked: false,
          payloadJson: nextSnapshot,
          updatedAt: new Date(),
        })
        .where(eq(analyses.id, analysisId));

      await db.insert(analysisReviewEvents).values({
        analysisId,
        versionId: newVer.id,
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        fromStage: analysisRow.reviewStatus,
        toStage: 'Analyst Processing',
        decision: 'new-version',
        comment: `Created v${nextVerNum}: ${cleanReason}`,
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: analysisRow.workspaceId,
        action: 'ANALYSIS_NEW_VERSION_CREATED',
        resourceType: 'analysis_version',
        resourceId: newVer.id,
        updatedValue: { versionNumber: nextVerNum, changeReason: cleanReason },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ ok: true, version: newVer });
    } catch (err) {
      console.error('[ChromAI Create Analysis Version Error]', err);
      res.status(500).json({ error: 'Failed to create new analysis version.' });
    }
  });

  // =========================================================================
  // PART 6 — ANALYTICAL METHOD LIBRARY (VERSIONING, TEMPLATES, APPROVAL)
  // =========================================================================
  router.get('/methods/templates', requireAuth, (_req, res) => {
    res.json({
      templates: METHOD_TEMPLATES,
      techniques: METHOD_TECHNIQUES,
      classificationNotice:
        'Templates and newly created methods default to Unverified Method until verified and approved by authorized laboratory QA staff.',
    });
  });

  router.get('/methods', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const techniqueFilter = typeof req.query.technique === 'string' ? req.query.technique : '';
      const rows = await db
        .select()
        .from(analyticalMethods)
        .where(
          techniqueFilter && METHOD_TECHNIQUES.includes(techniqueFilter as (typeof METHOD_TECHNIQUES)[number])
            ? and(
                eq(analyticalMethods.organizationId, auth.organizationId),
                eq(analyticalMethods.technique, techniqueFilter)
              )
            : eq(analyticalMethods.organizationId, auth.organizationId)
        )
        .orderBy(desc(analyticalMethods.updatedAt));

      res.json({ methods: rows, techniques: METHOD_TECHNIQUES });
    } catch (err) {
      console.error('[ChromAI List Methods Error]', err);
      res.status(500).json({ error: 'Failed to load analytical method library.' });
    }
  });

  router.post(
    '/methods',
    requireAuth,
    requirePermission((p) => p.canManageMethods, 'Adding methods requires laboratory staff role.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const body = req.body ?? {};
        const name = String(body.name || '').trim();
        const technique = METHOD_TECHNIQUES.includes(body.technique) ? body.technique : 'HPLC';
        if (name.length < 3) {
          res.status(400).json({ error: 'Method name (min 3 chars) is required.' });
          return;
        }
        const id = `mth_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const methodCode =
          String(body.methodCode || '').trim().slice(0, 40) ||
          `${technique.replace(/[^A-Z]/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        // CRITICAL SCIENTIFIC RULE: Adding a method NEVER marks it Verified or Approved automatically.
        const provenance =
          body.provenance === 'Published Reference Method'
            ? 'Published Reference Method'
            : 'User-Created Method';

        const [created] = await db
          .insert(analyticalMethods)
          .values({
            id,
            organizationId: auth.organizationId,
            workspaceId: auth.workspaceId,
            methodCode,
            name: name.slice(0, 160),
            technique,
            analyticalTarget: String(body.analyticalTarget || '').slice(0, 200),
            sampleType: String(body.sampleType || '').slice(0, 120),
            provenance,
            verificationState: 'Unverified Method',
            approvalStatus: 'Draft',
            currentVersion: 1,
            isTemplate: Boolean(body.isTemplate),
            isSharedWithOrg: body.isSharedWithOrg !== false,
            conditionsJson: body.conditions ?? {},
            columnsReagentsJson: body.columnsReagents ?? {},
            wavelengthsJson: Array.isArray(body.wavelengths) ? body.wavelengths : [],
            referenceStandardsJson: Array.isArray(body.referenceStandards)
              ? body.referenceStandards
              : [],
            acceptanceLimitsJson: body.acceptanceLimits ?? {},
            samplePrepStepsJson: Array.isArray(body.samplePrepSteps) ? body.samplePrepSteps : [],
            qcRequirementsJson: body.qcRequirements ?? {},
            validationDataJson: body.validationData ?? {},
            referencesJson: Array.isArray(body.references) ? body.references : [],
            createdByUserId: auth.userId,
          })
          .returning();

        await db.insert(methodVersions).values({
          methodId: created.id,
          versionNumber: 1,
          changeSummary: 'Initial method creation (Unverified Draft)',
          changedByEmail: auth.email,
          snapshotJson: created,
        });

        res.status(201).json({ ok: true, method: created });
      } catch (err) {
        console.error('[ChromAI Create Method Error]', err);
        res.status(500).json({ error: 'Failed to create analytical method.' });
      }
    }
  );

  router.get('/methods/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id || '');
      const [method] = await db
        .select()
        .from(analyticalMethods)
        .where(eq(analyticalMethods.id, id))
        .limit(1);
      if (!method) {
        res.status(404).json({ error: 'Method not found.' });
        return;
      }
      if (method.organizationId !== auth.organizationId) {
        res.status(403).json({ error: 'Access denied: method belongs to another organization.' });
        return;
      }
      const versions = await db
        .select()
        .from(methodVersions)
        .where(eq(methodVersions.methodId, id))
        .orderBy(desc(methodVersions.versionNumber));

      res.json({ method, versions });
    } catch (err) {
      console.error('[ChromAI Get Method Error]', err);
      res.status(500).json({ error: 'Failed to load method.' });
    }
  });

  router.put(
    '/methods/:id',
    requireAuth,
    requirePermission((p) => p.canManageMethods, 'Editing methods requires laboratory staff role.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const [existing] = await db
          .select()
          .from(analyticalMethods)
          .where(eq(analyticalMethods.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Method not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied: method belongs to another organization.' });
          return;
        }

        const body = req.body ?? {};
        const nextVersion = existing.currentVersion + 1;
        const changeSummary =
          String(body.changeSummary || '').trim() || `Updated method parameters (v${nextVersion})`;

        const [updated] = await db
          .update(analyticalMethods)
          .set({
            name: body.name ? String(body.name).slice(0, 160) : existing.name,
            analyticalTarget:
              body.analyticalTarget !== undefined
                ? String(body.analyticalTarget).slice(0, 200)
                : existing.analyticalTarget,
            sampleType:
              body.sampleType !== undefined
                ? String(body.sampleType).slice(0, 120)
                : existing.sampleType,
            conditionsJson: body.conditions ?? existing.conditionsJson,
            columnsReagentsJson: body.columnsReagents ?? existing.columnsReagentsJson,
            acceptanceLimitsJson: body.acceptanceLimits ?? existing.acceptanceLimitsJson,
            samplePrepStepsJson: body.samplePrepSteps ?? existing.samplePrepStepsJson,
            qcRequirementsJson: body.qcRequirements ?? existing.qcRequirementsJson,
            validationDataJson: body.validationData ?? existing.validationDataJson,
            referencesJson: body.references ?? existing.referencesJson,
            currentVersion: nextVersion,
            // Editing an approved/verified method resets it to Under Review until re-verified
            approvalStatus: existing.approvalStatus === 'Approved' ? 'Under Review' : existing.approvalStatus,
            updatedAt: new Date(),
          })
          .where(eq(analyticalMethods.id, id))
          .returning();

        await db.insert(methodVersions).values({
          methodId: id,
          versionNumber: nextVersion,
          changeSummary: changeSummary.slice(0, 400),
          changedByEmail: auth.email,
          snapshotJson: updated,
        });

        res.json({ ok: true, method: updated });
      } catch (err) {
        console.error('[ChromAI Update Method Error]', err);
        res.status(500).json({ error: 'Failed to update method.' });
      }
    }
  );

  router.post(
    '/methods/:id/duplicate',
    requireAuth,
    requirePermission((p) => p.canManageMethods, 'Duplicating methods requires laboratory staff role.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const [src] = await db
          .select()
          .from(analyticalMethods)
          .where(eq(analyticalMethods.id, id))
          .limit(1);
        if (!src) {
          res.status(404).json({ error: 'Source method not found.' });
          return;
        }
        if (src.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }
        const newId = `mth_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const newCode = `${src.methodCode}-COPY-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const [dup] = await db
          .insert(analyticalMethods)
          .values({
            ...src,
            id: newId,
            methodCode: newCode,
            name: `${src.name} (Copy)`,
            provenance: 'User-Created Method',
            verificationState: 'Unverified Method',
            approvalStatus: 'Draft',
            currentVersion: 1,
            approvedByEmail: '',
            approvedAt: null,
            createdByUserId: auth.userId,
            createdAt: new Date(),
            updatedAt: new Date(),
          })
          .returning();

        await db.insert(methodVersions).values({
          methodId: dup.id,
          versionNumber: 1,
          changeSummary: `Duplicated from ${src.methodCode} v${src.currentVersion}`,
          changedByEmail: auth.email,
          snapshotJson: dup,
        });

        res.status(201).json({ ok: true, method: dup });
      } catch (err) {
        console.error('[ChromAI Duplicate Method Error]', err);
        res.status(500).json({ error: 'Failed to duplicate method.' });
      }
    }
  );

  router.post(
    '/methods/:id/approve',
    requireAuth,
    requirePermission(
      (p) => p.canApproveMethods,
      'Method verification & approval requires QA Manager, Laboratory Administrator, or Organization Owner.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const { verificationState, approvalStatus, note } = req.body ?? {};
        const [existing] = await db
          .select()
          .from(analyticalMethods)
          .where(eq(analyticalMethods.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Method not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }

        const nextVerif =
          verificationState === 'Verified Method' ? 'Verified Method' : 'Unverified Method';
        const nextStatus = ['Draft', 'Under Review', 'Approved', 'Retired'].includes(approvalStatus)
          ? approvalStatus
          : 'Approved';

        const [updated] = await db
          .update(analyticalMethods)
          .set({
            verificationState: nextVerif,
            approvalStatus: nextStatus,
            approvedByEmail: nextStatus === 'Approved' ? auth.email : existing.approvedByEmail,
            approvedAt: nextStatus === 'Approved' ? new Date() : existing.approvedAt,
            updatedAt: new Date(),
          })
          .where(eq(analyticalMethods.id, id))
          .returning();

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'METHOD_APPROVAL_UPDATED',
          resourceType: 'analytical_method',
          resourceId: id,
          updatedValue: { verificationState: nextVerif, approvalStatus: nextStatus, note },
          ipAddress: getClientIp(req),
        });

        res.json({ ok: true, method: updated });
      } catch (err) {
        console.error('[ChromAI Approve Method Error]', err);
        res.status(500).json({ error: 'Failed to update method approval status.' });
      }
    }
  );

  // =========================================================================
  // PART 7 — LABORATORY BUSINESS INTELLIGENCE (ROLE-SCOPED)
  // =========================================================================
  router.get(
    '/bi/summary',
    requireAuth,
    requirePermission(
      (p) => p.canViewBi,
      'Laboratory Business Intelligence requires Reviewer, QA Manager, Lab Admin, or Organization Owner role.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        if (!subInfo.limits.biAnalyticsEnabled) {
          res.status(403).json({
            error: 'Laboratory BI Analytics requires Laboratory or Enterprise plan.',
            code: 'PLAN_FEATURE_LOCKED',
          });
          return;
        }

        const filterWorkspaceId =
          typeof req.query.workspaceId === 'string' && req.query.workspaceId
            ? req.query.workspaceId
            : '';
        const filterTechnique =
          typeof req.query.technique === 'string' && req.query.technique ? req.query.technique : '';

        const [orgRow] = await db
          .select()
          .from(organizations)
          .where(eq(organizations.id, auth.organizationId))
          .limit(1);

        const orgWorkspaces = await db
          .select()
          .from(workspaces)
          .where(eq(workspaces.organizationId, auth.organizationId));
        const wsIds = filterWorkspaceId
          ? orgWorkspaces.filter((w) => w.id === filterWorkspaceId).map((w) => w.id)
          : orgWorkspaces.map((w) => w.id);

        const orders = await db
          .select()
          .from(customerOrders)
          .where(eq(customerOrders.organizationId, auth.organizationId));

        const filteredOrders = orders.filter(
          (o) =>
            (wsIds.length === 0 || wsIds.includes(o.workspaceId)) &&
            (!filterTechnique ||
              o.requestedAnalysisType.toLowerCase().includes(filterTechnique.toLowerCase()))
        );

        const orgAnalyses = await db
          .select({
            id: analyses.id,
            workspaceId: analyses.workspaceId,
            technique: analyses.technique,
            reviewStatus: analyses.reviewStatus,
            createdAt: analyses.createdAt,
          })
          .from(analyses)
          .where(eq(analyses.organizationId, auth.organizationId));

        const filteredAnalyses = orgAnalyses.filter(
          (a) =>
            (wsIds.length === 0 || wsIds.includes(a.workspaceId)) &&
            (!filterTechnique || a.technique.toLowerCase() === filterTechnique.toLowerCase())
        );

        const now = new Date();
        const totalSamples = filteredOrders.length + filteredAnalyses.length;
        const completedOrders = filteredOrders.filter(
          (o) => o.status === 'Completed' || o.status === 'Approved'
        );
        const completedAnalyses = filteredAnalyses.filter(
          (a) => a.reviewStatus === 'Final Approval' || a.reviewStatus === 'Report Release'
        );
        const completedSamples = completedOrders.length + completedAnalyses.length;
        const pendingSamples = Math.max(0, totalSamples - completedSamples);
        const overdueSamples = filteredOrders.filter(
          (o) => o.dueAt && o.dueAt < now && o.status !== 'Completed'
        ).length;

        const tatHoursList = completedOrders
          .filter((o) => o.completedAt)
          .map((o) => (o.completedAt!.getTime() - o.createdAt.getTime()) / (3600 * 1000));
        const avgTurnaroundHours =
          tatHoursList.length > 0
            ? Number((tatHoursList.reduce((s, v) => s + v, 0) / tatHoursList.length).toFixed(1))
            : null;

        const reanalysisCount =
          filteredOrders.filter((o) => o.reanalysisRequested).length +
          filteredAnalyses.filter((a) => a.reviewStatus === 'Reanalysis Requested').length;
        const reanalysisRatePct =
          totalSamples > 0 ? Number(((reanalysisCount / totalSamples) * 100).toFixed(1)) : 0;

        // Compute QC Pass Rate and Instrument Utilization from persisted lab state / QC records
        let qcTotal = 0;
        let qcPassed = 0;
        let totalInstruments = 0;
        let activeInstruments = 0;
        let downtimeInstruments = 0;

        for (const wid of wsIds) {
          const [qcRow] = await db
            .select()
            .from(qcRecords)
            .where(eq(qcRecords.workspaceId, wid))
            .limit(1);
          if (qcRow && Array.isArray(qcRow.recordsJson)) {
            const recs = qcRow.recordsJson as Array<{ measuredValue?: number; targetValue?: number; sd?: number }>;
            for (const r of recs) {
              if (typeof r.measuredValue === 'number' && typeof r.targetValue === 'number' && r.sd) {
                qcTotal += 1;
                if (Math.abs(r.measuredValue - r.targetValue) <= 2 * r.sd) qcPassed += 1;
              }
            }
          }

          const [labRow] = await db
            .select()
            .from(labWorkspacesState)
            .where(eq(labWorkspacesState.workspaceId, wid))
            .limit(1);
          if (labRow && labRow.stateJson && typeof labRow.stateJson === 'object') {
            const instruments = (labRow.stateJson as { instruments?: Array<{ status?: string }> })
              .instruments;
            if (Array.isArray(instruments)) {
              for (const inst of instruments) {
                totalInstruments += 1;
                const st = String(inst.status || '').toLowerCase();
                if (st.includes('down') || st.includes('maint') || st.includes('fault')) {
                  downtimeInstruments += 1;
                } else {
                  activeInstruments += 1;
                }
              }
            }
          }
        }

        const qcPassRatePct = qcTotal > 0 ? Number(((qcPassed / qcTotal) * 100).toFixed(1)) : null;
        const instrumentUtilizationPct =
          totalInstruments > 0 ? Number(((activeInstruments / totalInstruments) * 100).toFixed(1)) : null;
        const instrumentDowntimePct =
          totalInstruments > 0 ? Number(((downtimeInstruments / totalInstruments) * 100).toFixed(1)) : null;

        // Monthly activity series (last 6 months)
        const monthlyActivity: Array<{ month: string; analyses: number; orders: number }> = [];
        for (let i = 5; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          monthlyActivity.push({
            month: ym,
            analyses: filteredAnalyses.filter((a) => a.createdAt.toISOString().startsWith(ym)).length,
            orders: filteredOrders.filter((o) => o.createdAt.toISOString().startsWith(ym)).length,
          });
        }

        // Optional manager-entered cost-per-analysis calculation (NEVER invents default prices)
        const costConfig = (orgRow?.costConfigJson && typeof orgRow.costConfigJson === 'object'
          ? orgRow.costConfigJson
          : {}) as { currency?: string; perTechniqueCost?: Record<string, number> };
        const techniqueCounts: Record<string, number> = {};
        for (const a of filteredAnalyses) {
          techniqueCounts[a.technique] = (techniqueCounts[a.technique] || 0) + 1;
        }
        let estimatedTotalCost: number | null = null;
        if (costConfig.perTechniqueCost && Object.keys(costConfig.perTechniqueCost).length > 0) {
          let sum = 0;
          for (const [tech, cnt] of Object.entries(techniqueCounts)) {
            const unitCost = Number(costConfig.perTechniqueCost[tech] || 0);
            sum += unitCost * cnt;
          }
          estimatedTotalCost = Number(sum.toFixed(2));
        }

        res.json({
          kpis: {
            totalSamples,
            completedSamples,
            pendingSamples,
            overdueSamples,
            avgTurnaroundHours,
            reanalysisRatePct,
            qcPassRatePct,
            instrumentUtilizationPct,
            instrumentDowntimePct,
            storageUsedMb: subInfo.usage.storageUsedMb,
            storageLimitMb: subInfo.limits.maxStorageMb,
            aiCallsThisMonth: subInfo.usage.aiCallsThisMonth,
            aiLimitPerMonth: subInfo.limits.maxAiCallsPerMonth,
          },
          monthlyActivity,
          periodComparison: {
            currentMonthTotal:
              (monthlyActivity[5]?.analyses ?? 0) + (monthlyActivity[5]?.orders ?? 0),
            previousMonthTotal:
              (monthlyActivity[4]?.analyses ?? 0) + (monthlyActivity[4]?.orders ?? 0),
          },
          costAnalysis: {
            configured: estimatedTotalCost !== null,
            currency: costConfig.currency || 'USD',
            perTechniqueCost: costConfig.perTechniqueCost || {},
            estimatedTotalCost,
            notice:
              'Cost calculations use ONLY unit costs explicitly entered by your Laboratory Administrator; ChromAI never invents laboratory pricing.',
          },
          workspaces: orgWorkspaces.map((w) => ({ id: w.id, name: w.name })),
        });
      } catch (err) {
        console.error('[ChromAI BI Summary Error]', err);
        res.status(500).json({ error: 'Failed to calculate laboratory BI metrics.' });
      }
    }
  );

  router.put(
    '/bi/cost-config',
    requireAuth,
    requirePermission(
      (p) => p.canManageOrganization,
      'Configuring optional analysis unit costs requires Organization Owner or Laboratory Administrator.'
    ),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const { currency, perTechniqueCost } = req.body ?? {};
        const cleanCosts: Record<string, number> = {};
        if (perTechniqueCost && typeof perTechniqueCost === 'object') {
          for (const [k, v] of Object.entries(perTechniqueCost as Record<string, unknown>)) {
            const num = Number(v);
            if (Number.isFinite(num) && num >= 0 && num <= 100000) {
              cleanCosts[k.slice(0, 20)] = Number(num.toFixed(2));
            }
          }
        }
        const costConfig = {
          currency: typeof currency === 'string' && currency.trim() ? currency.trim().slice(0, 8) : 'USD',
          perTechniqueCost: cleanCosts,
        };
        await db
          .update(organizations)
          .set({ costConfigJson: costConfig, updatedAt: new Date() })
          .where(eq(organizations.id, auth.organizationId));
        res.json({ ok: true, costConfig });
      } catch (err) {
        console.error('[ChromAI Cost Config Error]', err);
        res.status(500).json({ error: 'Failed to save cost configuration.' });
      }
    }
  );

  // =========================================================================
  // PART 8 — SCOPED API KEYS, WEBHOOKS, OPENAPI & REST API v1
  // =========================================================================
  router.get('/openapi.json', (req, res) => {
    const rawHost = String(req.get('host') || 'localhost:3000').replace(/[^a-zA-Z0-9.:-]/g, '');
    const proto = req.protocol === 'https' ? 'https' : 'http';
    const origin = `${proto}://${rawHost || 'localhost:3000'}`;
    res.json(buildOpenApiSpec(origin));
  });

  const VALID_API_SCOPES = [
    'samples:read',
    'samples:write',
    'analyses:read',
    'reports:read',
    'webhooks:manage',
  ] as const;

  router.get(
    '/developer/api-keys',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'API key management requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const keys = await db
          .select({
            id: apiKeys.id,
            name: apiKeys.name,
            keyPrefix: apiKeys.keyPrefix,
            scopes: apiKeys.scopesJson,
            roleCeiling: apiKeys.roleCeiling,
            rateLimitPerMin: apiKeys.rateLimitPerMin,
            lastUsedAt: apiKeys.lastUsedAt,
            expiresAt: apiKeys.expiresAt,
            revokedAt: apiKeys.revokedAt,
            createdAt: apiKeys.createdAt,
          })
          .from(apiKeys)
          .where(eq(apiKeys.organizationId, auth.organizationId))
          .orderBy(desc(apiKeys.createdAt));

        const usageLogs = await db
          .select()
          .from(apiUsageLogs)
          .where(eq(apiUsageLogs.organizationId, auth.organizationId))
          .orderBy(desc(apiUsageLogs.createdAt))
          .limit(50);

        res.json({ keys, usageLogs, availableScopes: VALID_API_SCOPES });
      } catch (err) {
        console.error('[ChromAI List API Keys Error]', err);
        res.status(500).json({ error: 'Failed to load API keys.' });
      }
    }
  );

  router.post(
    '/developer/api-keys',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Creating API keys requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        if (!subInfo.limits.apiAccessEnabled) {
          res.status(403).json({
            error: 'API access is locked on the Individual plan. Upgrade to Laboratory or Enterprise to issue API keys.',
            code: 'PLAN_FEATURE_LOCKED',
          });
          return;
        }

        const { name, scopes, roleCeiling, expiresInDays } = req.body ?? {};
        const cleanName = String(name || 'Laboratory Integration Key').trim().slice(0, 100);
        const validSet = new Set<string>(VALID_API_SCOPES);
        const cleanScopes = Array.isArray(scopes)
          ? scopes.map(String).filter((s) => validSet.has(s))
          : ['samples:read', 'analyses:read'];
        if (cleanScopes.length === 0) {
          res.status(400).json({ error: 'At least one valid API scope is required.' });
          return;
        }

        const safeRoleCeiling: RbacRole =
          VALID_RBAC_ROLES.includes(roleCeiling as RbacRole) &&
          roleCeiling !== 'Platform Support Administrator'
            ? (roleCeiling as RbacRole)
            : 'Laboratory Analyst';

        const rawKey = `chak_${crypto.randomBytes(24).toString('base64url')}`;
        const keyId = `key_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const expiresAt =
          Number(expiresInDays) > 0
            ? new Date(Date.now() + Math.min(365, Number(expiresInDays)) * 24 * 3600 * 1000)
            : null;

        const [created] = await db
          .insert(apiKeys)
          .values({
            id: keyId,
            organizationId: auth.organizationId,
            workspaceId: auth.workspaceId,
            createdByUserId: auth.userId,
            name: cleanName,
            keyPrefix: rawKey.slice(0, 12),
            keyHash: sha256Hex(rawKey),
            scopesJson: cleanScopes,
            roleCeiling: safeRoleCeiling,
            expiresAt,
          })
          .returning();

        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'API_KEY_CREATED',
          resourceType: 'api_key',
          resourceId: keyId,
          updatedValue: { name: cleanName, scopes: cleanScopes, roleCeiling: safeRoleCeiling },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({
          ok: true,
          apiKey: rawKey, // Returned ONCE upon creation
          keyRecord: {
            id: created.id,
            name: created.name,
            keyPrefix: created.keyPrefix,
            scopes: created.scopesJson,
            roleCeiling: created.roleCeiling,
            expiresAt: created.expiresAt,
          },
        });
      } catch (err) {
        console.error('[ChromAI Create API Key Error]', err);
        res.status(500).json({ error: 'Failed to create API key.' });
      }
    }
  );

  router.delete(
    '/developer/api-keys/:id',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Revoking API keys requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const [existing] = await db.select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'API key not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }
        await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, id));
        res.json({ ok: true, revokedId: id });
      } catch (err) {
        console.error('[ChromAI Revoke API Key Error]', err);
        res.status(500).json({ error: 'Failed to revoke API key.' });
      }
    }
  );

  // --- Webhooks ---
  router.get(
    '/developer/webhooks',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Webhook management requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const endpoints = await db
          .select({
            id: webhookEndpoints.id,
            name: webhookEndpoints.name,
            url: webhookEndpoints.url,
            events: webhookEndpoints.eventsJson,
            isActive: webhookEndpoints.isActive,
            createdAt: webhookEndpoints.createdAt,
          })
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.organizationId, auth.organizationId))
          .orderBy(desc(webhookEndpoints.createdAt));

        const deliveries = await db
          .select()
          .from(webhookDeliveries)
          .where(eq(webhookDeliveries.organizationId, auth.organizationId))
          .orderBy(desc(webhookDeliveries.createdAt))
          .limit(50);

        res.json({ endpoints, deliveries, supportedEvents: WEBHOOK_EVENTS });
      } catch (err) {
        console.error('[ChromAI List Webhooks Error]', err);
        res.status(500).json({ error: 'Failed to load webhooks.' });
      }
    }
  );

  router.post(
    '/developer/webhooks',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Creating webhooks requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const subInfo = await getOrgSubscriptionAndUsage(auth.organizationId);
        if (!subInfo.limits.webhooksEnabled) {
          res.status(403).json({
            error: 'Webhooks require Laboratory or Enterprise subscription plan.',
            code: 'PLAN_FEATURE_LOCKED',
          });
          return;
        }
        const { name, url, events } = req.body ?? {};
        const urlCheck = validateWebhookTargetUrl(String(url || ''));
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.reason });
          return;
        }
        const validEvents = new Set<string>(WEBHOOK_EVENTS);
        const cleanEvents = Array.isArray(events)
          ? events.map(String).filter((e) => validEvents.has(e))
          : [...WEBHOOK_EVENTS];
        if (cleanEvents.length === 0) {
          res.status(400).json({ error: 'Select at least one webhook event.' });
          return;
        }

        const signingSecret = `whsec_${crypto.randomBytes(24).toString('base64url')}`;
        const id = `wh_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

        const [created] = await db
          .insert(webhookEndpoints)
          .values({
            id,
            organizationId: auth.organizationId,
            createdByUserId: auth.userId,
            name: String(name || 'Lab Event Webhook').trim().slice(0, 100),
            url: String(url).trim(),
            eventsJson: cleanEvents,
            signingSecretEncrypted: encryptAtRest(signingSecret),
            isActive: true,
          })
          .returning();

        res.status(201).json({
          ok: true,
          endpoint: {
            id: created.id,
            name: created.name,
            url: created.url,
            events: created.eventsJson,
            isActive: created.isActive,
          },
          signingSecret, // Displayed once
        });
      } catch (err) {
        console.error('[ChromAI Create Webhook Error]', err);
        res.status(500).json({ error: 'Failed to register webhook endpoint.' });
      }
    }
  );

  router.delete(
    '/developer/webhooks/:id',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Deleting webhooks requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const id = String(req.params.id || '');
        const [existing] = await db
          .select()
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Webhook not found.' });
          return;
        }
        if (existing.organizationId !== auth.organizationId) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }
        await db.delete(webhookEndpoints).where(eq(webhookEndpoints.id, id));
        res.json({ ok: true, deletedId: id });
      } catch (err) {
        console.error('[ChromAI Delete Webhook Error]', err);
        res.status(500).json({ error: 'Failed to delete webhook.' });
      }
    }
  );

  router.post(
    '/developer/webhooks/:id/test',
    requireAuth,
    requirePermission((p) => p.canManageApiKeys, 'Testing webhooks requires Organization Owner or Lab Admin.'),
    async (req: AuthRequest, res) => {
      try {
        const auth = req.auth!;
        const eventType = WEBHOOK_EVENTS.includes(req.body?.eventType as WebhookEventType)
          ? (req.body.eventType as WebhookEventType)
          : 'sample.created';
        const triggered = await dispatchOrgWebhookEvent(
          auth.organizationId,
          eventType,
          { testPing: true, triggeredBy: auth.email },
          { dryRun: true }
        );
        res.json({ ok: true, eventType, queuedDeliveries: triggered });
      } catch (err) {
        console.error('[ChromAI Test Webhook Error]', err);
        res.status(500).json({ error: 'Failed to enqueue webhook test delivery.' });
      }
    }
  );

  // --- External Integration REST API v1 (Logs every call & enforces API Scopes + Org Isolation) ---
  function requireApiScope(scope: string): express.RequestHandler {
    return (req: AuthRequest, res, next) => {
      const auth = req.auth;
      if (!auth) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (auth.authMethod === 'api_key') {
        const scopes = auth.apiKeyScopes ?? [];
        if (!scopes.includes(scope)) {
          res.status(403).json({
            error: `API key missing required scope "${scope}".`,
            code: 'API_SCOPE_FORBIDDEN',
          });
          return;
        }
      }
      next();
    };
  }

  function logV1Usage(req: AuthRequest, res: express.Response, next: express.NextFunction): void {
    const start = Date.now();
    res.on('finish', () => {
      const auth = req.auth;
      if (!auth) return;
      db.insert(apiUsageLogs)
        .values({
          organizationId: auth.organizationId,
          apiKeyId: auth.apiKeyId ?? null,
          method: req.method,
          path: req.originalUrl.slice(0, 200),
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
          ipAddress: getClientIp(req),
        })
        .catch(() => {});
    });
    next();
  }

  router.get(
    '/v1/samples',
    requireAuth,
    logV1Usage,
    requireApiScope('samples:read'),
    async (req: AuthRequest, res) => {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(customerOrders)
        .where(eq(customerOrders.organizationId, auth.organizationId))
        .orderBy(desc(customerOrders.createdAt))
        .limit(100);
      res.json({ organizationId: auth.organizationId, samples: rows });
    }
  );

  router.post(
    '/v1/samples',
    requireAuth,
    logV1Usage,
    requireApiScope('samples:write'),
    async (req: AuthRequest, res) => {
      const auth = req.auth!;
      const { sampleCode, sampleName, sampleMatrix, requestedAnalysisType, customerName, customerEmail } =
        req.body ?? {};
      if (!sampleCode || !sampleName) {
        res.status(400).json({ error: 'sampleCode and sampleName are required.' });
        return;
      }
      const id = `ord_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const orderCode = `API-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const [order] = await db
        .insert(customerOrders)
        .values({
          id,
          organizationId: auth.organizationId,
          workspaceId: auth.workspaceId,
          customerName: String(customerName || auth.displayName).slice(0, 120),
          customerEmail: String(customerEmail || auth.email).trim().toLowerCase().slice(0, 160),
          orderCode,
          sampleCode: String(sampleCode).trim().slice(0, 80),
          sampleName: String(sampleName).trim().slice(0, 160),
          sampleMatrix: String(sampleMatrix || 'Liquid Extract').slice(0, 80),
          requestedAnalysisType: String(requestedAnalysisType || 'HPLC Assay').slice(0, 120),
          status: 'Submitted',
          statusHistoryJson: [
            { status: 'Submitted', at: new Date().toISOString(), by: `api:${auth.email}` },
          ],
        })
        .returning();

      await dispatchOrgWebhookEvent(auth.organizationId, 'sample.created', {
        orderId: order.id,
        orderCode: order.orderCode,
        source: 'api_v1',
      });

      res.status(201).json({ ok: true, sample: order });
    }
  );

  router.get(
    '/v1/analyses',
    requireAuth,
    logV1Usage,
    requireApiScope('analyses:read'),
    async (req: AuthRequest, res) => {
      const auth = req.auth!;
      const rows = await db
        .select({
          id: analyses.id,
          name: analyses.name,
          sampleId: analyses.sampleId,
          technique: analyses.technique,
          reviewStatus: analyses.reviewStatus,
          currentVersion: analyses.currentVersion,
          isLocked: analyses.isLocked,
          createdAt: analyses.createdAt,
          updatedAt: analyses.updatedAt,
        })
        .from(analyses)
        .where(eq(analyses.workspaceId, auth.workspaceId))
        .orderBy(desc(analyses.updatedAt))
        .limit(100);
      res.json({ organizationId: auth.organizationId, workspaceId: auth.workspaceId, analyses: rows });
    }
  );

  router.get(
    '/v1/reports',
    requireAuth,
    logV1Usage,
    requireApiScope('reports:read'),
    async (req: AuthRequest, res) => {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(generatedReports)
        .where(eq(generatedReports.workspaceId, auth.workspaceId))
        .orderBy(desc(generatedReports.generatedAt))
        .limit(100);
      res.json({ organizationId: auth.organizationId, reports: rows });
    }
  );

  router.post(
    '/v1/reports/:reportId/sign',
    requireAuth,
    logV1Usage,
    requireApiScope('reports:read'),
    async (req: AuthRequest, res) => {
      const auth = req.auth!;
      const reportId = String(req.params.reportId || '');
      const [report] = await db
        .select()
        .from(generatedReports)
        .where(eq(generatedReports.id, reportId))
        .limit(1);
      if (!report) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (report.workspaceId !== auth.workspaceId || !report.fileId) {
        res.status(403).json({ error: 'Access denied: report belongs to another workspace/organization.' });
        return;
      }
      const signed = createSignedDownloadToken(report.fileId, report.ownerUserId, 180);
      res.json({
        ok: true,
        downloadUrl: `/api/files/${encodeURIComponent(report.fileId)}/download?token=${encodeURIComponent(signed.token)}`,
        expiresAt: signed.expiresAt,
      });
    }
  );

  return router;
}
