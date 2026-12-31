# ChromAI Documentation Hub

Welcome to the technical, scientific, and operational documentation for **ChromAI — AI Lab Edition**. Every guide in this directory reflects the implemented codebase in `src/` and `server/`.

## Architecture & Scientific Core

| Document | Scope |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Full-stack React 19 + Express + PostgreSQL + Drizzle + RLS system architecture |
| [SCIENTIFIC_ENGINE.md](SCIENTIFIC_ENGINE.md) | Deterministic mathematical foundations, quantitative calibration, uncertainty (`±U95`), and verification suite |
| [CHROMATOGRAPHY.md](CHROMATOGRAPHY.md) | CSV/JCAMP import validation, noise modeling, Savitzky-Golay/AsLS/airPLS, peak detection, USP geometry, and integration |
| [SPECTRAL_ANALYSIS.md](SPECTRAL_ANALYSIS.md) | FTIR, UV-Vis, Raman, and Mass Spectrometry preprocessing, peak picking, and reference matching |
| [CHEMOMETRICS.md](CHEMOMETRICS.md) | Preprocessing (SNV, 1st derivative), PCA + Hotelling `T²`/Q-residuals, NIPALS PLS1 LOOCV, PLS-DA, and K-Means |
| [METHOD_VALIDATION.md](METHOD_VALIDATION.md) | ICH Q2(R2) method validation criteria and Central Composite / Factorial Response Surface DoE |
| [QUALITY_CONTROL.md](QUALITY_CONTROL.md) | Shewhart / Levey-Jennings control charts and automated Westgard multi-rule evaluation |

## Laboratory Operations & AI

| Document | Scope |
| --- | --- |
| [AI_COPILOT.md](AI_COPILOT.md) | Opt-in Gemini proxy, consent enforcement, secret/PII redaction, grounded Peak ID citations, and Tutor mode |
| [LIMS_ELN.md](LIMS_ELN.md) | Samples, reagents/CRM inventory, Electronic Lab Notebook, instrument maintenance, review sign-offs, and PDF reports |
| [SAAS_USER_GUIDE.md](SAAS_USER_GUIDE.md) | Multi-organization SaaS user guide, Owner Control Center, and role workflows |
| [DEMO_GUIDE.md](DEMO_GUIDE.md) | Safe Synthetic Demo Mode (`?demo=1`) architecture and guided tour |
| [BILLING_GUIDE.md](BILLING_GUIDE.md) | Subscription plans, seat tracking, and integration-ready billing architecture |

## Security, Database, API & Operations

| Document | Scope |
| --- | --- |
| [SECURITY.md](SECURITY.md) | Threat model, authentication (HttpOnly cookies, Firebase JWT, API keys), RBAC, RLS, and vulnerability reporting |
| [PRIVACY.md](PRIVACY.md) | Data minimization, AI opt-in consent, PII redaction, data export, and account deletion |
| [DATABASE.md](DATABASE.md) | PostgreSQL 32-table Drizzle schema, tenant keys, migrations, and Row-Level Security |
| [API.md](API.md) | Express REST endpoints (`/api/*` and `/api/v1/*`), authentication headers, rate limits, and error codes |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Environment variables, Docker/Compose, Cloud Run / Cloud SQL deployment, and headless Chromium PDF setup |
| [TESTING.md](TESTING.md) | Unit test suites (`engine.test.ts`, `processingEngine.test.ts`), security tests, and browser QA |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Common CSV parsing, peak detection, Vite/Express, PostgreSQL, and PDF rendering fixes |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Code, scientific verification, bilingual RTL, and PR standards |
| [CHANGELOG.md](CHANGELOG.md) | Version history and release milestones |
| [FAQ.md](FAQ.md) | Frequently asked scientific, security, and deployment questions |
