# ChromAI v5.0 — Security, Multi-Tenant Isolation & Privacy Policy

## 1. Security Controls Implemented
- **Authentication**: Firebase Auth (Google Sign-In verified server-side via `firebase-admin`), local email/password accounts using `scrypt` per-user salted hashing, revocable database-backed sessions (`auth_sessions`), `HttpOnly; Secure; SameSite=None; Partitioned` cookies, optional RFC 6238 TOTP MFA (secrets encrypted at rest using AES-256-GCM), and scoped `X-API-Key: chak_...` integration keys (SHA-256 hashed at rest). Zero auth tokens or passwords are stored in `localStorage`.
- **Multi-Organization & Multi-Workspace Tenant Isolation**: Every scientific, commercial, billing, portal, method, review, BI, API key, and webhook endpoint derives `userId`, `organizationId`, `workspaceId`, and `role` strictly from verified server membership tables (`organization_members` / `workspace_members`). Cross-organization and cross-user access attempts are rejected with HTTP `403`.
- **7-Tier Commercial RBAC & Financial Separation**: `Organization Owner`, `Laboratory Administrator`, `QA Manager`, `Laboratory Reviewer`, `Laboratory Analyst`, `External Customer`, and `Platform Support Administrator` (plus backwards-compatible `Workspace Owner` alias). Billing & organization settings are blocked (`403`) for standard analysts; Platform Support Administrators see aggregate operational telemetry ONLY and have **zero automatic access** to private analytical data without an explicit, time-limited, revocable `Support Access Grant`.
- **Immutable Approved Analysis Versions**: Final-approved versions record a SHA-256 internal approval signature and lock (`is_locked = true`); direct mutations return `409 Conflict` and require creating a new documented version with a mandatory change reason.
- **Webhook SSRF Protection & HMAC Signing**: Outbound webhooks enforce `https://`, reject localhost/loopback/RFC 1918/link-local/cloud metadata IPs (`169.254.169.254`), and sign payloads using `X-ChromAI-Signature: sha256=...`.
- **Zero Credit Card Storage**: Payment provider integration is abstracted behind `server/saasPaymentProvider.ts` (`Not Configured` by default); credit card numbers are never transmitted to or stored by ChromAI.
- **Gemini AI Privacy**: Server-only `GEMINI_API_KEY`, server-persisted per-category DB consent check (`403` when disabled), and automatic PII redaction (`store: false`).
- **File & PDF Security**: Private vault outside static paths (`storage/private/`), extension/MIME/magic-byte/15 MB validation, path confinement (`path.resolve` + `path.sep`), 3-minute HMAC signed downloads, and hardened headless Chromium PDF rendering.

## 2. Known Scope & Honest Compliance Boundaries
- **Not Certified**: ChromAI v5.0 is **not** formally certified for FDA 21 CFR Part 11, GMP/GLP, HIPAA, or ISO/IEC 17025 compliance. Internal approval signatures are documented traceability records only.
- **Encryption Boundary**: TOTP secrets and webhook signing secrets are application-encrypted using AES-256-GCM; database disk encryption and TLS transport rely on Google Cloud SQL and Cloud Run managed infrastructure encryption.
- **No Absolute Privacy Guarantees**: Opt-in Gemini AI features transmit minimized numerical context to Google's Gemini API subject to Google's API terms.
- **Rate Limiting Scope**: Default sliding-window rate limiting is per-instance in memory; pair with Cloud Armor or Redis-backed limiting for multi-replica Cloud Run deployments.

## 3. Responsible Vulnerability Disclosure
Report security issues to `security@chromai-lab.example` with reproduction steps and affected endpoints. Do not test against other organizations' accounts.
