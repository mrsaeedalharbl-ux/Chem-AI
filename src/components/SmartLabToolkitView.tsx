import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Beaker,
  Calculator,
  CheckCircle2,
  FlaskConical,
  Scale,
  Waves,
} from 'lucide-react';
import {
  calculateAnalyticalStatistics,
  calculateBeerLambert,
  calculateChromatographyMetrics,
  calculateDilution,
  calculateMolarity,
  calculateSamplePrepChain,
  calculateSerialDilution,
  calculateSolutionMixing,
  calculateUncertaintyPropagation,
  ConcentrationUnit,
  convertConcentration,
  convertSpectroscopyUnits,
  MassUnit,
  ToolkitCalculationResult,
  VolumeUnit,
} from '../engine/labToolkit';
import { Language } from '../i18n/translations';

interface SmartLabToolkitViewProps {
  language: Language;
}

type ToolkitTab = 'solution' | 'statistics' | 'chromatography' | 'spectroscopy' | 'sample-prep';

const CONC_UNITS: ConcentrationUnit[] = ['mol/L', 'mmol/L', 'umol/L', 'g/L', 'mg/L', 'ug/L', 'ppm', 'ppb', '% w/v'];
const VOL_UNITS: VolumeUnit[] = ['L', 'mL', 'uL'];
const MASS_UNITS: MassUnit[] = ['g', 'mg', 'ug'];

const ResultTraceCard: React.FC<{ res: ToolkitCalculationResult; language: Language }> = ({ res, language }) => {
  if (!res.valid) {
    return (
      <div className="p-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200">
        <div className="flex items-center gap-2 font-semibold mb-1">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {language === 'ar' ? 'خطأ في المدخلات أو الوحدات' : 'Input Validation Error'}
        </div>
        <p className="text-xs">{res.error}</p>
        <div className="mt-2 text-[11px] font-mono text-rose-700 dark:text-rose-300">Formula: {res.formula}</div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">{res.resultLabel}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
              {res.formattedValue}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{res.unit}</span>
          </div>
        </div>
        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800">
          {res.formula}
        </div>
      </div>

      {res.secondaryMetrics && res.secondaryMetrics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {res.secondaryMetrics.map((m) => (
            <div key={m.label} className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {m.value} {m.unit ? <span className="text-[11px] font-normal text-slate-500">{m.unit}</span> : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
          {language === 'ar' ? 'خطوات الحساب الموثقة (حسابات حتمية)' : 'Transparent Calculation Steps (Deterministic)'}
        </div>
        <ol className="space-y-1.5 text-xs">
          {res.steps.map((s, idx) => (
            <li key={idx} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2 py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-0">
              <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">
                {idx + 1}. {s.label}:
              </span>
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{s.expression}</span>
            </li>
          ))}
        </ol>
      </div>

      {res.warnings && res.warnings.length > 0 && (
        <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          {res.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const SmartLabToolkitView: React.FC<SmartLabToolkitViewProps> = ({ language }) => {
  const isAr = language === 'ar';
  const [tab, setTab] = useState<ToolkitTab>('solution');

  // --- A. Solution Prep State ---
  const [solSub, setSolSub] = useState<'molarity' | 'dilution' | 'serial' | 'convert' | 'mix'>('molarity');
  const [molMass, setMolMass] = useState('250');
  const [molMassUnit, setMolMassUnit] = useState<MassUnit>('mg');
  const [molMw, setMolMw] = useState('194.19'); // Caffeine
  const [molVol, setMolVol] = useState('100');
  const [molVolUnit, setMolVolUnit] = useState<VolumeUnit>('mL');
  const [molPurity, setMolPurity] = useState('99.5');

  const [dilSolve, setDilSolve] = useState<'v1' | 'c2' | 'v2'>('v1');
  const [dilC1, setDilC1] = useState('1000');
  const [dilV1, setDilV1] = useState('2.5');
  const [dilC2, setDilC2] = useState('25');
  const [dilV2, setDilV2] = useState('100');
  const [dilConcUnit, setDilConcUnit] = useState<ConcentrationUnit>('mg/L');
  const [dilVolUnit, setDilVolUnit] = useState<VolumeUnit>('mL');

  const [serStock, setSerStock] = useState('1000');
  const [serConcUnit, setSerConcUnit] = useState<ConcentrationUnit>('mg/L');
  const [serFactor, setSerFactor] = useState('2');
  const [serSteps, setSerSteps] = useState('6');
  const [serVol, setSerVol] = useState('10');
  const [serVolUnit, setSerVolUnit] = useState<VolumeUnit>('mL');

  const [convVal, setConvVal] = useState('25');
  const [convFrom, setConvFrom] = useState<ConcentrationUnit>('mg/L');
  const [convTo, setConvTo] = useState<ConcentrationUnit>('umol/L');
  const [convMw, setConvMw] = useState('180.16');

  const [mixRows, setMixRows] = useState([
    { conc: '100', volume: '10' },
    { conc: '20', volume: '40' },
  ]);

  // --- B. Analytical Statistics & Uncertainty ---
  const [statInput, setStatInput] = useState('24.92, 25.14, 24.85, 25.06, 24.98, 25.11');
  const [statUnit, setStatUnit] = useState('mg/L');
  const [statRef, setStatRef] = useState('25.00');
  const [propOp, setPropOp] = useState<'add' | 'sub' | 'mul' | 'div'>('div');
  const [propA, setPropA] = useState('125.4');
  const [propUa, setPropUa] = useState('0.35');
  const [propUnitA, setPropUnitA] = useState('mg');
  const [propB, setPropB] = useState('5.00');
  const [propUb, setPropUb] = useState('0.02');
  const [propUnitB, setPropUnitB] = useState('L');

  // --- C. Chromatography Calculator ---
  const [chrT0, setChrT0] = useState('1.10');
  const [chrRt1, setChrRt1] = useState('6.46');
  const [chrW1, setChrW1] = useState('0.42');
  const [chrRt2, setChrRt2] = useState('7.24');
  const [chrW2, setChrW2] = useState('0.46');
  const [chrL, setChrL] = useState('150');
  const [chrTa, setChrTa] = useState('0.18');
  const [chrTb, setChrTb] = useState('0.24');
  const [chrH, setChrH] = useState('188.3');
  const [chrNoise, setChrNoise] = useState('0.39');

  // --- D. Spectroscopy Tools ---
  const [blSolve, setBlSolve] = useState<'A' | 'c' | 'epsilon'>('c');
  const [blA, setBlA] = useState('0.642');
  const [blEps, setBlEps] = useState('11200');
  const [blB, setBlB] = useState('1.0');
  const [blC, setBlC] = useState('0.00005');
  const [specConvMode, setSpecConvMode] = useState<'abs-to-trans' | 'trans-to-abs' | 'nm-to-cm1' | 'cm1-to-nm'>('nm-to-cm1');
  const [specConvVal, setSpecConvVal] = useState('254');

  // --- E. Sample Prep Chain ---
  const [spMass, setSpMass] = useState('2.500');
  const [spExtVol, setSpExtVol] = useState('25.0');
  const [spAliquot, setSpAliquot] = useState('2.0');
  const [spFinalVol, setSpFinalVol] = useState('10.0');
  const [spInstConc, setSpInstConc] = useState('14.62');
  const [spRec, setSpRec] = useState('96.4');

  // Computed outputs
  const molarityRes = useMemo(
    () =>
      calculateMolarity({
        mass: Number(molMass),
        massUnit: molMassUnit,
        molarMassGPerMol: Number(molMw),
        volume: Number(molVol),
        volumeUnit: molVolUnit,
        purityPercent: Number(molPurity),
      }),
    [molMass, molMassUnit, molMw, molVol, molVolUnit, molPurity]
  );

  const dilutionRes = useMemo(
    () =>
      calculateDilution({
        c1: Number(dilC1),
        v1: Number(dilV1),
        c2: Number(dilC2),
        v2: Number(dilV2),
        concUnit: dilConcUnit,
        volUnit: dilVolUnit,
        solveFor: dilSolve,
      }),
    [dilC1, dilV1, dilC2, dilV2, dilConcUnit, dilVolUnit, dilSolve]
  );

  const serialRes = useMemo(
    () =>
      calculateSerialDilution({
        stockConc: Number(serStock),
        concUnit: serConcUnit,
        stepFactor: Number(serFactor),
        numSteps: Number(serSteps),
        finalVolumePerTube: Number(serVol),
        volUnit: serVolUnit,
      }),
    [serStock, serConcUnit, serFactor, serSteps, serVol, serVolUnit]
  );

  const convertRes = useMemo(
    () =>
      convertConcentration({
        value: Number(convVal),
        fromUnit: convFrom,
        toUnit: convTo,
        molarMassGPerMol: Number(convMw),
      }),
    [convVal, convFrom, convTo, convMw]
  );

  const mixRes = useMemo(
    () =>
      calculateSolutionMixing(
        mixRows.map((r) => ({ conc: Number(r.conc), volume: Number(r.volume) })),
        dilConcUnit,
        dilVolUnit
      ),
    [mixRows, dilConcUnit, dilVolUnit]
  );

  const statsRes = useMemo(() => {
    const vals = statInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number);
    return calculateAnalyticalStatistics({
      values: vals,
      unit: statUnit,
      trueReferenceValue: statRef.trim() ? Number(statRef) : null,
    });
  }, [statInput, statUnit, statRef]);

  const propRes = useMemo(
    () =>
      calculateUncertaintyPropagation({
        operation: propOp === 'add' || propOp === 'sub' ? 'add-sub' : 'mul-div',
        subOp: propOp,
        a: Number(propA),
        ua: Number(propUa),
        b: Number(propB),
        ub: Number(propUb),
        unitA: propUnitA,
        unitB: propUnitB,
      }),
    [propOp, propA, propUa, propB, propUb, propUnitA, propUnitB]
  );

  const chromRes = useMemo(
    () =>
      calculateChromatographyMetrics({
        t0: Number(chrT0),
        rt1: Number(chrRt1),
        w1: Number(chrW1),
        rt2: Number(chrRt2),
        w2: Number(chrW2),
        columnLengthMm: Number(chrL),
        tailingA: Number(chrTa),
        tailingB: Number(chrTb),
        peakHeight: Number(chrH),
        noiseRms: Number(chrNoise),
        timeUnit: 'min',
      }),
    [chrT0, chrRt1, chrW1, chrRt2, chrW2, chrL, chrTa, chrTb, chrH, chrNoise]
  );

  const blRes = useMemo(
    () =>
      calculateBeerLambert({
        solveFor: blSolve,
        absorbance: Number(blA),
        epsilon: Number(blEps),
        pathLengthCm: Number(blB),
        concentrationMolL: Number(blC),
      }),
    [blSolve, blA, blEps, blB, blC]
  );

  const specConvRes = useMemo(
    () => convertSpectroscopyUnits({ mode: specConvMode, input: Number(specConvVal) }),
    [specConvMode, specConvVal]
  );

  const samplePrepRes = useMemo(
    () =>
      calculateSamplePrepChain({
        sampleMassG: Number(spMass),
        extractionVolumeMl: Number(spExtVol),
        aliquotMl: Number(spAliquot),
        finalDilutedVolumeMl: Number(spFinalVol),
        instrumentConcMgPerL: Number(spInstConc),
        extractionRecoveryPercent: Number(spRec),
      }),
    [spMass, spExtVol, spAliquot, spFinalVol, spInstConc, spRec]
  );

  const tabs: { id: ToolkitTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'solution', label: isAr ? 'تحضير المحاليل' : 'Solution Preparation', icon: Beaker },
    { id: 'statistics', label: isAr ? 'الإحصاء والارتياب' : 'Analytical Statistics', icon: Scale },
    { id: 'chromatography', label: isAr ? 'حاسبة الكروماتوغرافيا' : 'Chromatography', icon: Activity },
    { id: 'spectroscopy', label: isAr ? 'أدوات المطيافية' : 'Spectroscopy', icon: Waves },
    { id: 'sample-prep', label: isAr ? 'تحضير العينات والاستخلاص' : 'Sample Prep Worksheet', icon: FlaskConical },
  ];

  const inputCls =
    'w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {isAr ? 'حسابات كيميائية تحليلية حتمية · وحدات صريحة وخطوات موثقة' : 'Deterministic Analytical Chemistry Calculators · Explicit Units & Audit Steps'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-0.5 flex items-center gap-2">
            <Calculator className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            {isAr ? 'حقيبة المختبر الذكية' : 'Smart Laboratory Toolkit'}
          </h1>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          {isAr ? 'لا يتم افتراض أي وحدة مفقودة بصمت' : 'Strict input validation · Zero silent unit assumptions'}
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* A. SOLUTION PREPARATION */}
      {tab === 'solution' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['molarity', isAr ? 'المولارية وتحضير المخزون' : 'Molarity & Stock Prep'],
                ['dilution', isAr ? 'التخفيف (C1V1 = C2V2)' : 'Dilution (C1V1 = C2V2)'],
                ['serial', isAr ? 'التخفيف المتسلسل' : 'Serial Dilution Planner'],
                ['convert', isAr ? 'تحويل ppm / ppb / M' : 'Unit Converter (ppm/ppb/M)'],
                ['mix', isAr ? 'خلط المحاليل' : 'Solution Mixing'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSolSub(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  solSub === id
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {solSub === 'molarity' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isAr ? 'تحضير محلول قياسي / حساب المولارية' : 'Stock / Standard Molarity Inputs'}
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300">
                    Mass
                    <input type="number" step="any" value={molMass} onChange={(e) => setMolMass(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Unit
                    <select value={molMassUnit} onChange={(e) => setMolMassUnit(e.target.value as MassUnit)} className={`${inputCls} mt-1`}>
                      {MASS_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Molar Mass — MW (g/mol)
                  <input type="number" step="any" value={molMw} onChange={(e) => setMolMw(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300">
                    Final Solution Volume
                    <input type="number" step="any" value={molVol} onChange={(e) => setMolVol(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Unit
                    <select value={molVolUnit} onChange={(e) => setMolVolUnit(e.target.value as VolumeUnit)} className={`${inputCls} mt-1`}>
                      {VOL_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Standard / Reagent Purity (%)
                  <input type="number" step="any" value={molPurity} onChange={(e) => setMolPurity(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
              <div className="lg:col-span-7">
                <ResultTraceCard res={molarityRes} language={language} />
              </div>
            </div>
          )}

          {solSub === 'dilution' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">C1 × V1 = C2 × V2</h2>
                  <select value={dilSolve} onChange={(e) => setDilSolve(e.target.value as 'v1' | 'c2' | 'v2')} className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded">
                    <option value="v1">Solve for V1 (Aliquot)</option>
                    <option value="c2">Solve for C2 (Final Conc)</option>
                    <option value="v2">Solve for V2 (Final Vol)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Concentration Unit
                    <select value={dilConcUnit} onChange={(e) => setDilConcUnit(e.target.value as ConcentrationUnit)} className={`${inputCls} mt-1`}>
                      {CONC_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Volume Unit
                    <select value={dilVolUnit} onChange={(e) => setDilVolUnit(e.target.value as VolumeUnit)} className={`${inputCls} mt-1`}>
                      {VOL_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Stock Concentration C1 ({dilConcUnit})
                  <input type="number" step="any" value={dilC1} onChange={(e) => setDilC1(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                {dilSolve !== 'v1' && (
                  <label className="block text-xs text-slate-600 dark:text-slate-300">
                    Stock Volume V1 ({dilVolUnit})
                    <input type="number" step="any" value={dilV1} onChange={(e) => setDilV1(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                )}
                {dilSolve !== 'c2' && (
                  <label className="block text-xs text-slate-600 dark:text-slate-300">
                    Target Concentration C2 ({dilConcUnit})
                    <input type="number" step="any" value={dilC2} onChange={(e) => setDilC2(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                )}
                {dilSolve !== 'v2' && (
                  <label className="block text-xs text-slate-600 dark:text-slate-300">
                    Target Final Volume V2 ({dilVolUnit})
                    <input type="number" step="any" value={dilV2} onChange={(e) => setDilV2(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                )}
              </div>
              <div className="lg:col-span-7">
                <ResultTraceCard res={dilutionRes} language={language} />
              </div>
            </div>
          )}

          {solSub === 'serial' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h2 className="text-sm font-semibold">Serial Calibration Dilution Plan</h2>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Stock Conc
                    <input type="number" step="any" value={serStock} onChange={(e) => setSerStock(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Unit
                    <select value={serConcUnit} onChange={(e) => setSerConcUnit(e.target.value as ConcentrationUnit)} className={`${inputCls} mt-1`}>
                      {CONC_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Step Factor (e.g. 2×, 5×)
                    <input type="number" step="any" value={serFactor} onChange={(e) => setSerFactor(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Steps (1–12)
                    <input type="number" min="1" max="12" value={serSteps} onChange={(e) => setSerSteps(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Final Vol / Vial
                    <input type="number" step="any" value={serVol} onChange={(e) => setSerVol(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    Vol Unit
                    <select value={serVolUnit} onChange={(e) => setSerVolUnit(e.target.value as VolumeUnit)} className={`${inputCls} mt-1`}>
                      {VOL_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold">Serial Dilution Preparation Table</h3>
                  <span className="text-[11px] font-mono text-slate-500">{serialRes.formula}</span>
                </div>
                {!serialRes.valid ? (
                  <p className="text-xs text-rose-600">{serialRes.error}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-start">
                          <th className="py-2 text-start">Standard</th>
                          <th className="py-2 text-end">Transfer ({serVolUnit})</th>
                          <th className="py-2 text-end">Diluent ({serVolUnit})</th>
                          <th className="py-2 text-end">Cumulative DF</th>
                          <th className="py-2 text-end">Final Conc ({serConcUnit})</th>
                        </tr>
                      </thead>
                      <tbody>
                        {serialRes.steps.map((s) => (
                          <tr key={s.step} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className="py-2 font-sans font-medium text-slate-800 dark:text-slate-200">{s.label}</td>
                            <td className="py-2 text-end">{s.transferVol.toPrecision(4)}</td>
                            <td className="py-2 text-end">{s.diluentVol.toPrecision(4)}</td>
                            <td className="py-2 text-end">{s.cumulativeDf.toPrecision(4)}×</td>
                            <td className="py-2 text-end font-semibold text-blue-700 dark:text-blue-400">
                              {s.concentration.toPrecision(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {solSub === 'convert' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h2 className="text-sm font-semibold">Concentration Unit Conversion</h2>
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Input Value
                  <input type="number" step="any" value={convVal} onChange={(e) => setConvVal(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    From Unit
                    <select value={convFrom} onChange={(e) => setConvFrom(e.target.value as ConcentrationUnit)} className={`${inputCls} mt-1`}>
                      {CONC_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-slate-600 dark:text-slate-300">
                    To Unit
                    <select value={convTo} onChange={(e) => setConvTo(e.target.value as ConcentrationUnit)} className={`${inputCls} mt-1`}>
                      {CONC_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Molar Mass — MW (g/mol, required for molar ↔ mass)
                  <input type="number" step="any" value={convMw} onChange={(e) => setConvMw(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
              <div className="lg:col-span-7">
                <ResultTraceCard res={convertRes} language={language} />
              </div>
            </div>
          )}

          {solSub === 'mix' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Mixing Solutions ({dilConcUnit}, {dilVolUnit})</h2>
                  <button
                    type="button"
                    onClick={() => setMixRows((prev) => [...prev, { conc: '0', volume: '10' }])}
                    className="px-2 py-1 text-xs bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 rounded border border-blue-200 dark:border-blue-800"
                  >
                    + Add Solution
                  </button>
                </div>
                {mixRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-slate-600 dark:text-slate-300">
                      Sol {idx + 1} Conc ({dilConcUnit})
                      <input
                        type="number"
                        step="any"
                        value={row.conc}
                        onChange={(e) =>
                          setMixRows((prev) => prev.map((r, i) => (i === idx ? { ...r, conc: e.target.value } : r)))
                        }
                        className={`${inputCls} mt-1`}
                      />
                    </label>
                    <label className="text-xs text-slate-600 dark:text-slate-300">
                      Sol {idx + 1} Vol ({dilVolUnit})
                      <input
                        type="number"
                        step="any"
                        value={row.volume}
                        onChange={(e) =>
                          setMixRows((prev) => prev.map((r, i) => (i === idx ? { ...r, volume: e.target.value } : r)))
                        }
                        className={`${inputCls} mt-1`}
                      />
                    </label>
                  </div>
                ))}
              </div>
              <div className="lg:col-span-7">
                <ResultTraceCard res={mixRes} language={language} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* B. ANALYTICAL STATISTICS & UNCERTAINTY PROPAGATION */}
      {tab === 'statistics' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold">Replicate Statistics, 95% CI & Recovery</h2>
              <label className="block text-xs text-slate-600 dark:text-slate-300">
                Replicate Measurements (comma or newline separated)
                <textarea
                  rows={3}
                  value={statInput}
                  onChange={(e) => setStatInput(e.target.value)}
                  className={`${inputCls} mt-1`}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Measurement Unit (Required)
                  <input type="text" value={statUnit} onChange={(e) => setStatUnit(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Reference / Spike Value (Optional)
                  <input type="number" step="any" value={statRef} onChange={(e) => setStatRef(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
            </div>
            <div className="lg:col-span-7">
              <ResultTraceCard res={statsRes} language={language} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Propagation of Measurement Uncertainty (GUM)</h2>
                <select value={propOp} onChange={(e) => setPropOp(e.target.value as 'add' | 'sub' | 'mul' | 'div')} className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded">
                  <option value="div">A ÷ B</option>
                  <option value="mul">A × B</option>
                  <option value="add">A + B</option>
                  <option value="sub">A − B</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Value A
                  <input type="number" step="any" value={propA} onChange={(e) => setPropA(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Std. Unc u(A)
                  <input type="number" step="any" value={propUa} onChange={(e) => setPropUa(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Unit A
                  <input type="text" value={propUnitA} onChange={(e) => setPropUnitA(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Value B
                  <input type="number" step="any" value={propB} onChange={(e) => setPropB(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Std. Unc u(B)
                  <input type="number" step="any" value={propUb} onChange={(e) => setPropUb(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300">
                  Unit B
                  <input type="text" value={propUnitB} onChange={(e) => setPropUnitB(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              </div>
            </div>
            <div className="lg:col-span-7">
              <ResultTraceCard res={propRes} language={language} />
            </div>
          </div>
        </div>
      )}

      {/* C. CHROMATOGRAPHY CALCULATOR */}
      {tab === 'chromatography' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold">Chromatographic Separation Parameters (USP &lt;621&gt;)</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Dead Time t0 (min)
                <input type="number" step="any" value={chrT0} onChange={(e) => setChrT0(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Column Length L (mm)
                <input type="number" step="any" value={chrL} onChange={(e) => setChrL(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Peak 1 RT (min)
                <input type="number" step="any" value={chrRt1} onChange={(e) => setChrRt1(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Peak 1 Base Width W1 (min)
                <input type="number" step="any" value={chrW1} onChange={(e) => setChrW1(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Peak 2 RT (min)
                <input type="number" step="any" value={chrRt2} onChange={(e) => setChrRt2(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Peak 2 Base Width W2 (min)
                <input type="number" step="any" value={chrW2} onChange={(e) => setChrW2(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Front Half-Width a (5%)
                <input type="number" step="any" value={chrTa} onChange={(e) => setChrTa(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Back Half-Width b (5%)
                <input type="number" step="any" value={chrTb} onChange={(e) => setChrTb(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Peak Height (H)
                <input type="number" step="any" value={chrH} onChange={(e) => setChrH(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Baseline Noise (RMS)
                <input type="number" step="any" value={chrNoise} onChange={(e) => setChrNoise(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
          </div>
          <div className="lg:col-span-7">
            <ResultTraceCard res={chromRes} language={language} />
          </div>
        </div>
      )}

      {/* D. SPECTROSCOPY TOOLS */}
      {tab === 'spectroscopy' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Beer-Lambert Law (A = ε·b·c)</h2>
                <select value={blSolve} onChange={(e) => setBlSolve(e.target.value as 'A' | 'c' | 'epsilon')} className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded">
                  <option value="c">Solve for Concentration (c)</option>
                  <option value="A">Solve for Absorbance (A)</option>
                  <option value="epsilon">Solve for Molar Absorptivity (ε)</option>
                </select>
              </div>
              {blSolve !== 'A' && (
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Absorbance A (AU)
                  <input type="number" step="any" value={blA} onChange={(e) => setBlA(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              )}
              {blSolve !== 'epsilon' && (
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Molar Absorptivity ε (L / mol·cm)
                  <input type="number" step="any" value={blEps} onChange={(e) => setBlEps(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              )}
              <label className="block text-xs text-slate-600 dark:text-slate-300">
                Path Length b (cm)
                <input type="number" step="any" value={blB} onChange={(e) => setBlB(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              {blSolve !== 'c' && (
                <label className="block text-xs text-slate-600 dark:text-slate-300">
                  Concentration c (mol/L)
                  <input type="number" step="any" value={blC} onChange={(e) => setBlC(e.target.value)} className={`${inputCls} mt-1`} />
                </label>
              )}
            </div>
            <div className="lg:col-span-7">
              <ResultTraceCard res={blRes} language={language} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold">Absorbance / Transmittance & Wavelength / Wavenumber</h2>
              <label className="block text-xs text-slate-600 dark:text-slate-300">
                Conversion Mode
                <select
                  value={specConvMode}
                  onChange={(e) => setSpecConvMode(e.target.value as typeof specConvMode)}
                  className={`${inputCls} mt-1`}
                >
                  <option value="nm-to-cm1">Wavelength (nm) → Wavenumber (cm⁻¹) & eV</option>
                  <option value="cm1-to-nm">Wavenumber (cm⁻¹) → Wavelength (nm) & eV</option>
                  <option value="abs-to-trans">Absorbance (A) → Transmittance (%T)</option>
                  <option value="trans-to-abs">Transmittance (%T) → Absorbance (A)</option>
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300">
                Input Value
                <input type="number" step="any" value={specConvVal} onChange={(e) => setSpecConvVal(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="lg:col-span-7">
              <ResultTraceCard res={specConvRes} language={language} />
            </div>
          </div>
        </div>
      )}

      {/* E. SAMPLE PREPARATION WORKSHEET */}
      {tab === 'sample-prep' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold">Extraction & Dilution Chain Worksheet</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Weighed Sample Mass (g)
                <input type="number" step="any" value={spMass} onChange={(e) => setSpMass(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Extraction Volume (mL)
                <input type="number" step="any" value={spExtVol} onChange={(e) => setSpExtVol(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Aliquot Taken (mL)
                <input type="number" step="any" value={spAliquot} onChange={(e) => setSpAliquot(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Final Diluted Vol (mL)
                <input type="number" step="any" value={spFinalVol} onChange={(e) => setSpFinalVol(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Instrument Readout (mg/L)
                <input type="number" step="any" value={spInstConc} onChange={(e) => setSpInstConc(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300">
                Extraction Recovery (%)
                <input type="number" step="any" value={spRec} onChange={(e) => setSpRec(e.target.value)} className={`${inputCls} mt-1`} />
              </label>
            </div>
          </div>
          <div className="lg:col-span-7">
            <ResultTraceCard res={samplePrepRes} language={language} />
          </div>
        </div>
      )}
    </div>
  );
};
