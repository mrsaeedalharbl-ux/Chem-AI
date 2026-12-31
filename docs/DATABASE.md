# Database Schema & Multi-Tenant Persistence

ChromAI persists multi-tenant laboratory and commercial SaaS records in **PostgreSQL 16** managed via **Drizzle ORM** (`src/db/schema.ts`, `src/db/index.ts`, `src/db/drizzle.config.ts`).

## Schema Overview (32 Tables)

| Domain | Tables in `src/db/schema.ts` |
| --- | --- |
| **Identity & Sessions** | `users`, `auth_sessions`, `ai_consents`, `audit_logs`, `backup_snapshots` |
| **Multi-Tenancy & RBAC** | `organizations`, `organization_members`, `organization_invitations`, `organization_onboarding`, `workspaces`, `workspace_members` |
| **Commercial Subscriptions** | `subscription_plans`, `organization_subscriptions`, `billing_invoices`, `usage_events`, `sales_inquiries` |
| **Core Analytical Data** | `analyses`, `analysis_versions`, `reports`, `qc_runs`, `lab_workspaces` |
| **Scientific Governance** | `method_templates`, `method_template_versions`, `analysis_reviews`, `analysis_comments`, `analysis_approvals` |
| **Customer Portal** | `client_accounts`, `sample_orders`, `report_share_links` |
| **Developer & Integrations** | `api_keys`, `webhooks`, `webhook_deliveries` |

## Connection Configuration (`src/db/index.ts`)

`src/db/index.ts` supports both:
- Standard `DATABASE_URL` connection string, or
- Cloud SQL discrete parameters (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DATABASE`, plus optional Cloud SQL Unix socket `INSTANCE_CONNECTION_NAME`).

Connection pooling is handled via `pg.Pool` with safe error handling so Safe Synthetic Demo Mode (`?demo=1`) remains operational even when local PostgreSQL is not running.

## Migrations & Row-Level Security (RLS)

1. **Schema Push / Migration**:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
2. **Row-Level Security Policies**:
   - `migrations/0001_rls_security.sql`: Core owner/workspace isolation policies for analyses, reports, QC runs, and audit logs.
   - `migrations/0002_saas_v5_rls.sql`: Organization-scoped RLS policies for SaaS v5 commercial tables (subscriptions, reviews, method library, client portal, API keys, webhooks).

## Backup & Integrity Notes

- Analysis updates preserve immutable version snapshots in `analysis_versions`.
- `audit_logs` stores `prev_hash` and `entry_hash` (SHA-256) to detect retroactive tampering.
- Never run destructive `DROP TABLE` commands in production; apply additive migrations and test rollback scripts against staging first.
