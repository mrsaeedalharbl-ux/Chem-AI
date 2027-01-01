import React from 'react';
import { splitFormulaSegments } from '../../engine/molecularEngine';

interface MolecularFormulaDisplayProps {
  formula: string;
  className?: string;
}

export const MolecularFormulaDisplay: React.FC<MolecularFormulaDisplayProps> = ({
  formula,
  className = '',
}) => {
  const segments = splitFormulaSegments(formula);
  if (segments.length === 0) {
    return <span className={className}>—</span>;
  }

  return (
    <span className={`font-mono tracking-tight ${className}`} aria-label={`Molecular formula ${formula}`}>
      {segments.map((seg, idx) =>
        seg.isSubscript ? (
          <sub key={idx} className="text-[0.72em] font-semibold leading-none align-sub">
            {seg.text}
          </sub>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </span>
  );
};
