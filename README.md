# ChromAI v4.0 — Secure Multi-User Analytical Chemistry & Chromatography Platform

ChromAI is an analytical chemistry and chromatography workspace supporting GC, HPLC/UHPLC, IC, FTIR, UV-Vis, Raman, quantitative calibration, statistical quality control, chemometrics, method validation, and opt-in AI assistance—engineered with strict server-side multi-user tenant isolation on PostgreSQL.

## Core Scientific Capabilities
- **Chromatography DSP & Peak Integration**: Savitzky-Golay / moving-average smoothing, AsLS / polynomial / rolling-min baseline correction, automated & manual peak integration (baseline-to-baseline, valley-to-valley, tangential skimming), USP Tailing Factor (`Tf`), Asymmetry (`As`), Resolution (`Rs`), Theoretical Plates (`N`), `HETP`, and S/N.
- **Quantitative Analysis**: External Standard, Internal Standard, and Standard Addition calibration with Ordinary and Weighted Least Squares (`1/x`, `1/x²`), ICH Q2(R1) LOD/LOQ, 95% confidence uncertainty, residual plots, and spike recovery.
- **Quality Control & Validation**: Shewhart / Levey-Jennings charts with Westgard multi-rules, ICH Q2(R2) method validation center, and DoE Response Surface Modeling.
- **Spectroscopy & Chemometrics**: FTIR/UV-Vis/Raman spectral processing, PCA, PLS, K-Means, and Hotelling T².
- **LIMS, ELN & Server-Side A4 PDF Reports**: Sample/reagent/CRM tracking, Electronic Lab Notebook, and bilingual (English LTR / Arabic RTL) server-rendered A4 vector PDF reports.

## Version 4.0 Security & Privacy Architecture
- **Multi-User PostgreSQL Isolation**: Every analysis, sample, QC series, lab workspace state, uploaded file, PDF report, AI consent, and conversation is strictly scoped to the server-verified `owner_user_id` and `workspace_id` in Cloud SQL PostgreSQL.
- **Dual Authentication**: Firebase Authentication (Google Sign-In verified via `firebase-admin`) plus secure Email/Password accounts (`scrypt` password hashing, email verification tokens, password reset with session revocation, optional RFC 6238 TOTP MFA, revocable `auth_sessions`, and `HttpOnly` cookies / in-memory Bearer tokens—never `localStorage`).
- **Explicit Gemini AI Privacy Controls**: Server-only `GEMINI_API_KEY`, server-persisted per-category consent (OFF by default; returns HTTP `403` without consent), automatic PII redaction & payload minimization, and cross-user context blocking.
- **Private File Vault**: Uploaded spectra, chromatograms, and generated PDF reports are stored outside static web directories (`storage/private/`) with MIME/magic-byte validation, path-traversal prevention, and owner-restricted 3-minute HMAC-SHA256 signed download URLs.
- **Safe Synthetic Demonstration Mode**: Public landing page and isolated client-memory synthetic demo workspace (`?demo=1`) with zero access to production user data, private files, or server secrets.
- **Append-Only Audit Trail**: Cryptographic SHA-256 hash-chained audit logging tracking actor, role, action, timestamps, previous/updated values, software/algorithm version, and data origin (`raw` / `processed` / `calculated` / `ai-suggested`).

## Local Development & Verification

```bash
# 1. Configure environment variables (never commit .env)
cp .env.example .env

# 2. Install dependencies
npm install

# 3. Run typecheck and deterministic scientific engine unit tests
npm run lint
npm run test:engine

# 4. Run full 12-scenario security & isolation test suite (requires PostgreSQL env vars)
npm run test:security

# 5. Start development server on port 3000
npm run dev
```

## Compliance & Transparency Notice
ChromAI implements engineering controls for data isolation, traceability, and privacy, but **does not claim formal 21 CFR Part 11, GMP/GLP, or ISO/IEC 17025 accreditation or regulatory certification**. Analytical conclusions require qualified chemist review.
