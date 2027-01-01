import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  Maximize2,
  Minimize2,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Tag,
  AlertCircle,
} from 'lucide-react';
import type {
  MolecularCompoundRecord,
  SelectedAtomInfo,
  Viewer3DBackground,
  Viewer3DColorTheme,
  Viewer3DStyle,
  ViewerPresentationMode,
} from '../../engine/molecularTypes';

// Standard CPK element color palette (authoritative chemistry defaults)
const CPK_COLORS: Record<string, string> = {
  C: '#475569',
  H: '#f8fafc',
  O: '#ef4444',
  N: '#3b82f6',
  S: '#eab308',
  P: '#f97316',
  Cl: '#22c55e',
  F: '#86efac',
  Br: '#991b1b',
  I: '#7c3aed',
  B: '#fb7185',
  Si: '#94a3b8',
};

const STUDIO_CYAN_COLORS: Record<string, string> = {
  C: '#334155',
  H: '#e2e8f0',
  O: '#f43f5e',
  N: '#06b6d4',
  S: '#facc15',
  P: '#fb923c',
  Cl: '#10b981',
  F: '#5eead4',
  Br: '#be123c',
  I: '#a78bfa',
};

const ELEMENT_SOFT_COLORS: Record<string, string> = {
  C: '#64748b',
  H: '#f1f5f9',
  O: '#fb7185',
  N: '#60a5fa',
  S: '#fde047',
  P: '#fdba74',
  Cl: '#4ade80',
  F: '#a7f3d0',
  Br: '#b91c1c',
  I: '#c084fc',
};

const MONO_SLATE_COLORS: Record<string, string> = {
  C: '#94a3b8',
  H: '#e2e8f0',
  O: '#38bdf8',
  N: '#2dd4bf',
  S: '#cbd5e1',
  P: '#64748b',
  Cl: '#0ea5e9',
  F: '#7dd3fc',
  Br: '#0284c7',
  I: '#0369a1',
};

const BACKGROUND_HEX: Record<Viewer3DBackground, { hex: string; label: string; isLight: boolean }> = {
  'deep-navy': { hex: '#071024', label: 'Deep Navy', isLight: false },
  obsidian: { hex: '#050811', label: 'Obsidian', isLight: false },
  'clinical-white': { hex: '#ffffff', label: 'Clinical White', isLight: true },
  'lab-slate': { hex: '#f1f5f9', label: 'Lab Slate', isLight: true },
};

const STYLE_LABELS: { id: Viewer3DStyle; label: string; shortLabel: string }[] = [
  { id: 'ball-and-stick', label: 'Ball & Stick', shortLabel: 'Ball & Stick' },
  { id: 'space-filling', label: 'Space Filling (CPK)', shortLabel: 'CPK' },
  { id: 'stick', label: 'Stick', shortLabel: 'Stick' },
  { id: 'wireframe', label: 'Wireframe', shortLabel: 'Wireframe' },
  { id: 'vdw-surface', label: 'Van der Waals Surface', shortLabel: 'VDW Surface' },
  { id: 'sas-surface', label: 'Solvent Accessible Surface', shortLabel: 'SAS Surface' },
  { id: 'molecular-surface', label: 'Molecular Surface (SES)', shortLabel: 'Mol Surface' },
  { id: 'transparent-surface', label: 'Transparent Glass Surface', shortLabel: 'Glass Envelope' },
];

function getPalette(theme: Viewer3DColorTheme): Record<string, string> {
  if (theme === 'studio-cyan') return STUDIO_CYAN_COLORS;
  if (theme === 'element-soft') return ELEMENT_SOFT_COLORS;
  if (theme === 'monochrome-slate') return MONO_SLATE_COLORS;
  return CPK_COLORS;
}

interface MolecularViewer3DProps {
  compound: MolecularCompoundRecord;
  highlightAtomIndices?: number[];
  compact?: boolean;
  height?: number;
  onSnapshotReady?: (dataUrl: string) => void;
}

export const MolecularViewer3D: React.FC<MolecularViewer3DProps> = ({
  compound,
  highlightAtomIndices = [],
  compact = false,
  height = 460,
  onSnapshotReady,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const prevAtomRef = useRef<SelectedAtomInfo | null>(null);

  const [style, setStyle] = useState<Viewer3DStyle>('ball-and-stick');
  const [colorTheme, setColorTheme] = useState<Viewer3DColorTheme>('cpk-standard');
  const [background, setBackground] = useState<Viewer3DBackground>('deep-navy');
  const [presentationMode, setPresentationMode] = useState<ViewerPresentationMode>('aesthetic');
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [ready, setReady] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedAtom, setSelectedAtom] = useState<SelectedAtomInfo | null>(null);
  const [pairDistance, setPairDistance] = useState<number | null>(null);

  const sdfSource = compound.sdf3d || compound.sdf2d || '';
  const hasCoordinates = Boolean(sdfSource && sdfSource.includes('M  END'));

  // Detect software WebGL renderer (SwiftShader) so we avoid heavy continuous spin loops
  const isSoftwareGlRef = useRef<boolean>(false);

  // Initialize 3Dmol viewer cleanly once per mount / coordinate change
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setLoadError(null);
    setSelectedAtom(null);
    setPairDistance(null);
    prevAtomRef.current = null;

    if (!hasCoordinates || !hostRef.current) {
      return;
    }

    (async () => {
      try {
        const $3Dmol = await import('3dmol');
        if (cancelled || !hostRef.current) return;

        // Detect software WebGL safely
        try {
          const testCanvas = document.createElement('canvas');
          const gl = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
          if (gl) {
            const dbg = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
            const rendererStr = dbg
              ? String((gl as WebGLRenderingContext).getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
              : '';
            isSoftwareGlRef.current = /swiftshader|llvmpipe|software/i.test(rendererStr);
          }
        } catch {
          // ignore probe error
        }

        // Clean any prior viewer instance cleanly
        if (viewerRef.current) {
          try {
            viewerRef.current.spin(false);
            viewerRef.current.clear();
          } catch {
            // ignore
          }
          viewerRef.current = null;
        }
        hostRef.current.innerHTML = '';

        const bgInfo = BACKGROUND_HEX[background];
        const viewer = $3Dmol.createViewer(hostRef.current, {
          backgroundColor: bgInfo.hex,
          antialias: !isSoftwareGlRef.current,
          disableFog: false,
        });

        viewer.addModel(sdfSource, 'sdf');
        viewer.setClickable({}, true, (atom: any) => {
          if (!atom) return;
          const info: SelectedAtomInfo = {
            index: typeof atom.index === 'number' ? atom.index : 0,
            serial: typeof atom.serial === 'number' ? atom.serial : (atom.index ?? 0) + 1,
            elem: String(atom.elem || '?'),
            x: Number((atom.x ?? 0).toFixed(3)),
            y: Number((atom.y ?? 0).toFixed(3)),
            z: Number((atom.z ?? 0).toFixed(3)),
            bonds: Array.isArray(atom.bonds) ? atom.bonds : [],
            bondOrders: Array.isArray(atom.bondOrder) ? atom.bondOrder : [],
            formalCharge: typeof atom.formalCharge === 'number' ? atom.formalCharge : undefined,
          };
          if (prevAtomRef.current && prevAtomRef.current.serial !== info.serial) {
            const dx = info.x - prevAtomRef.current.x;
            const dy = info.y - prevAtomRef.current.y;
            const dz = info.z - prevAtomRef.current.z;
            setPairDistance(Number(Math.sqrt(dx * dx + dy * dy + dz * dz).toFixed(3)));
          } else {
            setPairDistance(null);
          }
          prevAtomRef.current = info;
          setSelectedAtom(info);
        });

        viewerRef.current = viewer;
        viewer.zoomTo();
        viewer.zoom(1.08);
        viewer.render();
        setReady(true);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to initialize 3D WebGL viewer.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (viewerRef.current) {
        try {
          viewerRef.current.spin(false);
          viewerRef.current.clear();
        } catch {
          // ignore
        }
        viewerRef.current = null;
      }
    };
  }, [compound.cid, sdfSource, hasCoordinates]);

  // Apply rendering style, color theme, surfaces, labels, highlights & background
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !ready) return;

    (async () => {
      const $3Dmol = await import('3dmol');
      const bgInfo = BACKGROUND_HEX[background];
      const palette = getPalette(colorTheme);
      const isAesthetic = presentationMode === 'aesthetic';

      viewer.setBackgroundColor(bgInfo.hex, 1.0);
      viewer.removeAllSurfaces();
      viewer.removeAllLabels();
      viewer.setStyle({}, {});

      const colorfunc = (atom: any) => {
        const el = String(atom?.elem || 'C');
        return palette[el] ?? '#94a3b8';
      };

      const stickRadius = isAesthetic ? 0.14 : 0.12;
      const sphereScale = isAesthetic ? 0.28 : 0.24;

      if (style === 'ball-and-stick') {
        viewer.setStyle(
          {},
          {
            stick: { radius: stickRadius, colorfunc },
            sphere: { scale: sphereScale, colorfunc },
          }
        );
      } else if (style === 'space-filling') {
        viewer.setStyle({}, { sphere: { scale: 0.92, colorfunc } });
      } else if (style === 'stick') {
        viewer.setStyle({}, { stick: { radius: 0.19, colorfunc } });
      } else if (style === 'wireframe') {
        viewer.setStyle({}, { line: { linewidth: 2.2, colorfunc } });
      } else if (style === 'vdw-surface') {
        viewer.setStyle({}, { stick: { radius: 0.13, colorfunc }, sphere: { scale: 0.22, colorfunc } });
        viewer.addSurface($3Dmol.SurfaceType.VDW, {
          opacity: 0.85,
          color: isAesthetic ? '#0ea5e9' : '#38bdf8',
          colorscheme: 'Jmol',
        });
      } else if (style === 'sas-surface') {
        viewer.setStyle({}, { stick: { radius: 0.13, colorfunc }, sphere: { scale: 0.22, colorfunc } });
        viewer.addSurface($3Dmol.SurfaceType.SAS, {
          opacity: 0.78,
          color: '#14b8a6',
        });
      } else if (style === 'molecular-surface') {
        viewer.setStyle({}, { stick: { radius: 0.13, colorfunc }, sphere: { scale: 0.22, colorfunc } });
        viewer.addSurface($3Dmol.SurfaceType.MS, {
          opacity: 0.82,
          color: '#0284c7',
        });
      } else if (style === 'transparent-surface') {
        viewer.setStyle(
          {},
          {
            stick: { radius: 0.15, colorfunc },
            sphere: { scale: 0.29, colorfunc },
          }
        );
        viewer.addSurface($3Dmol.SurfaceType.VDW, {
          opacity: 0.36,
          color: isAesthetic ? '#22d3ee' : '#94a3b8',
        });
      }

      // Highlight functional group atoms if requested
      if (highlightAtomIndices.length > 0) {
        viewer.addStyle(
          { index: highlightAtomIndices },
          {
            sphere: { scale: 0.42, color: '#22d3ee', opacity: 0.65 },
          }
        );
      }

      // Optional structure atom labels
      if (showLabels) {
        const model = viewer.getModel();
        const atoms = model?.selectedAtoms({}) ?? [];
        for (const atom of atoms) {
          if (atom.elem === 'H' && atoms.length > 14) continue;
          viewer.addLabel(`${atom.elem}${atom.serial}`, {
            position: { x: atom.x, y: atom.y, z: atom.z },
            fontSize: 11,
            fontColor: bgInfo.isLight ? '#0f172a' : '#f8fafc',
            backgroundColor: bgInfo.isLight ? 'rgba(255,255,255,0.84)' : 'rgba(7,16,36,0.82)',
            backgroundOpacity: 0.85,
            borderThickness: 1,
            borderColor: '#38bdf8',
          });
        }
      }

      // Respect software-WebGL budget: only run continuous spin when user toggles it on GPU or slowly on SW
      if (autoRotate) {
        viewer.spin('y', isSoftwareGlRef.current ? 0.35 : 0.75);
      } else {
        viewer.spin(false);
      }

      viewer.render();
    })();
  }, [ready, style, colorTheme, background, presentationMode, showLabels, autoRotate, highlightAtomIndices]);

  // Resize observer so 3D viewport never stretches or clips on tablet/fullscreen
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (viewerRef.current) {
        try {
          viewerRef.current.resize();
          viewerRef.current.render();
        } catch {
          // ignore
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleResetCamera = () => {
    if (!viewerRef.current) return;
    viewerRef.current.zoomTo();
    viewerRef.current.zoom(1.08);
    viewerRef.current.render();
  };

  const handleSnapshot = () => {
    if (!viewerRef.current) return;
    try {
      const dataUrl: string = viewerRef.current.pngURI();
      onSnapshotReady?.(dataUrl);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${compound.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_3D_${style}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // ignore snapshot errors
    }
  };

  const handleToggleFullscreen = () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      wrapperRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const bgMeta = BACKGROUND_HEX[background];

  return (
    <div
      ref={wrapperRef}
      className={`rounded-xl border border-slate-800 bg-[#071024] text-slate-100 overflow-hidden flex flex-col ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none' : ''
      }`}
      data-testid="molecular-3d-studio"
      data-3d-ready={ready ? 'true' : 'false'}
      data-style={style}
    >
      {/* Top Studio Control Ribbon */}
      {!compact && (
        <div className="px-3.5 py-2.5 bg-[#0b1630] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-cyan-300 tracking-wide whitespace-nowrap">
              3D Molecular Studio
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-slate-300 truncate">
              {compound.has3dConformer
                ? 'Database 3D Conformer (PubChem3D)'
                : '2D Coordinates Only (No 3D Conformer)'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Scientific vs Aesthetic Presentation Mode */}
            <div
              className="inline-flex rounded-lg bg-[#060d1d] p-0.5 border border-slate-800"
              role="group"
              aria-label="3D visualization mode"
            >
              <button
                type="button"
                onClick={() => {
                  setPresentationMode('scientific');
                  setColorTheme('cpk-standard');
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                  presentationMode === 'scientific'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3 h-3" />
                Scientific
              </button>
              <button
                type="button"
                onClick={() => setPresentationMode('aesthetic')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                  presentationMode === 'aesthetic'
                    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Studio
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              aria-label="Toggle atom labels"
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                showLabels
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-200'
                  : 'bg-[#060d1d] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Tag className="w-3 h-3" />
              Labels
            </button>

            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              aria-label={autoRotate ? 'Pause rotation' : 'Auto-rotate molecule'}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                autoRotate
                  ? 'bg-teal-500/20 border-teal-500/40 text-teal-200'
                  : 'bg-[#060d1d] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {autoRotate ? 'Pause' : 'Rotate'}
            </button>

            <button
              type="button"
              onClick={handleResetCamera}
              aria-label="Reset 3D camera"
              className="p-1.5 rounded-md bg-[#060d1d] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
              title="Reset Camera"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleSnapshot}
              aria-label="Export 3D PNG snapshot"
              className="p-1.5 rounded-md bg-[#060d1d] border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-cyan-700 transition-colors"
              title="Download 3D PNG Snapshot"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label="Toggle fullscreen 3D viewer"
              className="p-1.5 rounded-md bg-[#060d1d] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
              title="Fullscreen"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Main WebGL Canvas Container (strictly isolated empty mount div) */}
      <div
        className="relative w-full"
        style={{
          height: isFullscreen ? 'calc(100vh - 138px)' : height,
          backgroundColor: bgMeta.hex,
        }}
      >
        {hasCoordinates ? (
          <div
            ref={hostRef}
            className="w-full h-full cursor-grab active:cursor-grabbing"
            data-testid="molecular-3d-canvas"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#071024]">
            <AlertCircle className="w-8 h-8 text-amber-400 mb-3" />
            <p className="text-sm font-semibold text-slate-100">
              3D Coordinate Record Unavailable
            </p>
            <p className="text-xs text-slate-400 max-w-md mt-1">
              PubChem does not provide a validated 3D conformer for this substance (common for salts, mixtures, or large polymers). Use the 2D Structure panel for verified connectivity.
            </p>
          </div>
        )}

        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#071024]/95 p-6 text-center">
            <AlertCircle className="w-7 h-7 text-rose-400 mb-2" />
            <p className="text-sm font-semibold text-white">3D Viewer Initialization Issue</p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm">{loadError}</p>
          </div>
        )}

        {/* Solid/RGBA Atom Inspection Overlay (no backdrop-blur over WebGL per software-WebGL rules) */}
        {selectedAtom && (
          <div
            className="absolute top-3 left-3 max-w-xs rounded-lg border border-cyan-500/40 bg-[#071024]/95 px-3 py-2 text-xs text-slate-100 shadow-lg"
            data-testid="atom-inspector-hud"
          >
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-cyan-300">
                Atom {selectedAtom.elem}#{selectedAtom.serial}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedAtom(null);
                  setPairDistance(null);
                }}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                Clear
              </button>
            </div>
            <div className="mt-1 font-mono tabular-nums text-[11px] text-slate-300">
              XYZ: ({selectedAtom.x}, {selectedAtom.y}, {selectedAtom.z}) Å
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Bonds: {selectedAtom.bonds.length}
              {selectedAtom.bondOrders.length > 0
                ? ` (orders: ${selectedAtom.bondOrders.join(', ')})`
                : ''}
            </div>
            {pairDistance !== null && (
              <div className="mt-1 text-[11px] font-mono tabular-nums text-teal-300">
                Distance to previous atom: {pairDistance} Å
              </div>
            )}
          </div>
        )}

        {/* Subtle interaction hint bottom-left */}
        {hasCoordinates && !compact && (
          <div
            className={`absolute bottom-2.5 left-3 text-[11px] px-2 py-0.5 rounded ${
              bgMeta.isLight
                ? 'bg-slate-900/10 text-slate-700'
                : 'bg-slate-950/75 text-slate-400'
            }`}
          >
            Drag to rotate · Scroll to zoom · Right-drag to pan · Click any atom to inspect coordinates & bonds
          </div>
        )}
      </div>

      {/* Bottom Rendering Style & Theme Control Bar */}
      {!compact && (
        <div className="px-3.5 py-2.5 bg-[#0b1630] border-t border-slate-800 space-y-2">
          {/* 8 Molecular Rendering Styles */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Style:</span>
            {STYLE_LABELS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStyle(s.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  style === s.id
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'bg-[#060d1d] text-slate-300 border border-slate-800 hover:border-cyan-700 hover:text-white'
                }`}
              >
                {s.shortLabel}
              </button>
            ))}
          </div>

          {/* Color Theme, Background & Structure Origin Disclosure */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-slate-400">
                <span>Colors</span>
                <select
                  aria-label="Atom color theme"
                  value={colorTheme}
                  onChange={(e) => setColorTheme(e.target.value as Viewer3DColorTheme)}
                  className="bg-[#060d1d] border border-slate-700 rounded px-2 py-0.5 text-slate-200 text-[11px]"
                >
                  <option value="cpk-standard">Standard CPK</option>
                  <option value="studio-cyan">Studio Cyan-Teal</option>
                  <option value="element-soft">Soft Element</option>
                  <option value="monochrome-slate">Technical Monochrome</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-slate-400">
                <span>Backdrop</span>
                <select
                  aria-label="3D viewer background"
                  value={background}
                  onChange={(e) => setBackground(e.target.value as Viewer3DBackground)}
                  className="bg-[#060d1d] border border-slate-700 rounded px-2 py-0.5 text-slate-200 text-[11px]"
                >
                  <option value="deep-navy">Deep Navy</option>
                  <option value="obsidian">Obsidian</option>
                  <option value="clinical-white">Clinical White</option>
                  <option value="lab-slate">Lab Slate</option>
                </select>
              </label>
            </div>

            <span className="text-slate-400 truncate max-w-md" title={compound.structureOriginLabel}>
              Origin: <span className="text-slate-200">{compound.structureOriginLabel}</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
