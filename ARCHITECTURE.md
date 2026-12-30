# ChromAI v4.0 — System & Security Architecture

## 1. High-Level Topology

```
Browser SPA (React 19 + Vite 8 + Tailwind CSS v4)
  ├── Safe Synthetic Demo Mode (?demo=1) -> Browser memory only (zero DB / file / AI access)
  └── Authenticated Lab Workspace -> apiFetch (in-memory Bearer token / Firebase ID token / HttpOnly cookie)
        │
        ▼ HTTPS
Express API Server (server.ts -> server/appFactory.ts)
  ├── Security Headers + Sliding-Window Rate Limiter
  ├── Auth Middleware (server/authMiddleware.ts)
  │     ├── Firebase Admin verifyIdToken() (static firebase-applet-config.json)
  │     └── PostgreSQL auth_sessions (SHA-256 hashed opaque tokens, revocable)
  ├── RBAC Permission Guard (5 roles; Platform Support has zero automatic analytical access)
  ├── Data Access Layer (Drizzle ORM -> Cloud SQL PostgreSQL via SQL_HOST Unix socket)
  │     └── Mandatory server-derived `owner_user_id = req.auth.userId` on every query
  ├── Private File Vault (storage/private/u_<id>/<category>/<uuid>.<ext>)
  │     └── Path confinement (path.resolve + path.sep), magic-byte validation, HMAC signed URLs
  ├── Server-Side PDF Renderer (server/pdfReport.ts -> headless Chromium in isolated mkdtemp)
  ├── Gemini AI Privacy Proxy (server-only GEMINI_API_KEY, DB consent check -> 403, PII redaction)
  └── Backup & Restore Engine (server/backupService.ts -> SHA-256 verified transactional snapshots)
```

## 2. Database Schema (`src/db/schema.ts`)
Thirteen normalized PostgreSQL tables with foreign keys, cascading deletion, unique constraints, and B-tree indexes:
1. `users` — identities, scrypt password hashes, email verification & reset hashes, AES-256-GCM encrypted TOTP MFA secrets, RBAC role, retention & deletion policy.
2. `workspaces` & `workspace_members` — personal/team workspace isolation boundaries.
3. `auth_sessions` — revocable opaque session records with expiration and client metadata.
4. `analyses` — immutable raw chromatogram payloads, processing parameters, sample IDs, and review status (`draft | in-review | approved | rejected`).
5. `qc_records` — owner+workspace scoped Shewhart/Levey-Jennings QC series.
6. `lab_workspaces_state` — owner+workspace scoped LIMS samples, reagents, standards, instrument assets, ELN entries, and workflow rules.
7. `private_files` — metadata, SHA-256 checksums, and relative private storage paths for spectra, chromatograms, and PDFs.
8. `generated_reports` — generated A4 PDF report registry linked to `private_files`.
9. `ai_consents` — server-persisted granular per-category Gemini AI consent and PII redaction preference.
10. `ai_conversations` — owner-scoped AI interaction history and redacted field counts.
11. `support_access_grants` — explicit, time-limited, revocable user authorizations for read-only support diagnostics.
12. `audit_logs` — append-only SHA-256 hash-chained scientific & security audit trail.

PostgreSQL Row-Level Security (RLS) policies and an `audit_logs` immutability trigger are provided in `migrations/0001_rls_policies.sql` for production DBA hardening alongside mandatory application-layer ownership filtering.

## 3. Data Provenance & Scientific Integrity
- Raw detector signal arrays (`times`, `signals`) are preserved unmodified in `analyses.payload_json`.
- Calculations are executed deterministically in `src/engine/` (`peakEngine.ts`, `quantitation.ts`, `qcEngine.ts`, `spectralEngine.ts`, `chemometricsEngine.ts`, `methodDevEngine.ts`).
- External AI outputs are strictly labeled `ai-suggested`, never mutate raw records, and never auto-approve QA decisions.
