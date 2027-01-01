/**
 * Spectral Intelligence Engine — FTIR, UV-Vis, Raman, Mass Spectrometry & NMR (Planned)
 * Reuses Savitzky-Golay smoothing and AsLS baseline correction, computes peak tables,
 * functional group region assignments, and cosine/Pearson reference similarity scores.
 */

import { asymmetricLeastSquaresBaseline, estimateNoiseRms, savitzkyGolay } from './signalProcessing';

export type SpectralTechnique = 'FTIR' | 'UV-Vis' | 'Raman' | 'MS' | 'NMR';

export interface RawSpectrum {
  id: string;
  name: string;
  technique: SpectralTechnique;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  invertX?: boolean; // Standard for FTIR (4000 -> 400 cm-1) and NMR (ppm)
  isStickSpectrum?: boolean; // Standard for Mass Spectrometry (m/z)
  isSynthetic: boolean;
  sourceAttribution: string;
  x: number[];
  y: number[];
  notes?: string;
}

export interface SpectralProcessingParams {
  smoothWindow: number;
  applyBaseline: boolean;
  alsLambda: number;
  prominencePercent: number;
  minSnr: number;
}

export interface SpectralPeak {
  id: string;
  x: number;
  y: number;
  rawY: number;
  snr: number;
  regionHint?: string;
}

export interface ProcessedSpectrum {
  raw: RawSpectrum;
  smoothed: number[];
  baseline: number[];
  corrected: number[];
  noiseRms: number;
  peaks: SpectralPeak[];
}

export interface ReferenceSpectrumMatch {
  referenceId: string;
  name: string;
  technique: SpectralTechnique;
  sourceAttribution: string;
  cosineScore: number; // 0..1
  pearsonR: number; // -1..1
  matchedPeaksCount: number;
  totalRefPeaks: number;
  limitationNote: string;
}

export const DEFAULT_SPECTRAL_PARAMS: SpectralProcessingParams = {
  smoothWindow: 7,
  applyBaseline: true,
  alsLambda: 1e5,
  prominencePercent: 8,
  minSnr: 4,
};

interface FunctionalGroupRegion {
  technique: 'FTIR' | 'Raman' | 'UV-Vis';
  minX: number;
  maxX: number;
  assignment: string;
}

const FUNCTIONAL_GROUP_REGIONS: FunctionalGroupRegion[] = [
  // FTIR cm-1 textbook correlation bands (Silverstein / Pavia)
  { technique: 'FTIR', minX: 3200, maxX: 3650, assignment: 'O–H / N–H stretch (alcohol, phenol, carboxylic acid, amine)' },
  { technique: 'FTIR', minX: 3000, maxX: 3150, assignment: 'sp² C–H stretch (alkene / aromatic)' },
  { technique: 'FTIR', minX: 2820, maxX: 2999, assignment: 'sp³ C–H stretch (aliphatic CH₂/CH₃)' },
  { technique: 'FTIR', minX: 2100, maxX: 2260, assignment: 'C≡C or C≡N triple bond stretch' },
  { technique: 'FTIR', minX: 1680, maxX: 1780, assignment: 'C=O carbonyl stretch (ester, ketone, acid, aldehyde)' },
  { technique: 'FTIR', minX: 1580, maxX: 1679, assignment: 'C=C alkene/aromatic or Amide I C=O stretch' },
  { technique: 'FTIR', minX: 1440, maxX: 1579, assignment: 'Aromatic C=C skeletal / CH₂ bend' },
  { technique: 'FTIR', minX: 1320, maxX: 1439, assignment: 'CH₃ symmetric bend / O–H in-plane bend' },
  { technique: 'FTIR', minX: 1000, maxX: 1319, assignment: 'C–O / C–N stretch (fingerprint region)' },
  { technique: 'FTIR', minX: 650, maxX: 999, assignment: 'Out-of-plane C–H aromatic/alkene bend (fingerprint)' },
  // Raman shifts cm-1
  { technique: 'Raman', minX: 2850, maxX: 3100, assignment: 'C–H stretching region' },
  { technique: 'Raman', minX: 1580, maxX: 1660, assignment: 'C=C aromatic ring / alkene stretch (strong in Raman)' },
  { technique: 'Raman', minX: 980, maxX: 1040, assignment: 'Aromatic ring breathing mode (~1000 cm⁻¹)' },
  { technique: 'Raman', minX: 480, maxX: 550, assignment: 'S–S disulfide or Si–O–Si symmetric stretch' },
  // UV-Vis nm chromophore regions
  { technique: 'UV-Vis', minX: 200, maxX: 235, assignment: 'π → π* conjugated diene / aromatic E-band' },
  { technique: 'UV-Vis', minX: 236, maxX: 295, assignment: 'Aromatic B-band / π → π* benzenoid transition' },
  { technique: 'UV-Vis', minX: 296, maxX: 380, assignment: 'Extended conjugation or n → π* carbonyl transition' },
  { technique: 'UV-Vis', minX: 381, maxX: 700, assignment: 'Visible chromophore / charge-transfer band' },
];

export function lookupSpectralRegion(technique: SpectralTechnique, xVal: number): string | undefined {
  if (technique === 'MS') {
    return `Fragment/molecular ion at m/z ${xVal.toFixed(1)}`;
  }
  if (technique === 'NMR') {
    if (xVal >= 9 && xVal <= 13) return 'Aldehyde / carboxylic acid proton region';
    if (xVal >= 6.5 && xVal <= 8.5) return 'Aromatic H region';
    if (xVal >= 3.0 && xVal <= 4.8) return 'Electronegative heteroatom adjacent C–H (O–CH, N–CH)';
    if (xVal >= 0.5 && xVal <= 2.9) return 'Aliphatic C–H region';
    return undefined;
  }
  const match = FUNCTIONAL_GROUP_REGIONS.find(
    (r) => r.technique === technique && xVal >= r.minX && xVal <= r.maxX
  );
  return match?.assignment;
}

export function processSpectrum(
  raw: RawSpectrum,
  params: SpectralProcessingParams = DEFAULT_SPECTRAL_PARAMS
): ProcessedSpectrum {
  const pairLen = Math.min(raw.x.length, raw.y.length);
  const cleanX: number[] = [];
  const cleanY: number[] = [];
  for (let i = 0; i < pairLen; i++) {
    if (Number.isFinite(raw.x[i]) && Number.isFinite(raw.y[i])) {
      cleanX.push(raw.x[i]);
      cleanY.push(raw.y[i]);
    }
  }
  const sanitizedRaw: RawSpectrum =
    cleanX.length === raw.x.length && cleanY.length === raw.y.length
      ? raw
      : { ...raw, x: cleanX, y: cleanY };

  const n = sanitizedRaw.x.length;
  if (n < 5) {
    return {
      raw: sanitizedRaw,
      smoothed: [...sanitizedRaw.y],
      baseline: sanitizedRaw.y.map(() => 0),
      corrected: [...sanitizedRaw.y],
      noiseRms: 0,
      peaks: [],
    };
  }

  if (sanitizedRaw.isStickSpectrum) {
    // Mass Spectrometry stick spectrum — no continuous smoothing or AsLS baseline
    const maxY = Math.max(...sanitizedRaw.y, 1);
    const minHeight = (params.prominencePercent / 100) * maxY;
    const peaks: SpectralPeak[] = [];
    sanitizedRaw.x.forEach((mz, i) => {
      if (sanitizedRaw.y[i] >= minHeight) {
        peaks.push({
          id: `M${peaks.length + 1}`,
          x: mz,
          y: sanitizedRaw.y[i],
          rawY: sanitizedRaw.y[i],
          snr: sanitizedRaw.y[i] / Math.max(maxY * 0.005, 0.1),
          regionHint: lookupSpectralRegion('MS', mz),
        });
      }
    });
    return {
      raw: sanitizedRaw,
      smoothed: [...sanitizedRaw.y],
      baseline: sanitizedRaw.y.map(() => 0),
      corrected: [...sanitizedRaw.y],
      noiseRms: 0,
      peaks: peaks.sort((a, b) => b.y - a.y).slice(0, 20).sort((a, b) => a.x - b.x),
    };
  }

  const win = params.smoothWindow >= 5 ? (params.smoothWindow % 2 === 1 ? params.smoothWindow : params.smoothWindow + 1) : 1;
  const smoothed = win >= 5 ? savitzkyGolay(sanitizedRaw.y, win, 2) : [...sanitizedRaw.y];
  const baseline = params.applyBaseline
    ? asymmetricLeastSquaresBaseline(smoothed, params.alsLambda, 0.005, 10)
    : smoothed.map(() => 0);
  const corrected = smoothed.map((v, i) => Math.max(0, v - baseline[i]));
  const noiseRms = Math.max(estimateNoiseRms(corrected), 1e-4);
  const maxCorr = Math.max(...corrected, 1e-6);
  const minPeakHeight = Math.max((params.prominencePercent / 100) * maxCorr, params.minSnr * noiseRms);

  const peaks: SpectralPeak[] = [];
  for (let i = 2; i < n - 2; i++) {
    const val = corrected[i];
    if (
      val >= minPeakHeight &&
      val >= corrected[i - 1] &&
      val > corrected[i + 1] &&
      val >= corrected[i - 2] &&
      val >= corrected[i + 2]
    ) {
      // Avoid duplicate adjacent shoulders within 2% of X span
      const xSpan = Math.abs(sanitizedRaw.x[n - 1] - sanitizedRaw.x[0]);
      const prev = peaks[peaks.length - 1];
      if (prev && Math.abs(sanitizedRaw.x[i] - prev.x) < xSpan * 0.015) {
        if (val > prev.y) {
          peaks[peaks.length - 1] = {
            ...prev,
            x: sanitizedRaw.x[i],
            y: val,
            rawY: sanitizedRaw.y[i],
            snr: val / noiseRms,
            regionHint: lookupSpectralRegion(sanitizedRaw.technique, sanitizedRaw.x[i]),
          };
        }
        continue;
      }
      peaks.push({
        id: `S${peaks.length + 1}`,
        x: sanitizedRaw.x[i],
        y: val,
        rawY: sanitizedRaw.y[i],
        snr: val / noiseRms,
        regionHint: lookupSpectralRegion(sanitizedRaw.technique, sanitizedRaw.x[i]),
      });
    }
  }

  return { raw: sanitizedRaw, smoothed, baseline, corrected, noiseRms, peaks };
}

function resampleOnGrid(x: number[], y: number[], grid: number[]): number[] {
  // Ensure ascending order for linear interpolation
  const pairs = x.map((xv, i) => ({ x: xv, y: y[i] })).sort((a, b) => a.x - b.x);
  const out: number[] = [];
  let idx = 0;
  for (const gx of grid) {
    if (gx <= pairs[0].x) {
      out.push(pairs[0].y);
      continue;
    }
    if (gx >= pairs[pairs.length - 1].x) {
      out.push(pairs[pairs.length - 1].y);
      continue;
    }
    while (idx < pairs.length - 2 && pairs[idx + 1].x < gx) idx++;
    const p0 = pairs[idx];
    const p1 = pairs[idx + 1];
    const frac = (gx - p0.x) / Math.max(p1.x - p0.x, 1e-9);
    out.push(p0.y + frac * (p1.y - p0.y));
  }
  return out;
}

export function matchSpectrumAgainstLibrary(
  processed: ProcessedSpectrum,
  library: RawSpectrum[]
): ReferenceSpectrumMatch[] {
  const candidates = library.filter((ref) => ref.technique === processed.raw.technique);
  if (!candidates.length || processed.raw.x.length < 2 || processed.corrected.length < 2) return [];

  const qX = processed.raw.x;
  const qY = processed.corrected;
  const xMin = Math.min(...qX);
  const xMax = Math.max(...qX);
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) return [];
  const gridSize = 200;
  const grid = Array.from({ length: gridSize }, (_, i) => xMin + (i / (gridSize - 1)) * (xMax - xMin));

  const qVec = processed.raw.isStickSpectrum
    ? binStickSpectrum(qX, qY, xMin, xMax, gridSize)
    : resampleOnGrid(qX, qY, grid);

  return candidates
    .map((ref) => {
      const refProc = processSpectrum(ref, DEFAULT_SPECTRAL_PARAMS);
      const rVec = ref.isStickSpectrum
        ? binStickSpectrum(ref.x, ref.y, xMin, xMax, gridSize)
        : resampleOnGrid(ref.x, refProc.corrected, grid);

      let dot = 0;
      let normQ = 0;
      let normR = 0;
      const meanQ = qVec.reduce((a, b) => a + b, 0) / qVec.length;
      const meanR = rVec.reduce((a, b) => a + b, 0) / rVec.length;
      let cov = 0;
      let varQ = 0;
      let varR = 0;

      for (let i = 0; i < qVec.length; i++) {
        dot += qVec[i] * rVec[i];
        normQ += qVec[i] * qVec[i];
        normR += rVec[i] * rVec[i];
        const dq = qVec[i] - meanQ;
        const dr = rVec[i] - meanR;
        cov += dq * dr;
        varQ += dq * dq;
        varR += dr * dr;
      }

      const cosineScore = normQ > 0 && normR > 0 ? dot / (Math.sqrt(normQ) * Math.sqrt(normR)) : 0;
      const pearsonR = varQ > 0 && varR > 0 ? cov / (Math.sqrt(varQ) * Math.sqrt(varR)) : 0;

      const tol = Math.max((xMax - xMin) * 0.015, 2);
      const matchedPeaksCount = refProc.peaks.filter((rp) =>
        processed.peaks.some((qp) => Math.abs(qp.x - rp.x) <= tol)
      ).length;

      return {
        referenceId: ref.id,
        name: ref.name,
        technique: ref.technique,
        sourceAttribution: ref.sourceAttribution,
        cosineScore: Math.max(0, Math.min(1, cosineScore)),
        pearsonR: Math.max(-1, Math.min(1, pearsonR)),
        matchedPeaksCount,
        totalRefPeaks: refProc.peaks.length,
        limitationNote:
          'Spectral similarity score is a screening metric only; conclusive compound identification requires authentic reference standard verification under identical acquisition conditions.',
      };
    })
    .sort((a, b) => b.cosineScore - a.cosineScore);
}

function binStickSpectrum(x: number[], y: number[], xMin: number, xMax: number, bins: number): number[] {
  const arr = new Array<number>(bins).fill(0);
  const span = Math.max(xMax - xMin, 1);
  for (let i = 0; i < x.length; i++) {
    const b = Math.max(0, Math.min(bins - 1, Math.floor(((x[i] - xMin) / span) * (bins - 1))));
    arr[b] = Math.max(arr[b], y[i]);
  }
  return arr;
}

// ============================================================================
// DETERMINISTIC SYNTHETIC SPECTRAL DATASETS & REFERENCE LIBRARY
// ============================================================================

function gaussianBand(x: number, center: number, width: number, height: number): number {
  return height * Math.exp(-0.5 * Math.pow((x - center) / width, 2));
}

function makeContinuousSpectrum(
  xStart: number,
  xEnd: number,
  count: number,
  bands: [number, number, number][],
  baselineFn: (x: number) => number,
  noiseAmp = 0.004
): { x: number[]; y: number[] } {
  const x: number[] = [];
  const y: number[] = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296 - 0.5;
  };
  for (let i = 0; i < count; i++) {
    const xv = xStart + (i / (count - 1)) * (xEnd - xStart);
    let yv = baselineFn(xv) + rand() * noiseAmp;
    for (const [c, w, h] of bands) {
      yv += gaussianBand(xv, c, w, h);
    }
    x.push(Number(xv.toFixed(2)));
    y.push(Number(Math.max(0, yv).toFixed(5)));
  }
  return { x, y };
}

export function buildReferenceSpectralLibrary(): RawSpectrum[] {
  // 1. FTIR Acetylsalicylic Acid (Aspirin) — Synthetic reference profile from standard IR band positions
  const ftirAspirin = makeContinuousSpectrum(
    400,
    4000,
    450,
    [
      [3000, 120, 0.28], // Broad carboxylic O-H
      [1754, 16, 0.92],  // Ester C=O
      [1689, 18, 0.85],  // Carboxylic acid C=O
      [1605, 14, 0.58],  // Aromatic C=C
      [1458, 16, 0.44],  // CH3 / aromatic
      [1305, 18, 0.66],  // C-O stretch
      [1188, 16, 0.78],  // Ester C-O-C
      [915, 18, 0.39],   // O-H bend
      [755, 14, 0.54],   // Ortho-disubstituted aromatic C-H
    ],
    () => 0.02,
    0.002
  );

  // 2. FTIR Ethanol — Synthetic textbook profile
  const ftirEthanol = makeContinuousSpectrum(
    400,
    4000,
    450,
    [
      [3340, 130, 0.88], // Broad O-H stretch
      [2974, 24, 0.72],  // sp3 C-H stretch
      [2890, 22, 0.45],
      [1455, 18, 0.34],
      [1380, 16, 0.38],
      [1088, 18, 0.62],  // C-O stretch
      [1048, 16, 0.91],  // Primary alcohol C-O
      [880, 16, 0.42],
    ],
    () => 0.02,
    0.002
  );

  // 3. FTIR Acetone — Synthetic textbook profile
  const ftirAcetone = makeContinuousSpectrum(
    400,
    4000,
    450,
    [
      [3002, 22, 0.32],
      [1715, 15, 0.96], // Ketone C=O stretch
      [1422, 16, 0.48],
      [1362, 14, 0.68], // Symmetric CH3 umbrella
      [1222, 16, 0.62], // C-C-C stretch
      [530, 14, 0.30],
    ],
    () => 0.02,
    0.002
  );

  // 4. UV-Vis Caffeine (aqueous) — λmax ~ 205 nm & 273 nm
  const uvCaffeine = makeContinuousSpectrum(
    195,
    400,
    300,
    [
      [205, 8, 1.15],
      [273, 14, 0.84],
    ],
    () => 0.01,
    0.002
  );

  // 5. UV-Vis Benzoic Acid — λmax ~ 228 nm & 272 nm
  const uvBenzoic = makeContinuousSpectrum(
    195,
    400,
    300,
    [
      [228, 11, 1.05],
      [272, 10, 0.24],
    ],
    () => 0.01,
    0.002
  );

  // 6. Raman Polystyrene Calibration Standard — 1001.4 cm-1 classic shift
  const ramanPolystyrene = makeContinuousSpectrum(
    300,
    3200,
    400,
    [
      [621, 12, 0.24],
      [1001.4, 10, 1.0],
      [1031.8, 10, 0.34],
      [1155, 12, 0.18],
      [1450, 14, 0.25],
      [1602.3, 12, 0.56],
      [2905, 24, 0.38],
      [3054.3, 16, 0.64],
    ],
    () => 0.015,
    0.002
  );

  // 7. EI-MS Caffeine (MW = 194) — Standard textbook m/z fragmentation pattern
  const msCaffeine: RawSpectrum = {
    id: 'ref-ms-caffeine',
    name: '[Reference] Caffeine (EI-MS 70 eV, MW 194)',
    technique: 'MS',
    xLabel: 'Mass-to-Charge Ratio (m/z)',
    xUnit: 'm/z',
    yLabel: 'Relative Intensity',
    yUnit: '%',
    isStickSpectrum: true,
    isSynthetic: true,
    sourceAttribution: 'Textbook EI-MS fragmentation reference table (MW 194, base peak m/z 194; synthetic stick representation)',
    x: [42, 55, 67, 82, 109, 137, 165, 193, 194, 195],
    y: [18, 34, 24, 28, 66, 12, 8, 11, 100, 11],
  };

  return [
    {
      id: 'ref-ftir-aspirin',
      name: '[Reference] Acetylsalicylic Acid (Aspirin) — FTIR',
      technique: 'FTIR',
      xLabel: 'Wavenumber',
      xUnit: 'cm⁻¹',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      invertX: true,
      isSynthetic: true,
      sourceAttribution: 'Standard IR correlation band model (Silverstein / Pavia textbook frequencies; synthetic reference)',
      ...ftirAspirin,
    },
    {
      id: 'ref-ftir-ethanol',
      name: '[Reference] Ethanol — FTIR',
      technique: 'FTIR',
      xLabel: 'Wavenumber',
      xUnit: 'cm⁻¹',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      invertX: true,
      isSynthetic: true,
      sourceAttribution: 'Standard IR correlation band model (alcohol O-H & C-O bands; synthetic reference)',
      ...ftirEthanol,
    },
    {
      id: 'ref-ftir-acetone',
      name: '[Reference] Acetone — FTIR',
      technique: 'FTIR',
      xLabel: 'Wavenumber',
      xUnit: 'cm⁻¹',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      invertX: true,
      isSynthetic: true,
      sourceAttribution: 'Standard IR correlation band model (aliphatic ketone C=O 1715 cm⁻¹; synthetic reference)',
      ...ftirAcetone,
    },
    {
      id: 'ref-uv-caffeine',
      name: '[Reference] Caffeine (Aqueous) — UV-Vis',
      technique: 'UV-Vis',
      xLabel: 'Wavelength',
      xUnit: 'nm',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      isSynthetic: true,
      sourceAttribution: 'Textbook UV chromophore reference (λmax 205 & 273 nm; synthetic reference)',
      ...uvCaffeine,
    },
    {
      id: 'ref-uv-benzoic',
      name: '[Reference] Benzoic Acid — UV-Vis',
      technique: 'UV-Vis',
      xLabel: 'Wavelength',
      xUnit: 'nm',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      isSynthetic: true,
      sourceAttribution: 'Textbook UV chromophore reference (λmax 228 & 272 nm; synthetic reference)',
      ...uvBenzoic,
    },
    {
      id: 'ref-raman-polystyrene',
      name: '[Reference] Polystyrene Wavenumber Standard — Raman',
      technique: 'Raman',
      xLabel: 'Raman Shift',
      xUnit: 'cm⁻¹',
      yLabel: 'Intensity',
      yUnit: 'a.u.',
      isSynthetic: true,
      sourceAttribution: 'ASTM E1840 Raman shift reference band positions (synthetic profile)',
      ...ramanPolystyrene,
    },
    msCaffeine,
  ];
}

export function buildSampleSpectra(): RawSpectrum[] {
  // Sample FTIR with sloped baseline drift & noise resembling Aspirin tablet extract
  const sampleFtir = makeContinuousSpectrum(
    400,
    4000,
    450,
    [
      [3010, 125, 0.25],
      [1752, 17, 0.89],
      [1688, 19, 0.81],
      [1604, 15, 0.55],
      [1456, 17, 0.42],
      [1304, 19, 0.63],
      [1186, 17, 0.74],
      [756, 15, 0.51],
    ],
    (x) => 0.06 + 0.000045 * (4000 - x), // Baseline slope simulating ATR scattering
    0.016
  );

  const sampleUv = makeContinuousSpectrum(
    195,
    400,
    300,
    [
      [206, 9, 1.08],
      [273, 14, 0.79],
    ],
    (x) => 0.04 + 0.00025 * (400 - x),
    0.012
  );

  const sampleRaman = makeContinuousSpectrum(
    300,
    3200,
    400,
    [
      [621, 13, 0.22],
      [1001.5, 11, 0.96],
      [1032, 11, 0.32],
      [1450, 15, 0.24],
      [1602, 13, 0.54],
      [2906, 25, 0.36],
      [3054, 17, 0.61],
    ],
    (x) => 0.12 + 0.18 * Math.exp(-Math.pow((x - 1600) / 950, 2)), // Fluorescence background!
    0.018
  );

  const sampleMs: RawSpectrum = {
    id: 'syn-spec-ms-1',
    name: '[Synthetic] Sample Extract — EI-MS (70 eV)',
    technique: 'MS',
    xLabel: 'Mass-to-Charge Ratio (m/z)',
    xUnit: 'm/z',
    yLabel: 'Relative Intensity',
    yUnit: '%',
    isStickSpectrum: true,
    isSynthetic: true,
    sourceAttribution: 'Synthetic EI-MS test trace for spectral screening workflow',
    x: [42, 55, 67, 82, 109, 137, 165, 193, 194, 195],
    y: [20, 32, 23, 27, 64, 13, 7, 12, 100, 12],
  };

  return [
    {
      id: 'syn-spec-ftir-1',
      name: '[Synthetic] Tablet Extract — ATR-FTIR (With Baseline Slope)',
      technique: 'FTIR',
      xLabel: 'Wavenumber',
      xUnit: 'cm⁻¹',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      invertX: true,
      isSynthetic: true,
      sourceAttribution: 'Synthetic ATR-FTIR test data (non-laboratory)',
      ...sampleFtir,
    },
    {
      id: 'syn-spec-uv-1',
      name: '[Synthetic] Aqueous Sample — UV-Vis (195–400 nm)',
      technique: 'UV-Vis',
      xLabel: 'Wavelength',
      xUnit: 'nm',
      yLabel: 'Absorbance',
      yUnit: 'AU',
      isSynthetic: true,
      sourceAttribution: 'Synthetic UV-Vis scan (non-laboratory)',
      ...sampleUv,
    },
    {
      id: 'syn-spec-raman-1',
      name: '[Synthetic] Polymer Verification — 785 nm Raman (Fluorescence Baseline)',
      technique: 'Raman',
      xLabel: 'Raman Shift',
      xUnit: 'cm⁻¹',
      yLabel: 'Intensity',
      yUnit: 'a.u.',
      isSynthetic: true,
      sourceAttribution: 'Synthetic Raman spectrum with fluorescence background (non-laboratory)',
      ...sampleRaman,
    },
    sampleMs,
  ];
}

export function parseSpectrumCsv(
  text: string,
  fileName: string,
  technique: SpectralTechnique
): RawSpectrum | null {
  const cleanedText = text.replace(/^\uFEFF/, '');
  const lines = cleanedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const pairs: { x: number; y: number }[] = [];
  for (const line of lines) {
    const rawParts = /[,\t;]/.test(line) ? line.split(/[,\t;]+/) : line.split(/\s+/);
    const parts = rawParts.map((p) => Number(p.trim().replace(/^"|"$/g, '')));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      pairs.push({ x: parts[0], y: parts[1] });
    }
  }
  if (pairs.length < 5) return null;
  // Normalize to ascending X order (FTIR descending 4000->400 is preserved visually via invertX=true)
  pairs.sort((a, b) => a.x - b.x);
  const x = pairs.map((p) => p.x);
  const y = pairs.map((p) => p.y);
  const xMeta: Record<SpectralTechnique, { xLabel: string; xUnit: string; yLabel: string; yUnit: string; invertX?: boolean; isStick?: boolean }> = {
    FTIR: { xLabel: 'Wavenumber', xUnit: 'cm⁻¹', yLabel: 'Absorbance', yUnit: 'AU', invertX: true },
    'UV-Vis': { xLabel: 'Wavelength', xUnit: 'nm', yLabel: 'Absorbance', yUnit: 'AU' },
    Raman: { xLabel: 'Raman Shift', xUnit: 'cm⁻¹', yLabel: 'Intensity', yUnit: 'a.u.' },
    MS: { xLabel: 'm/z', xUnit: 'm/z', yLabel: 'Relative Intensity', yUnit: '%', isStick: true },
    NMR: { xLabel: 'Chemical Shift', xUnit: 'ppm', yLabel: 'Intensity', yUnit: 'a.u.', invertX: true },
  };
  const m = xMeta[technique];
  return {
    id: `spec-imp-${Date.now()}`,
    name: fileName.replace(/\.(csv|tsv|txt)$/i, ''),
    technique,
    xLabel: m.xLabel,
    xUnit: m.xUnit,
    yLabel: m.yLabel,
    yUnit: m.yUnit,
    invertX: m.invertX,
    isStickSpectrum: m.isStick,
    isSynthetic: false,
    sourceAttribution: `Uploaded file: ${fileName}`,
    x,
    y,
  };
}
