# Deployment & Operations Guide

ChromAI runs as a unified Node.js 22 HTTP server (`server.ts`) listening on port `3000`, serving the compiled Vite frontend bundle (`dist/`) and Express `/api/*` routes from a single origin.

## Environment Variables

Copy `.env.example` to `.env` for local development or inject secrets via your cloud secret manager (never commit `.env`):

| Variable | Required? | Purpose |
| --- | --- | --- |
| `PORT` | Optional (default `3000`) | HTTP listening port |
| `NODE_ENV` | Production (`production`) | Enables static `dist/` serving and `Secure; SameSite=None; Partitioned` cookies |
| `DATABASE_URL` or `SQL_HOST` / `SQL_PORT` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DATABASE` | For persistent accounts | PostgreSQL / Cloud SQL connection |
| `INSTANCE_CONNECTION_NAME` | Optional (Cloud Run + Cloud SQL) | Cloud SQL Unix socket path (`/cloudsql/<name>`) |
| `GEMINI_API_KEY` | Optional (for AI Copilot) | Server-side Gemini API key (never exposed to browser) |
| `APP_URL` | Recommended | Public base URL for webhook callbacks and external share links |
| `DISABLE_HMR` | Optional (`true` in proxies) | Disables file watching while keeping Vite middleware stable |

## Local Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

Services started:
- `postgres`: PostgreSQL 16 (`localhost:5432`) with persistent volume `chromai_pgdata`
- `chromai`: Production Express + compiled Vite bundle (`http://localhost:3000`)

## Cloud Run & Cloud SQL Production Build

1. **Build Frontend**:
   ```bash
   npm ci
   npm run build
   ```
2. **Apply Database Schema & RLS**:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   psql "$DATABASE_URL" -f migrations/0001_rls_security.sql
   psql "$DATABASE_URL" -f migrations/0002_saas_v5_rls.sql
   ```
3. **Start Production Server**:
   ```bash
   NODE_ENV=production npm run start
   ```
4. **Headless Chromium for A4 PDF Reports**: Ensure Chromium (`chromium` or `google-chrome`) is installed in the container image for full vector SVG + Arabic RTL PDF rendering. If absent, `server/pdfReport.ts` automatically falls back to its pure-Node PDF generator.
5. **Health Check**: Configure load balancer health checks against `GET /api/health`.
