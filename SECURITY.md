# ChromAI v4.0 — Security & Privacy Policy

## 1. Security Controls Implemented
- **Authentication**: Firebase Auth (Google Sign-In verified server-side via `firebase-admin`) and local email/password accounts using `scrypt` per-user salted hashing, password complexity validation, revocable database-backed sessions (`auth_sessions`), `HttpOnly; Secure; SameSite=None; Partitioned` cookies, and optional RFC 6238 TOTP MFA (secrets encrypted at rest using AES-256-GCM). Zero auth tokens or passwords are stored in `localStorage`.
- **Authorization & Tenant Isolation**: Every scientific and privacy endpoint derives `userId`, `workspaceId`, and `role` exclusively from the verified server session (`req.auth`). Client-supplied `user_id` or `owner_id` values are never trusted. Cross-user reads, edits, deletions, downloads, and AI context references are blocked with HTTP `403`.
- **RBAC**: Configurable 5-role permission matrix (`Laboratory Analyst`, `Laboratory Reviewer`, `QA Manager`, `Workspace Owner`, `Platform Support Administrator`). Platform Support Administrators have **zero automatic access** to private analytical content without an explicit, time-limited, revocable user-created `Support Access Grant`.
- **Gemini AI Privacy**:
  - `GEMINI_API_KEY` is server-only and never bundled into client code.
  - All 9 AI endpoints verify server-persisted per-category consent in PostgreSQL (`ai_consents`) and return HTTP `403` when consent is absent or withdrawn.
  - Automatic PII redaction strips emails, phone numbers, secrets, analyst/lab/client names, and minimizes dense raw signal arrays prior to external transmission (`store: false`).
- **File & PDF Security**: Private uploads and generated PDF reports are stored outside static directories (`storage/private/`), validated for allowed extensions/MIME types/magic bytes/15 MB limit, protected against path traversal (`path.resolve` + `path.sep`), and served via owner-restricted 3-minute HMAC-SHA256 signed download URLs. Headless Chromium PDF rendering runs with validated alphanumeric report IDs, escaped HTML/CSS, and without `--allow-file-access-from-files`.
- **Dependency Hygiene**: Replaced `xlsx@0.18.5` (which carried two high-severity prototype pollution & ReDoS advisories) with a pure-TypeScript OOXML parser/writer (`src/utils/safeXlsx.ts`) backed by `fflate`.

## 2. Known Scope & Honest Compliance Boundaries
- **Not Certified**: ChromAI v4.0 is **not** formally certified for 21 CFR Part 11, GMP/GLP, HIPAA, or ISO/IEC 17025 compliance.
- **No Absolute Privacy Guarantees**: When a user explicitly opts in to Gemini AI features, minimized numerical context is processed by Google's Gemini API subject to Google's API terms.
- **Rate Limiting Scope**: Default sliding-window rate limiting is per-instance in memory; for multi-instance Cloud Run deployments, pair with Cloud Armor or Redis-backed rate limiting.

## 3. Responsible Vulnerability Disclosure
Report security issues to `security@chromai-lab.example` with reproduction steps and affected endpoints. Do not test against other users' accounts.
