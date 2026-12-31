# LIMS, ELN, Workflows & Bilingual A4 PDF Reports

ChromAI integrates practical laboratory operations alongside its analytical engines so chemists can track samples, reagents, instruments, reviews, and certificates without switching spreadsheets.

## Laboratory Management (`src/components/LabManagementView.tsx`, `src/engine/labOpsEngine.ts`)

- **Sample Registry & Tracking**: Register sample IDs, matrices, storage locations, priority levels, and lifecycle statuses (`received`, `in-progress`, `reviewed`, `archived`) with QR code label identifiers.
- **Reagents & Certified Reference Materials (CRMs)**: Track lot numbers, purity/concentration, storage temperature, and expiration dates. Expiring or expired standards automatically raise alerts in **Workflow Automation**.
- **Electronic Lab Notebook (ELN)**: Record timestamped analytical observations, link active chromatogram runs, and maintain structured experiment notes.

## Instrument Intelligence & Maintenance (`src/components/InstrumentTroubleshootView.tsx`)

- Built-in registry covering **Shimadzu GC-2030, Agilent 1260 Infinity II HPLC, Waters ACQUITY UPLC, Thermo Vanquish UHPLC, ICP-MS, FTIR**, plus user-defined custom instruments.
- Tracks column injection counts, calibration due dates, preventive maintenance schedules, and provides an interactive troubleshooting decision guide for backpressure, tailing, carryover, bleed, and ghost peaks.

## Scientific Review & Method Library (`ReviewWorkflowView.tsx`, `MethodLibraryView.tsx`)

- **Review & Approval Workflow**: Analysts submit saved runs for supervisor/QA sign-off (`draft` → `submitted` → `approved` / `rejected`), locking approved versions with recorded audit entries.
- **Method Library**: Versioned SOP templates (HPLC, GC, FTIR) with column, mobile phase, flow, gradient, and detector parameters.

## Bilingual A4 PDF Report Engine (`server/pdfReport.ts`, `src/components/ReportsSettingsView.tsx`)

- Supports **English (LTR)** and **Arabic (RTL)** A4 print layouts (`210mm × 297mm`) rendered server-side via **Headless Chromium** (`execFile` with `--print-to-pdf`, zero shell injection) plus a deterministic pure-Node PDF fallback if Chromium is absent.
- Embeds vector SVG chromatogram & calibration plots, complete peak table (`RT`, `Area`, `%Area`, `Tf`, `N`, `SNR`, flags), unknown quantitation results with `±U95`, audit trail excerpt, optional AI advisory summary (explicitly labeled), software/algorithm version stamps, and non-certification disclosure.
- All user-entered strings pass through `escapeHtml()` and `escapeCssString()` prior to rendering.
