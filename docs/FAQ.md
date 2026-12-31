# Frequently Asked Questions (FAQ)

### Does ChromAI use AI to calculate peak areas, retention times, or concentrations?
**No.** All peak detection, smoothing, baseline subtraction, trapezoidal integration, weighted linear regression, LOD/LOQ, `±U95` uncertainty, PCA/PLS chemometrics, and Westgard QC rules are computed **100% deterministically** in pure TypeScript (`src/engine/`). The optional Gemini AI Laboratory Copilot only interprets already-computed metrics when the user explicitly enables data-sharing consent.

### Can I test ChromAI without setting up PostgreSQL or a Gemini API key?
**Yes.** Start the server (`npm run dev`) and open `http://localhost:3000/?demo=1`. Safe Synthetic Demo Mode runs completely in browser memory with built-in synthetic GC/HPLC chromatograms, spectra, calibration curves, and QC series.

### Is ChromAI certified for FDA 21 CFR Part 11 or ISO/IEC 17025?
**No.** While ChromAI implements technical building blocks such as immutable raw traces, versioned analyses, review sign-offs, RBAC, and SHA-256 hash-chained audit logs, it is **not** independently certified for FDA 21 CFR Part 11, EU Annex 11, or ISO/IEC 17025. Regulated laboratories must perform their own formal qualification (IQ/OQ/PQ) and procedural validation.

### Why did my noisy CSV previously produce thousands of peaks, and how does ChromAI prevent that?
Naïve peak pickers count every raw local maximum as a peak. ChromAI validates timestamps and non-finite values, estimates noise robustly using first-difference and windowed baseline MAD, applies Savitzky-Golay/Gaussian/Median denoising and AsLS/airPLS baseline subtraction, and filters candidates by SNR, topographic prominence, minimum peak width, and minimum peak distance while logging rejected candidates for auditability.

### Does ChromAI support Arabic and Right-to-Left (RTL) laboratory reports?
**Yes.** Both the interactive web workspace (`EN` / `AR` toggle) and the server-side A4 PDF report generator (`server/pdfReport.ts`) support full English LTR and Arabic RTL layouts.

### Where is my data stored, and how is tenant isolation enforced?
Authenticated accounts store data in PostgreSQL (32 Drizzle ORM tables) scoped by `organization_id` and `workspace_id`, enforced both by server-side RBAC/membership middleware (`server/authMiddleware.ts`) and PostgreSQL Row-Level Security policies (`migrations/`).
