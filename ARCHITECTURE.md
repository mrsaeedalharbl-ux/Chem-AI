# ChromAI v5.0 — Commercial SaaS & Security Architecture

## 1. High-Level Topology

```
Browser SPA (React 19 + Vite 8 + Tailwind CSS v4)
  ├── Public Commercial Landing (Overview · Features · Live Pricing · OpenAPI Docs · Sales Inquiry)
  ├── Safe Synthetic Demo Mode (?demo=1 + 8-Step Guided Product Tour) -> Browser memory only (zero DB / file / AI access)
  └── Authenticated Organization Workspace -> apiFetch (in-memory Bearer / Firebase ID token / HttpOnly cookie + X-Organization-Id / X-Workspace-Id)
        │
        ▼ HTTPS
Express API Server (server.ts -> server/appFactory.ts)
  ├── Security Headers + Sliding-Window Rate Limiter
  ├── Auth Middleware (server/authMiddleware.ts)
  │     ├── Firebase Admin verifyIdToken() (static firebase-applet-config.json)
  │     ├── PostgreSQL auth_sessions (SHA-256 hashed opaque tokens, revocable)
  │     └── Scoped Organization API Keys (X-API-Key: chak_..., SHA-256 hashed, role ceiling + scopes)
  ├── Commercial RBAC Permission Guard (7 roles; financial separation; Platform Support has zero automatic analytical access)
  ├── V5.0 Commercial Routers:
  │     ├── server/v5OrgBillingRouter.ts (Multi-Org, Labs, Invites, Quotas, Billing Ledger, Onboarding, Platform Admin)
  │     └── server/v5WorkflowsBiRouter.ts (Customer Portal, Expiring Share Links, 6-Stage Reviews, Method Library, Lab BI, REST v1, Webhooks, OpenAPI 3.1)
  ├── SSRF-Guarded HMAC-SHA256 Webhook Dispatcher (server/webhookDispatcher.ts)
  ├── Extensible Payment Provider Adapter (server/saasPaymentProvider.ts — Stripe/Moyasar/HyperPay/Tap, Not Configured by default)
  ├── Data Access Layer (Drizzle ORM -> Cloud SQL PostgreSQL via SQL_HOST Unix socket, 32 tables)
  ├── Private File Vault (storage/private/u_<id>/<category>/<uuid>.<ext>, HMAC signed downloads)
  ├── Server-Side PDF Renderer (server/pdfReport.ts -> headless Chromium in isolated mkdtemp)
  ├── Gemini AI Privacy Proxy (server-only GEMINI_API_KEY, DB consent check -> 403, PII redaction)
  └── Backup & Restore Engine (server/backupService.ts -> SHA-256 verified transactional snapshots)
```

## 2. Database Schema (`src/db/schema.ts` — 32 Live PostgreSQL Tables)
All 13 V4.0 tables (`users`, `workspaces`, `workspace_members`, `auth_sessions`, `analyses`, `qc_records`, `lab_workspaces_state`, `private_files`, `generated_reports`, `ai_consents`, `ai_conversations`, `support_access_grants`, `audit_logs`) are preserved intact and extended with 19 V5.0 commercial SaaS tables:
- **Organizations & Tenancy**: `organizations`, `organization_members`, `organization_invitations`, `organization_onboarding`
- **Subscriptions & Billing**: `subscription_plans`, `organization_subscriptions`, `billing_invoices`, `billing_events`, `sales_inquiries`
- **Customer Portal & Sharing**: `customer_orders`, `shared_result_links`
- **Scientific Review & Versioning**: `analysis_versions`, `analysis_review_events`
- **Analytical Method Library**: `analytical_methods`, `method_versions`
- **Developer Integrations**: `api_keys`, `api_usage_logs`, `webhook_endpoints`, `webhook_deliveries`

PostgreSQL Row-Level Security (RLS) policies, `audit_logs` immutability trigger, and approved-analysis version lock trigger (`trg_lock_approved_analysis_version`) are provided in `migrations/0001_rls_policies.sql` and `migrations/0002_v5_commercial_saas_rls.sql`.

## 3. Data Provenance & Scientific Integrity
- Raw detector signal arrays (`times`, `signals`) are preserved unmodified in `analyses.payload_json`.
- Approved analysis versions (`is_locked = true`) return `409 Conflict` on direct mutation; edits require creating a new documented version (`v2`, `v3`, ...).
- Analytical methods default to `Unverified Method` / `Draft` until explicitly verified by `QA Manager`, `Laboratory Administrator`, or `Organization Owner`.
- External AI outputs are strictly labeled `ai-suggested`, never mutate raw records, and never auto-approve QA decisions.
