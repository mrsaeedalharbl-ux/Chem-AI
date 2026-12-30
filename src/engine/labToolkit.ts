/**
 * Smart Laboratory Toolkit — Deterministic Analytical Chemistry Calculation Engine
 * Every calculator validates inputs, enforces explicit units, guards against division by zero,
 * and returns transparent formula + step-by-step calculation traces.
 */

export interface CalculationStep {
  label: string;
  expression: string;
}

export interface ToolkitCalculationResult {
  valid: boolean;
  error?: string;
  formula: string;
  inputsSummary: string[];
  steps: CalculationStep[];
  resultLabel: string;
  value: number | null;
  formattedValue: string;
  unit: string;
  secondaryMetrics?: { label: string; value: string; unit?: string }[];
  warnings?: string[];
}

export type ConcentrationUnit =
  | 'mol/L'
  | 'mmol/L'
  | 'umol/L'
  | 'g/L'
  | 'mg/L'
  | 'ug/L'
  | 'ppm'
  | 'ppb'
  | '% w/v';

export type VolumeUnit = 'L' | 'mL' | 'uL';
export type MassUnit = 'g' | 'mg' | 'ug';

const VOLUME_TO_LITERS: Record<VolumeUnit, number> = {
  L: 1,
  mL: 1e-3,
  uL: 1e-6,
};

const MASS_TO_GRAMS: Record<MassUnit, number> = {
  g: 1,
  mg: 1e-3,
  ug: 1e-6,
};

export function formatSignificantFigures(value: number, sigFigs: number): string {
  if (!Number.isFinite(value)) return 'NaN';
  const sf = Math.max(1, Math.min(12, Math.round(sigFigs)));
  if (value === 0) return Number(0).toPrecision(sf);
  return Number(value).toPrecision(sf);
}

// ============================================================================
// A. SOLUTION PREPARATION CALCULATORS
// ============================================================================

export function calculateMolarity(params: {
  mass: number;
  massUnit: MassUnit;
  molarMassGPerMol: number;
  volume: number;
  volumeUnit: VolumeUnit;
  purityPercent?: number;
}): ToolkitCalculationResult {
  const { mass, massUnit, molarMassGPerMol, volume, volumeUnit, purityPercent = 100 } = params;
  const formula = 'M = (m × P / 100) / (MW × V)';
  if (!Number.isFinite(mass) || mass < 0) {
    return invalidResult(formula, 'Mass must be a non-negative finite number.');
  }
  if (!Number.isFinite(molarMassGPerMol) || molarMassGPerMol <= 0) {
    return invalidResult(formula, 'Molar mass (g/mol) must be greater than zero.');
  }
  if (!Number.isFinite(volume) || volume <= 0) {
    return invalidResult(formula, 'Final solution volume must be greater than zero.');
  }
  if (!Number.isFinite(purityPercent) || purityPercent <= 0 || purityPercent > 100) {
    return invalidResult(formula, 'Reagent purity (%) must be between >0 and 100.');
  }

  const massG = mass * MASS_TO_GRAMS[massUnit];
  const effectiveMassG = massG * (purityPercent / 100);
  const volL = volume * VOLUME_TO_LITERS[volumeUnit];
  const moles = effectiveMassG / molarMassGPerMol;
  const molarity = moles / volL;
  const mgPerL = (effectiveMassG * 1000) / volL;

  return {
    valid: true,
    formula,
    inputsSummary: [
      `Mass = ${mass} ${massUnit}`,
      `Molar Mass (MW) = ${molarMassGPerMol} g/mol`,
      `Volume = ${volume} ${volumeUnit}`,
      `Purity = ${purityPercent}%`,
    ],
    steps: [
      { label: 'Convert mass to grams', expression: `${mass} ${massUnit} = ${massG.toExponential(4)} g` },
      {
        label: 'Apply purity correction',
        expression: `${massG.toExponential(4)} g × (${purityPercent}/100) = ${effectiveMassG.toExponential(4)} g`,
      },
      { label: 'Convert volume to liters', expression: `${volume} ${volumeUnit} = ${volL.toExponential(4)} L` },
      {
        label: 'Compute moles of solute',
        expression: `n = ${effectiveMassG.toExponential(4)} / ${molarMassGPerMol} = ${moles.toExponential(4)} mol`,
      },
      {
        label: 'Compute molarity',
        expression: `M = ${moles.toExponential(4)} / ${volL.toExponential(4)} = ${molarity.toPrecision(5)} mol/L`,
      },
    ],
    resultLabel: 'Molar Concentration (M)',
    value: molarity,
    formattedValue: molarity.toPrecision(5),
    unit: 'mol/L',
    secondaryMetrics: [
      { label: 'Millimolar', value: (molarity * 1e3).toPrecision(5), unit: 'mmol/L' },
      { label: 'Mass Concentration', value: mgPerL.toPrecision(5), unit: 'mg/L (ppm)' },
      { label: 'Total Moles', value: moles.toExponential(4), unit: 'mol' },
    ],
  };
}

export function calculateDilution(params: {
  c1: number;
  v1?: number | null;
  c2: number;
  v2?: number | null;
  concUnit: ConcentrationUnit;
  volUnit: VolumeUnit;
  solveFor: 'v1' | 'c2' | 'v2';
}): ToolkitCalculationResult {
  const { c1, v1, c2, v2, concUnit, volUnit, solveFor } = params;
  const formula = 'C1 × V1 = C2 × V2';
  if (!Number.isFinite(c1) || c1 <= 0) {
    return invalidResult(formula, 'Stock concentration (C1) must be greater than zero.');
  }

  if (solveFor === 'v1') {
    if (!Number.isFinite(c2) || c2 <= 0) return invalidResult(formula, 'Target concentration (C2) must be > 0.');
    if (!v2 || !Number.isFinite(v2) || v2 <= 0) return invalidResult(formula, 'Target final volume (V2) must be > 0.');
    if (c2 > c1) {
      return invalidResult(formula, 'Target concentration (C2) cannot exceed stock concentration (C1) in a dilution.');
    }
    const reqV1 = (c2 * v2) / c1;
    const solventVol = v2 - reqV1;
    const df = c1 / c2;
    return {
      valid: true,
      formula: 'V1 = (C2 × V2) / C1',
      inputsSummary: [`C1 = ${c1} ${concUnit}`, `C2 = ${c2} ${concUnit}`, `V2 = ${v2} ${volUnit}`],
      steps: [
        { label: 'Rearrange dilution law', expression: 'V1 = (C2 × V2) / C1' },
        { label: 'Substitute values', expression: `V1 = (${c2} × ${v2}) / ${c1} = ${reqV1.toPrecision(5)} ${volUnit}` },
        { label: 'Diluent volume needed', expression: `V_solvent = ${v2} - ${reqV1.toPrecision(5)} = ${solventVol.toPrecision(5)} ${volUnit}` },
      ],
      resultLabel: 'Required Stock Aliquot (V1)',
      value: reqV1,
      formattedValue: reqV1.toPrecision(5),
      unit: volUnit,
      secondaryMetrics: [
        { label: 'Diluent / Solvent Volume', value: solventVol.toPrecision(5), unit: volUnit },
        { label: 'Dilution Factor (DF)', value: `${df.toPrecision(4)}×` },
      ],
      warnings:
        reqV1 < 0.01 && volUnit === 'mL'
          ? ['Pipetting volume is below 10 µL; consider performing a two-step serial dilution to reduce volumetric error.']
          : undefined,
    };
  }

  if (solveFor === 'c2') {
    if (!v1 || !Number.isFinite(v1) || v1 <= 0) return invalidResult(formula, 'Stock volume (V1) must be > 0.');
    if (!v2 || !Number.isFinite(v2) || v2 <= 0) return invalidResult(formula, 'Final volume (V2) must be > 0.');
    if (v1 > v2) return invalidResult(formula, 'Aliquot volume (V1) cannot exceed final volume (V2).');
    const calcC2 = (c1 * v1) / v2;
    const df = v2 / v1;
    return {
      valid: true,
      formula: 'C2 = (C1 × V1) / V2',
      inputsSummary: [`C1 = ${c1} ${concUnit}`, `V1 = ${v1} ${volUnit}`, `V2 = ${v2} ${volUnit}`],
      steps: [
        { label: 'Compute dilution factor', expression: `DF = V2 / V1 = ${v2} / ${v1} = ${df.toPrecision(4)}` },
        { label: 'Calculate final concentration', expression: `C2 = (${c1} × ${v1}) / ${v2} = ${calcC2.toPrecision(5)} ${concUnit}` },
      ],
      resultLabel: 'Final Concentration (C2)',
      value: calcC2,
      formattedValue: calcC2.toPrecision(5),
      unit: concUnit,
      secondaryMetrics: [{ label: 'Dilution Factor (DF)', value: `${df.toPrecision(4)}×` }],
    };
  }

  // solveFor === 'v2'
  if (!v1 || !Number.isFinite(v1) || v1 <= 0) return invalidResult(formula, 'Stock volume (V1) must be > 0.');
  if (!Number.isFinite(c2) || c2 <= 0) return invalidResult(formula, 'Target concentration (C2) must be > 0.');
  if (c2 > c1) return invalidResult(formula, 'Target concentration (C2) cannot exceed stock (C1).');
  const calcV2 = (c1 * v1) / c2;
  return {
    valid: true,
    formula: 'V2 = (C1 × V1) / C2',
    inputsSummary: [`C1 = ${c1} ${concUnit}`, `V1 = ${v1} ${volUnit}`, `C2 = ${c2} ${concUnit}`],
    steps: [
      { label: 'Calculate final volume', expression: `V2 = (${c1} × ${v1}) / ${c2} = ${calcV2.toPrecision(5)} ${volUnit}` },
      { label: 'Diluent to add', expression: `V_solvent = ${(calcV2 - v1).toPrecision(5)} ${volUnit}` },
    ],
    resultLabel: 'Required Final Volume (V2)',
    value: calcV2,
    formattedValue: calcV2.toPrecision(5),
    unit: volUnit,
    secondaryMetrics: [
      { label: 'Diluent Volume', value: (calcV2 - v1).toPrecision(5), unit: volUnit },
      { label: 'Dilution Factor (DF)', value: `${(c1 / c2).toPrecision(4)}×` },
    ],
  };
}

export interface SerialDilutionStep {
  step: number;
  label: string;
  transferVol: number;
  diluentVol: number;
  finalVol: number;
  concentration: number;
  cumulativeDf: number;
}

export function calculateSerialDilution(params: {
  stockConc: number;
  concUnit: ConcentrationUnit;
  stepFactor: number;
  numSteps: number;
  finalVolumePerTube: number;
  volUnit: VolumeUnit;
}): { valid: boolean; error?: string; steps: SerialDilutionStep[]; formula: string } {
  const { stockConc, stepFactor, numSteps, finalVolumePerTube } = params;
  const formula = 'C_k = C_0 / (DF_step)^k ; V_transfer = V_final / DF_step';
  if (!Number.isFinite(stockConc) || stockConc <= 0) {
    return { valid: false, error: 'Stock concentration must be > 0.', steps: [], formula };
  }
  if (!Number.isFinite(stepFactor) || stepFactor <= 1) {
    return { valid: false, error: 'Step dilution factor must be > 1 (e.g., 2, 5, or 10).', steps: [], formula };
  }
  if (!Number.isInteger(numSteps) || numSteps < 1 || numSteps > 12) {
    return { valid: false, error: 'Number of steps must be an integer between 1 and 12.', steps: [], formula };
  }
  if (!Number.isFinite(finalVolumePerTube) || finalVolumePerTube <= 0) {
    return { valid: false, error: 'Final volume per tube must be > 0.', steps: [], formula };
  }

  const transferVol = finalVolumePerTube / stepFactor;
  const diluentVol = finalVolumePerTube - transferVol;
  const steps: SerialDilutionStep[] = [];
  for (let k = 1; k <= numSteps; k++) {
    const cumulativeDf = Math.pow(stepFactor, k);
    steps.push({
      step: k,
      label: `Std-${k} (1:${cumulativeDf})`,
      transferVol,
      diluentVol,
      finalVol: finalVolumePerTube,
      concentration: stockConc / cumulativeDf,
      cumulativeDf,
    });
  }
  return { valid: true, steps, formula };
}

export function convertConcentration(params: {
  value: number;
  fromUnit: ConcentrationUnit;
  toUnit: ConcentrationUnit;
  molarMassGPerMol?: number;
}): ToolkitCalculationResult {
  const { value, fromUnit, toUnit, molarMassGPerMol } = params;
  const formula = 'C_mass (g/L) = M (mol/L) × MW (g/mol) ; 1 ppm ≈ 1 mg/L (aqueous dilute)';
  if (!Number.isFinite(value) || value < 0) {
    return invalidResult(formula, 'Input concentration must be non-negative.');
  }
  const molarUnits: ConcentrationUnit[] = ['mol/L', 'mmol/L', 'umol/L'];
  const needsMw = molarUnits.includes(fromUnit) !== molarUnits.includes(toUnit);
  if (needsMw && (!molarMassGPerMol || !Number.isFinite(molarMassGPerMol) || molarMassGPerMol <= 0)) {
    return invalidResult(formula, 'Molar mass (g/mol) is required to convert between molar and mass-based units.');
  }

  // Convert input to g/L (or mol/L if both are molar and no MW)
  const toMolPerL = (v: number, u: ConcentrationUnit): number => {
    if (u === 'mol/L') return v;
    if (u === 'mmol/L') return v * 1e-3;
    return v * 1e-6;
  };
  const fromMolPerL = (m: number, u: ConcentrationUnit): number => {
    if (u === 'mol/L') return m;
    if (u === 'mmol/L') return m * 1e3;
    return m * 1e6;
  };
  const toGPerL = (v: number, u: ConcentrationUnit): number => {
    if (u === 'g/L') return v;
    if (u === 'mg/L' || u === 'ppm') return v * 1e-3;
    if (u === 'ug/L' || u === 'ppb') return v * 1e-6;
    if (u === '% w/v') return v * 10; // 1% w/v = 1 g / 100 mL = 10 g/L
    return v;
  };
  const fromGPerL = (g: number, u: ConcentrationUnit): number => {
    if (u === 'g/L') return g;
    if (u === 'mg/L' || u === 'ppm') return g * 1e3;
    if (u === 'ug/L' || u === 'ppb') return g * 1e6;
    if (u === '% w/v') return g / 10;
    return g;
  };

  let outVal = 0;
  const steps: CalculationStep[] = [];
  if (molarUnits.includes(fromUnit) && molarUnits.includes(toUnit)) {
    const m = toMolPerL(value, fromUnit);
    outVal = fromMolPerL(m, toUnit);
    steps.push({ label: 'Convert to mol/L', expression: `${value} ${fromUnit} = ${m.toExponential(4)} mol/L` });
    steps.push({ label: `Convert to ${toUnit}`, expression: `${outVal.toPrecision(6)} ${toUnit}` });
  } else if (!molarUnits.includes(fromUnit) && !molarUnits.includes(toUnit)) {
    const gL = toGPerL(value, fromUnit);
    outVal = fromGPerL(gL, toUnit);
    steps.push({ label: 'Normalize to g/L', expression: `${value} ${fromUnit} = ${gL.toExponential(4)} g/L` });
    steps.push({ label: `Convert to ${toUnit}`, expression: `${outVal.toPrecision(6)} ${toUnit}` });
  } else if (molarUnits.includes(fromUnit)) {
    const m = toMolPerL(value, fromUnit);
    const gL = m * (molarMassGPerMol as number);
    outVal = fromGPerL(gL, toUnit);
    steps.push({ label: 'Convert to mol/L', expression: `${value} ${fromUnit} = ${m.toExponential(4)} mol/L` });
    steps.push({ label: 'Multiply by MW', expression: `${m.toExponential(4)} × ${molarMassGPerMol} = ${gL.toExponential(4)} g/L` });
    steps.push({ label: `Convert to ${toUnit}`, expression: `${outVal.toPrecision(6)} ${toUnit}` });
  } else {
    const gL = toGPerL(value, fromUnit);
    const m = gL / (molarMassGPerMol as number);
    outVal = fromMolPerL(m, toUnit);
    steps.push({ label: 'Normalize to g/L', expression: `${value} ${fromUnit} = ${gL.toExponential(4)} g/L` });
    steps.push({ label: 'Divide by MW', expression: `${gL.toExponential(4)} / ${molarMassGPerMol} = ${m.toExponential(4)} mol/L` });
    steps.push({ label: `Convert to ${toUnit}`, expression: `${outVal.toPrecision(6)} ${toUnit}` });
  }

  return {
    valid: true,
    formula,
    inputsSummary: [
      `Input = ${value} ${fromUnit}`,
      `Target Unit = ${toUnit}`,
      ...(molarMassGPerMol ? [`MW = ${molarMassGPerMol} g/mol`] : []),
    ],
    steps,
    resultLabel: `Converted Concentration (${toUnit})`,
    value: outVal,
    formattedValue: outVal.toPrecision(6),
    unit: toUnit,
    warnings:
      fromUnit === 'ppm' || toUnit === 'ppm' || fromUnit === 'ppb' || toUnit === 'ppb'
        ? ['Assumes dilute aqueous density ≈ 1.000 g/mL (1 ppm = 1 mg/L, 1 ppb = 1 µg/L).']
        : undefined,
  };
}

export function calculateSolutionMixing(
  components: { conc: number; volume: number }[],
  concUnit: ConcentrationUnit,
  volUnit: VolumeUnit
): ToolkitCalculationResult {
  const formula = 'C_final = Σ(C_i × V_i) / Σ(V_i)';
  if (!components.length) return invalidResult(formula, 'At least one solution component is required.');
  for (const c of components) {
    if (!Number.isFinite(c.conc) || c.conc < 0 || !Number.isFinite(c.volume) || c.volume <= 0) {
      return invalidResult(formula, 'All concentrations must be ≥ 0 and all volumes must be > 0.');
    }
  }
  const totalVol = components.reduce((a, b) => a + b.volume, 0);
  const totalAmount = components.reduce((a, b) => a + b.conc * b.volume, 0);
  const finalConc = totalAmount / totalVol;

  return {
    valid: true,
    formula,
    inputsSummary: components.map((c, i) => `Sol ${i + 1}: ${c.conc} ${concUnit} × ${c.volume} ${volUnit}`),
    steps: [
      { label: 'Total Volume', expression: `ΣV = ${totalVol.toPrecision(5)} ${volUnit}` },
      { label: 'Total Solute Amount', expression: `Σ(C×V) = ${totalAmount.toPrecision(5)} ${concUnit}·${volUnit}` },
      { label: 'Final Concentration', expression: `C_f = ${totalAmount.toPrecision(5)} / ${totalVol.toPrecision(5)} = ${finalConc.toPrecision(5)} ${concUnit}` },
    ],
    resultLabel: 'Mixed Final Concentration',
    value: finalConc,
    formattedValue: finalConc.toPrecision(5),
    unit: concUnit,
    secondaryMetrics: [{ label: 'Total Final Volume', value: totalVol.toPrecision(5), unit: volUnit }],
  };
}

// ============================================================================
// B. ANALYTICAL STATISTICS & UNCERTAINTY PROPAGATION
// ============================================================================

const STUDENT_T_95_TWO_TAILED: Record<number, number> = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306,
  9: 2.262, 10: 2.228, 12: 2.179, 15: 2.131, 20: 2.086, 30: 2.042,
};

function getT95(df: number): number {
  if (df <= 0) return 1.96;
  if (STUDENT_T_95_TWO_TAILED[df]) return STUDENT_T_95_TWO_TAILED[df];
  if (df > 30) return 1.96;
  const keys = Object.keys(STUDENT_T_95_TWO_TAILED).map(Number).sort((a, b) => a - b);
  for (const k of keys) {
    if (df <= k) return STUDENT_T_95_TWO_TAILED[k];
  }
  return 1.96;
}

export function calculateAnalyticalStatistics(params: {
  values: number[];
  unit: string;
  trueReferenceValue?: number | null;
}): ToolkitCalculationResult {
  const { values, unit, trueReferenceValue } = params;
  const formula = 'x̄ = Σx/n ; s = √[Σ(x - x̄)² / (n-1)] ; %RSD = (s/|x̄|)×100 ; CI95 = t(0.05,n-1)·s/√n';
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) {
    return invalidResult(formula, 'Enter at least 2 valid numerical replicates to compute dispersion statistics.');
  }
  if (!unit.trim()) {
    return invalidResult(formula, 'Explicit measurement unit is required (never silently assumed).');
  }
  const n = clean.length;
  const mean = clean.reduce((a, b) => a + b, 0) / n;
  const sorted = [...clean].sort((a, b) => a - b);
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : 0.5 * (sorted[n / 2 - 1] + sorted[n / 2]);
  const variance = clean.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  const sd = Math.sqrt(variance);
  const rsd = Math.abs(mean) > 1e-12 ? (sd / Math.abs(mean)) * 100 : null;
  const sem = sd / Math.sqrt(n);
  const tCrit = getT95(n - 1);
  const ci95 = tCrit * sem;

  const secondary: { label: string; value: string; unit?: string }[] = [
    { label: 'Median', value: median.toPrecision(5), unit },
    { label: 'Sample SD (s)', value: sd.toPrecision(4), unit },
    { label: 'Relative SD (%RSD)', value: rsd !== null ? `${rsd.toFixed(3)}%` : 'N/A (mean = 0)' },
    { label: '95% CI (±t·s/√n)', value: `±${ci95.toPrecision(4)}`, unit },
    { label: 'Type A Std. Uncertainty (u_A)', value: sem.toPrecision(4), unit },
    { label: 'Replicates (n)', value: String(n) },
  ];

  const steps: CalculationStep[] = [
    { label: 'Mean (x̄)', expression: `Σx / ${n} = ${mean.toPrecision(6)} ${unit}` },
    { label: 'Sample Standard Deviation (s)', expression: `√(Σ(x - x̄)² / ${n - 1}) = ${sd.toPrecision(5)} ${unit}` },
    { label: '95% Confidence Half-Width', expression: `t(${n - 1}) × s / √${n} = ${tCrit.toFixed(3)} × ${sem.toPrecision(4)} = ±${ci95.toPrecision(4)} ${unit}` },
  ];

  if (typeof trueReferenceValue === 'number' && Number.isFinite(trueReferenceValue) && Math.abs(trueReferenceValue) > 1e-12) {
    const recovery = (mean / trueReferenceValue) * 100;
    const pctError = ((mean - trueReferenceValue) / trueReferenceValue) * 100;
    secondary.push({ label: 'Recovery %', value: `${recovery.toFixed(2)}%` });
    secondary.push({ label: 'Percent Error', value: `${pctError >= 0 ? '+' : ''}${pctError.toFixed(2)}%` });
    steps.push({
      label: 'Accuracy vs. True Reference',
      expression: `Recovery = (${mean.toPrecision(5)} / ${trueReferenceValue}) × 100 = ${recovery.toFixed(2)}% (Error: ${pctError.toFixed(2)}%)`,
    });
  }

  return {
    valid: true,
    formula,
    inputsSummary: [`n = ${n} replicates`, `Unit = ${unit}`, `Range = [${sorted[0]}, ${sorted[n - 1]}]`],
    steps,
    resultLabel: 'Mean ± 95% CI',
    value: mean,
    formattedValue: `${mean.toPrecision(5)} ± ${ci95.toPrecision(3)}`,
    unit,
    secondaryMetrics: secondary,
  };
}

export function calculateUncertaintyPropagation(params: {
  operation: 'add-sub' | 'mul-div';
  a: number;
  ua: number;
  b: number;
  ub: number;
  unitA: string;
  unitB: string;
  subOp: 'add' | 'sub' | 'mul' | 'div';
  coverageK?: number;
}): ToolkitCalculationResult {
  const { operation, a, ua, b, ub, unitA, unitB, subOp, coverageK = 2 } = params;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(ua) || !Number.isFinite(ub) || ua < 0 || ub < 0) {
    return invalidResult('GUM Law of Propagation of Uncertainty', 'Values must be finite and standard uncertainties (u) must be ≥ 0.');
  }
  if (operation === 'add-sub') {
    const val = subOp === 'add' ? a + b : a - b;
    const uc = Math.sqrt(ua * ua + ub * ub);
    const expanded = uc * coverageK;
    return {
      valid: true,
      formula: 'u_c(y) = √(u_a² + u_b²) ; U = k × u_c',
      inputsSummary: [`A = ${a} ± ${ua} ${unitA}`, `B = ${b} ± ${ub} ${unitB}`, `k = ${coverageK}`],
      steps: [
        { label: 'Nominal value', expression: `y = ${a} ${subOp === 'add' ? '+' : '-'} ${b} = ${val.toPrecision(6)}` },
        { label: 'Combined std. uncertainty', expression: `u_c = √(${ua}² + ${ub}²) = ${uc.toPrecision(4)}` },
        { label: `Expanded uncertainty (k=${coverageK})`, expression: `U = ${coverageK} × ${uc.toPrecision(4)} = ±${expanded.toPrecision(4)}` },
      ],
      resultLabel: `Result ± U (k=${coverageK})`,
      value: val,
      formattedValue: `${val.toPrecision(5)} ± ${expanded.toPrecision(3)}`,
      unit: unitA || 'units',
      secondaryMetrics: [{ label: 'Combined Std. Uncertainty (u_c)', value: uc.toPrecision(4), unit: unitA }],
    };
  }

  if (subOp === 'div' && Math.abs(b) < 1e-12) {
    return invalidResult('u_c(y)/|y| = √[(u_a/a)² + (u_b/b)²]', 'Division by zero: denominator B cannot be 0.');
  }
  if (Math.abs(a) < 1e-12 || Math.abs(b) < 1e-12) {
    return invalidResult('u_c(y)/|y| = √[(u_a/a)² + (u_b/b)²]', 'Relative uncertainty propagation requires non-zero A and B.');
  }
  const val = subOp === 'mul' ? a * b : a / b;
  const relU = Math.sqrt((ua / a) ** 2 + (ub / b) ** 2);
  const uc = Math.abs(val) * relU;
  const expanded = uc * coverageK;
  const resultUnit = subOp === 'mul' ? `${unitA}·${unitB}` : `${unitA}/${unitB}`;
  return {
    valid: true,
    formula: 'u_c(y)/|y| = √[(u_a/a)² + (u_b/b)²] ; U = k × u_c',
    inputsSummary: [`A = ${a} ± ${ua} ${unitA}`, `B = ${b} ± ${ub} ${unitB}`, `k = ${coverageK}`],
    steps: [
      { label: 'Nominal value', expression: `y = ${val.toPrecision(6)} ${resultUnit}` },
      { label: 'Relative combined uncertainty', expression: `u_rel = √[(${ua}/${a})² + (${ub}/${b})²] = ${(relU * 100).toFixed(3)}%` },
      { label: `Expanded uncertainty (k=${coverageK})`, expression: `U = ${coverageK} × ${uc.toPrecision(4)} = ±${expanded.toPrecision(4)} ${resultUnit}` },
    ],
    resultLabel: `Result ± U (k=${coverageK})`,
    value: val,
    formattedValue: `${val.toPrecision(5)} ± ${expanded.toPrecision(3)}`,
    unit: resultUnit,
    secondaryMetrics: [
      { label: 'Combined Std. Uncertainty (u_c)', value: uc.toPrecision(4), unit: resultUnit },
      { label: 'Relative Uncertainty', value: `${(relU * 100).toFixed(3)}%` },
    ],
  };
}

// ============================================================================
// C. CHROMATOGRAPHY CALCULATOR
// ============================================================================

export function calculateChromatographyMetrics(params: {
  t0: number;
  rt1: number;
  w1: number;
  rt2: number;
  w2: number;
  columnLengthMm: number;
  tailingA?: number;
  tailingB?: number;
  peakHeight?: number;
  noiseRms?: number;
  timeUnit: string;
}): ToolkitCalculationResult {
  const { t0, rt1, w1, rt2, w2, columnLengthMm, tailingA, tailingB, peakHeight, noiseRms, timeUnit } = params;
  const formula = "k' = (tR - t0)/t0 ; α = k'2/k'1 ; Rs = 2(tR2 - tR1)/(W1 + W2) ; N = 16(tR/W)² ; HETP = L/N";
  if (t0 <= 0 || rt1 <= t0 || rt2 <= rt1) {
    return invalidResult(formula, 'Require 0 < t0 < tR1 < tR2 for valid retention, selectivity, and resolution.');
  }
  if (w1 <= 0 || w2 <= 0 || columnLengthMm <= 0) {
    return invalidResult(formula, 'Peak base widths (W1, W2) and column length (L) must be greater than zero.');
  }

  const k1 = (rt1 - t0) / t0;
  const k2 = (rt2 - t0) / t0;
  const alpha = k2 / k1;
  const rs = (2 * (rt2 - rt1)) / (w1 + w2);
  const n1 = 16 * (rt1 / w1) ** 2;
  const n2 = 16 * (rt2 / w2) ** 2;
  const hetp1 = columnLengthMm / n1;
  const hetp2 = columnLengthMm / n2;

  const secondary: { label: string; value: string; unit?: string }[] = [
    { label: "Retention Factor k'1 / k'2", value: `${k1.toFixed(2)} / ${k2.toFixed(2)}` },
    { label: 'Selectivity Factor (α)', value: alpha.toFixed(3) },
    { label: 'Theoretical Plates (N1 / N2)', value: `${Math.round(n1).toLocaleString()} / ${Math.round(n2).toLocaleString()}` },
    { label: 'HETP1 / HETP2', value: `${hetp1.toFixed(4)} / ${hetp2.toFixed(4)}`, unit: 'mm' },
  ];

  const steps: CalculationStep[] = [
    { label: 'Capacity factors', expression: `k'1 = (${rt1}-${t0})/${t0} = ${k1.toFixed(3)} ; k'2 = ${k2.toFixed(3)}` },
    { label: 'Selectivity (α)', expression: `α = ${k2.toFixed(3)} / ${k1.toFixed(3)} = ${alpha.toFixed(3)}` },
    { label: 'USP Resolution (Rs)', expression: `Rs = 2×(${rt2}-${rt1}) / (${w1}+${w2}) = ${rs.toFixed(3)}` },
    { label: 'Efficiency & Plate Height', expression: `N1 = ${Math.round(n1)}, HETP1 = ${columnLengthMm}/${Math.round(n1)} = ${hetp1.toFixed(4)} mm` },
  ];

  if (tailingA && tailingB && tailingA > 0 && tailingB > 0) {
    const tf = (tailingA + tailingB) / (2 * tailingA);
    secondary.push({ label: 'USP Tailing Factor (Tf)', value: tf.toFixed(3) });
    steps.push({ label: 'USP Tailing Factor (5% height)', expression: `Tf = (${tailingA}+${tailingB}) / (2×${tailingA}) = ${tf.toFixed(3)}` });
  }
  if (peakHeight && noiseRms && peakHeight > 0 && noiseRms > 0) {
    const snr = peakHeight / noiseRms;
    secondary.push({ label: 'Signal-to-Noise (S/N)', value: snr.toFixed(1) });
  }

  return {
    valid: true,
    formula,
    inputsSummary: [
      `t0 = ${t0} ${timeUnit}`,
      `Peak 1: tR=${rt1}, W=${w1} ${timeUnit}`,
      `Peak 2: tR=${rt2}, W=${w2} ${timeUnit}`,
      `Column L = ${columnLengthMm} mm`,
    ],
    steps,
    resultLabel: 'USP Resolution (Rs)',
    value: rs,
    formattedValue: rs.toFixed(3),
    unit: rs >= 1.5 ? 'Baseline Resolved (≥1.5)' : 'Partial Overlap (<1.5)',
    secondaryMetrics: secondary,
  };
}

// ============================================================================
// D. SPECTROSCOPY TOOLS (BEER-LAMBERT, A <-> %T, WAVELENGTH <-> WAVENUMBER)
// ============================================================================

export function calculateBeerLambert(params: {
  solveFor: 'A' | 'c' | 'epsilon';
  absorbance?: number;
  epsilon?: number; // L / (mol·cm)
  pathLengthCm: number;
  concentrationMolL?: number;
}): ToolkitCalculationResult {
  const { solveFor, absorbance, epsilon, pathLengthCm, concentrationMolL } = params;
  const formula = 'A = ε × b × c ; %T = 10^(2 - A)';
  if (!Number.isFinite(pathLengthCm) || pathLengthCm <= 0) {
    return invalidResult(formula, 'Optical path length (b, cm) must be greater than zero.');
  }

  if (solveFor === 'A') {
    if (!epsilon || epsilon <= 0 || concentrationMolL === undefined || concentrationMolL < 0) {
      return invalidResult(formula, 'Molar absorptivity ε > 0 and concentration c ≥ 0 are required.');
    }
    const A = epsilon * pathLengthCm * concentrationMolL;
    const pctT = Math.pow(10, 2 - A);
    return {
      valid: true,
      formula,
      inputsSummary: [`ε = ${epsilon} L/(mol·cm)`, `b = ${pathLengthCm} cm`, `c = ${concentrationMolL} mol/L`],
      steps: [
        { label: 'Beer-Lambert Law', expression: `A = ${epsilon} × ${pathLengthCm} × ${concentrationMolL} = ${A.toFixed(4)} AU` },
        { label: 'Percent Transmittance', expression: `%T = 10^(2 - ${A.toFixed(4)}) = ${pctT.toFixed(2)}%` },
      ],
      resultLabel: 'Absorbance (A)',
      value: A,
      formattedValue: A.toFixed(4),
      unit: 'AU',
      secondaryMetrics: [{ label: 'Transmittance (%T)', value: `${pctT.toFixed(2)}%` }],
      warnings:
        A > 1.5
          ? ['Absorbance > 1.5 AU may exhibit stray-light deviation from Beer-Lambert linearity; consider diluting sample.']
          : undefined,
    };
  }

  if (solveFor === 'c') {
    if (absorbance === undefined || absorbance < 0 || !epsilon || epsilon <= 0) {
      return invalidResult(formula, 'Absorbance A ≥ 0 and molar absorptivity ε > 0 are required.');
    }
    const c = absorbance / (epsilon * pathLengthCm);
    return {
      valid: true,
      formula: 'c = A / (ε × b)',
      inputsSummary: [`A = ${absorbance} AU`, `ε = ${epsilon} L/(mol·cm)`, `b = ${pathLengthCm} cm`],
      steps: [
        { label: 'Solve for concentration', expression: `c = ${absorbance} / (${epsilon} × ${pathLengthCm}) = ${c.toExponential(4)} mol/L` },
      ],
      resultLabel: 'Analyte Concentration (c)',
      value: c,
      formattedValue: c.toExponential(4),
      unit: 'mol/L',
      secondaryMetrics: [
        { label: 'Micromolar', value: (c * 1e6).toPrecision(5), unit: 'µmol/L' },
        { label: 'Transmittance (%T)', value: `${Math.pow(10, 2 - absorbance).toFixed(2)}%` },
      ],
    };
  }

  // solveFor === 'epsilon'
  if (absorbance === undefined || absorbance < 0 || !concentrationMolL || concentrationMolL <= 0) {
    return invalidResult(formula, 'Absorbance A ≥ 0 and concentration c > 0 are required.');
  }
  const eps = absorbance / (pathLengthCm * concentrationMolL);
  return {
    valid: true,
    formula: 'ε = A / (b × c)',
    inputsSummary: [`A = ${absorbance} AU`, `b = ${pathLengthCm} cm`, `c = ${concentrationMolL} mol/L`],
    steps: [
      { label: 'Solve for molar absorptivity', expression: `ε = ${absorbance} / (${pathLengthCm} × ${concentrationMolL}) = ${eps.toPrecision(5)} L/(mol·cm)` },
    ],
    resultLabel: 'Molar Absorptivity (ε)',
    value: eps,
    formattedValue: eps.toPrecision(5),
    unit: 'L/(mol·cm)',
  };
}

export function convertSpectroscopyUnits(params: {
  mode: 'abs-to-trans' | 'trans-to-abs' | 'nm-to-cm1' | 'cm1-to-nm';
  input: number;
}): ToolkitCalculationResult {
  const { mode, input } = params;
  if (!Number.isFinite(input)) return invalidResult('Spectroscopy Conversion', 'Input must be a valid number.');
  if (mode === 'abs-to-trans') {
    if (input < 0) return invalidResult('%T = 10^(2 - A)', 'Absorbance should be ≥ 0.');
    const t = Math.pow(10, 2 - input);
    return {
      valid: true,
      formula: '%T = 10^(2 - A)',
      inputsSummary: [`A = ${input} AU`],
      steps: [{ label: 'Convert A to %T', expression: `%T = 10^(2 - ${input}) = ${t.toFixed(3)}%` }],
      resultLabel: 'Percent Transmittance',
      value: t,
      formattedValue: t.toFixed(3),
      unit: '%T',
    };
  }
  if (mode === 'trans-to-abs') {
    if (input <= 0 || input > 100) return invalidResult('A = 2 - log10(%T)', 'Transmittance %T must be in (0, 100].');
    const a = 2 - Math.log10(input);
    return {
      valid: true,
      formula: 'A = 2 - log10(%T)',
      inputsSummary: [`%T = ${input}%`],
      steps: [{ label: 'Convert %T to A', expression: `A = 2 - log10(${input}) = ${a.toFixed(4)} AU` }],
      resultLabel: 'Absorbance',
      value: a,
      formattedValue: a.toFixed(4),
      unit: 'AU',
    };
  }
  if (mode === 'nm-to-cm1') {
    if (input <= 0) return invalidResult('ν̃ (cm⁻¹) = 10⁷ / λ (nm)', 'Wavelength (nm) must be > 0.');
    const cm1 = 1e7 / input;
    const ev = 1239.84193 / input;
    return {
      valid: true,
      formula: 'ν̃ = 10⁷ / λ ; E (eV) = 1239.84 / λ',
      inputsSummary: [`λ = ${input} nm`],
      steps: [
        { label: 'Wavenumber', expression: `ν̃ = 10⁷ / ${input} = ${cm1.toFixed(2)} cm⁻¹` },
        { label: 'Photon Energy', expression: `E = 1239.84 / ${input} = ${ev.toFixed(4)} eV` },
      ],
      resultLabel: 'Wavenumber (ν̃)',
      value: cm1,
      formattedValue: cm1.toFixed(2),
      unit: 'cm⁻¹',
      secondaryMetrics: [{ label: 'Photon Energy', value: ev.toFixed(4), unit: 'eV' }],
    };
  }
  // cm1-to-nm
  if (input <= 0) return invalidResult('λ (nm) = 10⁷ / ν̃ (cm⁻¹)', 'Wavenumber (cm⁻¹) must be > 0.');
  const nm = 1e7 / input;
  const ev = (input * 1.23984193) / 1e4;
  return {
    valid: true,
    formula: 'λ = 10⁷ / ν̃ ; E (eV) = 1.23984×10⁻⁴ × ν̃',
    inputsSummary: [`ν̃ = ${input} cm⁻¹`],
    steps: [{ label: 'Wavelength', expression: `λ = 10⁷ / ${input} = ${nm.toFixed(2)} nm` }],
    resultLabel: 'Wavelength (λ)',
    value: nm,
    formattedValue: nm.toFixed(2),
    unit: 'nm',
    secondaryMetrics: [{ label: 'Photon Energy', value: ev.toFixed(4), unit: 'eV' }],
  };
}

// ============================================================================
// E. SAMPLE PREPARATION & EXTRACTION WORKSHEET ASSISTANT
// ============================================================================

export function calculateSamplePrepChain(params: {
  sampleMassG: number;
  extractionVolumeMl: number;
  aliquotMl: number;
  finalDilutedVolumeMl: number;
  instrumentConcMgPerL: number;
  extractionRecoveryPercent?: number;
}): ToolkitCalculationResult {
  const {
    sampleMassG,
    extractionVolumeMl,
    aliquotMl,
    finalDilutedVolumeMl,
    instrumentConcMgPerL,
    extractionRecoveryPercent = 100,
  } = params;
  const formula = 'C_sample (mg/kg) = C_inst (mg/L) × (V_ext / m_sample) × (V_final / V_aliquot) / (R/100)';
  if (sampleMassG <= 0 || extractionVolumeMl <= 0 || aliquotMl <= 0 || finalDilutedVolumeMl <= 0) {
    return invalidResult(formula, 'Sample mass, extraction volume, aliquot, and final volume must all be > 0.');
  }
  if (aliquotMl > extractionVolumeMl) {
    return invalidResult(formula, 'Aliquot volume cannot exceed extraction volume.');
  }
  if (instrumentConcMgPerL < 0 || extractionRecoveryPercent <= 0 || extractionRecoveryPercent > 150) {
    return invalidResult(formula, 'Measured concentration must be ≥ 0 and recovery must be in (0, 150%].');
  }

  const dfDilution = finalDilutedVolumeMl / aliquotMl;
  const prepFactorMlPerG = (extractionVolumeMl / sampleMassG) * dfDilution;
  const rawSampleMgKg = instrumentConcMgPerL * prepFactorMlPerG;
  const recoveryCorrectedMgKg = rawSampleMgKg / (extractionRecoveryPercent / 100);

  return {
    valid: true,
    formula,
    inputsSummary: [
      `Sample mass = ${sampleMassG} g`,
      `Extraction Vol = ${extractionVolumeMl} mL`,
      `Dilution = ${aliquotMl} mL → ${finalDilutedVolumeMl} mL`,
      `Instrument Readout = ${instrumentConcMgPerL} mg/L`,
      `Recovery = ${extractionRecoveryPercent}%`,
    ],
    steps: [
      { label: 'Secondary Dilution Factor', expression: `DF_2 = ${finalDilutedVolumeMl} / ${aliquotMl} = ${dfDilution.toFixed(3)}×` },
      { label: 'Combined Sample Prep Factor', expression: `F_prep = (${extractionVolumeMl} / ${sampleMassG}) × ${dfDilution.toFixed(3)} = ${prepFactorMlPerG.toFixed(3)} mL/g` },
      { label: 'Uncorrected Sample Content', expression: `${instrumentConcMgPerL} × ${prepFactorMlPerG.toFixed(3)} = ${rawSampleMgKg.toFixed(3)} mg/kg` },
      { label: 'Recovery-Corrected Content', expression: `${rawSampleMgKg.toFixed(3)} / ${(extractionRecoveryPercent / 100).toFixed(3)} = ${recoveryCorrectedMgKg.toFixed(3)} mg/kg` },
    ],
    resultLabel: 'Final Analyte Content in Original Sample',
    value: recoveryCorrectedMgKg,
    formattedValue: recoveryCorrectedMgKg.toFixed(3),
    unit: 'mg/kg (ppm)',
    secondaryMetrics: [
      { label: 'Total Dilution Factor', value: `${dfDilution.toFixed(2)}×` },
      { label: 'Prep Factor (mL/g)', value: prepFactorMlPerG.toFixed(3), unit: 'mL/g' },
      { label: 'Uncorrected Content', value: rawSampleMgKg.toFixed(3), unit: 'mg/kg' },
    ],
  };
}

function invalidResult(formula: string, error: string): ToolkitCalculationResult {
  return {
    valid: false,
    error,
    formula,
    inputsSummary: [],
    steps: [],
    resultLabel: 'Invalid Input',
    value: null,
    formattedValue: '—',
    unit: '',
  };
}
