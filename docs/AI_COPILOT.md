# AI Laboratory Copilot & Chemistry Tutor

The AI Laboratory Copilot (`src/components/AiLabCopilotView.tsx`, `server/aiRoutes.ts`) provides an **opt-in**, server-side Gemini analytical interpretation assistant strictly grounded in ChromAI's deterministic calculations.

## Privacy & Opt-In Consent Architecture

1. **Default Disabled**: Every newly provisioned account starts with `ai_consents.enabled = false` in PostgreSQL.
2. **Explicit Authorization**: Before `/api/ai/*` will invoke Gemini, both the server-side consent record (or explicit request toggle in Safe Demo Mode) and user authorization checkbox must be enabled.
3. **Server-Side Proxy Only**: `GEMINI_API_KEY` is read exclusively inside `server/aiRoutes.ts` (`process.env.GEMINI_API_KEY`) and is never bundled into or exposed to the browser.
4. **Secret & PII Redaction**: Outbound payloads pass through `server/securityCore.ts` redaction filters to strip emails, phone numbers, API tokens, and sensitive patterns prior to forwarding to Gemini.

## Grounded Scientific Context

When a chemist asks a question, `AiLabCopilotView.tsx` attaches a structured summary of computed metrics only:
- Active chromatogram metadata, noise estimation report, baseline drift %, smoothing distortion warnings, accepted peak metrics (`id`, `rt`, `area`, `areaPercent`, `prominence`, `tf`, `snr`, `platesN`, `flags`), critical-pair resolutions (`Rs`), and sample rejected candidate reasons.
- Active calibration regression (`method`, `weighting`, `slope`, `intercept`, `rSquared`, `lod`, `loq`, outlier labels, unknown recovery %, and replicate stats).
- Active QC Westgard status and ICH Q2(R2) method validation summary.

## Structured Output Contract

Responses are rendered in clearly labeled sections (`AI-GENERATED INTERPRETATION — REQUIRES CHEMIST REVIEW`):
- **Measured / Calculated Values Inspected**
- **Calculation Audit**
- **Possible Analytical Causes (Hypotheses)**
- **Suggested Verification Experiments**
- **Confidence & Uncertainty**
- **Interactive Peak ID Citations** (clicking e.g. `P3` navigates directly to inspect that peak in the Chromatogram Workspace)
- **Copy-to-Clipboard** formatted summary for ELN notes

## Strict Guardrails

- The AI Copilot **never** performs peak integration, baseline subtraction, or regression math itself—it interprets deterministic outputs computed by `src/engine/`.
- The Copilot must not claim positive chemical identification from retention time alone or issue regulatory release decisions.
- A dedicated **Chromatography Tutor & Quiz** tab (`AiAnalystTutorView.tsx`) supports educational walkthroughs for students and newly onboarded technicians.
