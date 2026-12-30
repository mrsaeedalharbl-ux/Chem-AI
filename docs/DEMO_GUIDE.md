# ChromAI 5.0 — Safe Synthetic Demo & Guided Product Tour Guide

## 1. Zero-Risk Isolation Architecture
Safe Synthetic Demo Mode (`/?demo=1` or clicking **Launch Safe Demo** / **Start Guided Tour**) runs entirely in browser memory using deterministic synthetic chromatographic, calibration, QC, and spectral datasets:
- **Zero Production Database Reads/Writes**: No authenticated `/api/analyses`, `/api/files`, or `/api/billing` calls touch real accounts.
- **Zero External AI Calls**: Gemini AI endpoints remain gated behind authenticated accounts and server-persisted consent.
- **One-Click Reset**: Click **Reset Demo** in the top workspace bar at any time to restore all synthetic runs and calibration points.

## 2. 8-Step Guided Product Tour
Launching the Guided Product Tour walks evaluators smoothly across:
1. **Chromatogram Viewer & Peak Engine**: Savitzky-Golay smoothing, AsLS baseline, USP Tf, Rs, N, HETP, interactive box-zoom.
2. **Weighted Quantitative Calibration**: 1/x & 1/x² regression, ICH Q2 LOD/LOQ, 95% confidence bands.
3. **Westgard & Levey-Jennings QC**: Shewhart control charts and Westgard rule detection.
4. **Spectral Intelligence**: FTIR, UV-Vis, and Raman peak assignment and matching.
5. **Scientific Review & Approval**: 6-stage review and immutable version-lock preview.
6. **Analytical Method Library**: Verified vs Unverified SOP governance across HPLC/GC/FTIR.
7. **Laboratory Business Intelligence**: Turnaround time, QC pass rates, utilization, and CSV/JSON export.
8. **Bilingual A4 PDF Reports**: Printable and downloadable scientific analytical reports.
