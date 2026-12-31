# Contributing to ChromAI

Thank you for contributing to **ChromAI — AI Lab Edition**. Because ChromAI handles analytical chemistry computations and multi-tenant laboratory data, every contribution must prioritize **mathematical accuracy**, **data integrity**, and **security isolation**.

## Development Workflow

1. **Fork & Branch**: Create a descriptive feature branch (`feat/peak-deconvolution`, `fix/rtl-header`, `docs/calibration-guide`).
2. **Install Dependencies**:
   ```bash
   npm install
   ```
3. **Run Local Dev Server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000/?demo=1` for Safe Synthetic Demo Mode (no PostgreSQL credentials required for frontend/engine testing).
4. **Verify Quality Gates Before Opening a PR**:
   ```bash
   npm run lint
   npm run test:all-engine
   npm run build
   ```
   If PostgreSQL (`DATABASE_URL` or `SQL_*` variables) is configured, also run:
   ```bash
   npm run test:security
   npm run test:v5
   ```

## Scientific Algorithm Standards

- Never alter raw detector arrays (`raw.times`, `raw.signals`) in place.
- Document equations, units, edge cases, and limitations in JSDoc comments and in the relevant `docs/*.md` reference.
- Add deterministic synthetic ground-truth unit tests in `src/engine/engine.test.ts` or `src/engine/processingEngine.test.ts` whenever introducing or modifying signal-processing, peak-detection, quantitation, QC, or chemometrics math.
- Clearly distinguish measured/calculated quantities from AI-generated advisory suggestions.

## Security & Privacy Rules

- Never commit `.env`, API keys, database credentials, or proprietary customer chromatograms.
- All authenticated API routes must enforce tenant isolation (`organization_id`, `workspace_id`, RBAC permissions).
- Screenshots and fixtures committed to the repository must come exclusively from Safe Synthetic Demo Mode (`?demo=1`).

## UI & Accessibility Rules

- Support both **Light Mode** and **Dark Mode** plus **English (LTR)** and **Arabic (RTL)**.
- Use logical CSS spacing (`ps-*`, `pe-*`, `ms-*`, `me-*`, `text-start`, `text-end`) so Arabic RTL renders cleanly.
- Maintain WCAG AA contrast, visible keyboard focus indicators (`:focus-visible`), and `prefers-reduced-motion` compliance.

See also [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
