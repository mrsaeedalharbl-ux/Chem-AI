# Spectral Intelligence (FTIR, UV-Vis, Raman & MS)

ChromAI's Spectral Intelligence module (`src/engine/spectralEngine.ts`, `src/components/SpectralIntelligenceView.tsx`) provides deterministic spectral visualization, preprocessing, peak extraction, and reference library similarity matching.

## Supported Modalities

| Technique | Typical X-Axis & Units | Typical Y-Axis |
| --- | --- | --- |
| **FTIR** | Wavenumber ($\text{cm}^{-1}$, descending $4000 \to 400$) | Transmittance (%) or Absorbance (AU) |
| **UV-Vis** | Wavelength ($\text{nm}$, $190 \to 900$) | Absorbance (AU) |
| **Raman** | Raman Shift ($\text{cm}^{-1}$) | Scattered Intensity (counts) |
| **Mass Spectrometry (MS)** | Mass-to-charge ratio ($m/z$) | Relative Intensity (%) |

## Implemented Algorithms

1. **Spectrum Parsing & Normalization**: Parses JCAMP-DX and two-column CSV spectral files, normalizes intensity ranges when comparing across instruments, and supports baseline correction prior to matching.
2. **Peak Picking**: Identifies diagnostic absorption bands / emission peaks / $m/z$ base peaks above configurable prominence thresholds and maps IR regions to characteristic functional-group ranges (e.g., $\text{O–H}$ stretch $3200\text{–}3600\text{ cm}^{-1}$, $\text{C=O}$ stretch $1680\text{–}1760\text{ cm}^{-1}$).
3. **Reference Library Similarity Matching**:
   - **Cosine Similarity**:
     $$\cos(\theta) = \frac{\mathbf{a} \cdot \mathbf{b}}{\|\mathbf{a}\|_2 \|\mathbf{b}\|_2}$$
   - **Pearson Correlation ($r$)**: Mean-centered linear similarity robust to constant baseline offset.

## Scientific Limitations

- Built-in reference spectra are compact educational/demonstration references; they do **not** replace licensed NIST, Wiley, or Sadtler commercial spectral libraries for positive compound identification.
- Similarity scores are ranking indicators only and must be corroborated with retention time, pure reference standards, or orthogonal confirmation (e.g., MS/MS).
