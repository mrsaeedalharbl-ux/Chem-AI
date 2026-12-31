# Data Privacy & AI Governance

ChromAI follows strict data-minimization and explicit-consent principles tailored for analytical chemistry laboratories.

## Safe Synthetic Demo Mode (`?demo=1`)

- Runs **100% in browser memory** using deterministic synthetic reference chromatograms, spectra, and QC runs clearly tagged `[Synthetic]`.
- Never queries production PostgreSQL accounts, never reads real customer workspaces, and never exposes internal tenant IDs or emails.
- All repository screenshots and public examples are captured exclusively in Safe Synthetic Demo Mode.

## Explicit Opt-In AI Consent

- External AI interpretation (Gemini via `/api/ai/*`) is **disabled by default** (`ai_consents.enabled = false`).
- Consent is recorded server-side in PostgreSQL (`ai_consents`) with timestamps and user attribution and can be toggled or revoked immediately from **Security & Privacy** or the **AI Copilot** consent panel.
- Only **derived analytical summaries** (peak retention times, areas, SNR, calibration slopes, QC rule flags) are forwarded when authorized — never raw database dumps, passwords, session tokens, or unrelated tenant records.
- `server/securityCore.ts` applies automated redaction rules to scrub email addresses, phone numbers, and secret key patterns prior to external AI calls.

## User Rights: Export & Account Deletion

Within **Security & Privacy** (`SecurityPrivacyView.tsx`), authenticated users can:
1. **Export Personal & Workspace Data** (`/api/privacy/export`): Downloads a structured JSON archive of the user's account profile, consent history, saved analyses, and reports.
2. **Revoke Active Sessions & API Keys**: Immediately invalidates active session hashes or programmatic keys.
3. **Delete Account** (`/api/privacy/delete-account`): Permanently removes user credentials, revokes sessions, and clears client memory tokens.

## Non-Certification Notice

ChromAI implements technical privacy and audit controls, but organizations operating under GDPR, HIPAA, GxP, or national data residency mandates must configure appropriate Cloud SQL regions, backup retention policies, and Data Processing Agreements (DPAs) with their cloud and AI providers.
