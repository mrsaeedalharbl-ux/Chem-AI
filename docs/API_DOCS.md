# ChromAI 5.0 — REST API & Webhooks Developer Guide

## 1. OpenAPI Specification
ChromAI serves a live OpenAPI 3.1.0 JSON schema at:
```
GET /api/openapi.json
```

## 2. Authentication Methods
1. **Interactive User Sessions**: Firebase Auth ID token (`Authorization: Bearer <idToken>`) or revocable HttpOnly session cookie / Bearer session token.
2. **Organization-Scoped API Keys**: `X-API-Key: chak_<token>` issued from **Commercial & SaaS -> API & Webhooks** by an `Organization Owner` or `Laboratory Administrator` on Laboratory or Enterprise plans.
   - Keys are SHA-256 hashed at rest; the plaintext key is displayed **once** on creation.
   - Every key enforces both **permission scopes** (`samples:read`, `samples:write`, `analyses:read`, `reports:read`, `webhooks:manage`) and a **role ceiling**.
   - Every `/api/v1/*` call is logged in `api_usage_logs`.

## 3. Multi-Organization Context Headers
Authenticated users belonging to multiple organizations or independent lab workspaces can target a verified tenant via:
- `X-Organization-Id: org_...`
- `X-Workspace-Id: ws_...`
Every header is validated against `organization_members` / `workspace_members` server-side before query execution.

## 4. REST API v1 Endpoints
| Method | Endpoint | Required Scope | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/samples` | `samples:read` | List sample orders scoped to the key's organization |
| `POST` | `/api/v1/samples` | `samples:write` | Submit a new sample order and dispatch `sample.created` webhook |
| `GET` | `/api/v1/analyses` | `analyses:read` | List workspace chromatogram analyses & review lock status |
| `GET` | `/api/v1/reports` | `reports:read` | List generated A4 PDF report metadata |
| `POST` | `/api/v1/reports/:reportId/sign` | `reports:read` | Issue a short-lived (180s) HMAC-signed private PDF download URL |

## 5. Webhooks & HMAC-SHA256 Verification
Supported events:
- `sample.created`
- `sample.received`
- `analysis.completed`
- `review.requested`
- `result.approved`
- `report.generated`
- `subscription.changed`

### SSRF Protection
Webhook endpoints MUST use `https://` and are validated against an SSRF guard that rejects `localhost`, `.local`, `.internal`, RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`), and IPv6 loopback/ULA addresses.

### Verifying `X-ChromAI-Signature`
```ts
const expected = crypto
  .createHmac('sha256', webhookSigningSecret)
  .update(rawRequestBody)
  .digest('hex');
// Compare against header value after `sha256=` using crypto.timingSafeEqual
```
