# Chromatography Signal Processing & Peak Engine

ChromAI's chromatography pipeline (`src/engine/parsers.ts`, `src/engine/signalProcessing.ts`, `src/engine/peakEngine.ts`) is engineered to process both clean reference runs and noisy, real-world CSV exports without producing thousands of noise-induced false peaks.

## Processing Pipeline Stages

### 1. Data Ingestion & Validation (`parsers.ts`)
- Supports **CSV, TSV, TXT, Shimadzu LabSolutions ASCII, XLSX, JCAMP-DX**, and **chart image digitization**.
- Automatically detects time and signal columns (with manual column override), skips instrument metadata headers, and strips non-finite (`NaN`, `Infinity`) entries.
- Detects and reports **duplicate timestamps** (configurable deduplication strategy), **irregular sampling intervals** (sampling CV%), and **detector saturation plateaus**.
- Preserves raw arrays (`raw.times`, `raw.signals`) immutably.

### 2. Robust Noise Estimation (`signalProcessing.ts`)
Naïve standard deviation over an entire chromatogram overestimates noise when large peaks are present. ChromAI implements three estimators (default `auto-robust`):
- **First-Difference MAD**:
  $$\sigma_{\text{diff}} = \frac{1.4826 \cdot \text{median}(|\Delta y_i - \text{median}(\Delta y)|)}{\sqrt{2}}$$
- **Windowed Baseline MAD**: Divides the trace into rolling segments and estimates MAD across the quietest 25% of windows, avoiding peak-dominated noise inflation.
- **Raw MAD**: Global median absolute deviation fallback.

### 3. Signal Denoising
- **Savitzky-Golay Filter** (default, odd window $w \in [3, 51]$, polynomial order $k \in \{2, 3\}$): Preserves peak heights and higher moments far better than boxcar averaging.
- **Gaussian FIR Filter**, **Median Filter** (suppresses impulsive electronic spikes while preserving sharp edges), and **$O(N)$ Moving Average**.
- `validateSmoothingParameters()` warns the chemist if the smoothing window is excessively wide relative to narrow peaks (risk of peak height attenuation or FWHM broadening).

### 4. Baseline Drift Estimation
- **Asymmetric Least Squares (AsLS, Eilers & Boelens 2005)**: Minimizes $\sum w_i (y_i - z_i)^2 + \lambda \sum (\Delta^2 z_i)^2$ with asymmetric weights ($w_i = p$ when $y_i > z_i$, else $1-p$) solved in $O(N)$ via a banded pentadiagonal solver.
- **airPLS** (adaptive iteratively reweighted penalized least squares), **Rolling-Ball**, **Linear Drift**, and **Polynomial** baselines.

### 5. Multi-Criteria Peak Detection & Candidate Auditing (`peakEngine.ts`)
Instead of treating every raw local maximum as a peak:
1. Scans local maxima on the smoothed, baseline-corrected trace (optional derivative shoulder detection).
2. Computes **Signal-to-Noise Ratio** ($\text{SNR} = H / \sigma_{\text{noise}}$), **topographic prominence**, **peak width**, and **minimum peak-to-peak distance** (automatically scaled $60\times$ when `timeUnit === 's'`).
3. Classifies every candidate into `confirmed`, `uncertain`, or `rejected` with human-readable rejection reasons so the chemist can audit why noise ripples were filtered.
4. Provides three starting presets (`Sensitive`, `Balanced`, `Strict`) plus full manual parameter and integration-bound overrides.

### 6. USP / EP Peak Geometry & Integration
| Metric | Formula / Definition | Units |
| --- | --- | --- |
| **USP Tailing Factor ($T_f$)** | $T_f = W_{0.05} / (2f)$ at 5% peak height | dimensionless |
| **Asymmetry Factor ($A_s$)** | $A_s = b / a$ at 10% peak height | dimensionless |
| **Theoretical Plates ($N$)** | $N = 5.54 \cdot (t_R / \text{FWHM})^2$ | plates |
| **USP Resolution ($R_s$)** | $R_s = 1.18 \cdot (t_{R2} - t_{R1}) / (\text{FWHM}_1 + \text{FWHM}_2)$ | dimensionless |
| **Peak Area** | Composite trapezoidal rule over $[t_{\text{start}}, t_{\text{end}}]$ (`perpendicular`, `valley-to-valley`, or `tangent-skim`) | signal $\cdot$ timeUnit |

## Known Limitations

- Severely co-eluted shoulders ($R_s < 0.8$) or detector-saturated flat tops are flagged (`overlapping`, `saturated`) rather than silently deconvolved with unverified curve-fitting assumptions; chemists should verify bounds manually in the Integration view.
- Preset profiles are starting heuristics, not validated SOP methods.
