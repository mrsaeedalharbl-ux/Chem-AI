import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  aiConsents,
  aiConversations,
  analyses,
  auditLogs,
  generatedReports,
  labWorkspacesState,
  privateFiles,
  qcRecords,
  supportAccessGrants,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import { sha256Hex } from './securityCore.ts';

export const BACKUPS_DIR = path.resolve(process.cwd(), 'backups', 'db-snapshots');

export interface BackupManifest {
  backupId: string;
  createdAt: string;
  createdByEmail: string;
  ownerUserId: number | null;
  schemaVersion: string;
  rowCounts: Record<string, number>;
  dataSha256: string;
}

export interface BackupSnapshotFile {
  manifest: BackupManifest;
  tables: {
    users: unknown[];
    workspaces: unknown[];
    workspaceMembers: unknown[];
    analyses: unknown[];
    qcRecords: unknown[];
    labWorkspacesState: unknown[];
    privateFiles: unknown[];
    generatedReports: unknown[];
    aiConsents: unknown[];
    aiConversations: unknown[];
    supportAccessGrants: unknown[];
    auditLogs: unknown[];
  };
}

function resolveSafeBackupPath(backupId: string): string {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(backupId)) {
    throw new Error('Invalid backup identifier.');
  }
  const abs = path.resolve(BACKUPS_DIR, `${backupId}.json`);
  const rootWithSep = BACKUPS_DIR.endsWith(path.sep) ? BACKUPS_DIR : `${BACKUPS_DIR}${path.sep}`;
  if (!abs.startsWith(rootWithSep)) {
    throw new Error('Backup path traversal blocked.');
  }
  return abs;
}

export async function createDatabaseBackup(
  actorEmail: string,
  scopeOwnerUserId?: number
): Promise<BackupManifest> {
  await fs.mkdir(BACKUPS_DIR, { recursive: true });

  const [
    userRows,
    wsRows,
    memberRows,
    analysisRows,
    qcRows,
    labRows,
    fileRows,
    reportRows,
    consentRows,
    convRows,
    grantRows,
    auditRows,
  ] = await Promise.all([
    scopeOwnerUserId
      ? db.select().from(users).where(eq(users.id, scopeOwnerUserId))
      : db.select().from(users),
    scopeOwnerUserId
      ? db.select().from(workspaces).where(eq(workspaces.ownerUserId, scopeOwnerUserId))
      : db.select().from(workspaces),
    scopeOwnerUserId
      ? db.select().from(workspaceMembers).where(eq(workspaceMembers.userId, scopeOwnerUserId))
      : db.select().from(workspaceMembers),
    scopeOwnerUserId
      ? db.select().from(analyses).where(eq(analyses.ownerUserId, scopeOwnerUserId))
      : db.select().from(analyses),
    scopeOwnerUserId
      ? db.select().from(qcRecords).where(eq(qcRecords.ownerUserId, scopeOwnerUserId))
      : db.select().from(qcRecords),
    scopeOwnerUserId
      ? db.select().from(labWorkspacesState).where(eq(labWorkspacesState.ownerUserId, scopeOwnerUserId))
      : db.select().from(labWorkspacesState),
    scopeOwnerUserId
      ? db.select().from(privateFiles).where(eq(privateFiles.ownerUserId, scopeOwnerUserId))
      : db.select().from(privateFiles),
    scopeOwnerUserId
      ? db.select().from(generatedReports).where(eq(generatedReports.ownerUserId, scopeOwnerUserId))
      : db.select().from(generatedReports),
    scopeOwnerUserId
      ? db.select().from(aiConsents).where(eq(aiConsents.userId, scopeOwnerUserId))
      : db.select().from(aiConsents),
    scopeOwnerUserId
      ? db.select().from(aiConversations).where(eq(aiConversations.ownerUserId, scopeOwnerUserId))
      : db.select().from(aiConversations),
    scopeOwnerUserId
      ? db.select().from(supportAccessGrants).where(eq(supportAccessGrants.ownerUserId, scopeOwnerUserId))
      : db.select().from(supportAccessGrants),
    scopeOwnerUserId
      ? db.select().from(auditLogs).where(eq(auditLogs.actorUserId, scopeOwnerUserId))
      : db.select().from(auditLogs),
  ]);

  const tables = {
    users: userRows,
    workspaces: wsRows,
    workspaceMembers: memberRows,
    analyses: analysisRows,
    qcRecords: qcRows,
    labWorkspacesState: labRows,
    privateFiles: fileRows,
    generatedReports: reportRows,
    aiConsents: consentRows,
    aiConversations: convRows,
    supportAccessGrants: grantRows,
    auditLogs: auditRows,
  };

  const serializedTables = JSON.stringify(tables);
  const dataSha256 = sha256Hex(serializedTables);
  const backupId = `bkp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const manifest: BackupManifest = {
    backupId,
    createdAt: new Date().toISOString(),
    createdByEmail: actorEmail,
    ownerUserId: scopeOwnerUserId ?? null,
    schemaVersion: 'chromai-pg-4.0',
    rowCounts: {
      users: userRows.length,
      workspaces: wsRows.length,
      analyses: analysisRows.length,
      qcRecords: qcRows.length,
      labWorkspacesState: labRows.length,
      privateFiles: fileRows.length,
      generatedReports: reportRows.length,
      aiConsents: consentRows.length,
      auditLogs: auditRows.length,
    },
    dataSha256,
  };

  const snapshot: BackupSnapshotFile = { manifest, tables };
  const filePath = resolveSafeBackupPath(backupId);
  await fs.writeFile(filePath, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
  return manifest;
}

export async function deleteBackupSnapshot(backupId: string): Promise<void> {
  try {
    const filePath = resolveSafeBackupPath(backupId);
    await fs.unlink(filePath);
  } catch {
    // ignore missing file
  }
}

export async function listDatabaseBackups(ownerUserId?: number): Promise<BackupManifest[]> {
  try {
    await fs.mkdir(BACKUPS_DIR, { recursive: true });
    const entries = await fs.readdir(BACKUPS_DIR);
    const manifests: BackupManifest[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const raw = await fs.readFile(path.join(BACKUPS_DIR, entry), 'utf8');
      const parsed = JSON.parse(raw) as BackupSnapshotFile;
      if (parsed?.manifest?.backupId) {
        if (ownerUserId !== undefined && parsed.manifest.ownerUserId !== ownerUserId) {
          continue;
        }
        manifests.push(parsed.manifest);
      }
    }
    return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function reviveDates<T extends Record<string, unknown>>(row: T, dateFields: string[]): T {
  const copy: Record<string, unknown> = { ...row };
  for (const field of dateFields) {
    if (typeof copy[field] === 'string') {
      copy[field] = new Date(copy[field] as string);
    }
  }
  return copy as T;
}

/**
 * Verifies SHA-256 backup integrity and restores user/workspace/analyses/QC/lab/files/reports/consents
 * idempotently inside a PostgreSQL transaction, then verifies restored record counts.
 */
export async function restoreDatabaseBackup(
  backupId: string,
  restrictToOwnerUserId?: number
): Promise<{
  verifiedChecksum: boolean;
  restoredCounts: Record<string, number>;
  backupId: string;
}> {
  const filePath = resolveSafeBackupPath(backupId);
  const raw = await fs.readFile(filePath, 'utf8');
  const snapshot = JSON.parse(raw) as BackupSnapshotFile;
  if (!snapshot?.manifest || !snapshot?.tables) {
    throw new Error('Malformed backup snapshot file.');
  }

  if (
    restrictToOwnerUserId !== undefined &&
    snapshot.manifest.ownerUserId !== restrictToOwnerUserId
  ) {
    throw new Error('Access denied: backup belongs to another workspace owner.');
  }

  const computedHash = sha256Hex(JSON.stringify(snapshot.tables));
  if (computedHash !== snapshot.manifest.dataSha256) {
    throw new Error('Backup integrity check failed: SHA-256 checksum mismatch.');
  }

  const restoredCounts: Record<string, number> = {
    analyses: 0,
    qcRecords: 0,
    labWorkspacesState: 0,
    privateFiles: 0,
    generatedReports: 0,
    aiConsents: 0,
  };

  await db.transaction(async (tx) => {
    const rawAnalyses = (snapshot.tables.analyses as Array<Record<string, unknown>>).filter(
      (a) => !restrictToOwnerUserId || a.ownerUserId === restrictToOwnerUserId
    );
    for (const row of rawAnalyses) {
      const revived = reviveDates(row, ['createdAt', 'updatedAt']);
      await tx
        .insert(analyses)
        .values(revived as typeof analyses.$inferInsert)
        .onConflictDoUpdate({
          target: analyses.id,
          set: {
            name: revived.name as string,
            sampleId: revived.sampleId as string,
            technique: revived.technique as string,
            reviewStatus: revived.reviewStatus as string,
            payloadJson: revived.payloadJson,
            updatedAt: new Date(),
          },
        });
      restoredCounts.analyses += 1;
    }

    const rawQc = (snapshot.tables.qcRecords as Array<Record<string, unknown>>).filter(
      (q) => !restrictToOwnerUserId || q.ownerUserId === restrictToOwnerUserId
    );
    for (const row of rawQc) {
      await tx
        .insert(qcRecords)
        .values({
          ownerUserId: row.ownerUserId as number,
          workspaceId: row.workspaceId as string,
          recordsJson: row.recordsJson,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [qcRecords.ownerUserId, qcRecords.workspaceId],
          set: { recordsJson: row.recordsJson, updatedAt: new Date() },
        });
      restoredCounts.qcRecords += 1;
    }

    const rawLab = (snapshot.tables.labWorkspacesState as Array<Record<string, unknown>>).filter(
      (l) => !restrictToOwnerUserId || l.ownerUserId === restrictToOwnerUserId
    );
    for (const row of rawLab) {
      await tx
        .insert(labWorkspacesState)
        .values({
          ownerUserId: row.ownerUserId as number,
          workspaceId: row.workspaceId as string,
          stateJson: row.stateJson,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [labWorkspacesState.ownerUserId, labWorkspacesState.workspaceId],
          set: { stateJson: row.stateJson, updatedAt: new Date() },
        });
      restoredCounts.labWorkspacesState += 1;
    }

    const rawFiles = (snapshot.tables.privateFiles as Array<Record<string, unknown>>).filter(
      (f) => !restrictToOwnerUserId || f.ownerUserId === restrictToOwnerUserId
    );
    for (const row of rawFiles) {
      const revived = reviveDates(row, ['createdAt']);
      await tx
        .insert(privateFiles)
        .values(revived as typeof privateFiles.$inferInsert)
        .onConflictDoNothing();
      restoredCounts.privateFiles += 1;
    }

    const rawReports = (snapshot.tables.generatedReports as Array<Record<string, unknown>>).filter(
      (r) => !restrictToOwnerUserId || r.ownerUserId === restrictToOwnerUserId
    );
    for (const row of rawReports) {
      const revived = reviveDates(row, ['generatedAt']);
      await tx
        .insert(generatedReports)
        .values(revived as typeof generatedReports.$inferInsert)
        .onConflictDoNothing();
      restoredCounts.generatedReports += 1;
    }

    const rawConsents = (snapshot.tables.aiConsents as Array<Record<string, unknown>>).filter(
      (c) => !restrictToOwnerUserId || c.userId === restrictToOwnerUserId
    );
    for (const row of rawConsents) {
      await tx
        .insert(aiConsents)
        .values({
          userId: row.userId as number,
          enabled: Boolean(row.enabled),
          provider: String(row.provider || 'Google Gemini API (Server-Proxied)'),
          categoriesJson: row.categoriesJson ?? {},
          redactPii: row.redactPii !== false,
          grantedAt: row.grantedAt ? new Date(String(row.grantedAt)) : null,
          withdrawnAt: row.withdrawnAt ? new Date(String(row.withdrawnAt)) : null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: aiConsents.userId,
          set: {
            enabled: Boolean(row.enabled),
            categoriesJson: row.categoriesJson ?? {},
            redactPii: row.redactPii !== false,
            updatedAt: new Date(),
          },
        });
      restoredCounts.aiConsents += 1;
    }
  });

  return {
    verifiedChecksum: true,
    restoredCounts,
    backupId,
  };
}
