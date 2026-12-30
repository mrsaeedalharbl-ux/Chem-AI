# ChromAI v4.0 — Public Deployment Guide (Google Cloud Run + Cloud SQL)

## 1. Environment Separation
Maintain separate Google Cloud projects or separate Cloud Run services and Cloud SQL databases for:
- **Development**: `cloud_sql_development_database` (AI Studio / local dev)
- **Staging**: `chromai-v4-staging` + dedicated staging PostgreSQL database
- **Production**: `chromai-v4-prod` + `cloud_sql_production_database` with automated daily Cloud SQL backups and Point-in-Time Recovery (PITR)

## 2. Required Secrets (Google Cloud Secret Manager)
Store the following exclusively in Secret Manager (never commit to Git or embed in frontend bundles):
- `GEMINI_API_KEY`: Server-side Google Gemini API key
- `SESSION_SECRET`: 64-character random hex string (`openssl rand -hex 32`)
- `SQL_USER`: Least-privilege PostgreSQL data read/write user
- `SQL_PASSWORD`: Strong password for `SQL_USER`

## 3. Database Migration & RLS Hardening
1. Push all 32 tables with Drizzle using admin credentials (`SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`):
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
2. Apply PostgreSQL Row-Level Security, audit-log immutability, and approved-analysis lock triggers from both `migrations/0001_rls_policies.sql` and `migrations/0002_v5_commercial_saas_rls.sql`.
3. Configure Cloud SQL automated backups (daily snapshots + 7-day PITR transaction logs).

## 4. Build & Deploy to Cloud Run
Use the included `Dockerfile` and `cloudbuild.yaml`:
```bash
gcloud builds submit --config=cloudbuild.yaml \
  --substitutions=_REGION=europe-west2,_SERVICE_NAME=chromai-v5-prod,_CLOUDSQL_INSTANCE=PROJECT_ID:europe-west2:INSTANCE_NAME
```

## 5. Persistent Private File Storage in Multi-Replica Cloud Run
Local container filesystems on Cloud Run are ephemeral across scaling events. For multi-replica production deployments:
- Mount a private Cloud Storage bucket (via Cloud Storage FUSE or GCS signed URLs) to `/app/storage/private` with Uniform Bucket-Level Access and `Public Access Prevention: enforced`.
- Keep all uploaded spectra, chromatograms, and generated PDF reports strictly out of public buckets and static assets.

## 6. External Configuration Required Before Commercial Launch
- **Payment Provider (Optional — Currently `Not Configured`)**: Set `PAYMENT_PROVIDER` (`stripe` | `moyasar` | `hyperpay` | `tap`) plus its secret and webhook signing secret in Secret Manager to enable live billing checkout; otherwise subscriptions run honestly in trial/sandbox mode with zero card charges.
- **Transactional Email (SMTP / SendGrid / Postmark)** for delivering organization invitations, email verification links, and password reset tokens.
- **Custom Domain & Cloud Armor WAF** in front of Cloud Run for DDoS protection and custom TLS domains.
- **Firebase Console Authorized Domains**: Add your staging and production domains under Firebase Auth → Settings → Authorized Domains.
