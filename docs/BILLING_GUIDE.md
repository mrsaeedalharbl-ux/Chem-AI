# ChromAI 5.0 — SaaS Subscriptions & Billing Guide

## 1. Configurable Subscription Tiers
ChromAI ships with 3 database-backed subscription plans (`subscription_plans` table) whose **trial/indicative rates** and quotas can be updated from the **Platform Admin Dashboard** (`PATCH /api/platform-admin/plans/:code`):

| Plan | Default Labs | Default Members | Monthly Analyses | Storage | Monthly AI Calls | Customer Portal | Lab BI & API/Webhooks |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Individual** (`individual`) | 1 | 1 | 100 | 250 MB | 50 | Locked | Locked |
| **Laboratory** (`laboratory`) | 5 | 15 | 1,500 | 2,048 MB | 500 | Included | Included |
| **Enterprise** (`enterprise`) | 50 | 250 | 25,000 | 25,600 MB | 5,000 | Included | Included |

> **Honest Pricing Notice**: Displayed figures are configurable trial/indicative defaults editable by the platform operator. ChromAI never invents final commercial contracts or laboratory analysis costs.

## 2. Server-Side Quota Enforcement
Quotas are enforced on the server before resource creation:
- Creating lab workspaces beyond `maxLabs` returns `403 PLAN_QUOTA_EXCEEDED`.
- Inviting team members beyond `maxMembers` returns `403 PLAN_QUOTA_EXCEEDED`.
- Accessing Customer Portal, Laboratory BI, API Keys, or Webhooks on a plan where disabled returns `403 PLAN_FEATURE_LOCKED`.
- Usage warnings appear automatically once an organization exceeds **80%** of monthly analyses, storage, or AI calls.

## 3. Payment Provider Adapter (`Not Configured` by Default)
ChromAI includes an extensible payment adapter (`/server/saasPaymentProvider.ts`) ready for **Stripe**, **Moyasar**, **HyperPay**, or **Tap**:
- When no live secret key is configured, the provider explicitly reports **`Not Configured (Trial / Sandbox Mode)`**, keeps subscriptions in `trialing` status, and issues trial invoice records with zero monetary charges.
- **Zero Credit Card Storage**: ChromAI never collects, logs, or stores PAN/CVV numbers in its database.
- Webhook endpoint `POST /api/billing/webhook/:provider` verifies HMAC signatures and returns `503` when unconfigured.

## 4. RBAC Financial Separation
Financial endpoints (`/api/billing/overview`, `/api/billing/subscribe`, `/api/billing/cancel`) are strictly restricted to `Organization Owner` and `Laboratory Administrator`. Standard `Laboratory Analyst`, `Laboratory Reviewer`, `QA Manager`, and `External Customer` roles receive `403 Forbidden`.
