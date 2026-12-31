# Security Architecture & Vulnerability Disclosure

ChromAI is engineered with defense-in-depth multi-tenant isolation across authentication, HTTP middleware, database storage, AI proxying, and report rendering. See also [`../assets/diagrams/security-model.mmd`](../assets/diagrams/security-model.mmd).

## Authentication & Session Security (`server/authMiddleware.ts`, `server/securityCore.ts`)

| Mechanism | Storage / Verification | Notes |
| --- | --- | --- |
| **HttpOnly Session Cookie (`chromai_session`)** | Raw token never stored; SHA-256 hash stored in `auth_sessions` with 24h TTL | `HttpOnly; Path=/`; adds `SameSite=None; Secure; Partitioned` on HTTPS/production; zero `localStorage` auth tokens |
| **Password Hashing** | `crypto.scrypt` with random per-user salt & timing-safe comparison | Enforces password policy and login rate limiting |
| **Firebase ID Token** | Verified server-side via `firebase-admin` (`adminAuth.verifyIdToken`) | Syncs user record and provisions default organization/workspace |
| **Workspace API Keys (`cai_*`)** | Prefix + SHA-256 hash stored in `api_keys` with explicit scopes & optional expiry | Never returns plaintext key after initial creation |

## Multi-Tenant Isolation & RBAC

- **Fail-Closed Tenant Resolution**: Incoming `X-Organization-Id` and `X-Workspace-Id` headers are honored **only** if an active membership exists in `organization_members` and `workspace_members`.
- **Role-Based Access Control (RBAC)**: Distinct permissions (`canManageOrg`, `canManageBilling`, `canApproveReviews`, `canManageApiKeys`, `canAccessPlatformAdmin`, etc.) enforced server-side on every protected endpoint.
- **PostgreSQL Row-Level Security (RLS)**: Migrations `migrations/0001_rls_security.sql` and `migrations/0002_saas_v5_rls.sql` enforce tenant scoping at the database layer.
- **Tamper-Evident Audit Trail**: Audit log entries chain cryptographic SHA-256 hashes (`prev_hash` → `entry_hash`) across security, analysis, review, and administrative events.

## Input Validation & Injection Protection

- **Parameterized Queries**: All PostgreSQL queries use Drizzle ORM bound parameters (zero string-concatenated SQL).
- **PDF HTML/CSS Escaping**: `server/pdfReport.ts` escapes every user-controlled string before headless Chromium rendering and executes Chromium via `execFile` (no shell).
- **Security Headers & Rate Limiting**: Express sets `X-Content-Type-Options: nosniff`, `X-Frame-Options` / frame headers, `Referrer-Policy`, and in-memory rate limits for auth and AI endpoints.
- **CI Secret Scanning**: `.github/workflows/ci-security.yml` scans compiled `dist/` bundles and `docs/` on every push/PR for accidentally leaked API keys or database credentials.

## Reporting Security Vulnerabilities

**Do not open public GitHub issues for security vulnerabilities.** Report suspected vulnerabilities privately to the repository maintainers with reproduction steps, affected endpoint/file, and potential impact. We will acknowledge receipt and coordinate remediation before public disclosure.
