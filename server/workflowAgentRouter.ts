/**
 * @module workflowAgentRouter
 * @description Server-side REST API for ChromAI Lab Workflow Agent.
 *
 * Security & Governance Guarantees:
 * - Strictly authenticated (`requireAuth`) and workspace/owner isolated.
 * - Cross-user `analysisId` access is denied with HTTP 403.
 * - Programmatic approval enforcement: `/execute` requires `approved === true` (403 otherwise);
 *   `/report` requires `reportApproved === true` (403 otherwise).
 * - Optional Gemini interpretation (`/interpret`) enforces RBAC (`canUseAiWithConsent`),
 *   server-persisted PostgreSQL `ai_consents.enabled`, PII redaction, and `store: false`.
 * - Every planning, execution, rejection, report, and preference change is recorded in the
 *   append-only cryptographic hash-chained PostgreSQL `audit_logs` table.
 */
import crypto from 'node:crypto';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  aiConsents,
  aiConversations,
  analyses,
  generatedReports,
  labWorkspacesState,
  privateFiles,
} from '../src/db/schema.ts';
import { appendAuditLog, AuthRequest, requireAuth } from './authMiddleware.ts';
import {
  CHROMAI_ALGORITHM_VERSION,
  CHROMAI_SOFTWARE_VERSION,
  createRateLimiter,
  redactAndMinimizeForAi,
  writePrivateFileBuffer,
} from './securityCore.ts';
import { generatePdfReport, validatePdfPayload } from './pdfReport.ts';
import {
  AGENT_TOOL_REGISTRY,
  AgentContextInput,
  AgentUserPreferences,
  approveWorkflowPlan,
  createWorkflowPlan,
  DEFAULT_AGENT_PREFERENCES,
  EditableWorkflowParameters,
  executeApprovedWorkflow,
  rejectWorkflowPlan,
  WorkflowPlan,
  WorkflowRunResult,
} from '../src/engine/workflowAgent.ts';

interface StoredWorkflowMemory {
  preferences: AgentUserPreferences;
  recentRuns: Array<{
    runId: string;
    createdAt: string;
    datasetName: string;
    userRequest: string;
    status: string;
    validityStatus: string;
    toolsExecuted: string[];
    summaryEn: string;
    summaryAr: string;
  }>;
}

const WORKFLOW_AGENT_AI_SYSTEM_INSTRUCTION = `You are ChromAI Lab Workflow Agent, an analytical chemistry laboratory orchestrator.
STRICT SCIENTIFIC RULES:
1. NEVER invent, alter, or extrapolate numerical metrics. Cite ONLY the exact deterministic numbers provided in the tool execution bundle.
2. NEVER confirm a chemical compound identity from chromatographic retention time or peak area alone; explicitly classify RT-only candidates as tentative or unknown.
3. NEVER claim a calibration curve is suitable based solely on R²; always reference residuals, outliers, weighting, and calibration range coverage.
4. NEVER fabricate literature citations, DOI numbers, USP monograph numbers, or experimental data not present in the provided bundle.
5. Clearly separate Measured Values, Deterministic Calculated Results, External Database Information, and AI Interpretations/Hypotheses.
6. Distinguish Computational Success from Scientific Validity (e.g., Westgard QC out-of-control or severe peak tailing).
7. Respond concisely in the requested language (English or scientific Arabic).`;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function verifyAnalysisOwnershipIfProvided(
  auth: NonNullable<AuthRequest['auth']>,
  analysisId: unknown
): Promise<{ ok: true; record?: typeof analyses.$inferSelect } | { ok: false; status: number; error: string }> {
  if (typeof analysisId !== 'string' || analysisId.trim().length === 0) {
    return { ok: true };
  }
  const rows = await db.select().from(analyses).where(eq(analyses.id, analysisId.trim())).limit(1);
  if (rows.length === 0) {
    return { ok: false, status: 404, error: 'Referenced analysis session not found.' };
  }
  if (rows[0].ownerUserId !== auth.userId || rows[0].workspaceId !== auth.workspaceId) {
    return {
      ok: false,
      status: 403,
      error: 'Access denied: workflow agent cannot inspect or operate on another user’s analytical session.',
    };
  }
  return { ok: true, record: rows[0] };
}

async function loadUserWorkflowMemory(
  userId: number,
  workspaceId: string
): Promise<StoredWorkflowMemory> {
  const rows = await db
    .select()
    .from(labWorkspacesState)
    .where(and(eq(labWorkspacesState.ownerUserId, userId), eq(labWorkspacesState.workspaceId, workspaceId)))
    .limit(1);
  const root = (rows[0]?.stateJson as Record<string, unknown> | undefined) ?? {};
  const wf = (root['workflowAgent'] as Partial<StoredWorkflowMemory> | undefined) ?? {};
  return {
    preferences: {
      ...DEFAULT_AGENT_PREFERENCES,
      ...(wf.preferences ?? {}),
    },
    recentRuns: Array.isArray(wf.recentRuns) ? wf.recentRuns.slice(0, 20) : [],
  };
}

async function saveUserWorkflowMemory(
  userId: number,
  workspaceId: string,
  nextMemory: StoredWorkflowMemory
): Promise<void> {
  const rows = await db
    .select()
    .from(labWorkspacesState)
    .where(and(eq(labWorkspacesState.ownerUserId, userId), eq(labWorkspacesState.workspaceId, workspaceId)))
    .limit(1);

  const existingRoot = (rows[0]?.stateJson as Record<string, unknown> | undefined) ?? {};
  const mergedState: Record<string, unknown> = {
    samples: Array.isArray(existingRoot['samples']) ? existingRoot['samples'] : [],
    reagents: Array.isArray(existingRoot['reagents']) ? existingRoot['reagents'] : [],
    standards: Array.isArray(existingRoot['standards']) ? existingRoot['standards'] : [],
    ...existingRoot,
    workflowAgent: {
      preferences: nextMemory.preferences,
      recentRuns: nextMemory.recentRuns.slice(0, 20),
    },
  };

  await db
    .insert(labWorkspacesState)
    .values({
      ownerUserId: userId,
      workspaceId,
      stateJson: mergedState,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [labWorkspacesState.ownerUserId, labWorkspacesState.workspaceId],
      set: { stateJson: mergedState, updatedAt: new Date() },
    });
}

export function createWorkflowAgentRouter(options?: { disableRateLimits?: boolean }): express.Router {
  const router = express.Router();

  const agentRateLimit = options?.disableRateLimits
    ? (_req: express.Request, _res: express.Response, next: express.NextFunction) => next()
    : createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 80, bucketName: 'wf-agent' });

  const aiInterpretRateLimit = options?.disableRateLimits
    ? (_req: express.Request, _res: express.Response, next: express.NextFunction) => next()
    : createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 30, bucketName: 'wf-agent-ai' });

  const pdfRateLimit = options?.disableRateLimits
    ? (_req: express.Request, _res: express.Response, next: express.NextFunction) => next()
    : createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 25, bucketName: 'wf-agent-pdf' });

  // 1. Discover real registered ChromAI tools & user effective permissions
  router.get('/tools', requireAuth, (req: AuthRequest, res) => {
    const auth = req.auth!;
    res.json({
      agentName: 'ChromAI Lab Workflow Agent',
      role: 'AI Laboratory Workflow Orchestrator',
      softwareVersion: CHROMAI_SOFTWARE_VERSION,
      algorithmVersion: CHROMAI_ALGORITHM_VERSION,
      userRole: auth.role,
      permissions: {
        canInspectData: true,
        canExecuteCalculations: true,
        canModifySavedAnalyses: auth.permissions.canCreateEditAnalyses,
        canUseAiWithConsent: auth.permissions.canUseAiWithConsent,
        canGenerateReports: true,
      },
      tools: AGENT_TOOL_REGISTRY,
    });
  });

  // 2. Step 1–3: Read-only Data Inspection & Analytical Method Recommendation
  router.post('/plan', requireAuth, agentRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const body = req.body ?? {};

      // Enforce cross-user isolation if referencing a persisted analysis session
      const ownership = await verifyAnalysisOwnershipIfProvided(auth, body.analysisId);
      if (!ownership.ok) {
        res.status(ownership.status).json({ error: ownership.error });
        return;
      }

      const userRequest = typeof body.userRequest === 'string' ? body.userRequest.trim().slice(0, 3000) : '';
      if (!userRequest) {
        res.status(400).json({ error: 'userRequest is required to plan a laboratory workflow.' });
        return;
      }

      // If caller referenced a saved analysis and did not inline raw trace, hydrate from owner's DB row
      let activeChromatogram = body.activeChromatogram ?? null;
      if (!activeChromatogram && ownership.record?.payloadJson) {
        const pj = ownership.record.payloadJson as Record<string, unknown>;
        if (pj['raw'] && typeof pj['raw'] === 'object') {
          activeChromatogram = pj['raw'];
        }
      }

      const contextInput: AgentContextInput = {
        userRequest,
        language: body.language === 'ar' ? 'ar' : 'en',
        activeChromatogram,
        uploadedCsvText: typeof body.uploadedCsvText === 'string' ? body.uploadedCsvText : null,
        uploadedFileName: typeof body.uploadedFileName === 'string' ? body.uploadedFileName : null,
        processingParams: body.processingParams,
        instrument: body.instrument ?? null,
        calibrationPoints: Array.isArray(body.calibrationPoints) ? body.calibrationPoints : undefined,
        quantMethod: body.quantMethod,
        quantWeighting: body.quantWeighting,
        concentrationUnit: typeof body.concentrationUnit === 'string' ? body.concentrationUnit : 'mg/L',
        unknowns: Array.isArray(body.unknowns) ? body.unknowns : undefined,
        qcMeasurements: Array.isArray(body.qcMeasurements) ? body.qcMeasurements : undefined,
        qcTargetMean: typeof body.qcTargetMean === 'number' ? body.qcTargetMean : null,
        qcTargetSd: typeof body.qcTargetSd === 'number' ? body.qcTargetSd : null,
        rawSpectrum: body.rawSpectrum ?? null,
        uploadedSpectrumCsvText: typeof body.uploadedSpectrumCsvText === 'string' ? body.uploadedSpectrumCsvText : null,
        spectralTechnique: body.spectralTechnique,
        chemometricsMatrix: Array.isArray(body.chemometricsMatrix) ? body.chemometricsMatrix : undefined,
        chemometricsY: Array.isArray(body.chemometricsY) ? body.chemometricsY : undefined,
        peakLinks: body.peakLinks,
        selectedPeakId: typeof body.selectedPeakId === 'string' ? body.selectedPeakId : null,
        compoundQuery: typeof body.compoundQuery === 'string' ? body.compoundQuery : undefined,
      };

      const plan = createWorkflowPlan(contextInput);

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKFLOW_AGENT_PLAN_CREATED',
        resourceType: 'workflow_agent',
        resourceId: plan.runId,
        dataOrigin: 'raw',
        updatedValue: {
          dataset: plan.dataQuality.datasetName,
          proposedTools: plan.recommendation.proposedTools.map((t) => t.toolName),
          unavailableCapabilities: plan.recommendation.unavailableCapabilitiesEn,
          integrityStatus: plan.dataQuality.integrityStatus,
        },
        ipAddress: req.ip || '',
      });

      res.json({ plan });
    } catch (err) {
      console.error('[ChromAI Workflow Agent /plan Error]', err);
      res.status(500).json({ error: 'Failed to inspect data and build workflow plan.' });
    }
  });

  // 3. Step 4–7: Approval-Gated Deterministic Execution & Scientific Review
  router.post('/execute', requireAuth, agentRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const body = req.body ?? {};
      const {
        plan: rawPlan,
        approved,
        rejected,
        rejectionReason,
        updatedParams,
        analysisId,
        applyToSavedAnalysis,
        contextInput = {},
      } = body;

      if (!rawPlan || typeof rawPlan !== 'object' || typeof rawPlan.runId !== 'string') {
        res.status(400).json({ error: 'A valid workflow plan object is required.' });
        return;
      }

      // Cross-user isolation check
      const ownership = await verifyAnalysisOwnershipIfProvided(auth, analysisId);
      if (!ownership.ok) {
        res.status(ownership.status).json({ error: ownership.error });
        return;
      }

      // Support explicit rejection logging
      if (rejected === true) {
        const rejectedPlan = rejectWorkflowPlan(
          rawPlan as WorkflowPlan,
          typeof rejectionReason === 'string' && rejectionReason.trim() ? rejectionReason.trim() : 'Rejected by user'
        );
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'WORKFLOW_AGENT_PLAN_REJECTED',
          resourceType: 'workflow_agent',
          resourceId: rejectedPlan.runId,
          updatedValue: { reason: rejectedPlan.rejectedReason },
          ipAddress: req.ip || '',
        });
        res.json({ plan: rejectedPlan, rejected: true });
        return;
      }

      // HARD SERVER-SIDE APPROVAL GATE (cannot be bypassed)
      if (approved !== true) {
        res.status(403).json({
          error: 'Explicit user approval (approved: true) is required before executing analytical workflow tools.',
          code: 'APPROVAL_REQUIRED',
        });
        return;
      }

      // Enforce RBAC if mutating saved analysis parameters
      if (applyToSavedAnalysis === true && !auth.permissions.canCreateEditAnalyses) {
        res.status(403).json({
          error: 'Your laboratory role does not permit modifying saved analytical records.',
          code: 'RBAC_FORBIDDEN',
        });
        return;
      }

      // Validate that every proposed tool is genuinely registered (block any tampered/invented tool name!)
      const proposed = Array.isArray((rawPlan as WorkflowPlan).recommendation?.proposedTools)
        ? (rawPlan as WorkflowPlan).recommendation.proposedTools
        : [];
      for (const step of proposed) {
        if (!AGENT_TOOL_REGISTRY.some((t) => t.name === step.toolName)) {
          res.status(400).json({
            error: `Unregistered tool '${String(step.toolName)}' rejected. Only verified ChromAI tools may execute.`,
            code: 'UNAVAILABLE_TOOL',
          });
          return;
        }
      }

      const approvedPlan = approveWorkflowPlan(
        rawPlan as WorkflowPlan,
        updatedParams as Partial<EditableWorkflowParameters> | undefined
      );

      const execInput: AgentContextInput = {
        userRequest: approvedPlan.userRequest,
        language: approvedPlan.language,
        activeChromatogram: contextInput.activeChromatogram ?? approvedPlan.inspectedChromatogram,
        calibrationPoints: Array.isArray(contextInput.calibrationPoints) ? contextInput.calibrationPoints : undefined,
        unknowns: Array.isArray(contextInput.unknowns) ? contextInput.unknowns : undefined,
        qcMeasurements: Array.isArray(contextInput.qcMeasurements) ? contextInput.qcMeasurements : undefined,
        rawSpectrum: contextInput.rawSpectrum ?? approvedPlan.inspectedSpectrum,
        chemometricsMatrix: Array.isArray(contextInput.chemometricsMatrix) ? contextInput.chemometricsMatrix : undefined,
        chemometricsY: Array.isArray(contextInput.chemometricsY) ? contextInput.chemometricsY : undefined,
        peakLinks: contextInput.peakLinks,
        selectedPeakId: typeof contextInput.selectedPeakId === 'string' ? contextInput.selectedPeakId : null,
        compoundQuery: approvedPlan.editableParams.compoundQuery,
      };

      const result: WorkflowRunResult = executeApprovedWorkflow(approvedPlan, execInput);

      // Persist compact run summary to user's own isolated workspace memory
      const mem = await loadUserWorkflowMemory(auth.userId, auth.workspaceId);
      mem.recentRuns = [
        {
          runId: result.runId,
          createdAt: result.completedAt,
          datasetName: approvedPlan.dataQuality.datasetName,
          userRequest: approvedPlan.userRequest.slice(0, 180),
          status: result.status,
          validityStatus: result.review.validityStatus,
          toolsExecuted: result.toolTrace.filter((t) => t.status === 'completed').map((t) => t.toolName),
          summaryEn: result.executiveSummaryEn.slice(0, 400),
          summaryAr: result.executiveSummaryAr.slice(0, 400),
        },
        ...mem.recentRuns.filter((r) => r.runId !== result.runId),
      ].slice(0, 20);
      await saveUserWorkflowMemory(auth.userId, auth.workspaceId, mem);

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKFLOW_AGENT_EXECUTED',
        resourceType: 'workflow_agent',
        resourceId: result.runId,
        dataOrigin: 'calculated',
        updatedValue: {
          status: result.status,
          computationalSuccess: result.review.computationalSuccess,
          scientificallyValid: result.review.scientificallyValid,
          validityStatus: result.review.validityStatus,
          toolsExecuted: result.toolTrace.map((t) => ({ tool: t.toolName, status: t.status, ms: t.durationMs })),
        },
        ipAddress: req.ip || '',
      });

      res.json({ plan: approvedPlan, result });
    } catch (err) {
      console.error('[ChromAI Workflow Agent /execute Error]', err);
      res.status(500).json({ error: 'Workflow agent execution encountered an unexpected server error.' });
    }
  });

  // 4. Optional Gemini Scientific Interpretation (Strictly Consent-Gated & Grounded in Tool Outputs)
  router.post('/interpret', requireAuth, aiInterpretRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      if (!auth.permissions.canUseAiWithConsent) {
        res.status(403).json({ error: 'Your role does not permit AI-assisted interpretation.' });
        return;
      }

      const [consent] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);
      if (!consent || !consent.enabled) {
        res.status(403).json({
          error: 'Explicit server-persisted AI consent is required before sending workflow summaries to Gemini.',
          code: 'AI_CONSENT_REQUIRED',
        });
        return;
      }

      const { runId, userRequest, language = 'en', reviewSummary, conclusions = [], dataQuality, analysisId } =
        req.body ?? {};

      const ownership = await verifyAnalysisOwnershipIfProvided(auth, analysisId);
      if (!ownership.ok) {
        res.status(ownership.status).json({ error: ownership.error });
        return;
      }

      const { sanitized: cleanBundle, redactedFieldsCount } = redactAndMinimizeForAi(
        {
          userRequest: String(userRequest || '').slice(0, 1200),
          dataQuality: dataQuality ?? null,
          reviewSummary: reviewSummary ?? null,
          conclusions: Array.isArray(conclusions) ? conclusions.slice(0, 12) : [],
        },
        consent.redactPii
      );

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Language: ${language === 'ar' ? 'Arabic (العربية العلمية الدقيقة)' : 'English'}\n\nDETERMINISTIC WORKFLOW EVIDENCE BUNDLE (PII-Redacted):\n${JSON.stringify(cleanBundle, null, 2).slice(0, 16000)}\n\nProvide a concise, evidence-grounded scientific interpretation strictly citing the calculated numbers above, noting limitations and next experimental verification steps.`,
        system_instruction: WORKFLOW_AGENT_AI_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              narrativeInterpretation: { type: 'string' },
              keyScientificFindings: { type: 'array', items: { type: 'string' } },
              criticalLimitationsAndRisks: { type: 'array', items: { type: 'string' } },
              recommendedExperimentalVerifications: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'narrativeInterpretation',
              'keyScientificFindings',
              'criticalLimitationsAndRisks',
              'recommendedExperimentalVerifications',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);

      await db.insert(aiConversations).values({
        id: `aiconv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        endpoint: '/api/workflow-agent/interpret',
        redactedFieldsCount,
        promptPreview: String(userRequest || '').slice(0, 200),
        responseSummary: String(parsed.narrativeInterpretation || '').slice(0, 300),
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKFLOW_AGENT_AI_INTERPRETED',
        resourceType: 'workflow_agent',
        resourceId: String(runId || 'wf-ai'),
        dataOrigin: 'ai-suggested',
        updatedValue: { redactedFieldsCount, model: 'gemini-helium' },
        ipAddress: req.ip || '',
      });

      res.json({
        originType: 'ai_interpretation',
        model: 'gemini-helium',
        redactedFieldsCount,
        interpretation: parsed,
      });
    } catch (err) {
      console.error('[ChromAI Workflow Agent /interpret Error]', err);
      res.status(502).json({
        error: 'AI interpretation is temporarily unavailable. Deterministic tool outputs remain intact and valid.',
      });
    }
  });

  // 5. Step 8: Approval-Gated Reproducible A4 PDF Report Generation
  router.post('/report', requireAuth, pdfRateLimit, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const body = req.body ?? {};
      if (body.reportApproved !== true) {
        res.status(403).json({
          error: 'Explicit user approval (reportApproved: true) is required before generating a laboratory report.',
          code: 'REPORT_APPROVAL_REQUIRED',
        });
        return;
      }

      const ownership = await verifyAnalysisOwnershipIfProvided(auth, body.analysisId);
      if (!ownership.ok) {
        res.status(ownership.status).json({ error: ownership.error });
        return;
      }

      const rawReportPayload = (body.reportPayload ?? body) as Record<string, unknown>;
      const normalizedReportPayload = {
        ...rawReportPayload,
        unknownResults: Array.isArray(rawReportPayload['unknownResults']) ? rawReportPayload['unknownResults'] : [],
        auditLog: Array.isArray(rawReportPayload['auditLog']) ? rawReportPayload['auditLog'] : [],
        concentrationUnit:
          typeof rawReportPayload['concentrationUnit'] === 'string'
            ? rawReportPayload['concentrationUnit']
            : 'mg/L',
        calibration: rawReportPayload['calibration'] ?? null,
        replicateStats: rawReportPayload['replicateStats'] ?? null,
        qcEvaluation: rawReportPayload['qcEvaluation'] ?? null,
        aiSummary: typeof rawReportPayload['aiSummary'] === 'string' ? rawReportPayload['aiSummary'] : '',
      };

      const check = validatePdfPayload(normalizedReportPayload);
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
        metadataJson: { reportId: output.reportId, workflowRunId: body.runId ?? null },
      });

      await db.insert(generatedReports).values({
        id: output.reportId,
        ownerUserId: auth.userId,
        workspaceId: auth.workspaceId,
        fileId,
        title: check.data.reportTitle || `Workflow Report ${output.reportId}`,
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
        action: 'WORKFLOW_AGENT_REPORT_GENERATED',
        resourceType: 'generated_report',
        resourceId: output.reportId,
        updatedValue: {
          runId: body.runId ?? null,
          fileId,
          sampleName: check.data.processed.raw.name,
          language: check.data.language || 'en',
          sizeBytes: output.buffer.length,
        },
        ipAddress: req.ip || '',
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-ChromAI-Report-Id', output.reportId);
      res.setHeader('X-ChromAI-File-Id', fileId);
      res.setHeader('Content-Disposition', `attachment; filename="${output.filename}"`);
      res.status(200).send(output.buffer);
    } catch (err) {
      console.error('[ChromAI Workflow Agent /report Error]', err);
      res.status(500).json({ error: 'Failed to generate approved laboratory workflow PDF report.' });
    }
  });

  // 6. User-Scoped Persistent Agent Preferences & Memory (Inspect / Update / Clear)
  router.get('/memory', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const memory = await loadUserWorkflowMemory(auth.userId, auth.workspaceId);
      res.json(memory);
    } catch (err) {
      console.error('[ChromAI Workflow Agent GET /memory Error]', err);
      res.status(500).json({ error: 'Failed to load workflow agent preferences and history.' });
    }
  });

  router.put('/memory', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const incoming = req.body?.preferences ?? {};
      const current = await loadUserWorkflowMemory(auth.userId, auth.workspaceId);
      const nextPrefs: AgentUserPreferences = {
        defaultLanguage: incoming.defaultLanguage === 'ar' ? 'ar' : 'en',
        autoIncludeQcReview: Boolean(incoming.autoIncludeQcReview),
        autoIncludeCompoundCheck: Boolean(incoming.autoIncludeCompoundCheck),
        preferWeightedCalibration: ['none', '1/x', '1/x2'].includes(incoming.preferWeightedCalibration)
          ? incoming.preferWeightedCalibration
          : current.preferences.preferWeightedCalibration,
        allowAiNarrativeEnrichment: Boolean(incoming.allowAiNarrativeEnrichment),
        updatedAt: new Date().toISOString(),
      };
      await saveUserWorkflowMemory(auth.userId, auth.workspaceId, {
        ...current,
        preferences: nextPrefs,
      });

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKFLOW_AGENT_PREFERENCES_UPDATED',
        resourceType: 'workflow_agent_memory',
        resourceId: auth.workspaceId,
        updatedValue: nextPrefs,
        ipAddress: req.ip || '',
      });

      res.json({ preferences: nextPrefs, recentRuns: current.recentRuns });
    } catch (err) {
      console.error('[ChromAI Workflow Agent PUT /memory Error]', err);
      res.status(500).json({ error: 'Failed to update workflow agent preferences.' });
    }
  });

  router.delete('/memory', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const cleared: StoredWorkflowMemory = {
        preferences: { ...DEFAULT_AGENT_PREFERENCES, updatedAt: new Date().toISOString() },
        recentRuns: [],
      };
      await saveUserWorkflowMemory(auth.userId, auth.workspaceId, cleared);

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'WORKFLOW_AGENT_MEMORY_CLEARED',
        resourceType: 'workflow_agent_memory',
        resourceId: auth.workspaceId,
        updatedValue: { cleared: true },
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, ...cleared });
    } catch (err) {
      console.error('[ChromAI Workflow Agent DELETE /memory Error]', err);
      res.status(500).json({ error: 'Failed to clear workflow agent memory.' });
    }
  });

  return router;
}
