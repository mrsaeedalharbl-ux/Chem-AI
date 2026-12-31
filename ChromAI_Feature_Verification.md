# ChromAI — Feature Verification & Evidence Matrix

**Audit Date:** 2026-12-30  
**Audited Application:** ChromAI — AI Lab Edition (v5.1 codebase, `src/` + `server/` + `migrations/`)  
**Automated Test Evidence Verified During Audit:**
- `npm run lint` (`tsc --noEmit`): **0 errors**
- `npm run build` (Vite production bundle): **Succeeded**
- `npm run test:all-engine` (`src/engine/engine.test.ts` + `src/engine/processingEngine.test.ts`): **31/31 passing**
- `npm run test:security` (`src/security/security.test.ts`): **12/12 passing** (live PostgreSQL)
- `npm run test:v5` (`src/security/saasV5.test.ts`): **8/8 passing** (live PostgreSQL)
- Live browser verification (`http://localhost:3000/?demo=1` via Chromium): **0 console errors**, Desktop/Tablet/Mobile + Light/Dark + EN LTR/AR RTL verified.

---

## Status Classification Key

- **Available & Tested**: Implemented in production code and verified via automated tests and/or live browser inspection.
- **Available — Requires Lab Validation**: Implemented and working in the app, but analytical accuracy or regulatory suitability requires site-specific laboratory qualification (IQ/OQ/PQ) or chemist verification.
- **Experimental / Advisory**: Working feature intended for assistance, education, or preliminary screening; outputs are non-definitive.
- **Planned Future**: Not currently implemented; listed transparently on Slide 17 (Roadmap) only.

---

## Claim-by-Claim Verification Matrix

| Presentation Claim | Status | Code / Test Evidence | Limitations & Required Disclosure |
| --- | --- | --- | --- |
| **Chromatography Import (CSV, TSV, TXT, LabSolutions ASCII, XLSX, JCAMP-DX)** | Available & Tested | `src/engine/parsers.ts`, `src/components/ImportView.tsx`, `engine.test.ts` Test 5, `processingEngine.test.ts` Test 12 | Vendor binary formats (`.lcd`, `.raw`, `.D`, `.wiff`) are not natively parsed; export to open CSV/JCAMP/ASCII first. |
| **Chart Image / Printout Digitization** | Experimental / Advisory | `src/components/ImportView.tsx` | Useful for digitizing legacy plots; subject to axis calibration and image resolution error—never substitutes for raw digital detector files. |
| **Signal Denoising & Baseline Correction (Savitzky-Golay, Gaussian, Median, Moving Avg; AsLS, airPLS, Rolling Ball, Linear, Polynomial)** | Available & Tested | `src/engine/signalProcessing.ts`, `engine.test.ts` Tests 2–3, `processingEngine.test.ts` Tests 1–16 | Excessive smoothing windows can attenuate narrow peaks (`validateSmoothingParameters()` flags distortion risk). |
| **Noisy-CSV False-Peak Suppression (MAD / Windowed Noise + Prominence + Candidate Audit)** | Available & Tested | `src/engine/peakEngine.ts`, `processingEngine.test.ts` Test 2 (20,000-pt noisy stress test: 6,699 raw maxima reduced to 6 true peaks, F1 = 1.000) & Test 13 (0 false positives on pure noise) | Presets (`Sensitive`, `Balanced`, `Strict`) are starting heuristics; chemists must verify peak bounds on complex real matrices. |
| **USP/EP Peak Metrics & Manual Integration (`RT`, `Area`, `%Area`, `Tf`, `As`, `FWHM`, `N`, `Rs`, Perpendicular/Valley/Tangent Skim)** | Available & Tested | `src/engine/peakEngine.ts`, `src/components/ChromatogramWorkspaceView.tsx`, `engine.test.ts` Tests 1, 4 | Severely co-eluted shoulders (`Rs < 0.8`) and saturated flat-top peaks are flagged as estimated; Gaussian deconvolution is not automatic. |
| **Quantitative Calibration (External Std, Internal Std, Standard Addition; OLS, `1/x`, `1/x²` WLS; LOD/LOQ; `±U95`; Recovery %)** | Available & Tested | `src/engine/quantitation.ts`, `src/components/QuantitativeView.tsx`, `engine.test.ts` Test 6 | Assumes linear response; ICH Q2(R1) regression-based LOD/LOQ is a mathematical estimate and must be confirmed experimentally with low-level spiked blanks. |
| **Sample Overlay & Batch Comparison (Blank Carryover, RT Drift, Saturation)** | Available & Tested | `src/components/ComparisonView.tsx`, `engine.test.ts` Test 7 | Requires consistent time units across compared runs. |
| **Spectral Intelligence (FTIR, UV-Vis, Raman, MS Visualization, Peak Picking, Cosine/Pearson Matching)** | Available — Requires Lab Validation | `src/engine/spectralEngine.ts`, `src/components/SpectralIntelligenceView.tsx`, `engine.test.ts` Test 11 | Built-in library is a compact demonstration reference; does **not** replace licensed NIST/Wiley/Sadtler libraries or confirm compound identity alone. |
| **Chemometrics (SNV, 1st Derivative, PCA + Hotelling `T²`/Q-Residuals, NIPALS PLS1 LOOCV, PLS-DA, K-Means)** | Available & Tested | `src/engine/chemometricsEngine.ts`, `src/components/ChemometricsView.tsx`, `engine.test.ts` Test 12 | Linear latent-variable models only; small datasets (`n < 6`) trigger explicit overfitting warnings. |
| **Method Development DoE (Factorial / CCD RSM) & ICH Q2(R2) Method Validation Center** | Available — Requires Lab Validation | `src/engine/doeEngine.ts`, `src/engine/validationCenterEngine.ts`, `src/components/MethodDevValidationView.tsx`, `engine.test.ts` Tests 13–14 | Acceptance thresholds are configurable templates; passing checks does not represent official regulatory validation. |
| **Quality Control (Shewhart / Levey-Jennings Charts & Westgard Rules `1-2s`, `1-3s`, `2-2s`, `R-4s`, `4-1s`, `10x`)** | Available & Tested | `src/engine/qcEngine.ts`, `src/components/QualityControlView.tsx`, `engine.test.ts` Test 8 | Depends on accurate laboratory-established historical mean and SD. |
| **Opt-In AI Laboratory Copilot & Chemistry Tutor (Server-Side Gemini Proxy)** | Experimental / Advisory | `src/components/AiLabCopilotView.tsx`, `server/aiRoutes.ts`, `security.test.ts` Tests 8–9 | Strictly opt-in (`ai_consents.enabled = false` by default). Advisory reasoning only—never computes peak areas or replaces chemist judgment. |
| **LIMS, ELN, Instrument Maintenance, Method Library & 6-Stage Scientific Review Sign-Off** | Available & Tested | `src/engine/labOpsEngine.ts`, `src/components/LabManagementView.tsx`, `ReviewWorkflowView.tsx`, `MethodLibraryView.tsx`, `saasV5.test.ts` Tests 5–6 | Version locking and approvals support internal lab workflows; not independently certified for 21 CFR Part 11 or EU Annex 11. |
| **Bilingual A4 PDF Reports (EN LTR & AR RTL)** | Available & Tested | `server/pdfReport.ts`, `src/components/ReportsSettingsView.tsx`, `engine.test.ts` Test 9 | Headless Chromium renders full vector SVG + RTL typography; falls back to pure-Node PDF if Chromium binary is absent on host. |
| **Multi-Tenant Security, Auth, RBAC, PostgreSQL RLS, Hash-Chained Audit & Owner Control Center** | Available & Tested | `server/authMiddleware.ts`, `src/db/schema.ts` (32 tables), `migrations/0001_rls_security.sql`, `0002_saas_v5_rls.sql`, `OwnerControlCenterView.tsx`, `security.test.ts` Tests 1–12, `saasV5.test.ts` Tests 1–8 | Subscription billing UI is integration-ready (no live Stripe/payment processor keys enabled by default). Zero absolute security guarantees. |
| **Safe Synthetic Demo Mode (`?demo=1`)** | Available & Tested | `src/engine/syntheticDatasets.ts`, `src/App.tsx`, `DemoLandingView.tsx` | Runs 100% in browser memory on clearly labeled `[Synthetic]` datasets; zero database access. |
| **Native Vendor Binary Decoders (`.lcd`, `.D`, `.raw`, `.wiff`), Direct Instrument Streaming, Certified 21 CFR Part 11 Qualification Kit, Live Payment Gateway** | Planned Future | Not implemented in current codebase | Explicitly labeled as **Planned Future** on Slide 17 only. |
