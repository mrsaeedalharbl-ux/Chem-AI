# System Architecture

ChromAI is structured as a modular full-stack TypeScript application combining a deterministic client-side scientific calculation engine with a multi-tenant Express + PostgreSQL backend.

## High-Level Topology

See the Mermaid diagram in [`../assets/diagrams/architecture.mmd`](../assets/diagrams/architecture.mmd) and [`../assets/diagrams/data-flow.mmd`](../assets/diagrams/data-flow.mmd).

```text
Browser (React 19 + Tailwind CSS v4 + TypeScript)
  ├── Deterministic Scientific Engine (src/engine/*)
  │     └── Runs locally for instant interactive parameter tuning without server latency
  ├── Role-Personalized Workspace & Owner Control Center (src/components/*)
  │     └── Bilingual EN (LTR) & AR (RTL) · Calibrated Light & Dark Themes
  └── Safe Synthetic Demo Mode (?demo=1)
        └── Strictly in-memory synthetic datasets; never queries production PostgreSQL

Unified HTTP Server (server.ts — Express + Vite middleware in dev / static dist in prod)
  ├── Authentication & Tenant Guard (server/authMiddleware.ts)
  │     ├── HttpOnly Session Cookie (chromai_session, SHA-256 hashed in DB)
  │     ├── Firebase Auth ID Token (Authorization: Bearer <jwt>)
  │     └── Scoped API Keys (x-api-key / Bearer cai_*)
  ├── Multi-Tenant Lab & Commercial Routes (server/saasV5Routes.ts, server/authRoutes.ts, server/labRoutes.ts)
  ├── Opt-In Gemini AI Proxy (server/aiRoutes.ts)
  │     └── Enforces ai_consents.enabled === true + PII/secret redaction
  └── A4 Bilingual PDF Engine (server/pdfReport.ts)
        └── Headless Chromium --print-to-pdf with pure-Node PDF fallback

Persistence Layer (PostgreSQL 16 + Drizzle ORM)
  ├── 32 relational tables defined in src/db/schema.ts
  └── Row-Level Security (RLS) policies in migrations/0001_rls_security.sql & 0002_saas_v5_rls.sql
```

## Key Architectural Decisions

1. **Deterministic Client Engine (`src/engine/`)**: Chromatographic signal processing (`signalProcessing.ts`, `peakEngine.ts`), calibration (`quantitation.ts`), spectral analysis (`spectralEngine.ts`), chemometrics (`chemometricsEngine.ts`), method validation (`validationCenterEngine.ts`), and Westgard QC (`qcEngine.ts`) are implemented as pure TypeScript modules with zero UI or database dependencies. This allows sub-50ms parameter interactivity and fast `node:test` verification without mocking.
2. **Immutable Raw Traces**: Imported `RawChromatogram` arrays (`times`, `signals`) are preserved unmodified; smoothing, baseline subtraction, and manual integration bounds operate on derived arrays and are recorded in the audit log.
3. **Single HTTP Origin (`server.ts`)**: In development, Express creates an explicit `http.Server` and mounts Vite in middleware mode with `hmr: { server: httpServer }`. In production, Express serves the compiled `dist/` bundle alongside `/api/*` routes on port `3000`, avoiding CORS complexity for HttpOnly session cookies.
4. **Fail-Closed Multi-Tenancy**: Client headers (`X-Organization-Id`, `X-Workspace-Id`) are verified against `organization_members` and `workspace_members` on every request before attaching `req.auth`.
5. **UX Navigation & Progressive Disclosure**: `src/App.tsx` coordinates grouped sidebar navigation with quick tool filtering, locally persisted pinned favorites, recently visited modules, a 6-step `ChromatogramWorkflowBar`, and collapsible `ContextualGuideStrip` panels.
