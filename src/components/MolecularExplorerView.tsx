import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Atom,
  BookOpen,
  Bookmark,
  Brain,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileDown,
  FlaskConical,
  GitCompare,
  History,
  Info,
  Layers,
  Link2,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { ProcessedChromatogram } from '../engine/types';
import {
  CHEMICAL_PROVIDERS,
  detectIdentifierType,
  enrichCompoundRecord,
  evaluateIdentificationEvidence,
  VERIFIED_REFERENCE_COMPOUNDS,
} from '../engine/molecularEngine';
import {
  FunctionalGroupMatch,
  IdentificationEvidenceItem,
  MolecularCandidateSummary,
  MolecularCompoundRecord,
  MolecularIdentifierType,
  MolecularLibraryEntry,
  PeakCompoundLink,
} from '../engine/molecularTypes';
import { Language } from '../i18n/translations';
import { MolecularFormulaDisplay } from './molecular/MolecularFormulaDisplay';
import { MoleculeStructureIcon } from './ui/ScientificIcons';
import { Structure2DViewer } from './molecular/Structure2DViewer';
import { MolecularComparisonPanel } from './molecular/MolecularComparisonPanel';

const LazyMolecularViewer3D = React.lazy(() =>
  import('./molecular/MolecularViewer3D').then((m) => ({ default: m.MolecularViewer3D }))
);

type ExplorerTab =
  | 'overview'
  | '2d'
  | '3d'
  | 'properties'
  | 'evidence'
  | 'ai'
  | 'library'
  | 'compare'
  | 'references';

interface MolecularExplorerViewProps {
  language: Language;
  processed: ProcessedChromatogram;
  selectedPeakId: string | null;
  peakLinks: Record<string, PeakCompoundLink>;
  activeCompound: MolecularCompoundRecord | null;
  onSelectActiveCompound: (compound: MolecularCompoundRecord) => void;
  onSavePeakLink: (link: PeakCompoundLink) => void;
  molecularLibrary: MolecularLibraryEntry[];
  onSaveToLibrary: (entry: {
    compound: MolecularCompoundRecord;
    projectName: string;
    notes: string;
    linkedPeaks: { datasetId: string; datasetName: string; peakId: string; rt: number }[];
  }) => Promise<void>;
  onDeleteFromLibrary: (entryId: string) => Promise<void>;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  initialSearchQuery?: string | null;
  onClearInitialSearch?: () => void;
  isDemoMode: boolean;
  onNotify?: (variant: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const QUICK_REFERENCES = [
  { label: 'Caffeine', query: 'Caffeine', cid: 2519 },
  { label: 'Aspirin', query: 'Aspirin', cid: 2244 },
  { label: 'Benzene', query: 'Benzene', cid: 241 },
  { label: 'Acetone', query: 'Acetone', cid: 180 },
  { label: 'Ethanol', query: 'Ethanol', cid: 702 },
  { label: 'D-Glucose', query: 'D-Glucose', cid: 5793 },
];

const AI_MOLECULAR_PROMPTS = [
  'What is this compound and what does its molecular formula tell us?',
  'Explain its molecular structure and highlighted functional groups.',
  'Why might this compound produce characteristic GC-MS or LC-MS/MS fragments?',
  'Which analytical evidence supports this identification and what experiment could verify it?',
];

export const MolecularExplorerView: React.FC<MolecularExplorerViewProps> = ({
  language,
  processed,
  selectedPeakId,
  peakLinks,
  activeCompound,
  onSelectActiveCompound,
  onSavePeakLink,
  molecularLibrary,
  onSaveToLibrary,
  onDeleteFromLibrary,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  initialSearchQuery,
  onClearInitialSearch,
  isDemoMode,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [activeTab, setActiveTab] = useState<ExplorerTab>('overview');
  const [searchInput, setSearchInput] = useState('');
  const [searchType, setSearchType] = useState<'auto' | MolecularIdentifierType>('auto');
  const [searching, setSearching] = useState(false);
  const [loadingCompound, setLoadingCompound] = useState(false);
  const [candidates, setCandidates] = useState<MolecularCandidateSummary[]>([]);
  const [searchMeta, setSearchMeta] = useState<{
    detectedType?: string;
    providerName?: string;
    offlineFallback?: boolean;
    warning?: string;
  } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<FunctionalGroupMatch | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [history, setHistory] = useState<{ cid: number; name: string; formula: string; viewedAt: string }[]>([]);

  // Library save form state
  const [projectName, setProjectName] = useState('Routine Analytical Identification');
  const [libraryNotes, setLibraryNotes] = useState('');
  const [librarySearch, setLibrarySearch] = useState('');
  const [savingLibrary, setSavingLibrary] = useState(false);

  // AI Molecular Explainer state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResponses, setAiResponses] = useState<
    { id: string; question: string; answer: string; source: string; disclaimer: string }[]
  >([]);

  // Ensure a verified compound is loaded immediately on first open so 3D Molecular Studio shines
  const currentCompound = useMemo<MolecularCompoundRecord>(() => {
    if (activeCompound) return enrichCompoundRecord(activeCompound);
    return enrichCompoundRecord(VERIFIED_REFERENCE_COMPOUNDS[1]); // Caffeine (C8H10N4O2) default showcase
  }, [activeCompound]);

  const activePeak =
    processed.peaks.find((p) => p.id === selectedPeakId) ?? processed.peaks[0] ?? null;
  const activePeakKey = activePeak ? `${processed.raw.id}::${activePeak.id}` : '';
  const activePeakLink = activePeakKey ? peakLinks[activePeakKey] ?? null : null;

  const functionalGroups = currentCompound.functionalGroups ?? [];

  const handleLoadCid = async (cid: number) => {
    setLoadingCompound(true);
    setSearchError(null);
    setSelectedGroup(null);
    try {
      const res = await apiFetch(`/api/molecules/compound/${cid}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load compound record.');
      const enriched = enrichCompoundRecord(data.compound);
      onSelectActiveCompound(enriched);
      setHistory((prev) => [
        {
          cid: enriched.cid,
          name: enriched.name,
          formula: enriched.molecularFormula,
          viewedAt: new Date().toLocaleTimeString(),
        },
        ...prev.filter((h) => h.cid !== enriched.cid).slice(0, 14),
      ]);
      onNotify?.(
        'info',
        isAr ? `تم تحميل ${enriched.name}` : `Loaded ${enriched.name}`,
        `${enriched.molecularFormula} · CID ${enriched.cid} (${enriched.providerName})`
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to retrieve compound record.');
    } finally {
      setLoadingCompound(false);
    }
  };

  const handleSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? searchInput).trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const url = `/api/molecules/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(searchType)}&limit=10`;
      const res = await apiFetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Database search failed.');
      const found: MolecularCandidateSummary[] = data.candidates ?? [];
      setCandidates(found);
      setSearchMeta({
        detectedType: data.detectedType,
        providerName: data.providerName,
        offlineFallback: data.offlineFallback,
        warning: data.warning,
      });
      if (found.length === 1) {
        await handleLoadCid(found[0].cid);
      } else if (found.length === 0) {
        setSearchError(
          isAr
            ? `لم يتم العثور على سجلات مطابقة للاستعلام "${q}".`
            : `No matching compound records found for "${q}". Try IUPAC name, CAS number, formula, or SMILES.`
        );
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search request failed.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialSearchQuery) {
      setSearchInput(initialSearchQuery);
      void handleSearch(initialSearchQuery);
      onClearInitialSearch?.();
    }
  }, [initialSearchQuery]);

  const handleCopy = (label: string, value?: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedField(label);
      setTimeout(() => setCopiedField((prev) => (prev === label ? null : prev)), 1800);
    });
  };

  const handleExportPdf = async () => {
    try {
      const res = await apiFetch('/api/molecules/report-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compound: currentCompound,
          identificationStatus: activePeakLink?.compound?.cid === currentCompound.cid ? activePeakLink.status : 'tentative',
          confidenceLabel:
            activePeakLink?.compound?.cid === currentCompound.cid
              ? activePeakLink.confidenceLabel
              : 'Database Reference Record — Laboratory Verification Required',
          evidence: activePeakLink?.evidence ?? [],
          peakContext: activePeak
            ? {
                peakId: activePeak.id,
                rt: activePeak.retentionTime,
                area: activePeak.area,
                datasetName: processed.raw.name,
              }
            : undefined,
          notes: libraryNotes || undefined,
        }),
      });
      if (!res.ok) throw new Error('PDF generation failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ChromAI_Compound_${currentCompound.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify?.('success', isAr ? 'تم تنزيل تقرير المركب PDF' : 'Compound PDF Report Downloaded');
    } catch (err) {
      onNotify?.('error', 'PDF Export Failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      compound: currentCompound,
      linkedPeak: activePeak ? { id: activePeak.id, rt: activePeak.retentionTime, area: activePeak.area } : null,
      evidence: activePeakLink?.evidence ?? [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentCompound.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_CID${currentCompound.cid}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSdf = () => {
    const sdf = currentCompound.sdf3d || currentCompound.sdf2d;
    if (!sdf) {
      onNotify?.('info', 'No SDF coordinate block available for this record.');
      return;
    }
    const blob = new Blob([sdf], { type: 'chemical/x-mdl-sdfile' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentCompound.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_CID${currentCompound.cid}.sdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveCompoundToLibrary = async () => {
    setSavingLibrary(true);
    try {
      await onSaveToLibrary({
        compound: currentCompound,
        projectName: projectName.trim() || 'General Analytical Project',
        notes: libraryNotes.trim(),
        linkedPeaks: activePeak
          ? [{ datasetId: processed.raw.id, datasetName: processed.raw.name, peakId: activePeak.id, rt: activePeak.retentionTime }]
          : [],
      });
      setLibraryNotes('');
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleLinkToActivePeak = () => {
    if (!activePeak) return;
    const existingEvidence: IdentificationEvidenceItem[] = activePeakLink?.evidence ?? [];
    const evalRes = evaluateIdentificationEvidence(existingEvidence, false);
    onSavePeakLink({
      datasetId: processed.raw.id,
      peakId: activePeak.id,
      status: evalRes.status === 'unknown' ? 'tentative' : evalRes.status,
      compound: currentCompound,
      candidates: candidates.length > 0 ? candidates : [],
      evidence: existingEvidence,
      confidenceScore: existingEvidence.length > 0 ? evalRes.confidenceScore : 20,
      confidenceLabel:
        existingEvidence.length > 0
          ? evalRes.confidenceLabel
          : 'Tentative Candidate — Pending Analytical Evidence & Confirmation',
      rationale:
        existingEvidence.length > 0
          ? evalRes.rationale
          : 'Candidate linked from Molecular Explorer. Add orthogonal MS/FTIR/Raman or reference standard evidence before confirming.',
      limitations: evalRes.limitations,
      userConfirmed: false,
      assignedBy: 'Molecular Studio Link',
      assignedAt: new Date().toISOString(),
    });
    onNotify?.(
      'info',
      isAr ? `تم ربط ${currentCompound.name} كمرشح مبدئي للقمة ${activePeak.id}` : `Linked ${currentCompound.name} as tentative candidate for ${activePeak.id}`,
      isAr ? 'أضف دليلاً طيفياً أو معياراً مرجعياً للتأكيد.' : 'Attach orthogonal spectral or standard evidence to confirm.'
    );
  };

  const handleAskAiExplainer = async (questionOverride?: string) => {
    const q = (questionOverride ?? aiQuestion).trim();
    if (!q) return;
    if (!aiDataAuthorized) {
      setAiError(
        isAr
          ? 'يرجى تفعيل موافقة إرسال البيانات للذكاء الاصطناعي أولاً.'
          : 'Please authorize transmitting the retrieved compound record to AI Explainer first.'
      );
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/molecules/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          compound: currentCompound,
          peakContext: activePeak
            ? {
                peakId: activePeak.id,
                rt: activePeak.retentionTime,
                area: activePeak.area,
                height: activePeak.height,
                datasetName: processed.raw.name,
              }
            : null,
          evidence: activePeakLink?.evidence ?? [],
          language,
          aiAuthorized: aiDataAuthorized,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Explainer request failed.');
      setAiResponses((prev) => [
        {
          id: `ai-${Date.now()}`,
          question: q,
          answer: data.answer,
          source: data.groundedSource,
          disclaimer: data.disclaimer,
        },
        ...prev,
      ]);
      setAiQuestion('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI Explainer failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const detectedPreview = searchInput.trim() ? detectIdentifierType(searchInput) : null;

  const filteredLibrary = molecularLibrary.filter((e) => {
    if (!librarySearch.trim()) return true;
    const q = librarySearch.toLowerCase();
    return (
      e.compound.name.toLowerCase().includes(q) ||
      e.compound.molecularFormula.toLowerCase().includes(q) ||
      (e.compound.casNumber?.toLowerCase().includes(q) ?? false) ||
      e.projectName.toLowerCase().includes(q)
    );
  });

  const tabs: { id: ExplorerTab; label: string; labelAr: string }[] = [
    { id: 'overview', label: 'Overview', labelAr: 'نظرة عامة' },
    { id: '2d', label: '2D Structure', labelAr: 'البنية ثنائية الأبعاد' },
    { id: '3d', label: '3D Structure', labelAr: 'الاستوديو ثلاثي الأبعاد' },
    { id: 'properties', label: 'Chemical Properties', labelAr: 'الخصائص الكيميائية' },
    { id: 'evidence', label: 'Spectral Evidence', labelAr: 'الأدلة والقمم' },
    { id: 'ai', label: 'AI Explainer', labelAr: 'المفسر الذكي' },
    { id: 'library', label: `Library (${molecularLibrary.length})`, labelAr: `المكتبة (${molecularLibrary.length})` },
    { id: 'compare', label: 'Compare', labelAr: 'المقارنة' },
    { id: 'references', label: 'References & History', labelAr: 'المراجع والسجل' },
  ];

  const propertyRows = [
    { label: 'Molecular Weight', prop: currentCompound.properties.molecularWeight },
    { label: 'Exact Mass', prop: currentCompound.properties.exactMass },
    { label: 'Monoisotopic Mass', prop: currentCompound.properties.monoisotopicMass },
    { label: 'XLogP / cLogP', prop: currentCompound.properties.xLogP },
    { label: 'Topological Polar Surface Area (TPSA)', prop: currentCompound.properties.tpsa },
    { label: 'Hydrogen Bond Donors', prop: currentCompound.properties.hBondDonors },
    { label: 'Hydrogen Bond Acceptors', prop: currentCompound.properties.hBondAcceptors },
    { label: 'Rotatable Bonds', prop: currentCompound.properties.rotatableBonds },
    { label: 'Formal Charge', prop: currentCompound.properties.formalCharge },
    { label: 'Heavy Atom Count', prop: currentCompound.properties.heavyAtomCount },
    { label: 'Molecular Complexity', prop: currentCompound.properties.complexity },
    { label: 'Stereocenters', prop: currentCompound.properties.stereoCenterCount },
    { label: 'Total / Aromatic Rings', prop: currentCompound.properties.ringCount },
  ].filter((r) => r.prop !== undefined);

  return (
    <div className="space-y-5" data-testid="molecular-explorer-view">
      {/* Scientific Studio Header & Chemical Database Search Bar */}
      <div className="rounded-xl border border-[#1D3252] bg-[#0B1526] p-5 text-slate-100">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 max-w-2xl">
            <div className="w-10 h-10 rounded-lg bg-[#112038] border border-[#1D3252] text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
              <MoleculeStructureIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-mono text-sky-300 tracking-wide">
                {isAr
                  ? 'محرك الذكاء الجزيئي · PubChem PUG REST · OpenChemLib · 3Dmol.js'
                  : 'Molecular Intelligence Studio · PubChem PUG REST · OpenChemLib · 3Dmol.js'}
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
                {isAr ? 'مستكشف البنية الجزيئية والنماذج ثلاثية الأبعاد' : 'Molecular Intelligence & 3D Structure Explorer'}
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isAr
                  ? 'ابحث بالاسم أو الصيغة الجزيئية أو رقم CAS أو SMILES أو InChIKey لاسترجاع سجلات كيميائية حقيقية وربطها بالقمم التحليلية.'
                  : 'Search by compound name, molecular formula, CAS Registry Number, SMILES, InChI, or InChIKey to inspect verified chemical structures and connect analytical peaks to traceable candidates.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportPdf}
              className="px-3 py-2 rounded-lg bg-sky-600 text-white hover:bg-sky-500 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              {isAr ? 'تقرير المركب PDF' : 'Compound PDF Report'}
            </button>
            <button
              type="button"
              onClick={handleDownloadSdf}
              className="px-3 py-2 rounded-lg bg-[#112038] border border-[#1D3252] text-slate-200 hover:border-sky-500 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              SDF
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="px-3 py-2 rounded-lg bg-[#112038] border border-[#1D3252] text-slate-200 hover:border-sky-500 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
          </div>
        </div>

        {/* Search Input Row */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch();
          }}
          className="mt-4 flex flex-col md:flex-row gap-2"
        >
          <select
            aria-label="Identifier search type"
            value={searchType}
            onChange={(e) => setSearchType(e.target.value as 'auto' | MolecularIdentifierType)}
            className="px-3 py-2.5 rounded-lg bg-[#060d1e] border border-slate-700 text-xs text-slate-200 md:w-44 shrink-0"
          >
            <option value="auto">Auto-Detect{detectedPreview ? ` (${detectedPreview.toUpperCase()})` : ''}</option>
            <option value="name">Compound Name / Synonym</option>
            <option value="formula">Molecular Formula</option>
            <option value="cas">CAS Registry Number</option>
            <option value="smiles">SMILES</option>
            <option value="inchi">InChI</option>
            <option value="inchikey">InChIKey</option>
            <option value="cid">PubChem CID</option>
          </select>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                isAr
                  ? 'ابحث مثل: Aspirin, Caffeine, 50-78-2, C8H10N4O2, CC(=O)C...'
                  : 'Search PubChem: e.g. Aspirin, Caffeine, 50-78-2, C9H8O4, CC(=O)OC1=CC=CC=C1C(=O)O...'
              }
              aria-label="Search chemical compound database"
              className="w-full pl-9 pr-4 py-2.5 rounded-lg bg-[#060d1e] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <button
            type="submit"
            disabled={searching}
            className="px-5 py-2.5 rounded-lg bg-teal-500 text-slate-950 font-semibold text-xs hover:bg-teal-400 disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {isAr ? 'بحث في قاعدة البيانات' : 'Search Database'}
          </button>
        </form>

        {/* Quick Reference Standards Row */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">{isAr ? 'مركبات مرجعية للتحقق:' : 'Reference Standards:'}</span>
          {QUICK_REFERENCES.map((ref) => (
            <button
              key={ref.cid}
              type="button"
              onClick={() => handleLoadCid(ref.cid)}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                currentCompound.cid === ref.cid
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 font-medium'
                  : 'bg-[#060d1e] text-slate-300 border border-slate-800 hover:border-slate-600 hover:text-white'
              }`}
            >
              {ref.label}
            </button>
          ))}
        </div>

        {searchError && (
          <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {searchMeta?.warning && (
          <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200 flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" />
            <span>{searchMeta.warning}</span>
          </div>
        )}

        {/* Multiple Candidate Matches Tray */}
        {candidates.length > 1 && (
          <div className="mt-4 pt-3 border-t border-slate-800 space-y-2" data-testid="candidate-matches-tray">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-cyan-300">
                {candidates.length} Candidate Records Retrieved ({searchMeta?.providerName}) — Select Exact Structure
              </span>
              <button
                type="button"
                onClick={() => setCandidates([])}
                className="text-slate-400 hover:text-white text-[11px]"
              >
                Dismiss
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
              {candidates.map((cand) => (
                <button
                  key={cand.cid}
                  type="button"
                  onClick={() => handleLoadCid(cand.cid)}
                  className={`text-left p-2.5 rounded-lg border transition-colors ${
                    currentCompound.cid === cand.cid
                      ? 'border-cyan-400 bg-cyan-950/40'
                      : 'border-slate-800 bg-[#060d1e] hover:border-slate-600'
                  }`}
                >
                  <div className="text-xs font-semibold text-white truncate">{cand.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono flex items-center gap-2">
                    <MolecularFormulaDisplay formula={cand.molecularFormula} className="text-cyan-300" />
                    <span>·</span>
                    <span>MW {cand.molecularWeight.toFixed(2)}</span>
                    <span>·</span>
                    <span>CID {cand.cid}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800"
        role="tablist"
        aria-label="Molecular Explorer views"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-t-lg transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === tab.id
                ? 'border-cyan-500 text-sky-700 dark:text-cyan-300 bg-sky-50/70 dark:bg-cyan-950/30'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {isAr ? tab.labelAr : tab.label}
          </button>
        ))}
      </div>

      {loadingCompound && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-6 flex items-center justify-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-cyan-500" />
          <span>Retrieving live compound record, 2D graph, and 3D conformer from PubChem...</span>
        </div>
      )}

      {/* ==================== TAB 1: OVERVIEW (3-PANEL MOLECULAR STUDIO) ==================== */}
      {activeTab === 'overview' && !loadingCompound && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT PANEL: Identity, Formula, Identifiers, Functional Groups */}
          <div className="xl:col-span-3 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
              <div>
                <div className="text-[11px] font-medium text-sky-600 dark:text-cyan-400">
                  {currentCompound.providerName} · CID {currentCompound.cid}
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {currentCompound.name}
                </h2>
                {currentCompound.iupacName && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                    IUPAC: {currentCompound.iupacName}
                  </p>
                )}
              </div>

              {/* Molecular Formula Hero Block */}
              <div className="rounded-lg bg-[#071024] border border-slate-800 p-3.5 text-white">
                <div className="text-[11px] text-slate-400">Molecular Formula</div>
                <div className="text-2xl font-bold text-cyan-300 mt-0.5" data-testid="compound-formula-display">
                  <MolecularFormulaDisplay formula={currentCompound.molecularFormula} />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-400">Mol. Weight</div>
                    <div className="text-slate-100">{currentCompound.molecularWeight.toFixed(2)} g/mol</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Exact Mass</div>
                    <div className="text-slate-100">
                      {currentCompound.exactMass ? `${currentCompound.exactMass.toFixed(4)} Da` : '—'}
                    </div>
                  </div>
                </div>
                {currentCompound.elementalComposition && (
                  <div className="mt-2.5 pt-2 border-t border-slate-800 text-[11px] text-slate-300 font-mono">
                    {currentCompound.elementalComposition
                      .map((e) => `${e.element}: ${e.massPercent}%`)
                      .join(' · ')}
                  </div>
                )}
              </div>

              {/* Key Identifiers */}
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">CAS Registry</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {currentCompound.casNumber || 'Not listed'}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Formal Charge</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {currentCompound.properties.formalCharge?.value ?? 0}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">XLogP / TPSA</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {currentCompound.properties.xLogP?.value ?? '—'} ·{' '}
                    {currentCompound.properties.tpsa?.value ?? '—'} Å²
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-1">
                  <span className="text-slate-500">HBD / HBA / Rot</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {currentCompound.properties.hBondDonors?.value ?? '—'} /{' '}
                    {currentCompound.properties.hBondAcceptors?.value ?? '—'} /{' '}
                    {currentCompound.properties.rotatableBonds?.value ?? '—'}
                  </span>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="pt-2 space-y-2">
                {activePeak && (
                  <button
                    type="button"
                    onClick={handleLinkToActivePeak}
                    className="w-full py-2 px-3 rounded-lg bg-sky-600 text-white hover:bg-sky-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Link to Active Peak ({activePeak.id} · {activePeak.retentionTime.toFixed(2)} min)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveCompoundToLibrary}
                  disabled={savingLibrary}
                  className="w-full py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  {savingLibrary ? 'Saving...' : 'Save to Molecular Library'}
                </button>
              </div>
            </div>

            {/* Functional Group Intelligence Card */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Functional Group Intelligence
                </h3>
                {selectedGroup && (
                  <button
                    type="button"
                    onClick={() => setSelectedGroup(null)}
                    className="text-[11px] text-sky-600 dark:text-cyan-400 hover:underline"
                  >
                    Clear highlight
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Select any computed group to highlight its atoms & bonds on the 2D and 3D structures.
              </p>

              {functionalGroups.length === 0 ? (
                <p className="text-xs text-slate-500">No standard functional group motifs classified.</p>
              ) : (
                <div className="space-y-1.5">
                  {functionalGroups.map((fg) => {
                    const active = selectedGroup?.id === fg.id;
                    return (
                      <button
                        key={fg.id}
                        type="button"
                        onClick={() => setSelectedGroup(active ? null : fg)}
                        className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                          active
                            ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/50 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-800 hover:border-cyan-600/50 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{isAr ? fg.nameAr : fg.name}</span>
                          <span className="font-mono text-[11px] text-cyan-600 dark:text-cyan-400">
                            ×{fg.count} · {fg.smartsLabel}
                          </span>
                        </div>
                        {active && (
                          <div className="mt-2 pt-2 border-t border-cyan-500/30 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                            <p>{isAr ? fg.descriptionAr : fg.description}</p>
                            <p className="text-sky-700 dark:text-cyan-300">
                              <strong>Analytical Relevance:</strong>{' '}
                              {isAr ? fg.analyticalRelevanceAr : fg.analyticalRelevance}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400">
                              Atoms highlighted: [{fg.atomIndices.join(', ')}] · {fg.experimentalNote}
                            </p>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* CENTER STAGE: Large Interactive 3D Molecular Studio */}
          <div className="xl:col-span-6 space-y-4">
            <Suspense
              fallback={
                <div className="h-[520px] rounded-xl border border-slate-800 bg-[#071024] flex flex-col items-center justify-center gap-2 text-xs text-cyan-300">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span>Initializing 3Dmol.js WebGL Molecular Studio...</span>
                </div>
              }
            >
              <LazyMolecularViewer3D
                compound={currentCompound}
                highlightAtomIndices={selectedGroup?.atomIndices ?? []}
                height={470}
              />
            </Suspense>

            {/* Quick Scientific Provenance Footer Strip */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-3.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-500 shrink-0" />
                <span>
                  Database records and computed descriptors are clearly separated from experimental laboratory confirmation.
                </span>
              </div>
              <a
                href={currentCompound.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sky-600 dark:text-cyan-400 font-medium hover:underline whitespace-nowrap shrink-0"
              >
                PubChem CID {currentCompound.cid}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* RIGHT PANEL: 2D Molecular Structure, SMILES, InChI, InChIKey, Evidence & References */}
          <div className="xl:col-span-3 space-y-4">
            <Structure2DViewer
              smilesOrMolfile={currentCompound.isomericSmiles || currentCompound.canonicalSmiles}
              compoundName={currentCompound.name}
              theme="dark"
              width={380}
              height={250}
              highlightAtoms={selectedGroup?.atomIndices}
              highlightBonds={selectedGroup?.bondIndices}
              activeGroupLabel={selectedGroup ? (isAr ? selectedGroup.nameAr : selectedGroup.name) : null}
              idPrefix="explorer2d"
            />

            {/* Chemical Line Notations (Copyable) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3 text-xs">
              <h3 className="font-semibold text-slate-900 dark:text-white">
                Standard Chemical Identifiers
              </h3>

              {[
                { key: 'smiles', label: 'Canonical SMILES', value: currentCompound.canonicalSmiles },
                ...(currentCompound.isomericSmiles &&
                currentCompound.isomericSmiles !== currentCompound.canonicalSmiles
                  ? [{ key: 'ismiles', label: 'Isomeric SMILES', value: currentCompound.isomericSmiles }]
                  : []),
                { key: 'inchikey', label: 'InChIKey', value: currentCompound.inchikey },
                { key: 'inchi', label: 'InChI', value: currentCompound.inchi },
              ].map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</span>
                    {item.value && (
                      <button
                        type="button"
                        onClick={() => handleCopy(item.key, item.value)}
                        aria-label={`Copy ${item.label}`}
                        className="text-[11px] text-sky-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                      >
                        {copiedField === item.key ? (
                          <>
                            <Check className="w-3 h-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <div className="p-2 rounded-md bg-slate-50 dark:bg-[#071024] border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                    {item.value || 'Not reported'}
                  </div>
                </div>
              ))}
            </div>

            {/* Active Peak Evidence & References */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-2.5 text-xs">
              <h3 className="font-semibold text-slate-900 dark:text-white">
                Traceable References & Synonyms
              </h3>
              {currentCompound.synonyms && currentCompound.synonyms.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  <strong>Synonyms:</strong> {currentCompound.synonyms.slice(0, 6).join(' · ')}
                </p>
              )}
              <div className="space-y-1.5 pt-1">
                {currentCompound.references.map((ref) => (
                  <a
                    key={ref.url}
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-500/60 text-[11px] text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    <span className="truncate">{ref.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: LARGE 2D STRUCTURE & FUNCTIONAL GROUPS ==================== */}
      {activeTab === '2d' && !loadingCompound && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <Structure2DViewer
              smilesOrMolfile={currentCompound.isomericSmiles || currentCompound.canonicalSmiles}
              compoundName={currentCompound.name}
              theme="dark"
              width={640}
              height={420}
              highlightAtoms={selectedGroup?.atomIndices}
              highlightBonds={selectedGroup?.bondIndices}
              activeGroupLabel={selectedGroup ? selectedGroup.name : null}
              idPrefix="large2d"
            />
          </div>
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Interactive Functional Group Inspector ({functionalGroups.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click a functional group to highlight its exact atoms and bonds on the 2D diagram.
            </p>
            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              {functionalGroups.map((fg) => {
                const active = selectedGroup?.id === fg.id;
                return (
                  <button
                    key={fg.id}
                    type="button"
                    onClick={() => setSelectedGroup(active ? null : fg)}
                    className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                      active
                        ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-cyan-600/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {fg.name} ({fg.nameAr})
                      </span>
                      <span className="font-mono text-cyan-600 dark:text-cyan-400">×{fg.count}</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{fg.description}</p>
                    <p className="mt-1 text-[11px] text-sky-700 dark:text-cyan-300">{fg.analyticalRelevance}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: EXPANDED 3D STUDIO ==================== */}
      {activeTab === '3d' && !loadingCompound && (
        <Suspense
          fallback={
            <div className="h-[600px] rounded-xl border border-slate-800 bg-[#071024] flex items-center justify-center text-xs text-cyan-300">
              Loading Expanded 3D Molecular Studio...
            </div>
          }
        >
          <LazyMolecularViewer3D
            compound={currentCompound}
            highlightAtomIndices={selectedGroup?.atomIndices ?? []}
            height={580}
          />
        </Suspense>
      )}

      {/* ==================== TAB 4: CHEMICAL PROPERTIES (WITH PROVENANCE) ==================== */}
      {activeTab === 'properties' && !loadingCompound && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Molecular Properties & Value Provenance
              </h3>
              <span className="text-xs text-slate-500">
                Database-reported vs Computed/Predicted strictly labeled
              </span>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#071024] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="text-left px-4 py-2.5 font-medium">Property</th>
                  <th className="text-right px-4 py-2.5 font-medium">Value</th>
                  <th className="text-left px-4 py-2.5 font-medium">Provenance</th>
                  <th className="text-left px-4 py-2.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {propertyRows.map(({ label, prop }) => (
                  <tr key={label}>
                    <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">{label}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                      {prop?.value}
                      {prop?.unit ? <span className="text-slate-400 ml-1">{prop.unit}</span> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-[11px] font-medium ${
                          prop?.provenance === 'experimental'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : prop?.provenance === 'database-reported'
                              ? 'text-sky-700 dark:text-cyan-400'
                              : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {prop?.provenance}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{prop?.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Elemental Composition</h3>
            <div className="space-y-2.5">
              {(currentCompound.elementalComposition ?? []).map((item) => (
                <div key={item.element} className="space-y-1">
                  <div className="flex justify-between text-xs font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {item.element} ({item.count} atom{item.count > 1 ? 's' : ''})
                    </span>
                    <span className="text-cyan-600 dark:text-cyan-400">{item.massPercent.toFixed(2)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-500 rounded-full"
                      style={{ width: `${Math.min(100, item.massPercent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: SPECTRAL EVIDENCE & CHROMATOGRAPHIC PEAKS ==================== */}
      {activeTab === 'evidence' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Peak-to-Compound Traceability ({processed.raw.name})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every detected chromatographic peak defaults to Unknown until corroborated by orthogonal analytical evidence.
              </p>
            </div>
            {activePeak && (
              <button
                type="button"
                onClick={handleLinkToActivePeak}
                className="px-3.5 py-2 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                Link {currentCompound.name} to Selected Peak ({activePeak.id})
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#071024] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="text-left px-3 py-2.5">Peak</th>
                  <th className="text-right px-3 py-2.5">RT (min)</th>
                  <th className="text-right px-3 py-2.5">Area</th>
                  <th className="text-left px-3 py-2.5">Assigned Compound</th>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Evidence Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {processed.peaks.map((pk) => {
                  const link = peakLinks[`${processed.raw.id}::${pk.id}`];
                  return (
                    <tr key={pk.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                      <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 dark:text-white">
                        {pk.id}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{pk.retentionTime.toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{pk.area.toFixed(2)}</td>
                      <td className="px-3 py-2.5">
                        {link?.compound ? (
                          <button
                            type="button"
                            onClick={() => onSelectActiveCompound(link.compound!)}
                            className="text-sky-700 dark:text-cyan-400 font-medium hover:underline"
                          >
                            {link.compound.name} (<MolecularFormulaDisplay formula={link.compound.molecularFormula} />)
                          </button>
                        ) : (
                          <span className="text-slate-500">Unknown Compound — Identification Required</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono uppercase text-[11px]">
                        {link?.status ?? 'unknown'}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums">{link?.evidence.length ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 6: AI MOLECULAR EXPLAINER ==================== */}
      {activeTab === 'ai' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
              <Brain className="w-4 h-4 text-cyan-500" />
              <span>AI Molecular Explainer (Opt-In)</span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
              Grounded exclusively in the retrieved PubChem record ({currentCompound.name}, CID {currentCompound.cid}) and your attached peak evidence. The AI cannot invent SMILES, CAS numbers, or experimental confirmation.
            </p>

            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-[#071024] border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={aiDataAuthorized}
                onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-[11px] text-slate-700 dark:text-slate-300">
                I authorize sending the retrieved molecular summary and linked analytical evidence to the server-side Gemini AI service.
              </span>
            </label>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-medium text-slate-500">Suggested Questions</div>
              {AI_MOLECULAR_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleAskAiExplainer(prompt)}
                  disabled={aiLoading}
                  className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-500/60 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 flex flex-col justify-between gap-4 min-h-[380px]">
            <div className="space-y-3 overflow-y-auto max-h-[420px]">
              {aiError && (
                <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-200">
                  {aiError}
                </div>
              )}
              {aiResponses.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                  <Atom className="w-7 h-7 mx-auto text-cyan-500/70" />
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    Ask about {currentCompound.name} (<MolecularFormulaDisplay formula={currentCompound.molecularFormula} />)
                  </p>
                  <p>AI explanations distinguish database facts from scientific hypotheses and verification recommendations.</p>
                </div>
              ) : (
                aiResponses.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#071024] p-3.5 space-y-2 text-xs"
                  >
                    <div className="font-semibold text-sky-700 dark:text-cyan-300">{item.question}</div>
                    <div className="whitespace-pre-wrap text-slate-800 dark:text-slate-200 leading-relaxed">
                      {item.answer}
                    </div>
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 flex flex-wrap justify-between gap-2">
                      <span>Grounded Record: {item.source}</span>
                      <span>{item.disclaimer}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAiExplainer();
              }}
              className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
            >
              <input
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder={`Ask AI Explainer about ${currentCompound.name}...`}
                aria-label="Ask AI Molecular Explainer"
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#071024] text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="px-4 py-2 rounded-lg bg-cyan-600 text-white font-semibold text-xs hover:bg-cyan-700 disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Ask
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== TAB 7: WORKSPACE MOLECULAR LIBRARY ==================== */}
      {activeTab === 'library' && (
        <div className="space-y-4" data-testid="molecular-library-tab">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Save Active Compound ({currentCompound.name}) to Workspace Library
                </h3>
                <p className="text-xs text-slate-500">
                  {isDemoMode
                    ? 'Isolated Safe Demo Session — sign in for private PostgreSQL workspace persistence.'
                    : 'Stored strictly inside your authenticated workspace with organization isolation.'}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project name"
                aria-label="Library project name"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#071024] text-xs"
              />
              <input
                type="text"
                value={libraryNotes}
                onChange={(e) => setLibraryNotes(e.target.value)}
                placeholder="Analytical notes (e.g., retention window, matrix, verification status)..."
                aria-label="Compound library notes"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#071024] text-xs"
              />
              <button
                type="button"
                onClick={handleSaveCompoundToLibrary}
                disabled={savingLibrary}
                className="px-4 py-2 rounded-lg bg-sky-600 text-white font-semibold text-xs hover:bg-sky-700 inline-flex items-center justify-center gap-1.5"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save {currentCompound.name}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
              placeholder="Filter saved compounds by name, formula, CAS, or project..."
              aria-label="Filter saved molecular library"
              className="w-full max-w-md px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1529] text-xs"
            />
            <span className="text-xs text-slate-500 font-mono">{filteredLibrary.length} saved</span>
          </div>

          {filteredLibrary.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-10 text-center text-xs text-slate-500">
              No saved compounds in this workspace library yet. Save {currentCompound.name} above to begin building your reference library.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredLibrary.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {entry.compound.name}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          <MolecularFormulaDisplay formula={entry.compound.molecularFormula} /> · MW{' '}
                          {entry.compound.molecularWeight.toFixed(2)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteFromLibrary(entry.id)}
                        aria-label={`Delete ${entry.compound.name} from library`}
                        className="text-slate-400 hover:text-rose-500 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <Structure2DViewer
                      smilesOrMolfile={entry.compound.isomericSmiles || entry.compound.canonicalSmiles}
                      compoundName={entry.compound.name}
                      compact
                      theme="light"
                      height={130}
                      idPrefix={`lib_${entry.id}`}
                    />
                    <div className="text-[11px] text-slate-500">
                      <div>
                        <strong>Project:</strong> {entry.projectName}
                      </div>
                      {entry.notes && (
                        <div className="mt-0.5">
                          <strong>Notes:</strong> {entry.notes}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectActiveCompound(entry.compound);
                        setActiveTab('overview');
                      }}
                      className="flex-1 py-1.5 rounded-lg bg-[#0b1630] text-cyan-300 text-xs font-medium hover:bg-[#102042]"
                    >
                      Open in Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectActiveCompound(entry.compound);
                        setActiveTab('compare');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Compare
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 8: SIDE-BY-SIDE COMPARISON ==================== */}
      {activeTab === 'compare' && (
        <MolecularComparisonPanel
          availableCompounds={molecularLibrary.map((e) => e.compound)}
          initialCompoundA={currentCompound}
        />
      )}

      {/* ==================== TAB 9: PROVIDERS, REFERENCES & HISTORY ==================== */}
      {activeTab === 'references' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Database className="w-4 h-4 text-cyan-500" />
              <span>Chemical Database Provider Architecture</span>
            </div>
            <div className="space-y-2.5">
              {CHEMICAL_PROVIDERS.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    <span
                      className={`font-mono text-[11px] uppercase ${
                        p.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{p.notes}</p>
                  <a
                    href={p.documentationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-cyan-400 hover:underline"
                  >
                    Official Documentation <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1529] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <History className="w-4 h-4 text-cyan-500" />
              <span>Session Exploration History</span>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">
                Compounds retrieved during this session will appear here for quick re-inspection.
              </p>
            ) : (
              <div className="space-y-1.5">
                {history.map((h) => (
                  <button
                    key={`${h.cid}-${h.viewedAt}`}
                    type="button"
                    onClick={() => handleLoadCid(h.cid)}
                    className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-500/50 flex items-center justify-between text-xs"
                  >
                    <span>
                      <strong>{h.name}</strong> · <MolecularFormulaDisplay formula={h.formula} /> (CID {h.cid})
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">{h.viewedAt}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
