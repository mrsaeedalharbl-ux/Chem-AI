<div align="center">

<img src="assets/branding/chromai-banner.svg" alt="ChromAI — AI Lab Edition Banner" width="100%" />

# ChromAI — AI Lab Edition

**Scientific Analytical Chemistry, Chromatography Signal Processing & Multi-Tenant Laboratory SaaS Platform**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-1D4ED8.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x%20%2F%207.x-2563EB.svg)](package.json)
[![React 19](https://img.shields.io/badge/React-19-0EA5E9.svg)](package.json)
[![PostgreSQL + Drizzle ORM](https://img.shields.io/badge/PostgreSQL-Drizzle_ORM_%2B_RLS-0F766E.svg)](src/db/schema.ts)
[![Bilingual EN/AR](https://img.shields.io/badge/Languages-English_LTR_%7C_Arabic_RTL-475569.svg)](src/i18n/translations.ts)

[Architecture](docs/ARCHITECTURE.md) · [Scientific Engine](docs/SCIENTIFIC_ENGINE.md) · [API Reference](docs/API.md) · [Security & Privacy](docs/SECURITY.md) · [Documentation Index](docs/README.md)

</div>

---

## Overview

**ChromAI** is a full-stack analytical chemistry and laboratory informatics platform designed for analytical chemists, QC supervisors, academic researchers, and multi-site laboratories. It unifies **deterministic chromatographic signal processing**, **spectroscopy**, **multivariate chemometrics**, **ICH Q2(R2) method validation**, **Westgard quality control**, **LIMS/ELN operations**, **bilingual A4 PDF reporting**, and an **opt-in, data-grounded AI Laboratory Copilot** inside a multi-tenant PostgreSQL architecture.

> **Scientific Integrity Principle:** All peak detection, baseline subtraction, numerical integration, regression calibration, uncertainty estimation, QC rules, and chemometrics run **deterministically in pure TypeScript** with immutable raw data. External AI assistance is strictly **opt-in**, receives only computed metrics (with secret/PII redaction), and never fabricates measurements or regulatory release decisions.

---

## Verified Core Capabilities

| Domain | Implemented Modules & Algorithms | Documentation |
| --- | --- | --- |
| **Chromatography Core** | CSV / TSV / LabSolutions / XLSX / JCAMP-DX / Image digitization import; robust MAD & windowed baseline noise estimation; Savitzky-Golay, Gaussian, Median & Moving-Average smoothing; AsLS, airPLS, Rolling-Ball, Linear & Polynomial baseline subtraction; topographic prominence filtering; `confirmed`/`uncertain`/`rejected` candidate auditing; USP Tf, As, FWHM, Plates (`N`), Resolution (`Rs`), and Perpendicular / Valley-to-Valley / Tangent-Skim integration | [docs/CHROMATOGRAPHY.md](docs/CHROMATOGRAPHY.md) |
| **Quantitative Calibration** | External Standard, Internal Standard (`A_analyte / A_IS`), and Standard Addition; OLS & WLS (`1/x`, `1/x²`); residual analysis, outlier flagging, ICH Q2(R1) LOD/LOQ, inverse prediction uncertainty (`±U95`), and spike recovery % | [docs/SCIENTIFIC_ENGINE.md](docs/SCIENTIFIC_ENGINE.md) |
| **Spectral Intelligence** | FTIR, UV-Vis, Raman, and MS spectrum viewing, baseline correction, peak picking, and cosine/Pearson reference library matching | [docs/SPECTRAL_ANALYSIS.md](docs/SPECTRAL_ANALYSIS.md) |
| **Chemometrics** | SNV, First Derivative, Mean-Center, Autoscale; PCA with Hotelling `T²` & Q-Residual outlier detection; NIPALS PLS1 with LOOCV (`Q²`, RMSEC, RMSECV, RMSEP, VIP); PLS-DA & K-Means clustering | [docs/CHEMOMETRICS.md](docs/CHEMOMETRICS.md) |
| **Method Validation & DoE** | Configurable ICH Q2(R2) validation matrix (linearity, precision, accuracy, specificity, robustness) + Central Composite / Factorial Response Surface DoE | [docs/METHOD_VALIDATION.md](docs/METHOD_VALIDATION.md) |
| **Quality Control (QC)** | Shewhart / Levey-Jennings charts (`±1σ`, `±2σ`, `±3σ`) with automated Westgard rule evaluation (`1-2s`, `1-3s`, `2-2s`, `R-4s`, `4-1s`, `10x`) | [docs/QUALITY_CONTROL.md](docs/QUALITY_CONTROL.md) |
| **AI Laboratory Copilot** | Opt-in server-side Gemini proxy (`/api/ai/copilot`) grounded in measured peaks, calibration residuals, and QC alerts, citing exact Peak IDs with separate Chemistry Tutor & Quiz mode | [docs/AI_COPILOT.md](docs/AI_COPILOT.md) |
| **LIMS, ELN & Reports** | Sample tracking, reagent/CRM inventory, Electronic Lab Notebook, instrument maintenance registry, workflow alerts, and bilingual (EN LTR / AR RTL) A4 PDF report generation via headless Chromium | [docs/LIMS_ELN.md](docs/LIMS_ELN.md) |
| **Commercial SaaS & Governance** | Multi-organization & multi-workspace isolation (32 PostgreSQL tables + RLS migrations), Owner Control Center, RBAC, Customer Portal, Review & Sign-Off workflows, Method Library, Lab BI, Scoped API Keys & Webhooks, and hash-chained audit logs | [docs/DATABASE.md](docs/DATABASE.md) |

---

## Application Screenshots (Safe Synthetic Demo Mode)

All screenshots below are captured directly from the running application in **Safe Synthetic Demo Mode (`?demo=1`)** using deterministic synthetic reference runs — containing zero real laboratory records or personal data.

| Role-Personalized Dashboard | Interactive Chromatogram Workspace |
| :---: | :---: |
| ![Dashboard](assets/screenshots/dashboard.png) | ![Chromatogram Viewer](assets/screenshots/chromatogram-viewer.png) |

| Peak Detection & Candidate Audit | Owner Control Center |
| :---: | :---: |
| ![Peak Analysis](assets/screenshots/peak-analysis.png) | ![Owner Control Center](assets/screenshots/owner-control-center.png) |

| Spectral Intelligence | Chemometrics (PCA / PLS) |
| :---: | :---: |
| ![Spectral Intelligence](assets/screenshots/spectral-intelligence.png) | ![Chemometrics](assets/screenshots/chemometrics.png) |

| Quality Control (Westgard) | AI Laboratory Copilot |
| :---: | :---: |
| ![QC Dashboard](assets/screenshots/qc-dashboard.png) | ![AI Copilot](assets/screenshots/ai-copilot.png) |

<details>
<summary>View additional module screenshots (Method Validation, LIMS/ELN, PDF Reports, Landing)</summary>

| Method Validation | LIMS & ELN |
| :---: | :---: |
| ![Method Validation](assets/screenshots/method-validation.png) | ![LIMS and ELN](assets/screenshots/lims-eln.png) |

| A4 Bilingual PDF Reports | Secure Landing & Demo Entry |
| :---: | :---: |
| ![PDF Reports](assets/screenshots/pdf-report.png) | ![Demo Landing](assets/screenshots/demo-landing.png) |

</details>

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + TypeScript SPA (EN LTR / AR RTL · Light / Dark)"]
    UI["Role Dashboard · Owner Center · Guided Workflows"]
    Engine["Deterministic Scientific Engine\n(Signal · Peaks · Quant · Spectral · PCA/PLS · QC · ICH Q2)"]
    Demo["Safe Synthetic Demo Mode (?demo=1)\nIn-Memory Only · Zero DB Access"]
  end

  subgraph Server["Express + TypeScript Backend (server.ts)"]
    Auth["Auth & Tenant Middleware\n(HttpOnly Cookie · Firebase JWT · Scoped API Key)"]
    API["REST API (/api/* & /api/v1/*)\nRBAC · Rate Limiting · Hash-Chained Audit"]
    AIProxy["Opt-In Gemini AI Proxy\n(Consent Check + PII/Secret Redaction)"]
    PDF["A4 PDF Generator\n(Headless Chromium + HTML Escaping)"]
  end

  subgraph Data["PostgreSQL (Cloud SQL / Local PG 16)"]
    PG["32 Multi-Tenant Tables (Drizzle ORM)\nRow-Level Security (RLS) Migrations"]
  end

  UI --> Engine
  UI -->|"Same-Origin Credentials"| Auth
  Auth --> API
  API --> PG
  API --> AIProxy
  API --> PDF
```

Detailed diagrams are stored in [`assets/diagrams/architecture.mmd`](assets/diagrams/architecture.mmd), [`assets/diagrams/data-flow.mmd`](assets/diagrams/data-flow.mmd), and [`assets/diagrams/security-model.mmd`](assets/diagrams/security-model.mmd).

---

## Quick Start

### Prerequisites

- **Node.js 22+** and **npm**
- **PostgreSQL 15/16** (optional for exploring Safe Synthetic Demo Mode or running scientific unit tests; required for multi-user authentication and persistence)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and populate only the integrations you intend to use:

```bash
cp .env.example .env
```

Never commit `.env` or hardcode secrets in client files. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the complete environment variable matrix.

### 3. Run Locally

```bash
npm run dev
```

- **Secure Sign-In / Landing**: `http://localhost:3000/`
- **Safe Synthetic Demo Mode** (no database or API key required): `http://localhost:3000/?demo=1`

### 4. Run Verification & Tests

```bash
# TypeScript static verification
npm run lint

# Deterministic scientific & signal-processing test suite (31 tests)
npm run test:all-engine

# Production bundle build
npm run build

# Multi-tenant security & SaaS integration tests (requires configured PostgreSQL)
npm run test:security
npm run test:v5
```

---

## Repository Structure

```text
.
├── assets/
│   ├── branding/          # ChromAI SVG logo, repository banner, and social preview
│   ├── diagrams/          # Mermaid architecture, data-flow, and security diagrams
│   └── screenshots/       # Verified Safe Synthetic Demo Mode screenshots
├── docs/                  # 20-document technical, scientific, security & operations suite
├── migrations/            # PostgreSQL Row-Level Security (RLS) SQL migrations
├── server/                # Express routes, auth/RBAC middleware, Gemini proxy, PDF renderer
├── src/
│   ├── components/        # Modular React views + DesignSystem UI primitives
│   ├── db/                # Drizzle ORM schema (32 tables) and PostgreSQL connection pool
│   ├── engine/            # Pure TypeScript scientific processing & verification test suites
│   ├── i18n/              # English (LTR) and Arabic (RTL) translation dictionaries
│   ├── lib/               # API client & Firebase client SDK initialization
│   └── security/          # Multi-tenant security and SaaS v5 integration tests
├── .github/               # CI/CD workflows, Dependabot, PR & structured issue templates
├── server.ts              # Unified Express + Vite dev / production HTTP entry point
└── docker-compose.yml     # Local PostgreSQL 16 + ChromAI container stack
```

---

## Scientific Reliability & Regulatory Notice

- **Deterministic Verification**: Core peak geometry, baseline subtraction, noisy-CSV false-peak suppression, calibration regression, and Westgard rules are covered by automated unit tests (`src/engine/engine.test.ts` and `src/engine/processingEngine.test.ts`) plus an in-app 7-benchmark ground-truth verification suite.
- **Non-Certification Disclosure**: ChromAI provides audit trails, immutable raw-data preservation, and ICH Q2 / USP calculation support, **but is NOT independently certified for FDA 21 CFR Part 11, EU Annex 11, or ISO/IEC 17025 compliance**. Regulated laboratories must perform formal Installation, Operational, and Performance Qualification (IQ/OQ/PQ) prior to regulated release decisions.

---

## Security & Privacy

- **Tenant Isolation**: Every workspace record is scoped by `organization_id` and `workspace_id`, reinforced with PostgreSQL Row-Level Security policies (`migrations/`).
- **Opt-In AI Privacy**: `ai_consents.enabled` defaults to `false`. Users must explicitly authorize sharing computed summaries before `/api/ai/*` invokes Gemini; server middleware strips secrets and PII before forwarding.
- **Disclosure**: Never report security vulnerabilities via public issues. Follow [docs/SECURITY.md](docs/SECURITY.md).

---

## Contributing & License

Contributions are welcome under the standards in [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).  
ChromAI is licensed under the [Apache License 2.0](LICENSE).
