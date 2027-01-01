import React, { useState } from 'react';
import {
  AlertTriangle,
  Atom,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';
import { Peak } from '../../engine/types';
import {
  AnalyticalSourceTechnique,
  EvidenceType,
  IdentificationEvidenceItem,
  MolecularCandidateSummary,
  MolecularCompoundRecord,
  PeakCompoundLink,
} from '../../engine/molecularTypes';
import { evaluateIdentificationEvidence } from '../../engine/molecularEngine';
import { Language } from '../../i18n/translations';
import { MolecularFormulaDisplay } from './MolecularFormulaDisplay';
import { Structure2DViewer } from './Structure2DViewer';

interface PeakCompoundPanelProps {
  language: Language;
  datasetId: string;
  peak: Peak;
  link: PeakCompoundLink | null;
  onSaveLink: (link: PeakCompoundLink) => void;
  onClearLink: (datasetId: string, peakId: string) => void;
  onOpenInMolecularStudio: (compound: MolecularCompoundRecord, peakId: string) => void;
  onNotify?: (variant: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const EVIDENCE_OPTIONS: {
  type: EvidenceType;
  technique: AnalyticalSourceTechnique;
  labelEn: string;
  labelAr: string;
  placeholder: string;
}[] = [
  {
    type: 'gc-ms-spectrum',
    technique: 'gc-ms',
    labelEn: 'GC-MS Mass Spectrum & Fragment Ions',
    labelAr: 'طيف كتلة GC-MS وأيونات التجزئة',
    placeholder: 'e.g., M+ 194, base peak m/z 194, fragments 109, 82, 67 (NIST score 93%)',
  },
  {
    type: 'lc-ms-accurate-mass',
    technique: 'lc-ms',
    labelEn: 'LC-MS Accurate Mass & Adduct',
    labelAr: 'الكتلة الدقيقة LC-MS والنواتج المضافة',
    placeholder: 'e.g., [M+H]+ m/z 195.0877 (Δ -0.8 ppm), isotope ratio verified',
  },
  {
    type: 'lc-ms-msms',
    technique: 'lc-ms',
    labelEn: 'LC-MS/MS Fragmentation Transition',
    labelAr: 'تجزئة LC-MS/MS المميزة',
    placeholder: 'e.g., m/z 195.09 → 138.07 (quantifier) & 110.07 (qualifier)',
  },
  {
    type: 'reference-standard',
    technique: 'chromatography-peak',
    labelEn: 'Authentic Reference Standard Co-Injection',
    labelAr: 'حقن مشترك بمعيار مرجعي موثق',
    placeholder: 'e.g., Spiked CRM standard matched RT within ±0.02 min without peak splitting',
  },
  {
    type: 'ftir-bands',
    technique: 'ftir',
    labelEn: 'FTIR Absorption Bands / Library Match',
    labelAr: 'حزم امتصاص FTIR ومطابقة المكتبة',
    placeholder: 'e.g., C=O 1754 cm⁻¹, C=O acid 1690 cm⁻¹, aromatic C=C 1605 cm⁻¹',
  },
  {
    type: 'raman-shift',
    technique: 'raman',
    labelEn: 'Raman Shift Spectral Fingerprint',
    labelAr: 'بصمة إزاحة رامان الطيفية',
    placeholder: 'e.g., Ring breathing 992 cm⁻¹, C=O 1698 cm⁻¹',
  },
  {
    type: 'uv-vis-chromophore',
    technique: 'uv-vis',
    labelEn: 'UV-Vis / PDA Absorption Maxima',
    labelAr: 'قمم الامتصاص الطيفي UV-Vis / PDA',
    placeholder: 'e.g., λmax 273 nm, spectral purity index 0.998',
  },
  {
    type: 'retention-index',
    technique: 'gc-ms',
    labelEn: 'Kovats / Linear Retention Index (RI)',
    labelAr: 'مؤشر الاحتباس الخطي (RI)',
    placeholder: 'e.g., RI = 1812 on DB-5ms (literature 1815, ΔRI = -3)',
  },
  {
    type: 'retention-time-only',
    technique: 'chromatography-peak',
    labelEn: 'Retention Time Match Only (Insufficient Alone)',
    labelAr: 'زمن الاحتباس فقط (غير كافٍ للتأكيد)',
    placeholder: 'e.g., RT 6.46 min matches historical method window (requires orthogonal confirmation)',
  },
];

export const PeakCompoundPanel: React.FC<PeakCompoundPanelProps> = ({
  language,
  datasetId,
  peak,
  link,
  onSaveLink,
  onClearLink,
  onOpenInMolecularStudio,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [loadingCid, setLoadingCid] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<MolecularCandidateSummary[]>(link?.candidates ?? []);
  const [selectedCompound, setSelectedCompound] = useState<MolecularCompoundRecord | null>(
    link?.compound ?? null
  );
  const [evidenceList, setEvidenceList] = useState<IdentificationEvidenceItem[]>(link?.evidence ?? []);
  const [evType, setEvType] = useState<EvidenceType>('gc-ms-spectrum');
  const [evSummary, setEvSummary] = useState('');
  const [userConfirmed, setUserConfirmed] = useState<boolean>(link?.userConfirmed ?? false);
  const [searchError, setSearchError] = useState<string | null>(null);

  React.useEffect(() => {
    setCandidates(link?.candidates ?? []);
    setSelectedCompound(link?.compound ?? null);
    setEvidenceList(link?.evidence ?? []);
    setUserConfirmed(link?.userConfirmed ?? false);
    setSearchError(null);
  }, [datasetId, peak.id, link]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await apiFetch(`/api/molecules/search?q=${encodeURIComponent(query.trim())}&limit=6`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Database lookup failed.');
      setCandidates(data.candidates ?? []);
      if ((data.candidates ?? []).length === 0) {
        setSearchError(
          isAr ? 'لم يتم العثور على مركبات مطابقة في PubChem.' : 'No matching compound records found in PubChem.'
        );
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search error.');
    } finally {
      setSearching(false);
    }
  };

  const handleSelectCandidate = async (cand: MolecularCandidateSummary) => {
    setLoadingCid(cand.cid);
    setSearchError(null);
    try {
      const res = await apiFetch(`/api/molecules/compound/${cand.cid}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load compound record.');
      setSelectedCompound(data.compound);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to load compound.');
    } finally {
      setLoadingCid(null);
    }
  };

  const handleAddEvidence = () => {
    if (!evSummary.trim()) return;
    const meta = EVIDENCE_OPTIONS.find((o) => o.type === evType) ?? EVIDENCE_OPTIONS[0];
    const nextItem: IdentificationEvidenceItem = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: evType,
      technique: meta.technique,
      summary: evSummary.trim(),
      recordedAt: new Date().toISOString(),
    };
    setEvidenceList((prev) => [...prev, nextItem]);
    setEvSummary('');
  };

  const handleCommitLink = () => {
    if (!selectedCompound) return;
    const evalRes = evaluateIdentificationEvidence(evidenceList, userConfirmed);
    const nextLink: PeakCompoundLink = {
      datasetId,
      peakId: peak.id,
      status: evalRes.status,
      compound: selectedCompound,
      candidates,
      evidence: evidenceList,
      confidenceScore: evalRes.confidenceScore,
      confidenceLabel: evalRes.confidenceLabel,
      rationale: evalRes.rationale,
      limitations: evalRes.limitations,
      userConfirmed,
      assignedBy: 'Analyst (Manual Confirmed Assignment)',
      assignedAt: new Date().toISOString(),
    };
    onSaveLink(nextLink);
    setDrawerOpen(false);
    onNotify?.(
      'success',
      isAr ? `تم ربط القمة ${peak.id} بالمركب ${selectedCompound.name}` : `Linked ${peak.id} to ${selectedCompound.name}`,
      evalRes.confidenceLabel
    );
  };

  const activeStatus = link?.status ?? 'unknown';
  const statusStyles =
    activeStatus === 'confirmed'
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70'
      : activeStatus === 'tentative'
        ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70'
        : 'text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700';

  const previewEval = evaluateIdentificationEvidence(evidenceList, userConfirmed);

  return (
    <div
      className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
      data-testid="peak-compound-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {isAr ? 'الذكاء الجزيئي المرتبط بالقمة' : 'Peak-to-Compound Intelligence'}
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isAr
              ? 'القمة ← الدليل التحليلي ← المركب المرشح ← البنية الجزيئية'
              : 'Peak → Analytical Evidence → Candidate → Structure'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
        >
          <Atom className="w-3.5 h-3.5" />
          {drawerOpen
            ? isAr
              ? 'إغلاق'
              : 'Close'
            : link?.compound
              ? isAr
                ? 'تعديل الهوية'
                : 'Update Identity'
              : isAr
                ? 'تحديد المركب'
                : 'Identify Compound'}
        </button>
      </div>

      {/* Current Peak Identification Status Banner */}
      {!link?.compound ? (
        <div
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3 text-xs space-y-1.5"
          data-testid="peak-unknown-state"
        >
          <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
            <HelpCircle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              {isAr
                ? 'مركب مجهول — يتطلب تحديداً تحليلياً'
                : 'Unknown Compound — Identification Required'}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr
              ? `القمة ${peak.id} (RT ${peak.retentionTime.toFixed(3)} دقيقة، مساحة ${peak.area.toFixed(2)}) لا تحمل دليلاً طيفياً أو معياراً مرجعياً بعد. لا يتم تعيين أي بنية عشوائية بناءً على زمن الاحتباس وحده.`
              : `Peak ${peak.id} (RT ${peak.retentionTime.toFixed(3)} min, Area ${peak.area.toFixed(2)}, Height ${peak.height.toFixed(2)}) has no linked spectral or standard evidence yet. ChromAI never assigns a compound solely from retention time.`}
          </p>
        </div>
      ) : (
        <div className={`rounded-lg border p-3 space-y-2.5 text-xs ${statusStyles}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                {activeStatus === 'confirmed' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span>{link.compound.name}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-2 flex-wrap">
                <MolecularFormulaDisplay formula={link.compound.molecularFormula} className="font-semibold" />
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">MW {link.compound.molecularWeight.toFixed(2)}</span>
                {link.compound.exactMass && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Exact {link.compound.exactMass.toFixed(4)}</span>
                  </>
                )}
              </div>
            </div>
            <span className="font-mono tabular-nums text-[11px] font-semibold uppercase whitespace-nowrap">
              {link.status} · {link.confidenceScore}%
            </span>
          </div>

          <div className="text-[11px] text-slate-600 dark:text-slate-300">
            <div>
              <strong>{isAr ? 'مستوى الثقة:' : 'Confidence:'}</strong> {link.confidenceLabel}
            </div>
            <div>
              <strong>{isAr ? 'المصدر:' : 'Source:'}</strong> {link.compound.providerName} (CID {link.compound.cid})
            </div>
            {link.evidence.length > 0 && (
              <div className="mt-1 space-y-0.5">
                <strong>{isAr ? 'الأدلة المرتبطة:' : 'Attached Evidence:'}</strong>
                {link.evidence.map((ev) => (
                  <div key={ev.id} className="text-[11px] pl-2">
                    • [{ev.technique.toUpperCase()}] {ev.summary}
                  </div>
                ))}
              </div>
            )}
          </div>

          <Structure2DViewer
            smilesOrMolfile={link.compound.isomericSmiles || link.compound.canonicalSmiles}
            compoundName={link.compound.name}
            compact
            theme="light"
            height={145}
            idPrefix={`peak2d_${peak.id}`}
          />

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onOpenInMolecularStudio(link.compound!, peak.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b1630] text-cyan-300 hover:bg-[#102044] text-xs font-medium transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {isAr ? 'استكشف في الاستوديو ثلاثي الأبعاد' : 'Explore in 3D Studio'}
            </button>
            <button
              type="button"
              onClick={() => onClearLink(datasetId, peak.id)}
              aria-label={`Remove compound link from ${peak.id}`}
              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-600 transition-colors"
              title="Unlink compound"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Interactive Assignment & Evidence Workflow Drawer */}
      {drawerOpen && (
        <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-white dark:bg-slate-950 p-3.5 space-y-3 text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {isAr
              ? `1. البحث عن مركب مرشح للقمة ${peak.id}`
              : `1. Search Candidate Compound for ${peak.id}`}
          </div>

          <form onSubmit={handleSearch} className="flex gap-1.5">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isAr ? 'اسم المركب، CAS، الصيغة، أو SMILES...' : 'Name, CAS, Formula, SMILES, or InChIKey...'
              }
              aria-label="Search chemical database for peak"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-medium hover:bg-sky-700 disabled:opacity-60 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              {isAr ? 'بحث' : 'Search'}
            </button>
          </form>

          {searchError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{searchError}</p>}

          {candidates.length > 0 && (
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {candidates.map((cand) => {
                const isSelected = selectedCompound?.cid === cand.cid;
                return (
                  <button
                    key={cand.cid}
                    type="button"
                    onClick={() => handleSelectCandidate(cand)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {cand.name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {cand.molecularFormula} · MW {cand.molecularWeight.toFixed(2)} · CID {cand.cid}
                      </div>
                    </div>
                    {loadingCid === cand.cid ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
                    ) : (
                      <span className="text-[11px] text-sky-600 font-medium shrink-0">
                        {isSelected ? 'Selected' : 'Select'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Step 2: Attach Analytical Identification Evidence */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {isAr ? '2. توثيق الدليل التحليلي (إلزامي للتأكيد)' : '2. Document Analytical Evidence'}
            </div>
            <select
              aria-label="Evidence technique"
              value={evType}
              onChange={(e) => setEvType(e.target.value as EvidenceType)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
            >
              {EVIDENCE_OPTIONS.map((opt) => (
                <option key={opt.type} value={opt.type}>
                  {isAr ? opt.labelAr : opt.labelEn}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={evSummary}
                onChange={(e) => setEvSummary(e.target.value)}
                placeholder={EVIDENCE_OPTIONS.find((o) => o.type === evType)?.placeholder}
                aria-label="Analytical evidence details"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
              />
              <button
                type="button"
                onClick={handleAddEvidence}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>

            {evidenceList.length > 0 && (
              <div className="space-y-1">
                {evidenceList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <span className="truncate text-[11px]">
                      <strong>{item.technique.toUpperCase()}:</strong> {item.summary}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEvidenceList((prev) => prev.filter((x) => x.id !== item.id))}
                      aria-label="Remove evidence item"
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 text-[11px] text-slate-600 dark:text-slate-300">
              <div>
                <strong>Status Preview:</strong> {previewEval.status.toUpperCase()} ({previewEval.confidenceScore}%) —{' '}
                {previewEval.confidenceLabel}
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5">{previewEval.limitations}</div>
            </div>
          </div>

          {/* Step 3: Explicit User Confirmation */}
          <label className="flex items-start gap-2 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={userConfirmed}
              onChange={(e) => setUserConfirmed(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span className="text-[11px] text-slate-700 dark:text-slate-300">
              {isAr
                ? 'أؤكد كمختص تحليلي مراجعة الدليل المرتبط وأعي أن زمن الاحتباس وحده لا يكفي للتأكيد القاطع.'
                : 'I confirm as an analyst that I have reviewed the attached evidence and understand retention time alone cannot confirm identity.'}
            </span>
          </label>

          <button
            type="button"
            disabled={!selectedCompound}
            onClick={handleCommitLink}
            className="w-full py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            {selectedCompound
              ? isAr
                ? `حفظ ربط المركب (${selectedCompound.name}) بالقمة ${peak.id}`
                : `Save Compound Link (${selectedCompound.name}) to ${peak.id}`
              : isAr
                ? 'اختر مركباً أولاً'
                : 'Select a Candidate Compound First'}
          </button>
        </div>
      )}
    </div>
  );
};
