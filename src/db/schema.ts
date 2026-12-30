import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * ChromAI V4.0 — Private Multi-User PostgreSQL Schema
 * Enforces strict owner/workspace isolation, RBAC, revocable AI consent,
 * private file storage metadata, explicit support-access grants, and
 * tamper-evident append-only scientific audit logging.
 */

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull().default(''),
    passwordHash: text('password_hash'),
    emailVerified: boolean('email_verified').notNull().default(false),
    verificationTokenHash: text('verification_token_hash'),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecretEncrypted: text('mfa_secret_encrypted'),
    role: text('role').notNull().default('Laboratory Analyst'),
    retentionDays: integer('retention_days').notNull().default(365),
    deletionPolicy: text('deletion_policy').notNull().default('hard-delete'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_users_email').on(t.email)]
);

export const workspaces = pgTable(
  'workspaces',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_workspaces_owner').on(t.ownerUserId)]
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('Laboratory Analyst'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_workspace_member').on(t.workspaceId, t.userId),
    index('idx_workspace_members_user').on(t.userId),
  ]
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    authMethod: text('auth_method').notNull().default('password'),
    mfaVerified: boolean('mfa_verified').notNull().default(false),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_auth_sessions_user').on(t.userId),
    index('idx_auth_sessions_expires').on(t.expiresAt),
  ]
);

export const analyses = pgTable(
  'analyses',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    sampleId: text('sample_id').notNull().default(''),
    technique: text('technique').notNull().default('HPLC'),
    dataClassification: text('data_classification').notNull().default('raw'),
    reviewStatus: text('review_status').notNull().default('draft'),
    payloadJson: jsonb('payload_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_analyses_owner_ws').on(t.ownerUserId, t.workspaceId),
    index('idx_analyses_sample_id').on(t.sampleId),
  ]
);

export const qcRecords = pgTable(
  'qc_records',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    recordsJson: jsonb('records_json').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_qc_owner_ws').on(t.ownerUserId, t.workspaceId)]
);

export const labWorkspacesState = pgTable(
  'lab_workspaces_state',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    stateJson: jsonb('state_json').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_lab_state_owner_ws').on(t.ownerUserId, t.workspaceId)]
);

export const privateFiles = pgTable(
  'private_files',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(),
    originalFilename: text('original_filename').notNull(),
    storedRelPath: text('stored_rel_path').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_private_files_owner_ws').on(t.ownerUserId, t.workspaceId),
    index('idx_private_files_category').on(t.category),
  ]
);

export const generatedReports = pgTable(
  'generated_reports',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    fileId: text('file_id').references(() => privateFiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    sampleName: text('sample_name').notNull(),
    instrumentLabel: text('instrument_label').notNull(),
    language: text('language').notNull().default('en'),
    peakCount: integer('peak_count').notNull().default(0),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    generatedAt: timestamp('generated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_generated_reports_owner_ws').on(t.ownerUserId, t.workspaceId)]
);

export const aiConsents = pgTable('ai_consents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  enabled: boolean('enabled').notNull().default(false),
  provider: text('provider').notNull().default('Google Gemini API (Server-Proxied)'),
  categoriesJson: jsonb('categories_json').notNull().default({}),
  redactPii: boolean('redact_pii').notNull().default(true),
  grantedAt: timestamp('granted_at'),
  withdrawnAt: timestamp('withdrawn_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    endpoint: text('endpoint').notNull(),
    redactedFieldsCount: integer('redacted_fields_count').notNull().default(0),
    promptPreview: text('prompt_preview').notNull().default(''),
    responseSummary: text('response_summary').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_ai_conv_owner_ws').on(t.ownerUserId, t.workspaceId)]
);

export const supportAccessGrants = pgTable(
  'support_access_grants',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    supportEmail: text('support_email').notNull(),
    scope: text('scope').notNull().default('read-only-diagnostics'),
    reason: text('reason').notNull().default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_support_grants_owner').on(t.ownerUserId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id'),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull().default('Laboratory Analyst'),
    workspaceId: text('workspace_id').notNull().default(''),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull().default(''),
    dataOrigin: text('data_origin').notNull().default('system'),
    softwareVersion: text('software_version').notNull().default('ChromAI-4.0.0'),
    algorithmVersion: text('algorithm_version').notNull().default('DSP-2.1/Quant-2.0'),
    reviewStatus: text('review_status').notNull().default('n/a'),
    previousValueJson: jsonb('previous_value_json'),
    updatedValueJson: jsonb('updated_value_json'),
    ipAddress: text('ip_address').notNull().default(''),
    prevHash: text('prev_hash').notNull().default('GENESIS'),
    entryHash: text('entry_hash').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_audit_logs_actor').on(t.actorUserId),
    index('idx_audit_logs_workspace').on(t.workspaceId),
    index('idx_audit_logs_created').on(t.createdAt),
  ]
);

export const usersRelations = relations(users, ({ many, one }) => ({
  workspaces: many(workspaces),
  analyses: many(analyses),
  privateFiles: many(privateFiles),
  generatedReports: many(generatedReports),
  aiConsent: one(aiConsents, {
    fields: [users.id],
    references: [aiConsents.userId],
  }),
}));
