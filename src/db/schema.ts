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
    organizationId: text('organization_id'),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    labType: text('lab_type').notNull().default('Analytical QC'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_workspaces_owner').on(t.ownerUserId),
    index('idx_workspaces_org').on(t.organizationId),
  ]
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
    organizationId: text('organization_id'),
    name: text('name').notNull(),
    sampleId: text('sample_id').notNull().default(''),
    technique: text('technique').notNull().default('HPLC'),
    dataClassification: text('data_classification').notNull().default('raw'),
    reviewStatus: text('review_status').notNull().default('draft'),
    currentVersion: integer('current_version').notNull().default(1),
    isLocked: boolean('is_locked').notNull().default(false),
    payloadJson: jsonb('payload_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_analyses_owner_ws').on(t.ownerUserId, t.workspaceId),
    index('idx_analyses_org').on(t.organizationId),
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

export const copilotConversations = pgTable(
  'copilot_conversations',
  {
    id: text('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    status: text('status').notNull().default('active'), // active | archived
    language: text('language').notNull().default('en'),
    pinnedContextJson: jsonb('pinned_context_json').notNull().default({}),
    messageCount: integer('message_count').notNull().default(0),
    lastMessagePreview: text('last_message_preview').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_copilot_conv_owner_ws').on(t.ownerUserId, t.workspaceId),
    index('idx_copilot_conv_updated').on(t.ownerUserId, t.workspaceId, t.updatedAt),
  ]
);

export const copilotMessages = pgTable(
  'copilot_messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .references(() => copilotConversations.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    clientMessageId: text('client_message_id'),
    seq: integer('seq').notNull(),
    role: text('role').notNull(), // user | assistant
    content: text('content').notNull(),
    structuredJson: jsonb('structured_json'),
    contextSnapshotRef: text('context_snapshot_ref'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_copilot_msg_conv_seq').on(t.conversationId, t.seq),
    index('idx_copilot_msg_owner_ws').on(t.ownerUserId, t.workspaceId),
    uniqueIndex('uq_copilot_msg_client_dedup').on(t.conversationId, t.clientMessageId),
  ]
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
    softwareVersion: text('software_version').notNull().default('ChromAI-5.0.0'),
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

// ============================================================================
// CHROMAI 5.0 — COMMERCIAL MULTI-ORGANIZATION SAAS TABLES
// ============================================================================

export const organizations = pgTable(
  'organizations',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    labType: text('lab_type').notNull().default('Analytical Chemistry Lab'),
    country: text('country').notNull().default(''),
    aiPolicyMode: text('ai_policy_mode').notNull().default('opt-in-per-user'),
    settingsJson: jsonb('settings_json').notNull().default({}),
    costConfigJson: jsonb('cost_config_json').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_orgs_owner').on(t.ownerUserId)]
);

export const organizationMembers = pgTable(
  'organization_members',
  {
    id: serial('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('Laboratory Analyst'),
    canViewBilling: boolean('can_view_billing').notNull().default(false),
    canManageOrg: boolean('can_manage_org').notNull().default(false),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_org_member').on(t.organizationId, t.userId),
    index('idx_org_members_user').on(t.userId),
  ]
);

export const organizationInvitations = pgTable(
  'organization_invitations',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('Laboratory Analyst'),
    invitedByUserId: integer('invited_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_org_invites_org').on(t.organizationId),
    index('idx_org_invites_email').on(t.email),
  ]
);

// --- Part 3: Subscriptions & Billing ---
export const subscriptionPlans = pgTable('subscription_plans', {
  code: text('code').primaryKey(), // 'individual' | 'laboratory' | 'enterprise'
  name: text('name').notNull(),
  nameAr: text('name_ar').notNull().default(''),
  targetAudience: text('target_audience').notNull().default(''),
  description: text('description').notNull().default(''),
  monthlyPriceCents: integer('monthly_price_cents').notNull().default(0),
  annualPriceCents: integer('annual_price_cents').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  isTrialPricingNotice: boolean('is_trial_pricing_notice').notNull().default(true),
  trialDays: integer('trial_days').notNull().default(14),
  limitsJson: jsonb('limits_json').notNull().default({}),
  featuresJson: jsonb('features_json').notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organizationSubscriptions = pgTable(
  'organization_subscriptions',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    planCode: text('plan_code')
      .references(() => subscriptionPlans.code)
      .notNull()
      .default('individual'),
    status: text('status').notNull().default('trialing'), // trialing | active | past_due | canceled
    billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
    providerName: text('provider_name').notNull().default('not_configured'),
    externalSubscriptionId: text('external_subscription_id').notNull().default(''),
    trialEndsAt: timestamp('trial_ends_at'),
    currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    customLimitsJson: jsonb('custom_limits_json'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_org_subs_plan').on(t.planCode)]
);

export const billingInvoices = pgTable(
  'billing_invoices',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: text('subscription_id').references(() => organizationSubscriptions.id, {
      onDelete: 'set null',
    }),
    invoiceNumber: text('invoice_number').notNull().unique(),
    planCode: text('plan_code').notNull(),
    amountCents: integer('amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull().default('draft'), // draft | trial | open | paid | void
    providerMode: text('provider_mode').notNull().default('not_configured'),
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    issuedAt: timestamp('issued_at').defaultNow().notNull(),
    paidAt: timestamp('paid_at'),
    notes: text('notes').notNull().default(''),
  },
  (t) => [index('idx_invoices_org').on(t.organizationId)]
);

export const billingEvents = pgTable(
  'billing_events',
  {
    id: serial('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    actorUserId: integer('actor_user_id'),
    eventType: text('event_type').notNull(),
    previousPlan: text('previous_plan').notNull().default(''),
    newPlan: text('new_plan').notNull().default(''),
    amountCents: integer('amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    providerStatus: text('provider_status').notNull().default('not_configured'),
    detailsJson: jsonb('details_json').notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_billing_events_org').on(t.organizationId)]
);

// --- Part 4: Customer Portal & Secure Result Sharing ---
export const customerOrders = pgTable(
  'customer_orders',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    customerUserId: integer('customer_user_id').references(() => users.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull(),
    customerEmail: text('customer_email').notNull(),
    orderCode: text('order_code').notNull().unique(),
    sampleCode: text('sample_code').notNull(),
    sampleName: text('sample_name').notNull(),
    sampleMatrix: text('sample_matrix').notNull().default('Liquid Extract'),
    requestedAnalysisType: text('requested_analysis_type').notNull().default('HPLC Assay'),
    methodId: text('method_id').notNull().default(''),
    status: text('status').notNull().default('Submitted'), // Submitted | Received | In Progress | Under Review | Approved | Completed
    priority: text('priority').notNull().default('Normal'),
    linkedAnalysisId: text('linked_analysis_id').references(() => analyses.id, { onDelete: 'set null' }),
    linkedReportId: text('linked_report_id').references(() => generatedReports.id, { onDelete: 'set null' }),
    customerNotes: text('customer_notes').notNull().default(''),
    reanalysisRequested: boolean('reanalysis_requested').notNull().default(false),
    reanalysisReason: text('reanalysis_reason').notNull().default(''),
    dueAt: timestamp('due_at'),
    completedAt: timestamp('completed_at'),
    statusHistoryJson: jsonb('status_history_json').notNull().default([]),
    notificationsJson: jsonb('notifications_json').notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_customer_orders_org').on(t.organizationId),
    index('idx_customer_orders_status').on(t.status),
  ]
);

export const sharedResultLinks = pgTable(
  'shared_result_links',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: text('order_id').references(() => customerOrders.id, { onDelete: 'set null' }),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    recipientEmail: text('recipient_email').notNull().default(''),
    title: text('title').notNull(),
    allowedFileIdsJson: jsonb('allowed_file_ids_json').notNull().default([]),
    allowedReportIdsJson: jsonb('allowed_report_ids_json').notNull().default([]),
    publicSummaryJson: jsonb('public_summary_json').notNull().default({}),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    accessCount: integer('access_count').notNull().default(0),
    accessLogsJson: jsonb('access_logs_json').notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_shared_links_org').on(t.organizationId)]
);

// --- Part 5: Scientific Review & Approval Workflow ---
export const analysisVersions = pgTable(
  'analysis_versions',
  {
    id: text('id').primaryKey(),
    analysisId: text('analysis_id')
      .references(() => analyses.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    stage: text('stage').notNull().default('Analyst Processing'),
    // Stages: Analyst Processing | Automated Scientific Checks | Reviewer Inspection | QA Review | Final Approval | Report Release
    changeReason: text('change_reason').notNull().default('Initial analytical run'),
    snapshotJson: jsonb('snapshot_json').notNull(),
    automatedChecksJson: jsonb('automated_checks_json').notNull().default({}),
    acceptanceSummaryJson: jsonb('acceptance_summary_json').notNull().default({}),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    createdByEmail: text('created_by_email').notNull(),
    approvedByUserId: integer('approved_by_user_id'),
    approvedByEmail: text('approved_by_email').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    internalSignatureHash: text('internal_signature_hash').notNull().default(''),
    isApprovedLocked: boolean('is_approved_locked').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_analysis_version_num').on(t.analysisId, t.versionNumber),
    index('idx_analysis_versions_org').on(t.organizationId),
  ]
);

export const analysisReviewEvents = pgTable(
  'analysis_review_events',
  {
    id: serial('id').primaryKey(),
    analysisId: text('analysis_id')
      .references(() => analyses.id, { onDelete: 'cascade' })
      .notNull(),
    versionId: text('version_id').references(() => analysisVersions.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    actorUserId: integer('actor_user_id'),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    fromStage: text('from_stage').notNull().default(''),
    toStage: text('to_stage').notNull(),
    decision: text('decision').notNull(), // advance | comment | request-reanalysis | approve | release | new-version
    comment: text('comment').notNull().default(''),
    signatureHash: text('signature_hash').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_review_events_analysis').on(t.analysisId),
    index('idx_review_events_org').on(t.organizationId),
  ]
);

// --- Part 6: Analytical Method Library ---
export const analyticalMethods = pgTable(
  'analytical_methods',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    methodCode: text('method_code').notNull(),
    name: text('name').notNull(),
    technique: text('technique').notNull(), // HPLC | UHPLC | GC | GC-MS | IC | UV-Vis | FTIR | Raman
    analyticalTarget: text('analytical_target').notNull().default(''),
    sampleType: text('sample_type').notNull().default(''),
    provenance: text('provenance').notNull().default('User-Created Method'), // Published Reference Method | User-Created Method
    verificationState: text('verification_state').notNull().default('Unverified Method'), // Verified Method | Unverified Method
    approvalStatus: text('approval_status').notNull().default('Draft'), // Draft | Under Review | Approved | Retired
    currentVersion: integer('current_version').notNull().default(1),
    isTemplate: boolean('is_template').notNull().default(false),
    isSharedWithOrg: boolean('is_shared_with_org').notNull().default(true),
    conditionsJson: jsonb('conditions_json').notNull().default({}),
    columnsReagentsJson: jsonb('columns_reagents_json').notNull().default({}),
    wavelengthsJson: jsonb('wavelengths_json').notNull().default([]),
    referenceStandardsJson: jsonb('reference_standards_json').notNull().default([]),
    acceptanceLimitsJson: jsonb('acceptance_limits_json').notNull().default({}),
    samplePrepStepsJson: jsonb('sample_prep_steps_json').notNull().default([]),
    qcRequirementsJson: jsonb('qc_requirements_json').notNull().default({}),
    validationDataJson: jsonb('validation_data_json').notNull().default({}),
    referencesJson: jsonb('references_json').notNull().default([]),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByEmail: text('approved_by_email').notNull().default(''),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_org_method_code').on(t.organizationId, t.methodCode),
    index('idx_methods_org_tech').on(t.organizationId, t.technique),
  ]
);

export const methodVersions = pgTable(
  'method_versions',
  {
    id: serial('id').primaryKey(),
    methodId: text('method_id')
      .references(() => analyticalMethods.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    changeSummary: text('change_summary').notNull().default('Initial creation'),
    changedByEmail: text('changed_by_email').notNull(),
    snapshotJson: jsonb('snapshot_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_method_version_num').on(t.methodId, t.versionNumber)]
);

// --- Part 8: Scoped API Keys, Usage Logs & Webhooks ---
export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopesJson: jsonb('scopes_json').notNull().default([]),
    roleCeiling: text('role_ceiling').notNull().default('Laboratory Analyst'),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_api_keys_org').on(t.organizationId)]
);

export const apiUsageLogs = pgTable(
  'api_usage_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    apiKeyId: text('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
    method: text('method').notNull(),
    path: text('path').notNull(),
    statusCode: integer('status_code').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_api_usage_org').on(t.organizationId)]
);

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    eventsJson: jsonb('events_json').notNull().default([]),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_webhooks_org').on(t.organizationId)]
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    webhookId: text('webhook_id')
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' })
      .notNull(),
    eventType: text('event_type').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    status: text('status').notNull().default('pending'), // delivered | failed | skipped
    httpStatus: integer('http_status').notNull().default(0),
    errorMessage: text('error_message').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_webhook_deliveries_org').on(t.organizationId)]
);

// --- Part 9 & 10: Smart Onboarding & Sales Requests ---
export const organizationOnboarding = pgTable('organization_onboarding', {
  id: serial('id').primaryKey(),
  organizationId: text('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  completedStepsJson: jsonb('completed_steps_json').notNull().default([]),
  configJson: jsonb('config_json').notNull().default({}),
  isCompleted: boolean('is_completed').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const salesInquiries = pgTable(
  'sales_inquiries',
  {
    id: text('id').primaryKey(),
    organizationName: text('organization_name').notNull(),
    contactName: text('contact_name').notNull(),
    contactEmail: text('contact_email').notNull(),
    planInterest: text('plan_interest').notNull().default('enterprise'),
    labCount: integer('lab_count').notNull().default(1),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('new'), // new | contacted | resolved
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_sales_inquiries_status').on(t.status)]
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
