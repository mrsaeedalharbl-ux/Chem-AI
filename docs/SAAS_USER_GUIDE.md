# ChromAI 5.0 — Commercial SaaS User Guide

## 1. Getting Started & 10-Step Onboarding
When you register a new account via Google Sign-In (Firebase Auth) or Email + Password:
1. ChromAI automatically provisions your isolated **Organization**, primary **Laboratory Workspace**, and **14-day Laboratory Trial**.
2. Open **Commercial & SaaS -> Setup Assistant** to walk through the 10-step persisted onboarding checklist (discipline, techniques, instruments, RBAC roles, QC rules, method templates, team invites, synthetic test run, and AI privacy preferences). You may skip and return at any time.

## 2. Commercial Roles (7 Tiers)
| Role | Scientific Analysis | Review / Approve | Method Library Verify | Billing & Org Admin | Platform Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Organization Owner** | Yes | Yes | Yes | Yes | No |
| **Laboratory Administrator** | Yes | Yes | Yes | Yes | No |
| **QA Manager** | Yes | Yes | Yes | No | No |
| **Laboratory Reviewer** | Read/Review | Yes | No | No | No |
| **Laboratory Analyst** | Yes | No | Draft only | No | No |
| **External Customer** | Own orders only | No | No | No | No |
| **Platform Support Administrator** | **Zero automatic access** | No | No | Aggregate only | Yes |

## 3. Scientific Review & Approval Workflow (6 Stages)
1. **Analyst Processing** -> **Automated Scientific Checks** -> **Reviewer Inspection** -> **QA Review** -> **Final Approval** -> **Report Release**.
2. Once a run reaches **Final Approval**, ChromAI records an internal documented SHA-256 signature (user, role, UTC timestamp, payload hash) and locks the version (`isLocked = true`).
3. Any direct mutation attempt on a locked run returns `409 Conflict`. To modify an approved analysis, click **Create New Revision** with a mandatory documented change reason (`v2`, `v3`, ...).
4. **Transparency Disclosure**: Internal approval signatures provide documented laboratory traceability and do **not** constitute formal FDA 21 CFR Part 11 or ISO/IEC 17025 certification.

## 4. Analytical Method Library
- Store versioned SOPs for `HPLC`, `UHPLC`, `GC`, `GC-MS`, `IC`, `UV-Vis`, `FTIR`, and `Raman`.
- Every newly created, imported, or duplicated method starts as **`Unverified Method` / `Draft`**. Only `QA Manager`, `Laboratory Administrator`, or `Organization Owner` can mark a method **`Verified Method` / `Approved`**.

## 5. Customer Portal & Temporary Result Sharing
- Track external orders through `Submitted -> Received -> In Progress -> Under Review -> Approved -> Completed`.
- Issue expiring, revocable public share links (`/api/share/shr_...`) exposing only authorized summaries and short-lived signed file downloads with zero internal lab leakage.
