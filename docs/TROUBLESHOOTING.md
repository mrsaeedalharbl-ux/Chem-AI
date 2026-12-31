# Troubleshooting Guide

## 1. Uploaded CSV Produces Too Many or Too Few Peaks
- **Cause**: Raw detector exports often contain high-frequency electronic noise, baseline drift, or timestamps in seconds (`s`) rather than minutes (`min`).
- **Resolution**:
  1. Verify the detected **Time Unit (`min` vs `s`)** and **Signal Column** in **Import & Data**.
  2. Switch to the **Balanced** or **Strict** processing profile in **Peak Detection**.
  3. Inspect the **Candidate Audit Table** (`confirmed` / `uncertain` / `rejected`) and **Noise Analysis** panel (`auto-robust` MAD vs `windowed-baseline`) to see why candidates were accepted or filtered.
  4. Avoid excessive smoothing windows if a **Smoothing Distortion Warning** appears — narrow peaks can lose apex height if `w` is too large.

## 2. AI Laboratory Copilot Refuses Request (`403` / Consent Required)
- **Cause**: External Gemini AI calls are disabled by default (`ai_consents.enabled = false`).
- **Resolution**: Enable the explicit **AI Data Authorization** checkbox in **AI Laboratory Copilot** or **Security & Privacy**, and verify `GEMINI_API_KEY` is configured on the server environment (`.env`).

## 3. PostgreSQL / Cloud SQL Connection Errors in Local Development
- **Cause**: `DATABASE_URL` or `SQL_*` environment variables are unset or PostgreSQL is not running locally.
- **Resolution**:
  - To explore all scientific tools without a database, open **`http://localhost:3000/?demo=1`** (Safe Synthetic Demo Mode).
  - For full multi-tenant persistence, run `docker compose up postgres` or configure `.env` with valid PostgreSQL credentials and run `npx drizzle-kit push --config=src/db/drizzle.config.ts`.

## 4. A4 PDF Report Falls Back to Simple Layout
- **Cause**: Headless Chromium (`chromium` / `google-chrome`) is not installed on the host `PATH`, triggering the built-in pure-Node PDF fallback.
- **Resolution**: Install Chromium in the container/OS image so `server/pdfReport.ts` renders vector SVG chromatograms and Arabic RTL typography natively.

## 5. TypeScript or Vite Dev Server Issues
- Run `npm run lint` to surface TypeScript errors across `src/` and `server/`.
- Verify port `3000` is free; `server.ts` attaches Vite HMR directly to the Express `http.Server` so no separate port `24678` WebSocket is needed.
