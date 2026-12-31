# Testing & Verification Guide

ChromAI verifies deterministic analytical math, signal-processing robustness, multi-tenant security, and cross-viewport UI behavior through layered automated tests.

## Test Suites

| Command | File(s) | Scope & Requirements |
| --- | --- | --- |
| `npm run lint` | Entire TypeScript project | Strict `tsc --noEmit` static typecheck across frontend, engine, and Express backend |
| `npm run test:engine` | `src/engine/engine.test.ts` | 15 deterministic unit tests covering chromatography peak geometry, AsLS baseline, WLS calibration, LOD/LOQ, `±U95`, Westgard QC, spectral similarity, PCA/PLS, and DoE |
| `npm run test:processing` | `src/engine/processingEngine.test.ts` | 16 deterministic unit tests covering noisy-CSV false-peak suppression (solving 6,500+ false maxima), duplicate timestamps, NaN/Infinity stripping, robust MAD noise estimation, prominence filtering, and second-to-minute time-unit scaling |
| `npm run test:all-engine` | Both engine suites above | All 31 pure-TypeScript scientific engine tests (runs offline with zero external dependencies) |
| `npm run test:security` | `src/security/security.test.ts` | Multi-user session cookies, RBAC denial, cross-tenant isolation, AI opt-in consent, and PII redaction (**requires live PostgreSQL**) |
| `npm run test:v5` | `src/security/saasV5.test.ts` | Commercial SaaS v5 organizations, workspaces, subscriptions, reviews, method library, portal, and API keys (**requires live PostgreSQL**) |
| `npm run build` | Vite production bundle | Validates full frontend bundling and asset integrity |

## In-App 7-Benchmark Verification Suite

Inside the running application (**History & Validation** module), chemists can execute `runScientificValidationSuite()` (`src/engine/validationSuite.ts`) on demand to verify synthetic ground-truth retention times, Gaussian peak areas, USP tailing factors, calibration slope/intercept recovery, and Westgard rule firing directly in the browser.

## Browser & Responsive QA Checklist

When validating UI changes locally (`http://localhost:3000/?demo=1`), verify:
1. **Zero browser console errors and zero uncaught page errors**.
2. **Desktop (1440×900)**, **Tablet (834×1112)**, and **Mobile (390×844)** layouts with zero unintended horizontal overflow.
3. **Light Mode & Dark Mode** contrast and chart readability.
4. **English (LTR) & Arabic (RTL)** layout mirroring, sidebar drawer direction, and tabular numerals.
