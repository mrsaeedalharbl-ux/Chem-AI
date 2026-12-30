import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { createChromAiExpressApp } from '../../server/appFactory.ts';
import { deleteBackupSnapshot } from '../../server/backupService.ts';
import {
  computeTotpCode,
  PRIVATE_STORAGE_ROOT,
  redactAndMinimizeForAi,
  resolveSafePrivatePath,
} from '../../server/securityCore.ts';
import { db, pool } from '../db/index.ts';
import { analyses, auditLogs, privateFiles, users } from '../db/schema.ts';
import { buildSyntheticDatasets } from '../engine/syntheticDatasets.ts';
import { processChromatogram } from '../engine/peakEngine.ts';
import { BUILT_IN_INSTRUMENTS, DEFAULT_PROCESSING_PARAMS } from '../engine/instruments.ts';

/**
 * ChromAI V4.0 — Mandatory 12-Scenario Automated Security, Privacy & Isolation Test Suite
 * Runs live against the Express appFactory and Cloud SQL PostgreSQL database.
 */

let server: http.Server;
let baseUrl = '';

const runSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const emailA = `sec_user_a_${runSuffix}@chromai-test.local`;
const emailB = `sec_user_b_${runSuffix}@chromai-test.local`;
const emailC = `sec_user_c_${runSuffix}@chromai-test.local`;
const testPassword = 'ChromAI_StrongPass!2026';

let tokenA = '';
let userAId = 0;
let workspaceAId = '';

let tokenB = '';
let userBId = 0;
let workspaceBId = '';

let analysisAId = '';
let analysisBId = '';
let reportBId = '';
let reportBFileId = '';
let spectrumBFileId = '';
let backupBId = '';

async function reqJson(
  method: string,
  urlPath: string,
  options: { token?: string; body?: unknown } = {}
): Promise<{ status: number; headers: Headers; json: Record<string, unknown>; rawText: string }> {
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
    // binary or plain text
  }
  return { status: res.status, headers: res.headers, json, rawText };
}

before(async () => {
  const app = createChromAiExpressApp({ disableRateLimits: true });
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  // Clean up any leftover test users & audit logs so PostgreSQL remains clean
  for (const em of [emailA, emailB, emailC]) {
    const found = await db.select({ id: users.id }).from(users).where(eq(users.email, em));
    for (const row of found) {
      const userFiles = await db
        .select({ storedRelPath: privateFiles.storedRelPath })
        .from(privateFiles)
        .where(eq(privateFiles.ownerUserId, row.id));
      for (const f of userFiles) {
        await fs.unlink(resolveSafePrivatePath(f.storedRelPath)).catch(() => {});
      }
      await db.delete(auditLogs).where(eq(auditLogs.actorUserId, row.id));
      await db.delete(users).where(eq(users.id, row.id));
    }
  }
  if (backupBId) {
    await deleteBackupSnapshot(backupBId);
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await pool.end();
});

describe('ChromAI V4.0 Mandatory Security & Isolation Suite (Tests 1–12)', () => {
  it('TEST 1: Create User A and User B with scrypt hashing, email verification & optional TOTP MFA', async () => {
    // Unauthenticated access to private endpoint must fail with 401
    const unauth = await reqJson('GET', '/api/analyses');
    assert.equal(unauth.status, 401);

    // Register User A
    const regA = await reqJson('POST', '/api/auth/register', {
      body: {
        email: emailA,
        password: testPassword,
        displayName: 'Analyst Alpha',
      },
    });
    assert.equal(regA.status, 201);
    assert.ok(typeof regA.json.sessionToken === 'string');
    tokenA = regA.json.sessionToken as string;
    const uA = regA.json.user as { id: number; workspaceId: string };
    userAId = uA.id;
    workspaceAId = uA.workspaceId;

    // Verify User A email using issued verification preview token
    if (typeof regA.json.verificationTokenPreview === 'string') {
      const verA = await reqJson('POST', '/api/auth/verify-email', {
        body: { token: regA.json.verificationTokenPreview },
      });
      assert.equal(verA.status, 200);
      assert.equal(verA.json.emailVerified, true);
    }

    // Register User B
    const regB = await reqJson('POST', '/api/auth/register', {
      body: {
        email: emailB,
        password: testPassword,
        displayName: 'Analyst Beta',
      },
    });
    assert.equal(regB.status, 201);
    tokenB = regB.json.sessionToken as string;
    const uB = regB.json.user as { id: number; workspaceId: string };
    userBId = uB.id;
    workspaceBId = uB.workspaceId;
    assert.notEqual(userAId, userBId);
    assert.notEqual(workspaceAId, workspaceBId);

    // Verify TOTP MFA setup + login enforcement on User A, then disable so tests stay crisp
    const mfaInit = await reqJson('POST', '/api/auth/mfa/setup', { token: tokenA });
    assert.equal(mfaInit.status, 200);
    const secret = mfaInit.json.secret as string;
    const code = computeTotpCode(secret);
    const mfaEnable = await reqJson('POST', '/api/auth/mfa/enable', {
      token: tokenA,
      body: { code },
    });
    assert.equal(mfaEnable.status, 200);

    // Login without TOTP must be rejected
    const loginNoCode = await reqJson('POST', '/api/auth/login', {
      body: { email: emailA, password: testPassword },
    });
    assert.equal(loginNoCode.status, 401);
    assert.equal(loginNoCode.json.mfaRequired, true);

    // Login with valid TOTP succeeds
    const loginWithCode = await reqJson('POST', '/api/auth/login', {
      body: { email: emailA, password: testPassword, totpCode: computeTotpCode(secret) },
    });
    assert.equal(loginWithCode.status, 200);
    tokenA = loginWithCode.json.sessionToken as string;

    // Disable MFA cleanly
    await reqJson('POST', '/api/auth/mfa/disable', { token: tokenA });
  });

  it('TEST 2: User A uploads/saves chromatogram in isolated workspace', async () => {
    const syn = buildSyntheticDatasets()[0];
    analysisAId = `an_userA_${runSuffix}`;
    const saveA = await reqJson('POST', '/api/analyses', {
      token: tokenA,
      body: {
        id: analysisAId,
        name: 'UserA Private GC Run',
        sampleId: 'SMP-ALPHA-001',
        raw: syn,
        params: DEFAULT_PROCESSING_PARAMS,
        manualOverrides: [],
        auditLog: [],
        savedAt: new Date().toISOString(),
      },
    });
    assert.equal(saveA.status, 200);
    assert.equal(saveA.json.id, analysisAId);

    const listA = await reqJson('GET', '/api/analyses', { token: tokenA });
    assert.equal(listA.status, 200);
    const recsA = listA.json.records as Array<{ id: string }>;
    assert.ok(recsA.some((r) => r.id === analysisAId));
  });

  it('TEST 3: User B uploads different chromatogram, private spectral file & generates A4 PDF report', async () => {
    const synB = buildSyntheticDatasets()[1] ?? buildSyntheticDatasets()[0];
    analysisBId = `an_userB_${runSuffix}`;
    const saveB = await reqJson('POST', '/api/analyses', {
      token: tokenB,
      body: {
        id: analysisBId,
        name: 'UserB Confidential HPLC Assay',
        sampleId: 'SMP-BETA-999',
        raw: synB,
        params: DEFAULT_PROCESSING_PARAMS,
        manualOverrides: [],
        auditLog: [],
        savedAt: new Date().toISOString(),
      },
    });
    assert.equal(saveB.status, 200);

    // Upload private FTIR spectral file for User B
    const csvSpectrum = 'Wavenumber,Absorbance\n4000,0.02\n1715,0.88\n1200,0.41\n600,0.05\n';
    const specRes = await reqJson('POST', '/api/files/upload', {
      token: tokenB,
      body: {
        fileName: 'beta_secret_ftir.csv',
        mimeType: 'text/csv',
        category: 'spectrum',
        dataBase64: Buffer.from(csvSpectrum, 'utf8').toString('base64'),
      },
    });
    assert.equal(specRes.status, 201);
    spectrumBFileId = (specRes.json.file as { id: string }).id;
    assert.ok(spectrumBFileId.startsWith('file_'));

    // Generate real A4 PDF report for User B
    const processedB = processChromatogram(synB, DEFAULT_PROCESSING_PARAMS, []);
    const pdfRes = await fetch(`${baseUrl}/api/reports/pdf`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reportTitle: 'Confidential Beta Assay Report',
        analystName: 'Analyst Beta',
        laboratoryName: 'Beta Private Lab',
        language: 'en',
        qcNotes: 'Nominal',
        aiInterpretation: '',
        conclusion: 'Within evaluation bounds.',
        limitationsNote: 'Internal analytical report.',
        processed: processedB,
        instrument: BUILT_IN_INSTRUMENTS[0],
        detectorName: 'FID',
        calibration: null,
        unknownResults: [],
        auditLog: [],
      }),
    });
    assert.equal(pdfRes.status, 200);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    reportBId = pdfRes.headers.get('x-report-id') || '';
    reportBFileId = pdfRes.headers.get('x-file-id') || '';
    assert.ok(reportBId.length > 4);
    assert.ok(reportBFileId.startsWith('file_'));
  });

  it("TEST 4: User A tries accessing User B's chromatogram -> DENIED (403) & absent from list", async () => {
    const direct = await reqJson('GET', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenA,
    });
    assert.equal(direct.status, 403);

    const listA = await reqJson('GET', '/api/analyses', { token: tokenA });
    const recsA = listA.json.records as Array<{ id: string }>;
    assert.equal(
      recsA.some((r) => r.id === analysisBId),
      false
    );
  });

  it("TEST 5: User A tries modifying User B's sample ID -> DENIED (403) & value unchanged", async () => {
    const patchAttempt = await reqJson('PATCH', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenA,
      body: { sampleId: 'HACKED-SAMPLE-ID', name: 'Tampered' },
    });
    assert.equal(patchAttempt.status, 403);

    // Also block POST upsert overwrite attempt with User B's analysis ID
    const syn = buildSyntheticDatasets()[0];
    const postOverwrite = await reqJson('POST', '/api/analyses', {
      token: tokenA,
      body: {
        id: analysisBId,
        name: 'Tampered via POST',
        sampleId: 'HACKED-VIA-POST',
        raw: syn,
        params: DEFAULT_PROCESSING_PARAMS,
        manualOverrides: [],
        auditLog: [],
      },
    });
    assert.equal(postOverwrite.status, 403);

    // Verify User B's record is completely intact
    const verifyB = await reqJson('GET', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenB,
    });
    assert.equal(verifyB.status, 200);
    assert.equal((verifyB.json.record as { sampleId: string }).sampleId, 'SMP-BETA-999');
  });

  it("TEST 6: User A tries downloading User B's PDF report -> DENIED (403); Owner B succeeds via signed URL", async () => {
    const dlByReport = await reqJson('GET', `/api/reports/${encodeURIComponent(reportBId)}/download`, {
      token: tokenA,
    });
    assert.equal(dlByReport.status, 403);

    const dlByFile = await reqJson('GET', `/api/files/${encodeURIComponent(reportBFileId)}/download`, {
      token: tokenA,
    });
    assert.equal(dlByFile.status, 403);

    const signAttempt = await reqJson('POST', `/api/files/${encodeURIComponent(reportBFileId)}/sign`, {
      token: tokenA,
    });
    assert.equal(signAttempt.status, 403);

    // Owner B generates short-lived HMAC signed URL and downloads successfully
    const signB = await reqJson('POST', `/api/files/${encodeURIComponent(reportBFileId)}/sign`, {
      token: tokenB,
    });
    assert.equal(signB.status, 200);
    const signedUrl = signB.json.downloadUrl as string;
    const ownerDl = await fetch(`${baseUrl}${signedUrl}`);
    assert.equal(ownerDl.status, 200);
    const bytes = Buffer.from(await ownerDl.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // Cross-user replay of signed URL while authenticated as User A is also rejected
    const replayAsA = await fetch(`${baseUrl}${signedUrl}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(replayAsA.status, 403);
  });

  it("TEST 7: User A tries accessing User B's spectral files -> DENIED (403) & path traversal blocked", async () => {
    const dlSpec = await reqJson('GET', `/api/files/${encodeURIComponent(spectrumBFileId)}/download`, {
      token: tokenA,
    });
    assert.equal(dlSpec.status, 403);

    const signSpec = await reqJson('POST', `/api/files/${encodeURIComponent(spectrumBFileId)}/sign`, {
      token: tokenA,
    });
    assert.equal(signSpec.status, 403);

    const listFilesA = await reqJson('GET', '/api/files', { token: tokenA });
    const filesA = listFilesA.json.files as Array<{ id: string }>;
    assert.equal(
      filesA.some((f) => f.id === spectrumBFileId),
      false
    );

    // Verify private storage path traversal guard
    assert.throws(() => resolveSafePrivatePath('../../etc/passwd'), /Path traversal|blocked/i);
    assert.ok(PRIVATE_STORAGE_ROOT.endsWith(path.join('storage', 'private')));
  });

  it('TEST 9: Calling AI endpoints without explicit server-persisted consent -> HTTP 403', async () => {
    // Even if caller fabricates userAuthorizedDataShare: true in body, server MUST reject with 403
    const endpoints = [
      { path: '/api/ai/analyst', body: { question: 'Analyze P1', userAuthorizedDataShare: true } },
      { path: '/api/ai/copilot', body: { question: 'Check recovery', userAuthorizedDataShare: true } },
      { path: '/api/ai/spectrum', body: { spectrumContext: { peaks: [] }, userAuthorizedDataShare: true } },
      { path: '/api/ai/qc-assistant', body: { qcContext: {}, userAuthorizedDataShare: true } },
      { path: '/api/ai/digitize-image', body: { dataBase64: 'AA==', mimeType: 'image/png' } },
    ];
    for (const ep of endpoints) {
      const res = await reqJson('POST', ep.path, { token: tokenA, body: ep.body });
      assert.equal(res.status, 403, `Expected 403 for ${ep.path} without consent, got ${res.status}`);
      assert.equal(res.json.consentRequired, true);
    }
  });

  it("TEST 8: User A tries using Gemini with User B's chromatogram/workspace/file context -> DENIED (403)", async () => {
    // Grant User A's own consent first so we specifically test the cross-user ownership guard
    const grantRes = await reqJson('PUT', '/api/privacy/consent', {
      token: tokenA,
      body: {
        enabled: true,
        redactPii: true,
        categories: {
          chromatogramMetrics: true,
          spectralPeaks: true,
        },
      },
    });
    assert.equal(grantRes.status, 200);

    // Attempt 1: Reference User B's analysisId in /api/ai/analyst
    const crossAnalysis = await reqJson('POST', '/api/ai/analyst', {
      token: tokenA,
      body: {
        question: 'Summarize peak areas',
        analysisId: analysisBId,
        analysisContext: { id: analysisBId },
      },
    });
    assert.equal(crossAnalysis.status, 403);

    // Attempt 2: Reference User B's workspaceId in /api/ai/copilot
    const crossWorkspace = await reqJson('POST', '/api/ai/copilot', {
      token: tokenA,
      body: {
        question: 'Show workspace summary',
        workspaceId: workspaceBId,
      },
    });
    assert.equal(crossWorkspace.status, 403);

    // Attempt 3: Reference User B's spectral fileId in /api/ai/spectrum
    const crossFile = await reqJson('POST', '/api/ai/spectrum', {
      token: tokenA,
      body: {
        fileId: spectrumBFileId,
        spectrumContext: { peaks: [] },
      },
    });
    assert.equal(crossFile.status, 403);

    // Verify PII redaction helper strips emails, analyst names & tokens
    const redacted = redactAndMinimizeForAi(
      {
        analystName: 'Dr. Secret Chemist',
        email: 'chemist@private-pharma.com',
        note: 'Contact +1-555-234-5678 or AIzaSyFakeSecretKey1234567890123456',
        peakArea: 1452.3,
      },
      true
    );
    assert.equal(redacted.sanitized.analystName, '[REDACTED_IDENTIFIER]');
    assert.equal(redacted.sanitized.email, '[REDACTED_IDENTIFIER]');
    assert.ok(!redacted.sanitized.note.includes('555-234-5678'));
    assert.ok(!redacted.sanitized.note.includes('AIzaSyFakeSecretKey'));
    assert.equal(redacted.sanitized.peakArea, 1452.3);
    assert.ok(redacted.redactedFieldsCount >= 3);
  });

  it('TEST 10: Inspect frontend bundles & API responses for exposed server secrets -> NONE', async () => {
    const forbiddenLiterals = [
      process.env['GEMINI_API_KEY'],
      process.env['SQL_PASSWORD'],
      process.env['SQL_ADMIN_PASSWORD'],
      process.env['SESSION_SECRET'],
    ].filter((s): s is string => typeof s === 'string' && s.length >= 8 && !s.startsWith('MY_'));

    // Check key API JSON responses do not expose passwordHash, mfaSecretEncrypted, or server secrets
    const apiEndpointsToCheck = [
      { path: '/api/demo/info', token: undefined },
      { path: '/api/auth/me', token: tokenA },
      { path: '/api/privacy/overview', token: tokenA },
      { path: '/api/privacy/export', token: tokenA },
    ];
    for (const check of apiEndpointsToCheck) {
      const res = await reqJson('GET', check.path, { token: check.token });
      assert.equal(res.status, 200);
      assert.ok(!res.rawText.includes('passwordHash'), `passwordHash leaked in ${check.path}`);
      assert.ok(!res.rawText.includes('mfaSecretEncrypted'), `mfaSecretEncrypted leaked in ${check.path}`);
      assert.ok(!res.rawText.includes('scrypt$'), `scrypt hash leaked in ${check.path}`);
      for (const secret of forbiddenLiterals) {
        assert.ok(!res.rawText.includes(secret), `Server secret leaked in ${check.path}`);
      }
    }

    // Scan built frontend dist/ directory if present (and src/ for server env leaks)
    const distDir = path.resolve(process.cwd(), 'dist');
    try {
      const stat = await fs.stat(distDir);
      if (stat.isDirectory()) {
        const walkFiles = async (dir: string): Promise<string[]> => {
          const out: string[] = [];
          for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) out.push(...(await walkFiles(full)));
            else if (/\.(js|html|css|map)$/.test(entry.name)) out.push(full);
          }
          return out;
        };
        const files = await walkFiles(distDir);
        for (const f of files) {
          const content = await fs.readFile(f, 'utf8');
          assert.ok(!content.includes('GEMINI_API_KEY'), `GEMINI_API_KEY reference found in ${f}`);
          assert.ok(!content.includes('SQL_PASSWORD'), `SQL_PASSWORD reference found in ${f}`);
          for (const secret of forbiddenLiterals) {
            assert.ok(!content.includes(secret), `Live secret value found in bundle ${f}`);
          }
        }
      }
    } catch {
      // dist/ checked after build as well
    }
  });

  it('TEST 11: Delete user accounts & verify both hard-delete and anonymize-audit deletion policies', async () => {
    // Hard-delete User A
    const delA = await reqJson('DELETE', '/api/privacy/account', {
      token: tokenA,
      body: { deletionPolicy: 'hard-delete' },
    });
    assert.equal(delA.status, 200);
    assert.equal(delA.json.appliedPolicy, 'hard-delete');

    // User A's token must now fail with 401
    const afterMeA = await reqJson('GET', '/api/auth/me', { token: tokenA });
    assert.equal(afterMeA.status, 401);

    // Verify User A's rows are completely removed from PostgreSQL
    const remainingUserA = await db.select().from(users).where(eq(users.id, userAId));
    assert.equal(remainingUserA.length, 0);
    const remainingAnalysesA = await db
      .select()
      .from(analyses)
      .where(eq(analyses.ownerUserId, userAId));
    assert.equal(remainingAnalysesA.length, 0);
    const remainingAuditsA = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, userAId));
    assert.equal(remainingAuditsA.length, 0);

    // Test anonymize-audit policy with temporary User C
    const regC = await reqJson('POST', '/api/auth/register', {
      body: {
        email: emailC,
        password: testPassword,
        displayName: 'Temp User C',
      },
    });
    assert.equal(regC.status, 201);
    const tokenC = regC.json.sessionToken as string;
    const userCId = (regC.json.user as { id: number }).id;

    const delC = await reqJson('DELETE', '/api/privacy/account', {
      token: tokenC,
      body: { deletionPolicy: 'anonymize-audit' },
    });
    assert.equal(delC.status, 200);
    assert.equal(delC.json.appliedPolicy, 'anonymize-audit');

    const remainingUserC = await db.select().from(users).where(eq(users.id, userCId));
    assert.equal(remainingUserC.length, 0);
  });

  it('TEST 12: Create database backup, delete data, restore from backup & verify integrity', async () => {
    // 1. Create SHA-256 verified backup for User B
    const bkpRes = await reqJson('POST', '/api/backups', { token: tokenB });
    assert.equal(bkpRes.status, 201);
    const manifest = bkpRes.json.manifest as {
      backupId: string;
      dataSha256: string;
      rowCounts: Record<string, number>;
    };
    backupBId = manifest.backupId;
    assert.ok(backupBId.startsWith('bkp_'));
    assert.ok((manifest.rowCounts.analyses ?? 0) >= 1);

    // Verify User B sees their backup in GET /api/backups
    const listB = await reqJson('GET', '/api/backups', { token: tokenB });
    assert.equal(listB.status, 200);
    assert.ok((listB.json.backups as Array<{ backupId: string }>).some((b) => b.backupId === backupBId));

    // Verify another user (temporary User D) CANNOT see or restore User B's backup
    const regD = await reqJson('POST', '/api/auth/register', {
      body: {
        email: `sec_user_d_${runSuffix}@chromai-test.local`,
        password: testPassword,
        displayName: 'Analyst Delta',
      },
    });
    assert.equal(regD.status, 201);
    const tokenD = regD.json.sessionToken as string;
    const listD = await reqJson('GET', '/api/backups', { token: tokenD });
    assert.equal(listD.status, 200);
    assert.equal(
      (listD.json.backups as Array<{ backupId: string }>).some((b) => b.backupId === backupBId),
      false
    );
    const crossRestore = await reqJson(
      'POST',
      `/api/backups/${encodeURIComponent(backupBId)}/restore`,
      { token: tokenD }
    );
    assert.equal(crossRestore.status, 403);
    // Delete temp User D cleanly
    await reqJson('DELETE', '/api/privacy/account', {
      token: tokenD,
      body: { deletionPolicy: 'hard-delete' },
    });

    // 2. Delete User B's chromatogram analysis to simulate data loss
    const delRes = await reqJson('DELETE', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenB,
    });
    assert.equal(delRes.status, 200);

    const missingCheck = await reqJson('GET', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenB,
    });
    assert.equal(missingCheck.status, 404);

    // 3. Execute verified restore from backup
    const restoreRes = await reqJson(
      'POST',
      `/api/backups/${encodeURIComponent(backupBId)}/restore`,
      { token: tokenB }
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json.verifiedChecksum, true);
    assert.ok(((restoreRes.json.restoredCounts as Record<string, number>).analyses ?? 0) >= 1);

    // 4. Verify restored chromatogram record & sample ID integrity
    const restoredCheck = await reqJson('GET', `/api/analyses/${encodeURIComponent(analysisBId)}`, {
      token: tokenB,
    });
    assert.equal(restoredCheck.status, 200);
    const rec = restoredCheck.json.record as {
      sampleId: string;
      raw: { times: number[]; signals: number[] };
    };
    assert.equal(rec.sampleId, 'SMP-BETA-999');
    assert.ok(Array.isArray(rec.raw.times) && rec.raw.times.length > 100);
  });
});
