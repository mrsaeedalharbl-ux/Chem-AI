# Method Validation (ICH Q2(R2)) & Design of Experiments (DoE)

ChromAI includes dedicated engines for analytical method development (`src/engine/doeEngine.ts`) and configurable regulatory-aligned validation evaluation (`src/engine/validationCenterEngine.ts`).

## ICH Q2(R2) Method Validation Center

The validation center evaluates user-entered or active-run analytical measurements against configurable laboratory acceptance criteria across standard ICH Q2(R2) pillars:

| Pillar | Evaluated Parameters | Configurable Acceptance Checks |
| --- | --- | --- |
| **Linearity & Range** | Calibration $R^2$, slope, intercept, residuals | Minimum $R^2$ threshold (e.g., $\ge 0.995$) |
| **Accuracy (Recovery)** | Spiked recovery % across concentration levels | Mean recovery window (e.g., $98.0\%\text{–}102.0\%$ or matrix-specific $80\%\text{–}120\%$) |
| **Repeatability** | Intra-day replicate RSD% | Maximum RSD% threshold (e.g., $\le 2.0\%$) |
| **Intermediate Precision** | Inter-day / inter-analyst RSD% | Maximum combined RSD% threshold |
| **Specificity / Selectivity** | Blank interference %, critical-pair resolution $R_s$ | Maximum blank area %, minimum $R_s$ (e.g., $\ge 1.5$) |
| **Robustness** | Sensitivity to small deliberate perturbations (pH, temperature, flow, wavelength) | Maximum shift tolerance |
| **Measurement Uncertainty** | Combined standard uncertainty & expanded uncertainty ($k = 2$, ~95% CI) | Reported transparently alongside validation summary |

## Method Development & Response Surface DoE (`doeEngine.ts`)

- Supports **Full Factorial** and **Central Composite Design (CCD)** experimental matrices for chromatographic factors (e.g., organic modifier %, column temperature, flow rate, pH).
- Fits second-order polynomial Response Surface Models (RSM):
  $$\hat{y} = \beta_0 + \sum_i \beta_i x_i + \sum_i \beta_{ii} x_i^2 + \sum_{i < j} \beta_{ij} x_i x_j$$
- Computes model $R^2$, predicted optima, and trade-off contours (e.g., maximizing critical-pair resolution $R_s$ while minimizing run time).

## Important Regulatory Note

Acceptance thresholds in ChromAI are **configurable working templates** designed to assist analytical chemists during method qualification. Passing checks inside ChromAI does **not** constitute official regulatory validation or certification; all final validation protocols require QA approval and laboratory-specific SOP verification.
