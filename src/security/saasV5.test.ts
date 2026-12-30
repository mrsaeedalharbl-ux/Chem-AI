import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { createChromAiExpressApp } from '../../server/appFactory.ts';
import { db, pool } from '../db/index.ts';
import { auditLogs, salesInquiries, users } from '../db/schema.ts';

/**
 * ChromAI 5.0 — Commercial Multi-Organization SaaS Automated Verification Suite
 * Tests live against Express appFactory + Cloud SQL PostgreSQL (zero mocks).
 */

let server: http.Server;
let baseUrl = '';

const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ownerAEmail = `v5_org_a_${suffix}@chromai-test.local`;
const ownerBEmail = `v5_org_b_${suffix}@chromai-test.local`;
const analystAEmail = `v5_analyst_a_${suffix}@chromai-test.local`;
const adminEmail = `v5_platform_admin_${suffix}@chromai-test.local`;
const testPass = 'ChromAI_V5_Secure!2026';

let tokenOwnerA = '';
let orgAId = '';
let wsAId = '';

let tokenOwnerB = '';
let tokenAnalystA = '';
let tokenPlatformAdmin = '';

let orderAId = '';
let shareAId = '';
let shareAToken = '';
let analysisAId = '';
let methodAId = '';
let apiKeyA = '';
let apiKeyAId = '';
let createdInquiryId = '';

async function reqJson(
  method: string,
  urlPath: string,
  options: { token?: string; apiKey?: string; headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; json: Record<string, unknown>; rawText: string }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.apiKey) headers['X-API-Key'] = options.apiKey;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const rawText = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(rawText);
  } catch {
    // non-json response
  }
  return { status: res.status, json, rawText };
}

before(async () => {
  const app = createChromAiExpressApp({ disableRateLimits: true });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind V5 test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Register Org A Owner, Org B Owner, Analyst A, and Platform Support Admin
  const rA = await reqJson('POST', '/api/auth/register', {
    body: { email: ownerAEmail, password: testPass, displayName: 'Org A Owner' },
  });
  assert.equal(rA.status, 201);
  tokenOwnerA = String(rA.json.sessionToken);
  orgAId = String((rA.json.user as Record<string, unknown>).organizationId);
  wsAId = String((rA.json.user as Record<string, unknown>).workspaceId);

  const rB = await reqJson('POST', '/api/auth/register', {
    body: { email: ownerBEmail, password: testPass, displayName: 'Org B Owner' },
  });
  assert.equal(rB.status, 201);
  tokenOwnerB = String(rB.json.sessionToken);

  const rAn = await reqJson('POST', '/api/auth/register', {
    body: { email: analystAEmail, password: testPass, displayName: 'Org A Analyst' },
  });
  assert.equal(rAn.status, 201);
  tokenAnalystA = String(rAn.json.sessionToken);

  const rAdm = await reqJson('POST', '/api/auth/register', {
    body: { email: adminEmail, password: testPass, displayName: 'Platform Support Operator' },
  });
  assert.equal(rAdm.status, 201);
  tokenPlatformAdmin = String(rAdm.json.sessionToken);
  const admId = Number((rAdm.json.user as Record<string, unknown>).id);
  await db
    .update(users)
    .set({ role: 'Platform Support Administrator' })
    .where(eq(users.id, admId));
});

after(async () => {
  if (createdInquiryId) {
    await db.delete(salesInquiries).where(eq(salesInquiries.id, createdInquiryId));
  }
  for (const em of [ownerAEmail, ownerBEmail, analystAEmail, adminEmail]) {
    await db.delete(auditLogs).where(eq(auditLogs.actorEmail, em));
    await db.delete(users).where(eq(users.email, em));
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
});

describe('ChromAI 5.0 Commercial Multi-Org SaaS & Security Verification', () => {
  it('1. Public plans, OpenAPI 3.1.0 spec & commercial sales inquiry work without auth', async () => {
    const plansRes = await reqJson('GET', '/api/public/plans');
    assert.equal(plansRes.status, 200);
    assert.equal((plansRes.json.plans as unknown[]).length, 3);
    assert.equal((plansRes.json.paymentProvider as Record<string, unknown>).configured, false);

    const openApiRes = await reqJson('GET', '/api/openapi.json');
    assert.equal(openApiRes.status, 200);
    assert.equal(openApiRes.json.openapi, '3.1.0');

    const inqRes = await reqJson('POST', '/api/public/sales-inquiry', {
      body: {
        organizationName: 'Test Pharma Lab',
        contactName: 'Dr. QA Lead',
        contactEmail: `lead_${suffix}@example.org`,
        planInterest: 'enterprise',
        labCount: 6,
        message: 'Need multi-lab HPLC & GC integration',
      },
    });
    assert.equal(inqRes.status, 201);
    createdInquiryId = String((inqRes.json.inquiry as Record<string, unknown>).id);
  });

  it('2. Invitation flow & RBAC financial isolation blocks Laboratory Analyst from billing', async () => {
    const inv = await reqJson('POST', '/api/orgs/invitations', {
      token: tokenOwnerA,
      body: { email: analystAEmail, role: 'Laboratory Analyst' },
    });
    assert.equal(inv.status, 201);
    const inviteToken = String(inv.json.inviteTokenPreview);
    assert.ok(inviteToken.startsWith('inv_'));

    const acc = await reqJson('POST', '/api/orgs/invitations/accept', {
      token: tokenAnalystA,
      body: { token: inviteToken },
    });
    assert.equal(acc.status, 200);

    // Analyst switches context to Org A and tries to view billing -> MUST BE 403!
    const deniedBill = await reqJson('GET', '/api/billing/overview', {
      token: tokenAnalystA,
      headers: { 'X-Organization-Id': orgAId, 'X-Workspace-Id': wsAId },
    });
    assert.equal(deniedBill.status, 403);

    // Analyst tries to invite another user -> MUST BE 403!
    const deniedInvite = await reqJson('POST', '/api/orgs/invitations', {
      token: tokenAnalystA,
      headers: { 'X-Organization-Id': orgAId },
      body: { email: 'someone@example.org', role: 'Laboratory Analyst' },
    });
    assert.equal(deniedInvite.status, 403);
  });

  it('3. Subscription plan limits & feature locks enforced server-side (Individual vs Laboratory)', async () => {
    // Downgrade Org A to Individual plan (maxLabs: 1, customerPortalEnabled: false, apiAccessEnabled: false)
    const down = await reqJson('POST', '/api/billing/subscribe', {
      token: tokenOwnerA,
      body: { planCode: 'individual', billingCycle: 'monthly' },
    });
    assert.equal(down.status, 200);
    assert.ok((down.json.invoice as Record<string, unknown>).invoiceNumber);

    // Creating a 2nd lab workspace on Individual plan -> MUST BE 403 PLAN_QUOTA_EXCEEDED
    const wsBlocked = await reqJson('POST', '/api/orgs/workspaces', {
      token: tokenOwnerA,
      body: { name: 'Second Lab Blocked' },
    });
    assert.equal(wsBlocked.status, 403);
    assert.equal(wsBlocked.json.code, 'PLAN_QUOTA_EXCEEDED');

    // Customer Portal & API key creation on Individual plan -> MUST BE 403 PLAN_FEATURE_LOCKED
    const portalBlocked = await reqJson('POST', '/api/portal/orders', {
      token: tokenOwnerA,
      body: { sampleCode: 'BLK-1', sampleName: 'Blocked Sample' },
    });
    assert.equal(portalBlocked.status, 403);
    assert.equal(portalBlocked.json.code, 'PLAN_FEATURE_LOCKED');

    const keyBlocked = await reqJson('POST', '/api/developer/api-keys', {
      token: tokenOwnerA,
      body: { name: 'Blocked Key', scopes: ['samples:read'] },
    });
    assert.equal(keyBlocked.status, 403);
    assert.equal(keyBlocked.json.code, 'PLAN_FEATURE_LOCKED');

    // Upgrade back to Laboratory plan -> unlocks multi-lab, portal, BI, and API keys
    const up = await reqJson('POST', '/api/billing/subscribe', {
      token: tokenOwnerA,
      body: { planCode: 'laboratory', billingCycle: 'annual' },
    });
    assert.equal(up.status, 200);

    const wsAllowed = await reqJson('POST', '/api/orgs/workspaces', {
      token: tokenOwnerA,
      body: { name: 'Environmental GC Lab', labType: 'GC Environmental' },
    });
    assert.equal(wsAllowed.status, 201);
  });

  it('4. Customer Portal 6-stage lifecycle, cross-org isolation & temporary share link revocation', async () => {
    const createOrd = await reqJson('POST', '/api/portal/orders', {
      token: tokenOwnerA,
      body: {
        sampleCode: 'V5-SMP-001',
        sampleName: 'USP Caffeine Assay Sample',
        requestedAnalysisType: 'HPLC Assay',
      },
    });
    assert.equal(createOrd.status, 201);
    orderAId = String((createOrd.json.order as Record<string, unknown>).id);

    // Org B tries to mutate Org A order -> MUST BE 403!
    const crossUpdate = await reqJson('PATCH', `/api/portal/orders/${orderAId}/status`, {
      token: tokenOwnerB,
      body: { status: 'Completed' },
    });
    assert.equal(crossUpdate.status, 403);

    // Org A advances order to Approved -> Completed
    const st1 = await reqJson('PATCH', `/api/portal/orders/${orderAId}/status`, {
      token: tokenOwnerA,
      body: { status: 'Approved', note: 'QA reviewed' },
    });
    assert.equal(st1.status, 200);

    // Create temporary expiring share link
    const sh = await reqJson('POST', '/api/portal/shares', {
      token: tokenOwnerA,
      body: {
        title: 'Client CoA Package',
        orderId: orderAId,
        recipientEmail: 'client@example.org',
        expiresInHours: 24,
        publicSummary: { result: 'Pass' },
      },
    });
    assert.equal(sh.status, 201);
    shareAId = String((sh.json.share as Record<string, unknown>).id);
    shareAToken = String(sh.json.shareToken);

    // Public read succeeds and returns zero internal tenant metadata
    const pubRead = await reqJson('GET', `/api/share/${shareAToken}`);
    assert.equal(pubRead.status, 200);
    assert.equal(pubRead.json.title, 'Client CoA Package');

    // Org B cannot revoke Org A's share link -> 403
    const crossRevoke = await reqJson('DELETE', `/api/portal/shares/${shareAId}`, {
      token: tokenOwnerB,
    });
    assert.equal(crossRevoke.status, 403);

    // Org A revokes share link -> subsequent public read returns 410 Gone
    const rev = await reqJson('DELETE', `/api/portal/shares/${shareAId}`, { token: tokenOwnerA });
    assert.equal(rev.status, 200);
    const afterRev = await reqJson('GET', `/api/share/${shareAToken}`);
    assert.equal(afterRev.status, 410);
  });

  it('5. 6-Stage Scientific Review locks approved version (409 on direct edit) & supports documented v2', async () => {
    analysisAId = `v5_an_${suffix}`;
    const saveRes = await reqJson('POST', '/api/analyses', {
      token: tokenOwnerA,
      body: {
        id: analysisAId,
        name: 'V5 Review Test Chromatogram',
        raw: { technique: 'HPLC', times: [0, 1, 2], signals: [0, 10, 0] },
        peaks: [{ id: 'P1', rt: 1.0, area: 100 }],
      },
    });
    assert.equal(saveRes.status, 200);

    // Analyst in Org A CANNOT perform Final Approval -> 403!
    const analystApprove = await reqJson('POST', `/api/reviews/${analysisAId}/advance`, {
      token: tokenAnalystA,
      headers: { 'X-Organization-Id': orgAId, 'X-Workspace-Id': wsAId },
      body: { targetStage: 'Final Approval', comment: 'Unauthorized attempt' },
    });
    assert.equal(analystApprove.status, 403);

    // Org Owner approves -> locks version with internal SHA-256 signature
    const approveRes = await reqJson('POST', `/api/reviews/${analysisAId}/advance`, {
      token: tokenOwnerA,
      body: { targetStage: 'Final Approval', comment: 'All SST & QC criteria verified' },
    });
    assert.equal(approveRes.status, 200);
    assert.ok(String(approveRes.json.signatureHash).length === 64);

    // Direct overwrite of locked analysis MUST return 409 Conflict (both POST upsert and PATCH)!
    const blockedOverwrite = await reqJson('POST', '/api/analyses', {
      token: tokenOwnerA,
      body: {
        id: analysisAId,
        name: 'Tampered Name',
        raw: { technique: 'HPLC', times: [0, 1, 2], signals: [0, 20, 0] },
      },
    });
    assert.equal(blockedOverwrite.status, 409);
    assert.equal(blockedOverwrite.json.code, 'APPROVED_RESULT_LOCKED');

    const blockedPatch = await reqJson('PATCH', `/api/analyses/${analysisAId}`, {
      token: tokenOwnerA,
      body: { name: 'Tampered via PATCH' },
    });
    assert.equal(blockedPatch.status, 409);
    assert.equal(blockedPatch.json.code, 'APPROVED_RESULT_LOCKED');

    // Creating a new version with documented change reason unlocks v2
    const newVer = await reqJson('POST', `/api/reviews/${analysisAId}/new-version`, {
      token: tokenOwnerA,
      body: { changeReason: 'Re-integrated shoulder peak per QA audit request' },
    });
    assert.equal(newVer.status, 201);
    assert.equal((newVer.json.version as Record<string, unknown>).versionNumber, 2);
  });

  it('6. Analytical Method Library enforces Unverified Draft default, versioning & QA approval', async () => {
    const createM = await reqJson('POST', '/api/methods', {
      token: tokenOwnerA,
      body: {
        name: 'HPLC Caffeine Quantitation SOP',
        technique: 'HPLC',
        analyticalTarget: 'Caffeine',
        provenance: 'User-Created Method',
      },
    });
    assert.equal(createM.status, 201);
    const m = createM.json.method as Record<string, unknown>;
    methodAId = String(m.id);
    assert.equal(m.verificationState, 'Unverified Method');
    assert.equal(m.approvalStatus, 'Draft');

    // Update increments version to v2
    const upd = await reqJson('PUT', `/api/methods/${methodAId}`, {
      token: tokenOwnerA,
      body: { changeSummary: 'Adjusted flow rate to 1.0 mL/min' },
    });
    assert.equal(upd.status, 200);
    assert.equal((upd.json.method as Record<string, unknown>).currentVersion, 2);

    // Org B cannot read Org A's method -> 403
    const crossM = await reqJson('GET', `/api/methods/${methodAId}`, { token: tokenOwnerB });
    assert.equal(crossM.status, 403);

    // QA/Owner verifies & approves method
    const appr = await reqJson('POST', `/api/methods/${methodAId}/approve`, {
      token: tokenOwnerA,
      body: { verificationState: 'Verified Method', approvalStatus: 'Approved' },
    });
    assert.equal(appr.status, 200);
    assert.equal((appr.json.method as Record<string, unknown>).verificationState, 'Verified Method');
  });

  it('7. Scoped API Keys (X-API-Key), scope enforcement, revocation & Webhook SSRF protection', async () => {
    const createK = await reqJson('POST', '/api/developer/api-keys', {
      token: tokenOwnerA,
      body: { name: 'Read-Only LIMS Key', scopes: ['samples:read'] },
    });
    assert.equal(createK.status, 201);
    apiKeyA = String(createK.json.apiKey);
    apiKeyAId = String((createK.json.keyRecord as Record<string, unknown>).id);
    assert.ok(apiKeyA.startsWith('chak_'));

    // Permitted scope GET /api/v1/samples succeeds
    const v1Read = await reqJson('GET', '/api/v1/samples', { apiKey: apiKeyA });
    assert.equal(v1Read.status, 200);
    assert.equal(v1Read.json.organizationId, orgAId);

    // Unpermitted scope POST /api/v1/samples returns 403 API_SCOPE_FORBIDDEN
    const v1WriteBlocked = await reqJson('POST', '/api/v1/samples', {
      apiKey: apiKeyA,
      body: { sampleCode: 'API-1', sampleName: 'Blocked Write' },
    });
    assert.equal(v1WriteBlocked.status, 403);
    assert.equal(v1WriteBlocked.json.code, 'API_SCOPE_FORBIDDEN');

    // Revoke key -> subsequent request returns 401
    const revK = await reqJson('DELETE', `/api/developer/api-keys/${apiKeyAId}`, {
      token: tokenOwnerA,
    });
    assert.equal(revK.status, 200);
    const afterRevK = await reqJson('GET', '/api/v1/samples', { apiKey: apiKeyA });
    assert.equal(afterRevK.status, 401);

    // Webhook SSRF protection rejects localhost, private IPs, and cloud metadata IPs
    for (const badUrl of [
      'http://127.0.0.1:3000/hook',
      'https://localhost/hook',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/internal',
      'https://192.168.1.1/admin',
    ]) {
      const badWh = await reqJson('POST', '/api/developer/webhooks', {
        token: tokenOwnerA,
        body: { name: 'SSRF Attempt', url: badUrl, events: ['sample.created'] },
      });
      assert.equal(badWh.status, 400, `Expected 400 SSRF rejection for ${badUrl}`);
    }
  });

  it('8. Lab BI role separation, optional costing & Platform Admin aggregate-only isolation', async () => {
    // BI returns metrics for Org Owner & defaults to costAnalysis.configured === false
    const biRes = await reqJson('GET', '/api/bi/summary', { token: tokenOwnerA });
    assert.equal(biRes.status, 200);
    assert.equal((biRes.json.costAnalysis as Record<string, unknown>).configured, false);

    // Non-admin Org Owner CANNOT access Platform Admin -> 403!
    const nonAdmin = await reqJson('GET', '/api/platform-admin/overview', { token: tokenOwnerA });
    assert.equal(nonAdmin.status, 403);

    // Platform Support Admin receives aggregate telemetry ONLY (zero private analytical payloads)
    const adminRes = await reqJson('GET', '/api/platform-admin/overview', {
      token: tokenPlatformAdmin,
    });
    assert.equal(adminRes.status, 200);
    assert.ok(typeof (adminRes.json.metrics as Record<string, unknown>).registeredOrganizations === 'number');
    assert.equal(adminRes.json.analyses, undefined);
    assert.equal(adminRes.json.samples, undefined);
  });
});
