# Chemometrics & Multivariate Data Science

The chemometrics module (`src/engine/chemometricsEngine.ts`, `src/components/ChemometricsView.tsx`) implements deterministic linear-algebra workflows for exploratory batch comparison, outlier detection, classification, and multivariate calibration.

## Matrix Preprocessing

Given sample matrix $X \in \mathbb{R}^{n \times p}$ ($n$ samples, $p$ variables):

- **Raw**: Unmodified values.
- **Mean-Center**: $x'_{ij} = x_{ij} - \bar{x}_j$.
- **Autoscale (Z-score)**: $x'_{ij} = (x_{ij} - \bar{x}_j) / s_j$ (equal variance across variables).
- **Standard Normal Variate (SNV)**: Row-wise normalization $x'_{ij} = (x_{ij} - \bar{x}_i) / s_i$ to remove multiplicative scatter effects in spectroscopy.
- **First Derivative**: Central finite difference across adjacent spectral channels to remove linear baseline offsets.

## Implemented Multivariate Models

### 1. Principal Component Analysis (PCA)
- Computes covariance eigendecomposition via deflated power iteration.
- Outputs **Scores** ($T = X P$), **Loadings** ($P$), **Explained & Cumulative Variance Ratios**, and outlier diagnostics:
  - **Hotelling's $T^2$**:
    $$T_i^2 = \sum_{k=1}^{A} \frac{t_{ik}^2}{\lambda_k}$$
    compared against the 95% F-distribution limit.
  - **Q-Residual (SPE)**: $Q_i = \| \mathbf{x}_i - \hat{\mathbf{x}}_i \|_2^2$ measuring unmodeled spectral variation.

### 2. PLS1 Regression (NIPALS)
- Iteratively extracts latent variables maximizing $\text{Cov}(\mathbf{t}, \mathbf{y})$.
- Performs **Leave-One-Out Cross-Validation (LOOCV)** and optional train/test split, reporting:
  - Calibration $R^2_{\text{cal}}$ and $\text{RMSEC}$
  - Cross-validated $Q^2$ ($R^2_{\text{cv}}$) and $\text{RMSECV}$
  - External test $\text{RMSEP}$ (when test indices are held out)
  - **VIP (Variable Importance in Projection)** scores highlighting influential wavelengths/peaks.

### 3. PLS-DA & K-Means Clustering
- **PLS-DA**: Binary discriminant modeling reporting classification accuracy, sensitivity, and specificity.
- **K-Means**: Deterministic centroid clustering with **Silhouette Score** ($[-1, 1]$) evaluating cluster separation quality.

## Data-Sufficiency & Overfitting Safeguards

- Datasets with fewer than 6 samples ($n < 6$) or more latent variables than justified by sample size trigger explicit **overfitting and data-sufficiency warnings**.
- All models are strictly linear latent-variable projections; nonlinear optical or matrix effects require domain transformation or nonlinear modeling.
