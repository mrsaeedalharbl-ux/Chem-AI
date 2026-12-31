# Quality Control (Shewhart / Levey-Jennings & Westgard Rules)

ChromAI's QC Intelligence module (`src/engine/qcEngine.ts`, `src/components/QualityControlView.tsx`) monitors analytical instrument stability across sequential control standard injections.

## Z-Score Computation

For each QC control measurement $x_i$ relative to an established target mean $\mu_0$ and historical standard deviation $\sigma_0$ ($\sigma_0 > 0$):

$$z_i = \frac{x_i - \mu_0}{\sigma_0}$$

The Levey-Jennings chart renders horizontal control limits at $\mu_0 \pm 1\sigma_0$, $\mu_0 \pm 2\sigma_0$, and $\mu_0 \pm 3\sigma_0$, along with measured batch mean and coefficient of variation ($\text{CV}\% = 100 \cdot s / \bar{x}$).

## Automated Westgard Multi-Rule Evaluation

| Rule | Mathematical Criterion | Severity | Analytical Meaning |
| --- | --- | --- | --- |
| **1-2s** | $|z_i| > 2$ | `warning` | Early warning threshold; triggers inspection of adjacent rules |
| **1-3s** | $|z_i| > 3$ | `reject` | Severe random error or gross systematic shift |
| **2-2s** | Two consecutive runs $> +2\sigma$ or $< -2\sigma$ on the same side | `reject` | Systematic calibration or detector response shift |
| **R-4s** | Range between consecutive runs $|z_i - z_{i-1}| > 4$ (spanning $+2\sigma$ and $-2\sigma$) | `reject` | Acute random error (e.g., injection volume bubble or septum leak) |
| **4-1s** | Four consecutive runs exceeding $+1\sigma$ or $-1\sigma$ on the same side | `reject` | Progressive systematic drift (e.g., column degradation, lamp decay) |
| **10x** | Ten consecutive runs on the same side of the target mean | `reject` | Persistent low-magnitude bias |

## Persistence & Alerts

- Authenticated users persist QC measurements to PostgreSQL via `/api/qc` (tenant-isolated by `organization_id` and `workspace_id`).
- Active `reject` violations automatically surface in the **Dashboard Attention Queue** and **Workflow Automation** module.
- In Safe Synthetic Demo Mode (`?demo=1`), QC edits stay strictly in browser memory and can be reset at any time.
