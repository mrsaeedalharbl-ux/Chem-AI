import React, { Suspense, useMemo, useState } from 'react';
import { GitCompare, Info } from 'lucide-react';
import { compareCompounds, enrichCompoundRecord, VERIFIED_REFERENCE_COMPOUNDS } from '../../engine/molecularEngine';
import { MolecularCompoundRecord } from '../../engine/molecularTypes';
import { MolecularFormulaDisplay } from './MolecularFormulaDisplay';
import { Structure2DViewer } from './Structure2DViewer';

const LazyMolecularViewer3D = React.lazy(() =>
  import('./MolecularViewer3D').then((m) => ({ default: m.MolecularViewer3D }))
);

interface MolecularComparisonPanelProps {
  availableCompounds: MolecularCompoundRecord[];
  initialCompoundA?: MolecularCompoundRecord | null;
}

export const MolecularComparisonPanel: React.FC<MolecularComparisonPanelProps> = ({
  availableCompounds,
  initialCompoundA,
}) => {
  const pool = useMemo(() => {
    const map = new Map<number, MolecularCompoundRecord>();
    if (initialCompoundA) map.set(initialCompoundA.cid, enrichCompoundRecord(initialCompoundA));
    for (const c of availableCompounds) map.set(c.cid, enrichCompoundRecord(c));
    for (const ref of VERIFIED_REFERENCE_COMPOUNDS) {
      if (!map.has(ref.cid)) map.set(ref.cid, enrichCompoundRecord(ref));
    }
    return Array.from(map.values());
  }, [availableCompounds, initialCompoundA]);

  const [cidA, setCidA] = useState<number>(initialCompoundA?.cid ?? pool[0]?.cid ?? 2244);
  const [cidB, setCidB] = useState<number>(
    pool.find((c) => c.cid !== (initialCompoundA?.cid ?? pool[0]?.cid))?.cid ?? 2519
  );
  const [show3D, setShow3D] = useState<boolean>(false);

  const compA = pool.find((c) => c.cid === cidA) ?? pool[0];
  const compB = pool.find((c) => c.cid === cidB) ?? pool[1] ?? pool[0];

  const comparison = useMemo(() => {
    if (!compA || !compB) return null;
    return compareCompounds(compA, compB);
  }, [compA, compB]);

  if (!comparison) return null;

  const tanimotoPct =
    comparison.tanimotoSimilarity !== null ? Math.round(comparison.tanimotoSimilarity * 100) : null;

  return (
    <div className="space-y-5" data-testid="molecular-comparison-panel">
      {/* Selector Row */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4 flex-1">
          <label className="flex-1 min-w-[210px] space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Compound A</span>
            <select
              aria-label="Select Compound A for comparison"
              value={compA.cid}
              onChange={(e) => setCidA(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#071024] text-sm text-slate-900 dark:text-slate-100"
            >
              {pool.map((c) => (
                <option key={c.cid} value={c.cid}>
                  {c.name} ({c.molecularFormula} · CID {c.cid})
                </option>
              ))}
            </select>
          </label>

          <div className="pb-2 text-slate-400">
            <GitCompare className="w-5 h-5" />
          </div>

          <label className="flex-1 min-w-[210px] space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Compound B</span>
            <select
              aria-label="Select Compound B for comparison"
              value={compB.cid}
              onChange={(e) => setCidB(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#071024] text-sm text-slate-900 dark:text-slate-100"
            >
              {pool.map((c) => (
                <option key={c.cid} value={c.cid}>
                  {c.name} ({c.molecularFormula} · CID {c.cid})
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => setShow3D((v) => !v)}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            show3D
              ? 'bg-cyan-500 text-slate-950'
              : 'bg-[#0b1630] text-cyan-300 border border-cyan-800/60 hover:bg-[#102042]'
          }`}
        >
          {show3D ? 'Hide Side-by-Side 3D' : 'Compare 3D Conformers'}
        </button>
      </div>

      {/* Similarity & Summary Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Fingerprint Tanimoto Similarity</div>
          <div className="mt-1 text-2xl font-mono font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
            {comparison.tanimotoSimilarity !== null
              ? `${comparison.tanimotoSimilarity.toFixed(3)} (${tanimotoPct}%)`
              : 'Unavailable'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {comparison.similarityAlgorithm}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Formula & Mass Difference</div>
          <div className="mt-1 flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <MolecularFormulaDisplay formula={comparison.formulaA} />
            <span className="text-slate-400">vs</span>
            <MolecularFormulaDisplay formula={comparison.formulaB} />
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            ΔMW: {comparison.mwDelta >= 0 ? '+' : ''}
            {comparison.mwDelta.toFixed(2)} g/mol
            {comparison.sameFormula ? ' · Constitutional / Stereoisomers' : ''}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Functional Group Overlap</div>
          <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
            {comparison.sharedFunctionalGroups.length} Shared · {comparison.uniqueToA.length} Unique to A ·{' '}
            {comparison.uniqueToB.length} Unique to B
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {comparison.sharedFunctionalGroups.length > 0
              ? `Shared: ${comparison.sharedFunctionalGroups.join(', ')}`
              : 'No shared functional group classes detected'}
          </div>
        </div>
      </div>

      {/* Scientific Caveat */}
      <div className="rounded-lg border border-sky-200 dark:border-sky-900/70 bg-sky-50/70 dark:bg-sky-950/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
        <Info className="w-4 h-4 text-sky-600 dark:text-cyan-400 shrink-0 mt-0.5" />
        <span>{comparison.similarityCaveat}</span>
      </div>

      {/* Side-by-Side 2D Structures */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs px-1">
            <span className="font-semibold text-slate-900 dark:text-white">
              A · {compA.name} (<MolecularFormulaDisplay formula={compA.molecularFormula} />)
            </span>
            <span className="text-slate-500 font-mono">CID {compA.cid}</span>
          </div>
          <Structure2DViewer
            smilesOrMolfile={compA.isomericSmiles || compA.canonicalSmiles}
            compoundName={compA.name}
            theme="dark"
            height={250}
            idPrefix="cmpA"
          />
          {show3D && (
            <Suspense
              fallback={
                <div className="h-[260px] rounded-xl border border-slate-800 bg-[#071024] flex items-center justify-center text-xs text-slate-400">
                  Loading 3D conformer...
                </div>
              }
            >
              <LazyMolecularViewer3D compound={compA} compact height={260} />
            </Suspense>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs px-1">
            <span className="font-semibold text-slate-900 dark:text-white">
              B · {compB.name} (<MolecularFormulaDisplay formula={compB.molecularFormula} />)
            </span>
            <span className="text-slate-500 font-mono">CID {compB.cid}</span>
          </div>
          <Structure2DViewer
            smilesOrMolfile={compB.isomericSmiles || compB.canonicalSmiles}
            compoundName={compB.name}
            theme="dark"
            height={250}
            idPrefix="cmpB"
          />
          {show3D && (
            <Suspense
              fallback={
                <div className="h-[260px] rounded-xl border border-slate-800 bg-[#071024] flex items-center justify-center text-xs text-slate-400">
                  Loading 3D conformer...
                </div>
              }
            >
              <LazyMolecularViewer3D compound={compB} compact height={260} />
            </Suspense>
          )}
        </div>
      </div>

      {/* Descriptor Delta Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
          Physicochemical Descriptor Comparison
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#071024] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left px-4 py-2.5 font-medium">Property</th>
                <th className="text-right px-4 py-2.5 font-medium">{compA.name}</th>
                <th className="text-right px-4 py-2.5 font-medium">{compB.name}</th>
                <th className="text-right px-4 py-2.5 font-medium">Delta (B − A)</th>
                <th className="text-left px-4 py-2.5 font-medium">Provenance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {comparison.descriptorComparison.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/50">
                  <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                    {row.label}
                    {row.unit ? <span className="text-slate-400 ml-1">({row.unit})</span> : null}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {row.valueA}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {row.valueB}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-cyan-700 dark:text-cyan-400">
                    {row.delta}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{row.provenance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
