import React, { useMemo } from 'react';
import { Download, Layers } from 'lucide-react';
import { renderStructure2DSvg } from '../../engine/molecularEngine';

interface Structure2DViewerProps {
  smilesOrMolfile: string;
  compoundName: string;
  width?: number;
  height?: number;
  theme?: 'dark' | 'light';
  highlightAtoms?: number[];
  highlightBonds?: number[];
  activeGroupLabel?: string | null;
  compact?: boolean;
  idPrefix?: string;
}

export const Structure2DViewer: React.FC<Structure2DViewerProps> = ({
  smilesOrMolfile,
  compoundName,
  width = 400,
  height = 270,
  theme = 'dark',
  highlightAtoms,
  highlightBonds,
  activeGroupLabel,
  compact = false,
  idPrefix = 'mol2d',
}) => {
  const rendered = useMemo(
    () =>
      renderStructure2DSvg(smilesOrMolfile, {
        width,
        height,
        theme,
        highlightAtoms,
        highlightBonds,
        idPrefix,
      }),
    [smilesOrMolfile, width, height, theme, highlightAtoms, highlightBonds, idPrefix]
  );

  const svgDataUri = useMemo(() => {
    if (!rendered.valid || !rendered.svg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rendered.svg)}`;
  }, [rendered.valid, rendered.svg]);

  const handleDownloadSvg = () => {
    if (!rendered.valid || !rendered.svg) return;
    const blob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${compoundName.replace(/[^a-zA-Z0-9_-]+/g, '_')}_2D_structure.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const bgClass =
    theme === 'dark'
      ? 'bg-[#081226] border-slate-800 text-slate-100'
      : 'bg-white border-slate-200 text-slate-900';

  if (!rendered.valid || !svgDataUri) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border p-6 text-center ${bgClass}`}
        style={{ minHeight: compact ? 150 : 220 }}
      >
        <Layers className="w-6 h-6 text-slate-400 mb-2" />
        <p className="text-xs font-medium text-slate-400">
          2D structure could not be depicted from the supplied identifier.
        </p>
        {rendered.error && <p className="text-[11px] text-rose-400 mt-1">{rendered.error}</p>}
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border overflow-hidden flex flex-col ${bgClass}`}
      data-testid="structure-2d-viewer"
    >
      {!compact && (
        <div
          className={`flex items-center justify-between px-3.5 py-2 border-b text-xs ${
            theme === 'dark' ? 'border-slate-800/80 bg-[#0b1730]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <span className="font-medium truncate">
            {activeGroupLabel ? `2D Structure · Highlighting: ${activeGroupLabel}` : '2D Chemical Structure'}
          </span>
          <button
            type="button"
            onClick={handleDownloadSvg}
            aria-label={`Download 2D SVG for ${compoundName}`}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              theme === 'dark'
                ? 'text-cyan-300 hover:bg-cyan-950/60'
                : 'text-sky-700 hover:bg-sky-50'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            SVG
          </button>
        </div>
      )}

      <div className="flex items-center justify-center p-3 flex-1 min-h-0">
        <img
          src={svgDataUri}
          alt={`2D chemical structure diagram of ${compoundName}`}
          className="max-w-full max-h-full object-contain select-none"
          style={{ width: compact ? '100%' : undefined, maxHeight: compact ? 170 : height }}
        />
      </div>

      {!compact && (
        <div
          className={`px-3.5 py-1.5 border-t text-[11px] flex items-center justify-between gap-2 ${
            theme === 'dark'
              ? 'border-slate-800/80 text-slate-400 bg-[#060d1c]'
              : 'border-slate-100 text-slate-500 bg-slate-50/70'
          }`}
        >
          <span className="truncate">OpenChemLib 2D Engine</span>
          {activeGroupLabel ? (
            <span className="text-cyan-400 font-medium whitespace-nowrap shrink-0">Highlight Active</span>
          ) : (
            <span className="whitespace-nowrap shrink-0">Bond/Atom Graph</span>
          )}
        </div>
      )}
    </div>
  );
};
