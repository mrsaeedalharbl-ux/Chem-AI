# Scientific Engine & Quantitative Foundations

All analytical calculations in ChromAI reside in `src/engine/` as deterministic, side-effect-free TypeScript functions covered by automated unit tests (`npm run test:all-engine`).

## Module Map

| Module | Responsibility |
| --- | --- |
| `src/engine/parsers.ts` | CSV/TSV/LabSolutions/XLSX/JCAMP-DX parsing, column auto-detection, duplicate timestamp & NaN/Infinity validation |
| `src/engine/signalProcessing.ts` | Noise estimation (MAD, Diff-MAD, Windowed), smoothing (Savitzky-Golay, Gaussian, Median, Moving Average), baseline estimation (AsLS, airPLS, Rolling-Ball, Linear, Polynomial) |
| `src/engine/peakEngine.ts` | Candidate peak detection, topographic prominence, multi-criteria classification, USP/EP geometry metrics, and trapezoidal area integration |
| `src/engine/quantitation.ts` | OLS/WLS calibration regression (`none`, `1/x`, `1/x²`), External/Internal Standard & Standard Addition, ICH Q2 LOD/LOQ, `±U95` uncertainty, and spike recovery % |
| `src/engine/spectralEngine.ts` | FTIR, UV-Vis, Raman, and MS baseline/peak processing and spectral library cosine/Pearson matching |
| `src/engine/chemometricsEngine.ts` | Matrix preprocessing, PCA + Hotelling `T²`/Q-residuals, NIPALS PLS1 LOOCV, PLS-DA, and K-Means |
| `src/engine/qcEngine.ts` | Shewhart / Levey-Jennings control limits and Westgard multi-rule detection |
| `src/engine/validationCenterEngine.ts` | ICH Q2(R2) method validation matrix and expanded measurement uncertainty |
| `src/engine/doeEngine.ts` | Factorial & Central Composite Design (CCD) Response Surface Modeling |
| `src/engine/validationSuite.ts` | Built-in 7-benchmark synthetic ground-truth verification suite |

## Quantitative Calibration Equations (`src/engine/quantitation.ts`)

### 1. Weighted Linear Regression (WLS)
For calibration levels $(x_i, y_i)$ with weights $w_i \in \{1, 1/x_i, 1/x_i^2\}$ (with safe guarding at $x_i = 0$ for standard addition):

$$\bar{x}_w = \frac{\sum w_i x_i}{\sum w_i}, \quad \bar{y}_w = \frac{\sum w_i y_i}{\sum w_i}$$

$$b = \frac{\sum w_i (x_i - \bar{x}_w)(y_i - \bar{y}_w)}{\sum w_i (x_i - \bar{x}_w)^2}, \quad a = \bar{y}_w - b\bar{x}_w$$

- **External Standard**: $y_i = A_{\text{analyte}}$
- **Internal Standard**: $y_i = A_{\text{analyte}} / A_{\text{IS}}$ (requires $A_{\text{IS}} > 0$)
- **Standard Addition**: Unspiked concentration $C_0 = |a / b|$

### 2. ICH Q2(R1) Detection & Quantitation Limits
$$\text{LOD} = \frac{3.3\,\sigma}{b}, \qquad \text{LOQ} = \frac{10\,\sigma}{b}$$

Where $\sigma$ is either the analyst-supplied blank standard deviation (preferred when available) or the regression residual standard error $s_{y/x}$ (computed only when $n \ge 4$ active calibration levels exist; otherwise explicitly marked unavailable).

### 3. Inverse Prediction Uncertainty (`±U95`)
For an unknown response $y_0$ measured across $m$ replicates with $n$ calibration standards:

$$U_{95} = t_{0.975,\,n-2} \cdot \frac{s_{y/x}}{|b|} \sqrt{\frac{1}{m} + \frac{1}{n} + \frac{(y_0 - \bar{y})^2}{b^2 S_{xx}}}$$

Dilution factor $DF$ multiplies both calculated concentration and expanded uncertainty. Unknowns falling outside $[\min(x_i), \max(x_i)]$ are explicitly flagged as extrapolated.

## Limitations & Transparency

- Regression assumes a linear calibration model; quadratic or non-linear detector responses are not silently curved-fit and will surface in the residual plot and $R^2$ diagnostics.
- Built-in synthetic datasets are labeled `[Synthetic]` to distinguish verification examples from real laboratory runs.
