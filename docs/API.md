# Backend REST API Reference

ChromAI exposes a unified Express API in `server.ts` mounted alongside the frontend bundle. See also [API_DOCS.md](API_DOCS.md) for extended payload examples.

## Authentication & Tenant Headers

All protected `/api/*` endpoints accept any of:
- **Browser Cookie**: `Cookie: chromai_session=<token>` (`HttpOnly`)
- **Firebase JWT**: `Authorization: Bearer <firebase-id-token>`
- **Workspace API Key** (for `/api/v1/*` and supported routes): `X-API-Key: cai_...` or `Authorization: Bearer cai_...`

Optional tenant selectors (verified against DB membership before honoring):
- `X-Organization-Id: <org-uuid>`
- `X-Workspace-Id: <workspace-uuid>`

## Core Endpoint Groups

| Group | Method & Path | Purpose |
| --- | --- | --- |
| **Health** | `GET /api/health` | Server & database readiness status |
| **Authentication** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/firebase`, `GET /api/auth/session`, `POST /api/auth/logout` | Account creation, credential/Firebase login, session inspection, cookie revocation |
| **Privacy & Security** | `GET /api/privacy/consent`, `PUT /api/privacy/consent`, `GET /api/privacy/export`, `DELETE /api/privacy/delete-account`, `GET /api/audit-logs` | AI opt-in consent, data export, account deletion, hash-chained audit trail |
| **Analyses & Reports** | `GET /api/analyses`, `POST /api/analyses`, `DELETE /api/analyses/:id`, `POST /api/reports/pdf`, `GET /api/reports/history` | Saved chromatogram persistence & server-side A4 PDF generation |
| **QC & Lab State** | `GET /api/qc`, `PUT /api/qc`, `GET /api/lab-state`, `PUT /api/lab-state` | Tenant-isolated Westgard QC series & LIMS/ELN workspace persistence |
| **Opt-In Gemini AI** | `POST /api/ai/copilot`, `POST /api/ai/troubleshoot`, `POST /api/ai/research`, `POST /api/ai/spectral` | Server-side Gemini analytical proxy (enforces consent + redaction) |
| **Organizations & Billing** | `GET /api/org/summary`, `POST /api/org/workspaces`, `POST /api/org/invitations`, `PATCH /api/org/members/:userId`, `GET /api/org/plans`, `POST /api/org/subscription` | Multi-org workspace management, RBAC member controls, subscription plans |
| **Reviews & Methods** | `GET/POST /api/reviews`, `POST /api/reviews/:id/decision`, `GET/POST /api/methods` | Scientific review sign-offs and versioned SOP method library |
| **Portal, BI & Dev** | `GET/POST /api/portal/*`, `GET /api/bi/summary`, `GET/POST /api/developer/api-keys`, `GET/POST /api/developer/webhooks`, `GET /api/v1/analyses` | Client sample orders, Lab BI metrics, scoped API keys, webhook subscriptions, external REST v1 |
| **Platform Admin** | `GET /api/admin/overview` | Restricted to platform operators (`canAccessPlatformAdmin`) |

## Standard Error Format

Errors return JSON with an explicit HTTP status code (`400`, `401`, `403`, `404`, `429`, `500`):

```json
{
  "error": "Explicit consent required before sending workspace data to Gemini AI."
}
```
