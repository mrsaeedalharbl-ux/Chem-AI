import { CalibrationPoint, RawChromatogram } from './types';

/**
 * Deterministic pseudo-random generator (Mulberry32) so synthetic datasets
 * and unit tests are 100% reproducible.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianNoise(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-12);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Symmetric Gaussian peak: h * exp(-0.5 * ((t - mu) / sigma)^2)
 */
export function gaussianPeak(t: number, mu: number, height: number, sigma: number): number {
  const z = (t - mu) / sigma;
  return height * Math.exp(-0.5 * z * z);
}

/**
 * Asymmetric split-Gaussian peak for realistic tailing (sigmaRight > sigmaLeft)
 * or fronting (sigmaLeft > sigmaRight).
 */
export function asymmetricPeak(
  t: number,
  mu: number,
  height: number,
  sigmaLeft: number,
  sigmaRight: number
): number {
  const s = t < mu ? sigmaLeft : sigmaRight;
  const z = (t - mu) / s;
  return height * Math.exp(-0.5 * z * z);
}

export interface SyntheticPeakSpec {
  mu: number;
  height: number;
  sigmaLeft: number;
  sigmaRight: number;
  clipMax?: number;
}

export function generateSyntheticTrace(options: {
  tStart: number;
  tEnd: number;
  points: number;
  peaks: SyntheticPeakSpec[];
  baselineFn?: (t: number) => number;
  noiseSigma?: number;
  seed?: number;
  detectorCap?: number;
}): { times: number[]; signals: number[] } {
  const {
    tStart,
    tEnd,
    points,
    peaks,
    baselineFn = () => 0,
    noiseSigma = 0.25,
    seed = 42,
    detectorCap,
  } = options;

  const rng = createSeededRng(seed);
  const times: number[] = [];
  const signals: number[] = [];
  const dt = (tEnd - tStart) / Math.max(points - 1, 1);

  for (let i = 0; i < points; i++) {
    const t = Number((tStart + i * dt).toFixed(4));
    let y = baselineFn(t);
    for (const p of peaks) {
      y += asymmetricPeak(t, p.mu, p.height, p.sigmaLeft, p.sigmaRight);
    }
    if (noiseSigma > 0) {
      y += gaussianNoise(rng) * noiseSigma;
    }
    if (typeof detectorCap === 'number' && y > detectorCap) {
      y = detectorCap;
    }
    times.push(t);
    signals.push(Number(y.toFixed(4)));
  }

  return { times, signals };
}

/**
 * Built-in deterministic synthetic datasets — explicitly marked as synthetic test data.
 */
export function buildSyntheticDatasets(): RawChromatogram[] {
  const now = '2026-12-29T12:00:00.000Z';

  // 1. Primary Demo: Synthetic Shimadzu Nexis GC-2030 FID Volatile Mix (with overlap, tailing, and column bleed drift)
  const gcTrace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 12 + 0.65 * t + 0.14 * t * t, // Thermal bleed upward drift
    noiseSigma: 0.45,
    seed: 2030,
    peaks: [
      { mu: 1.85, height: 145, sigmaLeft: 0.06, sigmaRight: 0.065 }, // Solvent/early peak
      { mu: 4.12, height: 220, sigmaLeft: 0.085, sigmaRight: 0.095 }, // Clean isolated peak
      { mu: 6.45, height: 185, sigmaLeft: 0.11, sigmaRight: 0.12 }, // Co-eluting peak A
      { mu: 6.76, height: 140, sigmaLeft: 0.115, sigmaRight: 0.125 }, // Co-eluting peak B (Rs ~ 1.1)
      { mu: 9.65, height: 260, sigmaLeft: 0.09, sigmaRight: 0.21 }, // Pronounced tailing peak (Tf > 1.6)
      { mu: 12.40, height: 95, sigmaLeft: 0.11, sigmaRight: 0.12 }, // Late eluting analyte
    ],
  });

  // 2. Synthetic HPLC-UV Separation with Rider Peak (Tangential Skimming) & Fronting Peak
  const hplcTrace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 12,
    points: 1201,
    baselineFn: (t) => 5 + 1.8 * Math.sin(t * 0.28) + 0.35 * t,
    noiseSigma: 0.3,
    seed: 1100,
    peaks: [
      { mu: 2.15, height: 90, sigmaLeft: 0.07, sigmaRight: 0.075 },
      { mu: 4.55, height: 310, sigmaLeft: 0.11, sigmaRight: 0.22 }, // Large parent peak
      { mu: 5.05, height: 48, sigmaLeft: 0.06, sigmaRight: 0.065 }, // Small rider peak on tail
      { mu: 7.40, height: 165, sigmaLeft: 0.19, sigmaRight: 0.085 }, // Fronting peak (Tf < 0.8)
      { mu: 9.85, height: 195, sigmaLeft: 0.10, sigmaRight: 0.11 },
    ],
  });

  // 3. Batch Comparison Suite (Blank, Reference Standard, Sample 1, Sample 2 [RT Drift], Sample 3 [High Conc + Saturated])
  const blankTrace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 11.5 + 0.55 * t + 0.12 * t * t,
    noiseSigma: 0.42,
    seed: 3001,
    peaks: [
      { mu: 1.85, height: 140, sigmaLeft: 0.06, sigmaRight: 0.065 }, // Solvent peak only
      { mu: 4.12, height: 4.5, sigmaLeft: 0.085, sigmaRight: 0.095 }, // Minor trace carryover
    ],
  });

  const stdTrace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 12 + 0.60 * t + 0.13 * t * t,
    noiseSigma: 0.4,
    seed: 3002,
    peaks: [
      { mu: 1.85, height: 142, sigmaLeft: 0.06, sigmaRight: 0.065 },
      { mu: 4.12, height: 200, sigmaLeft: 0.085, sigmaRight: 0.095 },
      { mu: 6.45, height: 175, sigmaLeft: 0.11, sigmaRight: 0.12 },
      { mu: 9.65, height: 240, sigmaLeft: 0.095, sigmaRight: 0.14 },
      { mu: 12.40, height: 110, sigmaLeft: 0.11, sigmaRight: 0.12 },
    ],
  });

  const sample1Trace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 12.2 + 0.62 * t + 0.13 * t * t,
    noiseSigma: 0.42,
    seed: 3003,
    peaks: [
      { mu: 1.86, height: 144, sigmaLeft: 0.06, sigmaRight: 0.065 },
      { mu: 4.13, height: 192, sigmaLeft: 0.085, sigmaRight: 0.095 },
      { mu: 6.46, height: 168, sigmaLeft: 0.11, sigmaRight: 0.12 },
      { mu: 9.66, height: 235, sigmaLeft: 0.095, sigmaRight: 0.145 },
      { mu: 12.41, height: 105, sigmaLeft: 0.11, sigmaRight: 0.12 },
    ],
  });

  const sample2Trace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 18 + 1.45 * t + 0.22 * t * t, // Elevated baseline drift
    noiseSigma: 0.55,
    seed: 3004,
    peaks: [
      { mu: 1.89, height: 141, sigmaLeft: 0.06, sigmaRight: 0.065 },
      { mu: 4.30, height: 184, sigmaLeft: 0.09, sigmaRight: 0.105 }, // +0.18 min RT shift!
      { mu: 6.64, height: 155, sigmaLeft: 0.115, sigmaRight: 0.13 }, // +0.19 min RT shift!
      { mu: 9.84, height: 215, sigmaLeft: 0.10, sigmaRight: 0.17 },
      { mu: 12.60, height: 92, sigmaLeft: 0.115, sigmaRight: 0.13 },
    ],
  });

  const sample3Trace = generateSyntheticTrace({
    tStart: 0,
    tEnd: 15,
    points: 1501,
    baselineFn: (t) => 12.5 + 0.65 * t + 0.14 * t * t,
    noiseSigma: 0.45,
    seed: 3005,
    detectorCap: 340, // Triggers detector saturation plateau on Peak 4!
    peaks: [
      { mu: 1.85, height: 145, sigmaLeft: 0.06, sigmaRight: 0.065 },
      { mu: 4.12, height: 285, sigmaLeft: 0.088, sigmaRight: 0.098 },
      { mu: 6.45, height: 180, sigmaLeft: 0.11, sigmaRight: 0.12 },
      { mu: 9.65, height: 420, sigmaLeft: 0.10, sigmaRight: 0.16 }, // Clipped at 340 pA!
      { mu: 12.40, height: 118, sigmaLeft: 0.11, sigmaRight: 0.12 },
    ],
  });

  return [
    {
      id: 'syn-gc-2030-mix',
      name: '[Synthetic] Nexis GC-2030 FID — Multi-Analyte Test Mix',
      sampleRole: 'sample',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: gcTrace.times,
      signals: gcTrace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote:
        'Generated synthetic GC-FID chromatogram containing known baseline drift, partial peak overlap (P3/P4), and peak tailing (P5) for algorithm testing and demonstration.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: {
        DataOrigin: 'Synthetic (Non-Laboratory)',
        Column: '30 m × 0.25 mm ID × 0.25 µm (Simulated)',
        OvenProgram: '40 °C (2 min) → 12 °C/min → 220 °C (Simulated)',
        CarrierGas: 'Helium 1.2 mL/min (Simulated)',
      },
    },
    {
      id: 'syn-hplc-uv-rider',
      name: '[Synthetic] HPLC-UV (254 nm) — Rider & Fronting Test',
      sampleRole: 'sample',
      instrumentId: 'hplc-analytical',
      detectorId: 'uv',
      technique: 'HPLC',
      timeUnit: 'min',
      signalUnit: 'mAU',
      times: hplcTrace.times,
      signals: hplcTrace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote:
        'Generated synthetic HPLC-UV chromatogram with a small rider peak (P3) on the tail of P2 and a fronting peak (P4).',
      createdAt: now,
      columnLengthCm: 15,
      voidTime: 1.1,
      metadata: {
        DataOrigin: 'Synthetic (Non-Laboratory)',
        Column: 'C18 150 × 4.6 mm, 5 µm (Simulated)',
        Wavelength: '254 nm (Simulated)',
        FlowRate: '1.0 mL/min (Simulated)',
      },
    },
    {
      id: 'syn-batch-blank',
      name: '[Synthetic] Batch Blank (Solvent Only)',
      sampleRole: 'blank',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: blankTrace.times,
      signals: blankTrace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote: 'Synthetic solvent blank run with trace carryover at 4.12 min.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: { DataOrigin: 'Synthetic (Non-Laboratory)', Role: 'Blank' },
    },
    {
      id: 'syn-batch-std',
      name: '[Synthetic] Calibration Standard (50 mg/L)',
      sampleRole: 'standard',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: stdTrace.times,
      signals: stdTrace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote: 'Synthetic reference standard run for multi-sample comparison.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: { DataOrigin: 'Synthetic (Non-Laboratory)', Role: 'Standard (50 mg/L)' },
    },
    {
      id: 'syn-batch-s1',
      name: '[Synthetic] Sample 1 — Nominal Run',
      sampleRole: 'sample',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: sample1Trace.times,
      signals: sample1Trace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote: 'Synthetic sample matching reference retention times.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: { DataOrigin: 'Synthetic (Non-Laboratory)', Role: 'Sample 1' },
    },
    {
      id: 'syn-batch-s2',
      name: '[Synthetic] Sample 2 — RT Shift & Baseline Drift',
      sampleRole: 'sample',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: sample2Trace.times,
      signals: sample2Trace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote: 'Synthetic sample exhibiting +0.18 min retention time shift and elevated baseline drift.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: { DataOrigin: 'Synthetic (Non-Laboratory)', Role: 'Sample 2' },
    },
    {
      id: 'syn-batch-s3',
      name: '[Synthetic] Sample 3 — Over-Range Saturation',
      sampleRole: 'sample',
      instrumentId: 'shimadzu-gc-2030',
      detectorId: 'fid',
      technique: 'GC',
      timeUnit: 'min',
      signalUnit: 'pA',
      times: sample3Trace.times,
      signals: sample3Trace.signals,
      sourceFormat: 'Synthetic Test Dataset',
      isSynthetic: true,
      isImageApproximate: false,
      syntheticNote: 'Synthetic sample demonstrating flat-top detector saturation at 340 pA.',
      createdAt: now,
      columnLengthCm: 3000,
      voidTime: 1.2,
      metadata: { DataOrigin: 'Synthetic (Non-Laboratory)', Role: 'Sample 3' },
    },
  ];
}

export const SYNTHETIC_CALIBRATION_POINTS: CalibrationPoint[] = [
  { id: 'cal-1', label: 'Std 1 (5 mg/L)', concentration: 5, response: 12.15, internalStdResponse: 50.2, enabled: true },
  { id: 'cal-2', label: 'Std 2 (10 mg/L)', concentration: 10, response: 24.42, internalStdResponse: 49.8, enabled: true },
  { id: 'cal-3', label: 'Std 3 (25 mg/L)', concentration: 25, response: 60.85, internalStdResponse: 50.1, enabled: true },
  { id: 'cal-4', label: 'Std 4 (50 mg/L)', concentration: 50, response: 121.30, internalStdResponse: 50.4, enabled: true },
  { id: 'cal-5', label: 'Std 5 (100 mg/L)', concentration: 100, response: 242.90, internalStdResponse: 49.9, enabled: true },
];

export const SAMPLE_LABSOLUTIONS_CSV = `[Header]
Application Name,LabSolutions
Sample Name,Synthetic_LabSolutions_Export_01
Instrument Name,Nexis GC-2030
Detector,FID
[Chromatogram (Ch1)]
R.Time (min),Intensity (pA)
0.00,10.2
0.05,10.4
0.10,10.3
0.50,10.6
1.00,11.1
1.50,14.8
1.70,58.2
1.80,145.6
1.90,62.4
2.10,15.1
2.50,11.8
3.00,12.2
3.50,12.6
3.80,22.4
4.00,118.5
4.10,215.0
4.20,122.0
4.40,25.2
4.80,13.4
5.50,14.0
6.00,14.5`;
