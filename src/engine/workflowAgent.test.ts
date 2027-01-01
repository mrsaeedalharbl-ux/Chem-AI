/**
 * @module workflowAgent.test
 * @description Automated Verification Suite for ChromAI Lab Workflow Agent.
 *
 * Covers all 10 required test categories:
 *  1. Agent routing & tool selection (chromatography, calibration, FTIR, chemometrics, QC, compound, unavailable)
 *  2. Tool argument validation & anti-hallucination (rejects invented/unregistered tools & bad arguments)
 *  3. Approval enforcement (unit + HTTP API: blocks /execute without approved:true and /report without reportApproved:true)
 *  4. Deterministic calculation delegation against independent synthetic mathematical references
 *  5. Calibration suitability checks beyond R² (outliers, residuals, extrapolation)
 *  6. Strict compound identification guardrails (never confirms from RT/area alone)
 *  7. Scientific review distinguishing Computational Success vs. Scientific Validity (QC out-of-control)
 *  8. Failure handling, partial result preservation, stop & step retry recovery
 *  9. Live HTTP API multi-user isolation (IDOR 403), consent-gated AI (403), memory persistence & clear, real PDF generation
 * 10. Bilingual English (LTR) & Scientific Arabic (RTL) output verification
 */
import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { createChromAiExpressApp } from '../../server/appFactory.ts';
import { PRIVATE_STORAGE_ROOT } from '../../server/securityCore.ts';
import { db, pool } from '../db/index.ts';
import { auditLogs, privateFiles, users } from '../db/schema.ts';
import { BUILT_IN_INSTRUMENTS, DEFAULT_PROCESSING_PARAMS } from './instruments.ts';
import { buildReferenceSpectralLibrary } from './spectralEngine.ts';
import { buildSyntheticDatasets, SYNTHETIC_CALIBRATION_POINTS } from './syntheticDatasets.ts';
import { buildInitialSyntheticQcSeries } from './qcEngine.ts';
import { CalibrationPoint, QcMeasurement, RawChromatogram } from './types.ts';
import {
  AGENT_TOOL_REGISTRY,
  approveWorkflowPlan,
  createWorkflowPlan,
  executeApprovedWorkflow,
  rejectWorkflowPlan,
  validateToolExecutionRequest,
} from './workflowAgent.ts';

function buildKnownTwoPeakGaussian(): RawChromatogram {
  const times: number[] = [];
  const signals: number[] = [];
  const dt = 0.01;
  const amp1 = 100;
  const mu1 = 3.0;
  const sig1 = 0.08;
  const amp2 = 60;
  const mu2 = 5.0;
  const sig2 = 0.10;
  for (let i = 0; i <= 800; i++) {
    const t = Number((i * dt).toFixed(4));
    const g1 = amp1 * Math.exp(-0.5 * ((t - mu1) / sig1) ** 2);
    const g2 = amp2 * Math.exp(-0.5 * ((t - mu2) / sig2) ** 2);
    times.push(t);
    signals.push(g1 + g2);
  }
  return {
    id: 'test-gauss-2peak',
    name: '[Synthetic Test] Two-Peak Gaussian',
    sourceFormat: 'synthetic-test',
    isSynthetic: true,
    isImageApproximate: false,
    instrumentId: 'agilent-8890-gc',
    detectorId: 'fid',
    technique: 'GC',
    sampleRole: 'sample',
    timeUnit: 'min',
    signalUnit: 'pA',
    columnLengthCm: 3000,
    createdAt: new Date().toISOString(),
    times,
    signals,
    metadata: { method: 'Verification Gaussian' },
  };
}

// ============================================================================
// PART A — DETERMINISTIC ENGINE, ROUTING, VALIDATION & ANTI-HALLUCINATION TESTS
// ============================================================================

describe('ChromAI Lab Workflow Agent — Deterministic Engine & Safety Guardrails', () => {
  it('1. Registers strictly real ChromAI tools and routes chromatography + calibration + QC workflows accurately', () => {
    assert.ok(AGENT_TOOL_REGISTRY.length >= 10, 'Expected at least 10 verified tools in registry');
    const names = new Set(AGENT_TOOL_REGISTRY.map((t) => t.name));
    assert.ok(names.has('inspect_dataset'));
    assert.ok(names.has('process_chromatogram'));
    assert.ok(names.has('run_calibration_quantitation'));
    assert.ok(names.has('analyze_spectrum'));
    assert.ok(names.has('run_chemometrics'));
    assert.ok(names.has('evaluate_qc_series'));
    assert.ok(names.has('investigate_compound'));
    assert.ok(names.has('review_scientific_results'));
    assert.ok(names.has('generate_scientific_report'));

    const raw = buildKnownTwoPeakGaussian();
    const plan = createWorkflowPlan({
      userRequest:
        'Run peak detection, quantitative calibration with LOD/LOQ, and Westgard QC review on this chromatogram.',
      language: 'en',
      activeChromatogram: raw,
      processingParams: { ...DEFAULT_PROCESSING_PARAMS, smoothingMethod: 'none', baselineMethod: 'none' },
      calibrationPoints: SYNTHETIC_CALIBRATION_POINTS,
      qcMeasurements: buildInitialSyntheticQcSeries(),
    });

    assert.equal(plan.approvalStatus, 'pending');
    const proposedTools = plan.recommendation.proposedTools.map((t) => t.toolName);
    assert.ok(proposedTools.includes('process_chromatogram'));
    assert.ok(proposedTools.includes('run_calibration_quantitation'));
    assert.ok(proposedTools.includes('evaluate_qc_series'));
    assert.equal(plan.timeline.length, 8, 'Workflow must follow the exact 8-step lifecycle');
    assert.equal(plan.timeline[0].status, 'completed');
    assert.equal(plan.timeline[1].status, 'completed');
    assert.equal(plan.timeline[2].status, 'completed');
    assert.equal(plan.timeline[3].status, 'awaiting_approval');
    assert.equal(plan.timeline[4].status, 'pending');
  });

  it('2. Honestly flags unavailable capabilities (NMR, XRD, raw vendor .lcd binaries, external email)', () => {
    const plan = createWorkflowPlan({
      userRequest:
        'Parse my proprietary .lcd binary file, run 1H-NMR and XRD deconvolution, and automatically email results to the client.',
      language: 'en',
      activeChromatogram: buildKnownTwoPeakGaussian(),
    });

    assert.ok(
      plan.recommendation.unavailableCapabilitiesEn.length >= 3,
      `Expected >= 3 unavailable capability notices, got ${plan.recommendation.unavailableCapabilitiesEn.length}`
    );
    const joined = plan.recommendation.unavailableCapabilitiesEn.join(' ').toLowerCase();
    assert.ok(joined.includes('nmr'), 'Must explicitly state NMR is unsupported');
    assert.ok(joined.includes('xrd'), 'Must explicitly state XRD is unsupported');
    assert.ok(joined.includes('binary') || joined.includes('.lcd'), 'Must flag proprietary raw vendor binary');
  });

  it('3. Rejects unregistered/invented tool names and invalid numeric arguments', () => {
    const unknownTool = validateToolExecutionRequest('fake_nmr_deconvolve', {});
    assert.equal(unknownTool.valid, false);
    assert.match(unknownTool.error ?? '', /not registered/i);

    const badSnr = validateToolExecutionRequest('process_chromatogram', {
      raw: buildKnownTwoPeakGaussian(),
      params: { ...DEFAULT_PROCESSING_PARAMS, snrThreshold: -5 },
    });
    assert.equal(badSnr.valid, false);

    const shortRaw = validateToolExecutionRequest('process_chromatogram', {
      raw: { ...buildKnownTwoPeakGaussian(), times: [1, 2], signals: [1, 2] },
      params: DEFAULT_PROCESSING_PARAMS,
    });
    assert.equal(shortRaw.valid, false);

    const shortCal = validateToolExecutionRequest('run_calibration_quantitation', {
      points: [{ id: 'c1', name: 'S1', concentration: 1, response: 2, enabled: true }],
    });
    assert.equal(shortCal.valid, false);
  });

  it('4. Programmatically blocks workflow execution unless user approval is explicitly granted', () => {
    const raw = buildKnownTwoPeakGaussian();
    const plan = createWorkflowPlan({
      userRequest: 'Process chromatogram peaks and integrate areas.',
      language: 'en',
      activeChromatogram: raw,
    });

    // Attempt execution WITHOUT calling approveWorkflowPlan
    const blocked = executeApprovedWorkflow(plan, {
      userRequest: plan.userRequest,
      language: 'en',
      activeChromatogram: raw,
    });
    assert.equal(blocked.status, 'approval_required');
    assert.equal(blocked.approvalVerified, false);
    assert.equal(blocked.outputs.chromatogram, undefined);
    assert.match(blocked.error ?? '', /APPROVAL_REQUIRED/);

    // Rejected plan must also remain blocked
    const rejected = rejectWorkflowPlan(plan, 'Analyst prefers different smoothing window');
    assert.equal(rejected.approvalStatus, 'rejected');
    const blockedRejected = executeApprovedWorkflow(rejected, {
      userRequest: plan.userRequest,
      language: 'en',
      activeChromatogram: raw,
    });
    assert.equal(blockedRejected.status, 'approval_required');
  });

  it('5. Delegates deterministic Gaussian chromatogram, OLS calibration, and FTIR calculations accurately', () => {
    const raw = buildKnownTwoPeakGaussian();
    const calPoints: CalibrationPoint[] = [
      { id: 'c1', label: 'Std 1', concentration: 1, response: 3.1, enabled: true },
      { id: 'c2', label: 'Std 2', concentration: 2, response: 4.9, enabled: true },
      { id: 'c3', label: 'Std 3', concentration: 3, response: 7.2, enabled: true },
      { id: 'c4', label: 'Std 4', concentration: 4, response: 8.8, enabled: true },
      { id: 'c5', label: 'Std 5', concentration: 5, response: 11.0, enabled: true },
    ];
    const ftirRef = buildReferenceSpectralLibrary().find((s) => s.technique === 'FTIR')!;

    const plan = createWorkflowPlan({
      userRequest:
        'Process chromatogram, run quantitative calibration with LOD/LOQ, and match the attached FTIR spectrum.',
      language: 'en',
      activeChromatogram: raw,
      processingParams: {
        ...DEFAULT_PROCESSING_PARAMS,
        smoothingMethod: 'none',
        baselineMethod: 'none',
        driftCorrection: false,
      },
      calibrationPoints: calPoints,
      quantMethod: 'external-standard',
      quantWeighting: 'none',
      rawSpectrum: ftirRef,
      spectralTechnique: 'FTIR',
    });

    const approved = approveWorkflowPlan(plan);
    const result = executeApprovedWorkflow(approved, {
      userRequest: plan.userRequest,
      language: 'en',
      activeChromatogram: raw,
      calibrationPoints: calPoints,
      rawSpectrum: ftirRef,
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.approvalVerified, true);
    assert.ok(result.outputs.chromatogram);
    assert.equal(result.outputs.chromatogram.peaks.length, 2);

    const [p1, p2] = result.outputs.chromatogram.peaks;
    assert.ok(Math.abs(p1.retentionTime - 3.0) <= 0.02, `Expected RT1≈3.00, got ${p1.retentionTime}`);
    assert.ok(Math.abs(p2.retentionTime - 5.0) <= 0.02, `Expected RT2≈5.00, got ${p2.retentionTime}`);

    // Analytical Gaussian area = A * sigma * sqrt(2*pi)
    const exactArea1 = 100 * 0.08 * Math.sqrt(2 * Math.PI); // 20.053
    const exactArea2 = 60 * 0.10 * Math.sqrt(2 * Math.PI); // 15.040
    assert.ok(Math.abs(p1.area - exactArea1) / exactArea1 < 0.03, `Area1 mismatch: ${p1.area} vs ${exactArea1}`);
    assert.ok(Math.abs(p2.area - exactArea2) / exactArea2 < 0.03, `Area2 mismatch: ${p2.area} vs ${exactArea2}`);
    assert.ok(Math.abs(p1.tailingFactor - 1.0) < 0.08, `Expected symmetric Tf≈1.0, got ${p1.tailingFactor}`);

    // Independent hand-derived OLS verification: slope=1.97, intercept=1.09, R²=0.997661
    assert.ok(result.outputs.calibration);
    const cal = result.outputs.calibration.result;
    assert.ok(Math.abs(cal.slope - 1.97) < 1e-6, `Expected slope=1.97, got ${cal.slope}`);
    assert.ok(Math.abs(cal.intercept - 1.09) < 1e-6, `Expected intercept=1.09, got ${cal.intercept}`);
    assert.ok(Math.abs(cal.rSquared - 0.997661) < 1e-4, `Expected R²≈0.997661, got ${cal.rSquared}`);
    assert.ok(cal.lod !== null && Math.abs(cal.lod - 0.29175) < 0.01, `Expected LOD≈0.29175, got ${cal.lod}`);
    assert.ok(cal.loq !== null && Math.abs(cal.loq - 0.88408) < 0.02, `Expected LOQ≈0.88408, got ${cal.loq}`);

    // FTIR exact self-match check & wavenumber axis inversion
    assert.ok(result.outputs.spectrum);
    assert.equal(result.outputs.spectrum.processed.raw.invertX, true);
    assert.ok(result.outputs.spectrum.libraryMatches[0].cosineScore > 0.999);
  });

  it('6. Flags calibration extrapolation/outliers even when R² is high (never relies on R² alone)', () => {
    const calPoints: CalibrationPoint[] = [
      { id: 'c1', label: 'S1', concentration: 1, response: 10.1, enabled: true },
      { id: 'c2', label: 'S2', concentration: 5, response: 50.0, enabled: true },
      { id: 'c3', label: 'S3', concentration: 10, response: 99.8, enabled: true },
      { id: 'c4', label: 'S4', concentration: 20, response: 200.2, enabled: true },
    ];
    const plan = createWorkflowPlan({
      userRequest: 'Run calibration and quantify unknown sample.',
      language: 'en',
      calibrationPoints: calPoints,
      unknowns: [{ id: 'u1', name: 'High Extrapolated Sample', response: 350, dilutionFactor: 1 }],
    });
    const approved = approveWorkflowPlan(plan);
    const result = executeApprovedWorkflow(approved, {
      userRequest: plan.userRequest,
      language: 'en',
      calibrationPoints: calPoints,
      unknowns: [{ id: 'u1', name: 'High Extrapolated Sample', response: 350, dilutionFactor: 1 }],
    });

    assert.ok(result.outputs.calibration!.result.rSquared > 0.9999);
    assert.ok(
      result.review.calibrationSuitabilityIssues.some((msg) => msg.toLowerCase().includes('outside')),
      'Must flag unknown sample falling outside calibration range despite R² > 0.9999'
    );
    assert.equal(result.review.scientificallyValid, false);
  });

  it('7. Never confirms compound identity from chromatographic retention time or peak area alone', () => {
    const raw = buildSyntheticDatasets()[0];
    const plan = createWorkflowPlan({
      userRequest: 'Investigate compound identity for Caffeine in the chromatogram peak.',
      language: 'en',
      activeChromatogram: raw,
      compoundQuery: 'Caffeine',
    });
    const approved = approveWorkflowPlan(plan);
    const result = executeApprovedWorkflow(approved, {
      userRequest: plan.userRequest,
      language: 'en',
      activeChromatogram: raw,
      compoundQuery: 'Caffeine',
    });

    assert.ok(result.outputs.compoundInvestigations && result.outputs.compoundInvestigations.length > 0);
    for (const inv of result.outputs.compoundInvestigations) {
      assert.notEqual(
        inv.evidenceLevel,
        'confirmed',
        'RT/chromatography alone must NEVER produce confirmed compound identity'
      );
      assert.ok(
        inv.evidenceLevel === 'tentative' || inv.evidenceLevel === 'unknown',
        `Expected tentative/unknown for RT-only check, got ${inv.evidenceLevel}`
      );
      assert.match(inv.scientificWarning, /retention time/i);
    }
  });

  it('8. Distinguishes Computational Success from Scientific Validity when QC violates Westgard 1-3s', () => {
    const outOfControlQc: QcMeasurement[] = [
      { id: 'q1', runLabel: 'R1', timestamp: '2026-01-01', parameterName: 'Check Std', unit: 'mg/L', value: 100.2 },
      { id: 'q2', runLabel: 'R2', timestamp: '2026-01-02', parameterName: 'Check Std', unit: 'mg/L', value: 99.7 },
      { id: 'q3', runLabel: 'R3', timestamp: '2026-01-03', parameterName: 'Check Std', unit: 'mg/L', value: 100.5 },
      { id: 'q4', runLabel: 'R4', timestamp: '2026-01-04', parameterName: 'Check Std', unit: 'mg/L', value: 99.8 },
      { id: 'q5', runLabel: 'R5', timestamp: '2026-01-05', parameterName: 'Check Std', unit: 'mg/L', value: 112.0 }, // > +3 SD when targetMean=100, targetSd=1
    ];
    const plan = createWorkflowPlan({
      userRequest: 'Run Westgard QC review on this control chart.',
      language: 'en',
      qcMeasurements: outOfControlQc,
      qcTargetMean: 100,
      qcTargetSd: 1,
    });
    const approved = approveWorkflowPlan(plan);
    const result = executeApprovedWorkflow(approved, {
      userRequest: plan.userRequest,
      language: 'en',
      qcMeasurements: outOfControlQc,
      qcTargetMean: 100,
      qcTargetSd: 1,
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.review.computationalSuccess, true, 'Calculation itself succeeded');
    assert.equal(result.review.scientificallyValid, false, 'Out-of-control QC must fail scientific validity');
    assert.equal(result.review.validityStatus, 'invalid_or_out_of_control');
    assert.ok(result.review.qcAlerts.some((a) => a.includes('1-3s')));
  });

  it('9. Preserves partial outputs on step failure and recovers cleanly via retryStepId, plus Arabic RTL output', () => {
    const raw = buildKnownTwoPeakGaussian();
    const qc = buildInitialSyntheticQcSeries();
    const planAr = createWorkflowPlan({
      userRequest: 'حلّل الكروماتوغرافيا وقم بمراجعة ضبط الجودة للبيانات النشطة.',
      language: 'ar',
      activeChromatogram: raw,
      qcMeasurements: qc,
    });
    const approvedAr = approveWorkflowPlan(planAr);

    // Simulate failure on QC step after chromatogram completes
    const partial = executeApprovedWorkflow(
      approvedAr,
      {
        userRequest: planAr.userRequest,
        language: 'ar',
        activeChromatogram: raw,
        qcMeasurements: qc,
      },
      { simulateFailureOnTool: 'evaluate_qc_series' }
    );

    assert.equal(partial.status, 'partial_failure');
    assert.ok(partial.failedStepId, 'Failed step ID must be recorded');
    assert.ok(partial.outputs.chromatogram, 'Completed chromatogram output must be preserved on later step failure');
    assert.equal(partial.outputs.qc, undefined);
    assert.match(partial.executiveSummaryAr, /وكيل سير العمل المخبري/);

    // Retry only from the failed step and confirm full recovery
    const recovered = executeApprovedWorkflow(
      approvedAr,
      {
        userRequest: planAr.userRequest,
        language: 'ar',
        activeChromatogram: raw,
        qcMeasurements: qc,
      },
      { retryStepId: partial.failedStepId, previousResult: partial }
    );

    assert.equal(recovered.status, 'completed');
    assert.ok(recovered.outputs.chromatogram, 'Preserved chromatogram output retained after retry');
    assert.ok(recovered.outputs.qc, 'Retried QC step succeeded');
  });
});

// ============================================================================
// PART B — LIVE EXPRESS + POSTGRESQL HTTP SECURITY, ISOLATION & REPORT TESTS
// ============================================================================

describe('ChromAI Lab Workflow Agent — Live HTTP API Security, Isolation & Persistence', () => {
  let server: http.Server;
  let baseUrl = '';
  const runSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const emailA = `wf_agent_a_${runSuffix}@chromai-test.local`;
  const emailB = `wf_agent_b_${runSuffix}@chromai-test.local`;
  const password = 'ChromAI_AgentPass!2026';

  let tokenA = '';
  let tokenB = '';
  let analysisAId = '';

  async function reqJson(
    method: string,
    urlPath: string,
    options: { token?: string; body?: unknown } = {}
  ): Promise<{ status: number; headers: Headers; json: Record<string, unknown>; rawBuffer: Buffer }> {
    const headers: Record<string, string> = {};
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const arrayBuf = await res.arrayBuffer();
    const rawBuffer = Buffer.from(arrayBuf);
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(rawBuffer.toString('utf8'));
    } catch {
      // binary response (e.g. PDF)
    }
    return { status: res.status, headers: res.headers, json, rawBuffer };
  }

  before(async () => {
    const app = createChromAiExpressApp({ disableRateLimits: true });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind workflow agent test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Register User A & User B
    const regA = await reqJson('POST', '/api/auth/register', {
      body: { email: emailA, password, displayName: 'Workflow Analyst A' },
    });
    assert.equal(regA.status, 201, `Register A failed: ${JSON.stringify(regA.json)}`);
    tokenA = String(regA.json.sessionToken);

    const regB = await reqJson('POST', '/api/auth/register', {
      body: { email: emailB, password, displayName: 'Workflow Analyst B' },
    });
    assert.equal(regB.status, 201, `Register B failed: ${JSON.stringify(regB.json)}`);
    tokenB = String(regB.json.sessionToken);

    // User A creates a private analysis session
    const rawA = buildKnownTwoPeakGaussian();
    analysisAId = `an_wfA_${runSuffix}`;
    const savedA = await reqJson('POST', '/api/analyses', {
      token: tokenA,
      body: {
        id: analysisAId,
        name: 'User A Private GC Session',
        sampleId: 'SMP-WF-001',
        raw: rawA,
        params: DEFAULT_PROCESSING_PARAMS,
        manualOverrides: [],
        auditLog: [],
        savedAt: new Date().toISOString(),
      },
    });
    assert.equal(savedA.status, 200, `Save analysis A failed: ${JSON.stringify(savedA.json)}`);
    assert.equal(savedA.json.id, analysisAId);
  });

  after(async () => {
    for (const em of [emailA, emailB]) {
      const found = await db.select({ id: users.id }).from(users).where(eq(users.email, em));
      for (const row of found) {
        const userFiles = await db
          .select({ storedRelPath: privateFiles.storedRelPath })
          .from(privateFiles)
          .where(eq(privateFiles.ownerUserId, row.id));
        for (const f of userFiles) {
          await fs.unlink(path.join(PRIVATE_STORAGE_ROOT, f.storedRelPath)).catch(() => {});
        }
        await db.delete(auditLogs).where(eq(auditLogs.actorUserId, row.id)).catch(() => {});
        await db.delete(users).where(eq(users.id, row.id)).catch(() => {});
      }
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end().catch(() => {});
  });

  it('10. Enforces authentication, cross-user IDOR isolation (403), approval gates (403), tool allowlist (400), AI consent (403), PDF export, and isolated user memory', async () => {
    // 10a. Unauthenticated access blocked
    const unauth = await reqJson('GET', '/api/workflow-agent/tools');
    assert.equal(unauth.status, 401);

    // 10b. Authenticated tool discovery
    const toolsRes = await reqJson('GET', '/api/workflow-agent/tools', { token: tokenA });
    assert.equal(toolsRes.status, 200);
    assert.equal(toolsRes.json.agentName, 'ChromAI Lab Workflow Agent');
    assert.ok(Array.isArray(toolsRes.json.tools) && toolsRes.json.tools.length >= 10);

    // 10c. Cross-user IDOR block: User B cannot plan against User A's analysisId
    const idorPlan = await reqJson('POST', '/api/workflow-agent/plan', {
      token: tokenB,
      body: {
        userRequest: 'Inspect User A session',
        language: 'en',
        analysisId: analysisAId,
      },
    });
    assert.equal(idorPlan.status, 403, 'Cross-user analysisId must be denied with 403');

    // 10d. User A plans against their own analysisId (hydrated from DB)
    const planRes = await reqJson('POST', '/api/workflow-agent/plan', {
      token: tokenA,
      body: {
        userRequest: 'Detect peaks and run calibration review.',
        language: 'en',
        analysisId: analysisAId,
        calibrationPoints: SYNTHETIC_CALIBRATION_POINTS,
      },
    });
    assert.equal(planRes.status, 200);
    const plan = planRes.json.plan as Record<string, unknown>;
    assert.ok(plan && typeof plan.runId === 'string');

    // 10e. Server-side approval gate: /execute without approved:true -> 403
    const unapprovedExec = await reqJson('POST', '/api/workflow-agent/execute', {
      token: tokenA,
      body: { plan, approved: false },
    });
    assert.equal(unapprovedExec.status, 403);
    assert.equal(unapprovedExec.json.code, 'APPROVAL_REQUIRED');

    // 10f. Tampered/invented tool name rejected -> 400 UNAVAILABLE_TOOL
    const tamperedPlan = structuredClone(plan) as {
      recommendation: { proposedTools: Array<{ stepId: string; toolName: string; capability: string; requiresApproval: boolean }> };
    };
    tamperedPlan.recommendation.proposedTools.push({
      stepId: 'step-fake',
      toolName: 'invented_mass_spec_magic',
      capability: 'analysis_executor',
      requiresApproval: true,
    });
    const tamperedRes = await reqJson('POST', '/api/workflow-agent/execute', {
      token: tokenA,
      body: { plan: tamperedPlan, approved: true },
    });
    assert.equal(tamperedRes.status, 400);
    assert.equal(tamperedRes.json.code, 'UNAVAILABLE_TOOL');

    // 10g. Approved execution succeeds deterministically
    const execRes = await reqJson('POST', '/api/workflow-agent/execute', {
      token: tokenA,
      body: {
        plan,
        approved: true,
        analysisId: analysisAId,
        contextInput: { calibrationPoints: SYNTHETIC_CALIBRATION_POINTS },
      },
    });
    assert.equal(execRes.status, 200);
    const runResult = execRes.json.result as {
      status: string;
      outputs: { chromatogram?: { peaks: unknown[] } };
    };
    assert.equal(runResult.status, 'completed');
    assert.ok(runResult.outputs.chromatogram && runResult.outputs.chromatogram.peaks.length >= 2);

    // 10h. Consent-gated AI interpretation blocked with 403 when consent is disabled
    const aiBlocked = await reqJson('POST', '/api/workflow-agent/interpret', {
      token: tokenA,
      body: { runId: plan.runId, userRequest: 'Summarize', language: 'en' },
    });
    assert.equal(aiBlocked.status, 403);
    assert.equal(aiBlocked.json.code, 'AI_CONSENT_REQUIRED');

    // 10i. Report generation approval gate: without reportApproved:true -> 403
    const reportBlocked = await reqJson('POST', '/api/workflow-agent/report', {
      token: tokenA,
      body: { runId: plan.runId, reportApproved: false },
    });
    assert.equal(reportBlocked.status, 403);
    assert.equal(reportBlocked.json.code, 'REPORT_APPROVAL_REQUIRED');

    // 10j. Approved report generation produces real %PDF- bytes
    const inst = BUILT_IN_INSTRUMENTS[0];
    const reportOk = await reqJson('POST', '/api/workflow-agent/report', {
      token: tokenA,
      body: {
        runId: plan.runId,
        reportApproved: true,
        reportPayload: {
          language: 'en',
          reportTitle: 'Workflow Agent Verification PDF',
          processed: runResult.outputs.chromatogram,
          instrument: inst,
          detector: inst.detectors[0],
          auditLog: [],
        },
      },
    });
    assert.equal(reportOk.status, 200, `Approved PDF failed: ${reportOk.rawBuffer.toString('utf8').slice(0, 200)}`);
    assert.equal(reportOk.rawBuffer.subarray(0, 5).toString('utf8'), '%PDF-');

    // 10k. User-scoped memory update, cross-user isolation, and Clear Memory
    const putMemA = await reqJson('PUT', '/api/workflow-agent/memory', {
      token: tokenA,
      body: {
        preferences: {
          defaultLanguage: 'ar',
          autoIncludeQcReview: false,
          autoIncludeCompoundCheck: true,
          preferWeightedCalibration: '1/x',
          allowAiNarrativeEnrichment: false,
        },
      },
    });
    assert.equal(putMemA.status, 200);

    // User B must NOT see User A's preferences or recentRuns
    const getMemB = await reqJson('GET', '/api/workflow-agent/memory', { token: tokenB });
    assert.equal(getMemB.status, 200);
    const memB = getMemB.json as { preferences: { defaultLanguage: string }; recentRuns: unknown[] };
    assert.equal(memB.preferences.defaultLanguage, 'en');
    assert.equal(memB.recentRuns.length, 0);

    // User A sees their saved preferences + persisted recent run
    const getMemA = await reqJson('GET', '/api/workflow-agent/memory', { token: tokenA });
    assert.equal(getMemA.status, 200);
    const memA = getMemA.json as { preferences: { defaultLanguage: string; preferWeightedCalibration: string }; recentRuns: unknown[] };
    assert.equal(memA.preferences.defaultLanguage, 'ar');
    assert.equal(memA.preferences.preferWeightedCalibration, '1/x');
    assert.ok(memA.recentRuns.length >= 1);

    // User A clears memory cleanly
    const delMemA = await reqJson('DELETE', '/api/workflow-agent/memory', { token: tokenA });
    assert.equal(delMemA.status, 200);
    const getMemAAfter = await reqJson('GET', '/api/workflow-agent/memory', { token: tokenA });
    const memAAfter = getMemAAfter.json as { recentRuns: unknown[]; preferences: { defaultLanguage: string } };
    assert.equal(memAAfter.recentRuns.length, 0);
    assert.equal(memAAfter.preferences.defaultLanguage, 'en');
  });
});
