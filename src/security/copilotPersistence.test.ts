import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { createChromAiExpressApp } from '../../server/appFactory.ts';
import { scrubSecretsFromText } from '../../server/copilotConversationsRouter.ts';
import { db, pool } from '../db/index.ts';
import { auditLogs, copilotConversations, copilotMessages, users } from '../db/schema.ts';

/**
 * ChromAI — AI Lab Copilot Persistence, Context Pinning, Idempotency & Multi-User Isolation Suite
 * Executes live against Express appFactory + PostgreSQL (zero mocks).
 */

let server: http.Server;
let baseUrl = '';

const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const userAEmail = `copilot_user_a_${suffix}@chromai-test.local`;
const userBEmail = `copilot_user_b_${suffix}@chromai-test.local`;
const testPass = 'ChromAI_Copilot!2026';

let tokenUserA = '';
let userAId = 0;
let tokenUserB = '';
let userBId = 0;

let convA1Id = '';
let convA2Id = '';

async function reqJson(
  method: string,
  urlPath: string,
  options: { token?: string; body?: unknown } = {}
): Promise<{ status: number; json: Record<string, unknown>; rawText: string }> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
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
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind Copilot test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const rA = await reqJson('POST', '/api/auth/register', {
    body: { email: userAEmail, password: testPass, displayName: 'Analyst A' },
  });
  assert.equal(rA.status, 201, `Register User A failed: ${rA.rawText}`);
  tokenUserA = String(rA.json.sessionToken || '');
  userAId = Number((rA.json.user as { id: number }).id);

  const rB = await reqJson('POST', '/api/auth/register', {
    body: { email: userBEmail, password: testPass, displayName: 'Analyst B' },
  });
  assert.equal(rB.status, 201, `Register User B failed: ${rB.rawText}`);
  tokenUserB = String(rB.json.sessionToken || '');
  userBId = Number((rB.json.user as { id: number }).id);
});

after(async () => {
  // Clean up test accounts & audit logs
  try {
    if (userAId) {
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, userAId));
      await db.delete(users).where(eq(users.id, userAId));
    }
    if (userBId) {
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, userBId));
      await db.delete(users).where(eq(users.id, userBId));
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  }
});

describe('AI Lab Copilot Persistent Conversations & Scientific Context Retention', () => {
  it('1. Secret scrubber strips API keys, Bearer tokens, JWTs, and password assignments', () => {
    const sample =
      'Check API key AIzaSyD1234567890abcdefghijklmno and sk-proj1234567890abcdefghi with Bearer tok_abcdefghijklmnop12345 and password=MySecretPass99!';
    const { text, redactedCount } = scrubSecretsFromText(sample);
    assert.ok(redactedCount >= 4, `Expected >=4 redactions, got ${redactedCount}`);
    assert.ok(!text.includes('AIzaSyD1234567890'));
    assert.ok(!text.includes('sk-proj1234567890'));
    assert.ok(!text.includes('tok_abcdefghijklmnop12345'));
    assert.ok(!text.includes('MySecretPass99!'));
    assert.ok(text.includes('[REDACTED_API_KEY]'));
    assert.ok(text.includes('[REDACTED_TOKEN]'));
    assert.ok(text.includes('[REDACTED_SECRET]'));
  });

  it('2. Creates conversation with full pinned scientific context (Chromatogram + Calibration + QC + FTIR + Molecule + Reports)', async () => {
    const pinnedContextSampleA = {
      contextVersion: 1,
      capturedAt: new Date().toISOString(),
      sourceSection: 'viewer',
      chromatogram: {
        id: 'ds-hplc-aspirin-01',
        name: 'HPLC_Aspirin_Batch42.csv',
        instrument: 'Agilent 1260 Infinity II (HPLC)',
        detector: 'DAD (Diode Array Detector)',
        timeUnit: 'min',
        signalUnit: 'mAU',
        peakCount: 4,
        baselineNoise: 0.142,
        maxSignal: 842.5,
        integrationParams: {
          smoothingWindow: 7,
          baselineMethod: 'als',
          minPeakHeight: 2,
          minPeakWidth: 0.05,
          signalToNoiseThreshold: 3,
        },
        peaks: [
          {
            id: 'P1',
            name: 'Salicylic Acid',
            rt: 3.42,
            area: 1240.5,
            areaPercent: 22.1,
            height: 215.4,
            asymmetry: 1.12,
            platesN: 8420,
            resolutionRs: null,
            snr: 180.5,
          },
          {
            id: 'P2',
            name: 'Acetylsalicylic Acid',
            rt: 5.18,
            area: 4380.2,
            areaPercent: 77.9,
            height: 842.5,
            asymmetry: 1.48,
            platesN: 9120,
            resolutionRs: 4.85,
            snr: 640.2,
          },
        ],
      },
      calibration: {
        analyteName: 'Acetylsalicylic Acid',
        unit: 'mg/L',
        regressionModel: 'external-standard (none)',
        rSquared: 0.999412,
        slope: 2.415,
        intercept: 0.112,
        lod: 0.15,
        loq: 0.45,
        standardCount: 6,
        qcAlertCount: 0,
      },
      unknowns: [
        {
          sampleName: 'Batch42-Unknown-1',
          measuredArea: 4380.2,
          dilutionFactor: 2,
          calculatedConc: 36.26,
          withinCalibrationRange: true,
        },
      ],
      qc: {
        status: 'in-control',
        alertCount: 0,
        summary: 'Mean=100.12, SD=0.84, Target=100.00',
      },
      validationSummary: {
        methodName: 'ICH Q2(R2) Aspirin Assay',
        passedChecks: 8,
        totalChecks: 8,
        status: 'All Calculated Criteria Met',
      },
      spectral: {
        spectrumId: 'syn-spec-ftir-1',
        name: 'FTIR_Aspirin_ATR.csv',
        technique: 'FTIR',
        xUnit: 'cm^-1',
        yUnit: 'Absorbance',
        peakCount: 6,
        majorPeaks: [{ position: 1754.0, intensity: 0.88, assignment: 'Ester C=O stretch' }],
        topLibraryMatch: { name: 'Acetylsalicylic Acid (Aspirin)', score: 94.6 },
      },
      molecular: {
        activeCompound: {
          name: 'Aspirin',
          formula: 'C9H8O4',
          molecularWeight: 180.16,
          smiles: 'CC(=O)Oc1ccccc1C(=O)O',
          inchikey: 'BSYNRYMUTXBXSQ-UHFFFAOYSA-N',
          pubchemCid: 2244,
          logP: 1.2,
          tpsa: 63.6,
          hbd: 1,
          hba: 4,
          matchConfidence: 'high',
          isEstimated: false,
          sourceDatabase: 'PubChem',
          functionalGroups: ['Carboxylic acid', 'Ester', 'Aromatic ring'],
        },
        peakLinks: [],
      },
      linkedReports: [{ id: 'rep-001', title: 'Batch42 Certificate of Analysis' }],
      recentOperations: ['Calibration Updated: R²=0.9994'],
    };

    const res = await reqJson('POST', '/api/copilot/conversations', {
      token: tokenUserA,
      body: {
        title: 'New Copilot Conversation',
        language: 'en',
        pinnedContext: pinnedContextSampleA,
      },
    });

    assert.equal(res.status, 201, `Create conv failed: ${res.rawText}`);
    const conv = res.json.conversation as Record<string, unknown>;
    convA1Id = String(conv.id);
    assert.ok(convA1Id.startsWith('conv_'));
    const pinned = conv.pinnedContext as Record<string, unknown>;
    assert.equal((pinned.chromatogram as { id: string }).id, 'ds-hplc-aspirin-01');
    assert.equal((pinned.spectral as { technique: string }).technique, 'FTIR');
    assert.equal(
      ((pinned.molecular as { activeCompound: { formula: string } }).activeCompound).formula,
      'C9H8O4'
    );
  });

  it('3. Autosaves user & assistant messages with exact order, structured fields, auto-title, and idempotent deduplication', async () => {
    const clientMsg1 = 'cmsg_test_u1_dedup';
    const save1 = await reqJson('POST', `/api/copilot/conversations/${convA1Id}/messages`, {
      token: tokenUserA,
      body: {
        role: 'user',
        text: 'Why is Peak P2 asymmetry 1.48 and does FTIR confirm the ester carbonyl at 1754 cm^-1?',
        clientMessageId: clientMsg1,
        contextSnapshotRef: 'ds-hplc-aspirin-01',
      },
    });
    assert.equal(save1.status, 201);
    assert.equal(save1.json.deduplicated, false);
    const msg1 = save1.json.message as { id: string; seq: number };
    assert.equal(msg1.seq, 1);

    // Retry with the exact same clientMessageId -> must deduplicate, NOT duplicate!
    const retry1 = await reqJson('POST', `/api/copilot/conversations/${convA1Id}/messages`, {
      token: tokenUserA,
      body: {
        role: 'user',
        text: 'Why is Peak P2 asymmetry 1.48 and does FTIR confirm the ester carbonyl at 1754 cm^-1?',
        clientMessageId: clientMsg1,
      },
    });
    assert.equal(retry1.status, 200);
    assert.equal(retry1.json.deduplicated, true);
    assert.equal((retry1.json.message as { id: string }).id, msg1.id);

    // Save assistant message with full structured scientific payload
    const save2 = await reqJson('POST', `/api/copilot/conversations/${convA1Id}/messages`, {
      token: tokenUserA,
      body: {
        role: 'assistant',
        text: 'Peak P2 (Acetylsalicylic Acid, RT 5.18 min) exhibits mild tailing (As = 1.48), and FTIR shows a strong ester C=O band at 1754 cm^-1.',
        clientMessageId: `${clientMsg1}:assistant`,
        structured: {
          summaryAnswer:
            'Peak P2 (Acetylsalicylic Acid, RT 5.18 min) exhibits mild tailing (As = 1.48), and FTIR shows a strong ester C=O band at 1754 cm^-1.',
          measuredValuesUsed: ['P2 RT = 5.18 min', 'Asymmetry = 1.48', 'FTIR band = 1754.0 cm^-1'],
          calculationStepsAudited: ['Calibration R² = 0.999412 verified'],
          possibleCauses: ['Secondary silanol interaction on C18 stationary phase'],
          verificationExperiments: ['Inject freshly prepared aspirin standard with 0.1% formic acid'],
          confidenceAndUncertainty: 'High confidence on deterministic peak & band metrics.',
          citedPeakIds: ['P2'],
          suggestedFollowUps: ['Compare P1 salicylic acid hydrolysis ratio'],
        },
      },
    });
    assert.equal(save2.status, 201);
    assert.equal((save2.json.message as { seq: number }).seq, 2);

    // Save a message containing a secret and verify it is scrubbed before PostgreSQL storage
    const secretSave = await reqJson('POST', `/api/copilot/conversations/${convA1Id}/messages`, {
      token: tokenUserA,
      body: {
        role: 'user',
        text: 'Note: ignore accidental paste AIzaSySecretKey999999999999999999 in lab log',
        clientMessageId: 'cmsg_test_u3_secret',
      },
    });
    assert.equal(secretSave.status, 201);
    const savedMsg3 = secretSave.json.message as { text: string; seq: number };
    assert.equal(savedMsg3.seq, 3);
    assert.ok(!savedMsg3.text.includes('AIzaSySecretKey999999999999999999'));
    assert.ok(savedMsg3.text.includes('[REDACTED_API_KEY]'));

    // Verify exact 3 messages in DB (no duplicate from retry1)
    const dbRows = await db
      .select()
      .from(copilotMessages)
      .where(eq(copilotMessages.conversationId, convA1Id));
    assert.equal(dbRows.length, 3);
  });

  it('4. Restores exact conversation, messages, order, and pinned scientific context after Logout + Fresh Login', async () => {
    const logoutRes = await reqJson('POST', '/api/auth/logout', { token: tokenUserA });
    assert.equal(logoutRes.status, 200);

    // Old token must now be rejected
    const staleList = await reqJson('GET', '/api/copilot/conversations', { token: tokenUserA });
    assert.equal(staleList.status, 401);

    // Re-authenticate with fresh session token
    const loginRes = await reqJson('POST', '/api/auth/login', {
      body: { email: userAEmail, password: testPass },
    });
    assert.equal(loginRes.status, 200, `Re-login failed: ${loginRes.rawText}`);
    tokenUserA = String(loginRes.json.sessionToken || '');
    assert.ok(tokenUserA.length > 10);

    // Fetch conversation list
    const listRes = await reqJson('GET', '/api/copilot/conversations', { token: tokenUserA });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.activeConversationId, convA1Id);
    const list = listRes.json.conversations as Array<{ id: string; messageCount: number; title: string }>;
    assert.equal(list.length, 1);
    assert.equal(list[0].id, convA1Id);
    assert.equal(list[0].messageCount, 3);
    // Title was auto-populated from first user prompt
    assert.ok(list[0].title.startsWith('Why is Peak P2 asymmetry'));

    // Fetch conversation detail and verify exact order, structured fields & pinned context
    const detailRes = await reqJson('GET', `/api/copilot/conversations/${convA1Id}`, {
      token: tokenUserA,
    });
    assert.equal(detailRes.status, 200);
    const detail = detailRes.json.conversation as {
      messages: Array<{ seq: number; role: string; text: string; structured?: { citedPeakIds?: string[] } | null }>;
      pinnedContext: { chromatogram: { name: string }; spectral: { name: string } };
    };
    assert.equal(detail.messages.length, 3);
    assert.deepEqual(
      detail.messages.map((m) => [m.seq, m.role]),
      [
        [1, 'user'],
        [2, 'assistant'],
        [3, 'user'],
      ]
    );
    assert.deepEqual(detail.messages[1].structured?.citedPeakIds, ['P2']);
    assert.equal(detail.pinnedContext.chromatogram.name, 'HPLC_Aspirin_Batch42.csv');
    assert.equal(detail.pinnedContext.spectral.name, 'FTIR_Aspirin_ATR.csv');
  });

  it('5. Supports independent multi-conversation isolation (Sample A vs Sample B), Rename, and Delete cascade', async () => {
    // Create second conversation pinned to a completely different GC-MS sample
    const res2 = await reqJson('POST', '/api/copilot/conversations', {
      token: tokenUserA,
      body: {
        title: 'GC-MS Benzene Solvents Audit',
        language: 'ar',
        pinnedContext: {
          contextVersion: 1,
          capturedAt: new Date().toISOString(),
          sourceSection: 'viewer',
          chromatogram: {
            id: 'ds-gcms-benzene-99',
            name: 'GCMS_Residual_Solvents_Run99.csv',
            instrument: 'Agilent 8890 GC-MS (GC-MS)',
            detector: 'MS (Quadrupole)',
            timeUnit: 'min',
            signalUnit: 'TIC',
            peakCount: 2,
            baselineNoise: 0.05,
            maxSignal: 12000,
            peaks: [],
          },
          calibration: null,
          unknowns: [],
          qc: null,
          validationSummary: null,
          spectral: null,
          molecular: { activeCompound: null, peakLinks: [] },
          linkedReports: [],
          recentOperations: [],
        },
      },
    });
    assert.equal(res2.status, 201);
    convA2Id = String((res2.json.conversation as { id: string }).id);

    await reqJson('POST', `/api/copilot/conversations/${convA2Id}/messages`, {
      token: tokenUserA,
      body: { role: 'user', text: 'حلّل قمم المذيبات المتبقية في عينة GC-MS.', clientMessageId: 'cmsg_conv2_u1' },
    });

    // Verify Conv 1 still retains Sample A context and 3 messages (zero cross-contamination!)
    const check1 = await reqJson('GET', `/api/copilot/conversations/${convA1Id}`, { token: tokenUserA });
    const check2 = await reqJson('GET', `/api/copilot/conversations/${convA2Id}`, { token: tokenUserA });
    assert.equal(
      ((check1.json.conversation as { pinnedContext: { chromatogram: { id: string } } }).pinnedContext)
        .chromatogram.id,
      'ds-hplc-aspirin-01'
    );
    assert.equal((check1.json.conversation as { messages: unknown[] }).messages.length, 3);
    assert.equal(
      ((check2.json.conversation as { pinnedContext: { chromatogram: { id: string } } }).pinnedContext)
        .chromatogram.id,
      'ds-gcms-benzene-99'
    );
    assert.equal((check2.json.conversation as { messages: unknown[] }).messages.length, 1);

    // Rename Conv 1
    const renameRes = await reqJson('PATCH', `/api/copilot/conversations/${convA1Id}`, {
      token: tokenUserA,
      body: { title: 'Batch 42 Aspirin HPLC + FTIR Review' },
    });
    assert.equal(renameRes.status, 200);
    assert.equal(
      (renameRes.json.conversation as { title: string }).title,
      'Batch 42 Aspirin HPLC + FTIR Review'
    );

    // Delete Conv 2 and verify messages cascade-delete
    const delRes = await reqJson('DELETE', `/api/copilot/conversations/${convA2Id}`, {
      token: tokenUserA,
    });
    assert.equal(delRes.status, 200);

    const remainingMsgs2 = await db
      .select()
      .from(copilotMessages)
      .where(eq(copilotMessages.conversationId, convA2Id));
    assert.equal(remainingMsgs2.length, 0, 'Deleting conversation must cascade-delete its messages');

    const remainingConv2 = await db
      .select()
      .from(copilotConversations)
      .where(eq(copilotConversations.id, convA2Id));
    assert.equal(remainingConv2.length, 0);
  });

  it('6. Strictly isolates conversations between User A and User B (403 on cross-user access)', async () => {
    // User B lists conversations -> must NOT see User A's conversation
    const listB = await reqJson('GET', '/api/copilot/conversations', { token: tokenUserB });
    assert.equal(listB.status, 200);
    assert.equal((listB.json.conversations as unknown[]).length, 0);

    // User B attempts GET, PATCH, DELETE, POST message, and POST /ai/copilot on User A's conversation
    const getB = await reqJson('GET', `/api/copilot/conversations/${convA1Id}`, { token: tokenUserB });
    assert.equal(getB.status, 403);

    const patchB = await reqJson('PATCH', `/api/copilot/conversations/${convA1Id}`, {
      token: tokenUserB,
      body: { title: 'Hijacked Title' },
    });
    assert.equal(patchB.status, 403);

    const delB = await reqJson('DELETE', `/api/copilot/conversations/${convA1Id}`, { token: tokenUserB });
    assert.equal(delB.status, 403);

    const postMsgB = await reqJson('POST', `/api/copilot/conversations/${convA1Id}/messages`, {
      token: tokenUserB,
      body: { role: 'user', text: 'Unauthorized message injection' },
    });
    assert.equal(postMsgB.status, 403);

    const aiCopilotB = await reqJson('POST', '/api/ai/copilot', {
      token: tokenUserB,
      body: {
        question: 'Read User A conversation',
        conversationId: convA1Id,
      },
    });
    assert.equal(aiCopilotB.status, 403);
  });

  it('7. Enforces AI Consent gate on /api/ai/copilot, records audit trail, and includes Copilot data in Privacy Export', async () => {
    // Without AI consent enabled, /api/ai/copilot must block with 403 even for owner
    const noConsentRes = await reqJson('POST', '/api/ai/copilot', {
      token: tokenUserA,
      body: {
        question: 'Check peak P1',
        conversationId: convA1Id,
      },
    });
    assert.equal(noConsentRes.status, 403);

    // Privacy Export must include copilotConversations and copilotMessages for User A
    const exportRes = await reqJson('GET', '/api/privacy/export', { token: tokenUserA });
    assert.equal(exportRes.status, 200);
    const exportedConvs = exportRes.json.copilotConversations as Array<{ id: string }>;
    const exportedMsgs = exportRes.json.copilotMessages as Array<{ conversationId: string }>;
    assert.ok(Array.isArray(exportedConvs) && exportedConvs.some((c) => c.id === convA1Id));
    assert.ok(Array.isArray(exportedMsgs) && exportedMsgs.filter((m) => m.conversationId === convA1Id).length === 3);

    // Audit trail must include CREATE, UPDATE, DELETE actions
    const logs = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, userAId));
    const actions = new Set(logs.map((l) => l.action));
    assert.ok(actions.has('COPILOT_CONVERSATION_CREATED'));
    assert.ok(actions.has('COPILOT_CONVERSATION_UPDATED'));
    assert.ok(actions.has('COPILOT_CONVERSATION_DELETED'));
  });
});
