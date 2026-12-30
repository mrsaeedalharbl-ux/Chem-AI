import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  Package,
  Plus,
  QrCode,
  ShieldAlert,
} from 'lucide-react';
import {
  buildDeterministicQrMatrix,
  ElnEntryRecord,
  evaluateWorkflowAutomation,
  LabWorkspaceState,
  LimsSampleRecord,
  ReagentRecord,
  ReferenceStandardRecord,
  SampleWorkflowStatus,
  WorkflowNotificationItem,
} from '../engine/labOpsEngine';
import { Language, NavSection } from '../i18n/translations';

// ============================================================================
// MODULE 7: LIGHTWEIGHT LIMS & ELECTRONIC LAB NOTEBOOK (ELN)
// ============================================================================

interface LabManagementViewProps {
  language: Language;
  labState: LabWorkspaceState;
  onUpdateLabState: (next: LabWorkspaceState) => void;
  activeDatasetName: string;
  onNotify?: (variant: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

const SAMPLE_STATUSES: SampleWorkflowStatus[] = [
  'Received',
  'In Preparation',
  'Queued for Analysis',
  'Analyzed',
  'Pending Review',
  'Completed',
];

export const LabManagementView: React.FC<LabManagementViewProps> = ({
  language,
  labState,
  onUpdateLabState,
  activeDatasetName,
  onNotify,
}) => {
  const isAr = language === 'ar';
  const [tab, setTab] = useState<'samples' | 'reagents' | 'standards' | 'eln'>('samples');
  const [selectedQrSampleId, setSelectedQrSampleId] = useState<string>(labState.samples[0]?.id ?? '');

  // New Sample Form
  const [sName, setSName] = useState('');
  const [sType, setSType] = useState('Finished Product Assay');
  const [sMatrix, setSMatrix] = useState('');
  const [sAnalyst, setSAnalyst] = useState('');
  const [sLocation, setSLocation] = useState('');

  // New Reagent Form
  const [rName, setRName] = useState('');
  const [rCas, setRCas] = useState('');
  const [rLot, setRLot] = useState('');
  const [rExpiry, setRExpiry] = useState('2027-12-31');
  const [rHazard, setRHazard] = useState('');

  // New Standard Form
  const [stName, setStName] = useState('');
  const [stCert, setStCert] = useState('');
  const [stPurity, setStPurity] = useState('99.5');
  const [stExpiry, setStExpiry] = useState('2027-12-31');

  // New ELN Form
  const [eTitle, setETitle] = useState('');
  const [eAuthor, setEAuthor] = useState('Analytical Chemist');
  const [eProcedure, setEProcedure] = useState('');
  const [eObs, setEObs] = useState('');

  const qrSample =
    labState.samples.find((s) => s.id === selectedQrSampleId) ?? labState.samples[0] ?? null;

  const qrMatrix = useMemo(
    () => (qrSample ? buildDeterministicQrMatrix(qrSample.sampleCode, 15) : []),
    [qrSample]
  );

  const handleAddSample = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim()) return;
    const num = String(100 + labState.samples.length + 1).padStart(4, '0');
    const next: LimsSampleRecord = {
      id: `smp-${Date.now()}`,
      sampleCode: `LAB-2026-${num}`,
      name: sName.trim(),
      sampleType: sType.trim() || 'Analytical Sample',
      matrix: sMatrix.trim(),
      collectionDate: new Date().toISOString().slice(0, 10),
      receivedDate: new Date().toISOString().slice(0, 10),
      analyst: sAnalyst.trim(),
      status: 'Received',
      storageLocation: sLocation.trim(),
      isSynthetic: false,
    };
    onUpdateLabState({ ...labState, samples: [next, ...labState.samples] });
    setSelectedQrSampleId(next.id);
    setSName('');
    setSMatrix('');
    setSAnalyst('');
    setSLocation('');
    onNotify?.('success', isAr ? 'تم تسجيل العينة' : 'Sample Registered', next.sampleCode);
  };

  const handleUpdateSampleStatus = (id: string, status: SampleWorkflowStatus) => {
    onUpdateLabState({
      ...labState,
      samples: labState.samples.map((s) => (s.id === id ? { ...s, status } : s)),
    });
  };

  const handleAddReagent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim()) return;
    const next: ReagentRecord = {
      id: `reag-${Date.now()}`,
      name: rName.trim(),
      casNumber: rCas.trim() || 'N/A',
      lotNumber: rLot.trim() || `LOT-${Date.now().toString().slice(-4)}`,
      supplier: 'Lab Stock',
      expirationDate: rExpiry,
      storageRequirements: 'Standard Chemical Storage',
      safetyHazard: rHazard.trim() || 'Consult SDS prior to handling',
      quantity: '1 unit',
      isSynthetic: false,
    };
    onUpdateLabState({ ...labState, reagents: [next, ...labState.reagents] });
    setRName('');
    setRCas('');
    setRLot('');
    setRHazard('');
    onNotify?.('success', isAr ? 'تمت إضافة الكاشف' : 'Reagent Logged', next.name);
  };

  const handleAddStandard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stName.trim()) return;
    const next: ReferenceStandardRecord = {
      id: `std-${Date.now()}`,
      name: stName.trim(),
      isCrm: true,
      certificateId: stCert.trim() || `COA-${Date.now().toString().slice(-4)}`,
      purityPercent: Number(stPurity) || 99.0,
      lotNumber: `STD-${Date.now().toString().slice(-4)}`,
      expirationDate: stExpiry,
      traceability: 'Verified Certificate of Analysis (CoA)',
      storageLocation: 'Standards Cabinet',
      isSynthetic: false,
    };
    onUpdateLabState({ ...labState, standards: [next, ...labState.standards] });
    setStName('');
    setStCert('');
    onNotify?.('success', isAr ? 'تم تسجيل المعيار القياسي' : 'Reference Standard Added', next.name);
  };

  const handleAddEln = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eTitle.trim()) return;
    const now = new Date().toISOString();
    const next: ElnEntryRecord = {
      id: `eln-${Date.now()}`,
      title: eTitle.trim(),
      author: eAuthor.trim() || 'Analytical Chemist',
      createdAt: now,
      updatedAt: now,
      procedure: eProcedure.trim(),
      observations: eObs.trim(),
      linkedSampleCodes: qrSample ? [qrSample.sampleCode] : [],
      linkedDatasetName: activeDatasetName,
      attachments: [],
      status: 'Draft',
      isSynthetic: false,
    };
    onUpdateLabState({ ...labState, elnEntries: [next, ...labState.elnEntries] });
    setETitle('');
    setEProcedure('');
    setEObs('');
    onNotify?.('success', isAr ? 'تم حفظ قيد الدفتر المخبري' : 'ELN Entry Saved', next.title);
  };

  const handleUpdateElnStatus = (id: string, status: ElnEntryRecord['status']) => {
    onUpdateLabState({
      ...labState,
      elnEntries: labState.elnEntries.map((e) =>
        e.id === id ? { ...e, status, updatedAt: new Date().toISOString() } : e
      ),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {isAr
              ? 'إدارة المختبر والدفتر الإلكتروني (Lightweight LIMS & ELN)'
              : 'Lightweight LIMS & Electronic Lab Notebook (ELN)'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? 'تتبع العينات برموز QR، سجل الكواشف والمحاليل، المعايير المرجعية (CRMs)، وقيود الدفتر المخبري المرتبطة بالتحليلات.'
              : 'Track analytical samples with deterministic QR labels, reagent inventory & expiration, CRM reference standards, and linked ELN notebook records.'}
          </p>
        </div>

        <div className="inline-flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 text-xs">
          {[
            { id: 'samples', label: isAr ? 'العينات وQR' : `Samples (${labState.samples.length})` },
            { id: 'reagents', label: isAr ? 'الكواشف' : `Reagents (${labState.reagents.length})` },
            { id: 'standards', label: isAr ? 'المعايير CRMs' : `Standards (${labState.standards.length})` },
            { id: 'eln', label: isAr ? 'الدفتر المخبري ELN' : `ELN (${labState.elnEntries.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-3 py-1.5 rounded font-medium whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Explicit Non-Certified Lightweight LIMS Disclaimer */}
      <div className="px-4 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
        <ClipboardList className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
        <span>
          {isAr
            ? 'تنويه تنظيمي: نظام LIMS/ELN خفيف للتنظيم البحثي والمخبري فقط، وليس نظاماً معتمداً وفق 21 CFR Part 11 أو GMP/GLP.'
            : 'Scope Notice: Lightweight laboratory organization & research notebook tool only — not a validated 21 CFR Part 11, GMP/GLP, or ISO/IEC 17025 certified enterprise LIMS.'}
        </span>
      </div>

      {/* SAMPLES TAB */}
      {tab === 'samples' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-50">
              Registered Analytical Samples
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 text-start">Code</th>
                    <th className="px-3 py-2 text-start">Sample & Matrix</th>
                    <th className="px-3 py-2 text-start">Analyst</th>
                    <th className="px-3 py-2 text-start">Workflow Status</th>
                    <th className="px-3 py-2 text-end">QR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {labState.samples.map((s) => (
                    <tr
                      key={s.id}
                      className={
                        qrSample?.id === s.id ? 'bg-blue-50/40 dark:bg-blue-950/20' : undefined
                      }
                    >
                      <td className="px-3 py-2.5 font-mono font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        {s.sampleCode}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{s.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.matrix || 'Missing matrix'} · {s.storageLocation || 'No location'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                        {s.analyst || <span className="text-amber-600">Unassigned</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Status for ${s.sampleCode}`}
                          value={s.status}
                          onChange={(e) =>
                            handleUpdateSampleStatus(s.id, e.target.value as SampleWorkflowStatus)
                          }
                          className="px-2 py-1 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        >
                          {SAMPLE_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5 text-end">
                        <button
                          type="button"
                          onClick={() => setSelectedQrSampleId(s.id)}
                          className="p-1 text-slate-500 hover:text-blue-700 dark:hover:text-blue-400"
                          title="Inspect QR Label"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="xl:col-span-4 space-y-5">
            {/* Deterministic Sample QR Label */}
            {qrSample && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex items-center gap-4">
                <svg
                  viewBox="0 0 15 15"
                  className="w-24 h-24 shrink-0 bg-white p-1.5 rounded border border-slate-300"
                  aria-label={`QR Code for ${qrSample.sampleCode}`}
                >
                  {qrMatrix.map((row, r) =>
                    row.map((on, c) =>
                      on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null
                    )
                  )}
                </svg>
                <div className="min-w-0 text-xs space-y-1">
                  <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {qrSample.sampleCode}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 truncate">{qrSample.name}</div>
                  <div className="text-[11px] text-slate-500">
                    Received: {qrSample.receivedDate} · {qrSample.storageLocation || 'Storage TBD'}
                  </div>
                  <div className="text-[11px] font-mono text-blue-700 dark:text-blue-400">
                    Status: {qrSample.status}
                  </div>
                </div>
              </div>
            )}

            {/* Add Sample Form */}
            <form
              onSubmit={handleAddSample}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Register New Sample
              </h3>
              <input
                type="text"
                required
                placeholder="Sample Name (e.g. River Water Site A)"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Sample Type"
                  value={sType}
                  onChange={(e) => setSType(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
                <input
                  type="text"
                  placeholder="Matrix (e.g. MeOH/H2O)"
                  value={sMatrix}
                  onChange={(e) => setSMatrix(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Assigned Analyst"
                  value={sAnalyst}
                  onChange={(e) => setSAnalyst(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
                <input
                  type="text"
                  placeholder="Storage Location"
                  value={sLocation}
                  onChange={(e) => setSLocation(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" /> Register Sample & Generate QR
              </button>
            </form>
          </div>
        </div>
      )}

      {/* REAGENTS TAB */}
      {tab === 'reagents' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold flex items-center gap-1.5">
              <Package className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Reagent & Solvent Inventory
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 text-start">Reagent & Hazard (SDS)</th>
                    <th className="px-3 py-2 text-start">CAS / Lot</th>
                    <th className="px-3 py-2 text-start">Storage</th>
                    <th className="px-3 py-2 text-end">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {labState.reagents.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{r.name}</div>
                        <div className="text-[11px] text-amber-700 dark:text-amber-400">{r.safetyHazard}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        <div>CAS {r.casNumber}</div>
                        <div>Lot {r.lotNumber}</div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        <div>{r.storageRequirements}</div>
                        <div className="font-mono text-[11px]">{r.quantity}</div>
                      </td>
                      <td className="px-3 py-2.5 text-end font-mono whitespace-nowrap">{r.expirationDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleAddReagent}
            className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs h-fit"
          >
            <h3 className="text-sm font-semibold">Add Reagent / Solvent</h3>
            <input
              type="text"
              required
              placeholder="Reagent Name"
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="CAS Number"
                value={rCas}
                onChange={(e) => setRCas(e.target.value)}
                className="px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <input
                type="text"
                placeholder="Lot #"
                value={rLot}
                onChange={(e) => setRLot(e.target.value)}
                className="px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <input
              type="date"
              value={rExpiry}
              onChange={(e) => setRExpiry(e.target.value)}
              className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <input
              type="text"
              placeholder="SDS Hazard Note (e.g. Flammable H225)"
              value={rHazard}
              onChange={(e) => setRHazard(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" /> Add Reagent
            </button>
          </form>
        </div>
      )}

      {/* REFERENCE STANDARDS / CRMs TAB */}
      {tab === 'standards' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Certified Reference Materials (CRMs) & Analytical Standards
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 text-start">Reference Standard</th>
                    <th className="px-3 py-2 text-start">CoA & Traceability</th>
                    <th className="px-3 py-2 text-end">Purity %</th>
                    <th className="px-3 py-2 text-end">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {labState.standards.map((st) => (
                    <tr key={st.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{st.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Lot {st.lotNumber} · {st.storageLocation}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        <div className="font-mono">{st.certificateId}</div>
                        <div className="text-[11px]">{st.traceability}</div>
                      </td>
                      <td className="px-3 py-2.5 text-end font-mono tabular-nums">
                        {st.purityPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-end font-mono whitespace-nowrap">{st.expirationDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleAddStandard}
            className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs h-fit"
          >
            <h3 className="text-sm font-semibold">Add Reference Standard / CRM</h3>
            <input
              type="text"
              required
              placeholder="Standard Name"
              value={stName}
              onChange={(e) => setStName(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="CoA / Certificate ID"
                value={stCert}
                onChange={(e) => setStCert(e.target.value)}
                className="px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <input
                type="number"
                step="0.1"
                placeholder="Purity %"
                value={stPurity}
                onChange={(e) => setStPurity(e.target.value)}
                className="px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <input
              type="date"
              value={stExpiry}
              onChange={(e) => setStExpiry(e.target.value)}
              className="w-full px-2.5 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" /> Add Standard
            </button>
          </form>
        </div>
      )}

      {/* ELECTRONIC LAB NOTEBOOK (ELN) TAB */}
      {tab === 'eln' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 space-y-4">
            {labState.elnEntries.map((entry) => (
              <div
                key={entry.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      {entry.title}
                    </h3>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Author: {entry.author} · Updated {new Date(entry.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <select
                    aria-label={`ELN status for ${entry.title}`}
                    value={entry.status}
                    onChange={(e) =>
                      handleUpdateElnStatus(entry.id, e.target.value as ElnEntryRecord['status'])
                    }
                    className="px-2 py-1 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Submitted for Review">Submitted for Review</option>
                    <option value="Reviewed">Reviewed</option>
                  </select>
                </div>
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Procedure: </span>
                  <span className="text-slate-600 dark:text-slate-400">{entry.procedure}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Observations: </span>
                  <span className="text-slate-600 dark:text-slate-400">{entry.observations}</span>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-500 pt-1">
                  {entry.linkedSampleCodes.length > 0 && (
                    <span>Samples: {entry.linkedSampleCodes.join(', ')}</span>
                  )}
                  {entry.linkedDatasetName && <span>Run: {entry.linkedDatasetName}</span>}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddEln}
            className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs h-fit"
          >
            <h3 className="text-sm font-semibold">New Electronic Lab Notebook Entry</h3>
            <input
              type="text"
              required
              placeholder="Experiment Title"
              value={eTitle}
              onChange={(e) => setETitle(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <input
              type="text"
              placeholder="Author Name"
              value={eAuthor}
              onChange={(e) => setEAuthor(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <textarea
              rows={3}
              required
              placeholder="Experimental Procedure & Sample Prep Steps..."
              value={eProcedure}
              onChange={(e) => setEProcedure(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <textarea
              rows={3}
              placeholder="Observed Results, Deviations & Next Actions..."
              value={eObs}
              onChange={(e) => setEObs(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            />
            <div className="text-[11px] font-mono text-slate-500">
              Auto-links active run: {activeDatasetName}
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" /> Save Timestamped ELN Entry
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 12: CONFIGURABLE WORKFLOW AUTOMATION
// ============================================================================

interface WorkflowAutomationViewProps {
  language: Language;
  labState: LabWorkspaceState;
  onUpdateLabState: (next: LabWorkspaceState) => void;
  qcOutOfControlCount: number;
  savedHistoryCount: number;
  activePeakCount: number;
  onNavigate: (nav: NavSection) => void;
}

export const WorkflowAutomationView: React.FC<WorkflowAutomationViewProps> = ({
  language,
  labState,
  onUpdateLabState,
  qcOutOfControlCount,
  savedHistoryCount,
  activePeakCount,
  onNavigate,
}) => {
  const isAr = language === 'ar';

  const notifications: WorkflowNotificationItem[] = useMemo(
    () =>
      evaluateWorkflowAutomation({
        labState,
        qcOutOfControlCount,
        savedHistoryCount,
        activePeakCount,
      }),
    [labState, qcOutOfControlCount, savedHistoryCount, activePeakCount]
  );

  const toggleRule = (id: string) => {
    onUpdateLabState({
      ...labState,
      workflowRules: labState.workflowRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    });
  };

  const updateRuleDays = (id: string, days: number) => {
    onUpdateLabState({
      ...labState,
      workflowRules: labState.workflowRules.map((r) =>
        r.id === id ? { ...r, thresholdDays: Math.max(1, days) } : r
      ),
    });
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
          {isAr
            ? 'أتمتة سير العمل المخبري (Workflow Automation)'
            : 'Laboratory Workflow Automation & Review Queue'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? 'قواعد قابلة للتخصيص والمراجعة البشرية لتنبيهات انتهاء الصلاحية، معايرة الأجهزة، نقص البيانات، وحالات ضبط الجودة.'
            : 'Transparent, analyst-configurable monitoring rules for expiring standards/reagents, instrument calibration, incomplete sample metadata, pending ELN reviews, and QC exceptions.'}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Live Reviewable Queue */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Active Actionable Queue ({notifications.length})
            </h2>
            <span className="text-[11px] text-slate-500">Human review required — no silent auto-actions</span>
          </div>

          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-emerald-700 dark:text-emerald-400 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>All enabled workflow checks are currently clear.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="px-4 py-3.5 flex items-start justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {n.severity === 'action-required' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    ) : n.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-700 dark:text-blue-400" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</div>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.details}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(n.targetNav as NavSection)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0"
                  >
                    Review <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Configurable Rules */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            Configurable Automation Rules
          </h2>
          <div className="space-y-3">
            {labState.workflowRules.map((rule) => (
              <div
                key={rule.id}
                className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => toggleRule(rule.id)}
                      className="mt-0.5 accent-blue-700"
                    />
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{rule.name}</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{rule.description}</p>
                    </div>
                  </label>
                </div>
                {typeof rule.thresholdDays === 'number' && (
                  <div className="flex items-center gap-2 ps-5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Alert window:</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={rule.thresholdDays}
                      onChange={(e) => updateRuleDays(rule.id, Number(e.target.value) || 30)}
                      className="w-16 px-2 py-0.5 font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <span>days prior</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
