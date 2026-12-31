# Changelog

All notable changes to **ChromAI — AI Lab Edition** are documented in this file.

## [5.1.0] - 2026-12-30

### UX/UI & Product Experience Transformation
- Added unified **Owner Control Center** (`owner-center`) with 7 real-data tabs: Business Overview, User Management, Workspaces, Subscriptions, Platform Analytics, Security & Audit, and Configuration (protected by confirmation dialogs and real RBAC permissions).
- Transformed **Main Dashboard** into a role-personalized view (Analytical Chemist, Lab Supervisor, Organization Owner perspectives) with an active attention queue, helpful empty states, and zero fabricated revenue figures.
- Upgraded **Workspace Navigation** with sidebar quick tool filtering, Pinned Favorites (persisted locally), Recently Used tools, custom ChromAI SVG logo mark, 6-step **Guided Chromatography Workflow Bar**, and progressive-disclosure **"How this works?"** contextual module strips.
- Upgraded **Onboarding Wizard** with 5 interactive laboratory role paths and an 8-step workspace readiness checklist.
- Upgraded **AI Laboratory Copilot** with copy-to-clipboard formatted analytical summaries and conversation reset controls.
- Standardized calibrated Light/Dark design tokens, `:focus-visible` keyboard rings, and `prefers-reduced-motion` support in `src/index.css` and `src/components/ui/DesignSystem.tsx`.

### Repository Engineering & Documentation
- Authored complete 20-document technical & scientific documentation suite under `docs/`.
- Created vector branding assets (`assets/branding/`), Mermaid architecture/data-flow/security diagrams (`assets/diagrams/`), and Safe Synthetic Demo Mode screenshot gallery (`assets/screenshots/`).
- Added Apache-2.0 `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `docker-compose.yml`, Dependabot config, release workflow, PR template, and structured GitHub issue templates.
- Added concise scientific & security JSDoc headers to core engine and server modules (`signalProcessing.ts`, `peakEngine.ts`, `quantitation.ts`, `chemometricsEngine.ts`, `authMiddleware.ts`, `pdfReport.ts`).

## [5.0.0] - Commercial SaaS Architecture & Advanced Chromatography Processing Engine
- Upgraded chromatographic processing pipeline to prevent noise-induced false peaks (solving 6,500+ false maxima on raw noisy CSV traces) with robust MAD/windowed noise estimation, Savitzky-Golay/Gaussian/Median smoothing, AsLS/airPLS/Rolling-Ball baseline correction, topographic prominence filtering, candidate audit classification (`confirmed` / `uncertain` / `rejected`), and 16 new unit tests (`processingEngine.test.ts`).
- Implemented multi-tenant PostgreSQL schema (`32` tables with Drizzle ORM + Row-Level Security migrations) covering organizations, workspaces, RBAC, subscriptions, customer portal, method library, review sign-offs, lab BI, API keys/webhooks, and hash-chained audit logs.
- Fixed Vite middleware WebSocket HMR attachment on Express `http.Server` (`server.ts`).

## [4.0.0] - Security, Multi-User Auth & AI Lab Edition
- Added Firebase Auth + HttpOnly session cookie authentication, per-category opt-in Gemini AI consent, PII/secret redaction before external AI calls, and Safe Synthetic Demo Mode (`?demo=1`).
- Added Spectral Intelligence (FTIR, UV-Vis, Raman, MS), Chemometrics (PCA, NIPALS PLS1, PLS-DA, K-Means), ICH Q2(R2) Method Validation, Shewhart/Westgard QC, LIMS/ELN, and bilingual A4 PDF Report generation.
