import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  FolderOpen,
  Play,
  Search,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AuditEntry,
  InstrumentProfile,
  RawChromatogram,
  SampleRole,
  SavedAnalysisRecord,
  ValidationTestResult,
} from '../engine/types';
import { Language, TRANSLATIONS } from '../i18n/translations';

interface HistoryValidationViewProps {
  language: Language;
  datasets: RawChromatogram[];
  instruments: InstrumentProfile[];
  savedHistory: SavedAnalysisRecord[];
  activeAuditLog: AuditEntry[];
  validationResults: ValidationTestResult[];
  onSelectDataset: (id: string) => void;
  onDuplicateDataset: (id: string) => void;
  onUpdateDatasetMetadata: (
    id: string,
    patch: { name: string; sampleRole: SampleRole; columnLengthCm: number; instrumentId: string; detectorId: string }
  ) => void;
  onLoadRecord: (record: SavedAnalysisRecord) => void;
  onDuplicateRecord: (record: SavedAnalysisRecord) => void;
  onDeleteRecord: (id: string) => void;
  onRunValidation: () => void;
}

export const HistoryValidationView: React.FC<HistoryValidationViewProps> = ({
  language,
  datasets,
  instruments,
  savedHistory,
  activeAuditLog,
  validationResults,
  onSelectDataset,
  onDuplicateDataset,
  onUpdateDatasetMetadata,
  onLoadRecord,
  onDuplicateRecord,
  onDeleteRecord,
  onRunValidation,
}) => {
  const t = TRANSLATIONS[language];
  const passedCount = validationResults.filter((v) => v.passed).length;

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | SampleRole>('all');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Metadata editing state (strictly updates metadata without mutating immutable raw times/signals)
  const [editingDatasetId, setEditingDatasetId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<SampleRole>('sample');
  const [editColumnCm, setEditColumnCm] = useState<number>(30);
  const [editInstrumentId, setEditInstrumentId] = useState<string>('');
  const [editDetectorId, setEditDetectorId] = useState<string>('');

  const openEditMetadata = (ds: RawChromatogram) => {
    setEditingDatasetId(ds.id);
    setEditName(ds.name);
    setEditRole(ds.sampleRole);
    setEditColumnCm(ds.columnLengthCm);
    setEditInstrumentId(ds.instrumentId);
    setEditDetectorId(ds.detectorId);
  };

  const handleSaveMetadata = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDatasetId || !editName.trim()) return;
    onUpdateDatasetMetadata(editingDatasetId, {
      name: editName.trim(),
      sampleRole: editRole,
      columnLengthCm: Math.max(1, Number(editColumnCm) || 30),
      instrumentId: editInstrumentId,
      detectorId: editDetectorId,
    });
    setEditingDatasetId(null);
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredDatasets = useMemo(() => {
    return datasets.filter((ds) => {
      if (roleFilter !== 'all' && ds.sampleRole !== roleFilter) return false;
      if (!q) return true;
      return (
        ds.name.toLowerCase().includes(q) ||
        ds.technique.toLowerCase().includes(q) ||
        ds.sourceFormat.toLowerCase().includes(q)
      );
    });
  }, [datasets, roleFilter, q]);

  const filteredSaved = useMemo(() => {
    return savedHistory.filter((rec) => {
      if (roleFilter !== 'all' && rec.raw.sampleRole !== roleFilter) return false;
      if (!q) return true;
      return (
        rec.name.toLowerCase().includes(q) ||
        rec.raw.technique.toLowerCase().includes(q) ||
        rec.raw.name.toLowerCase().includes(q)
      );
    });
  }, [savedHistory, roleFilter, q]);

  const selectedEditInst = instruments.find((i) => i.id === editInstrumentId) ?? instruments[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar'
              ? 'إدارة البيانات، سجل التحليلات والتحقق العلمي'
              : 'Data Management, Analysis History & Verification'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {language === 'ar'
              ? 'بحث وتصفية، نسخ التحليلات، تعديل البيانات الوصفية مع حفظ الإشارة الخام دون تعديل، وسجل تدقيق كامل.'
              : 'Search, filter, duplicate runs, and edit sample metadata while keeping raw detector arrays strictly immutable.'}
          </p>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'ar' ? 'بحث بالاسم أو التقنية...' : 'Search name, GC, HPLC...'}
              aria-label="Search analyses"
              className="ps-8 pe-3 py-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>
          <select
            aria-label="Filter by sample role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | SampleRole)}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
          >
            <option value="all">{language === 'ar' ? 'جميع الأدوار' : 'All Roles'}</option>
            <option value="sample">Sample</option>
            <option value="standard">Standard</option>
            <option value="blank">Blank</option>
            <option value="qc">QC</option>
          </select>
        </div>
      </div>

      {/* Metadata Editor Panel (Non-Destructive) */}
      {editingDatasetId && (
        <form
          onSubmit={handleSaveMetadata}
          className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <div className="font-semibold text-blue-950 dark:text-blue-200">
              {language === 'ar'
                ? 'تعديل البيانات الوصفية للعينة (تبقى مصفوفات الإشارة الخام محفوظة دون تغيير)'
                : 'Edit Sample Metadata (Immutable Raw Signal Arrays Preserved)'}
            </div>
            <button
              type="button"
              onClick={() => setEditingDatasetId(null)}
              className="p-1 text-slate-500 hover:text-slate-900"
              aria-label="Close metadata editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label htmlFor="meta-name" className="block text-slate-600 dark:text-slate-300 mb-1">
                {language === 'ar' ? 'اسم العينة' : 'Sample Name'}
              </label>
              <input
                id="meta-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
            </div>
            <div>
              <label htmlFor="meta-role" className="block text-slate-600 dark:text-slate-300 mb-1">
                {language === 'ar' ? 'الدور' : 'Role'}
              </label>
              <select
                id="meta-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as SampleRole)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              >
                <option value="sample">Sample</option>
                <option value="standard">Standard</option>
                <option value="blank">Blank</option>
                <option value="qc">QC</option>
              </select>
            </div>
            <div>
              <label htmlFor="meta-inst" className="block text-slate-600 dark:text-slate-300 mb-1">
                {language === 'ar' ? 'الجهاز' : 'Instrument'}
              </label>
              <select
                id="meta-inst"
                value={editInstrumentId}
                onChange={(e) => {
                  const nextInst = instruments.find((i) => i.id === e.target.value);
                  setEditInstrumentId(e.target.value);
                  if (nextInst && nextInst.detectors[0]) {
                    setEditDetectorId(nextInst.detectors[0].id);
                  }
                }}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              >
                {instruments.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.manufacturer} {inst.model}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="meta-det" className="block text-slate-600 dark:text-slate-300 mb-1">
                  {language === 'ar' ? 'الكاشف' : 'Detector'}
                </label>
                <select
                  id="meta-det"
                  value={editDetectorId}
                  onChange={(e) => setEditDetectorId(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  {selectedEditInst.detectors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="meta-col" className="block text-slate-600 dark:text-slate-300 mb-1">
                  Col (cm)
                </label>
                <input
                  id="meta-col"
                  type="number"
                  min={1}
                  value={editColumnCm}
                  onChange={(e) => setEditColumnCm(Number(e.target.value))}
                  className="w-full px-2 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingDatasetId(null)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
            >
              {language === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded font-medium"
            >
              <Check className="w-3.5 h-3.5" />
              {language === 'ar' ? 'حفظ البيانات الوصفية' : 'Save Metadata'}
            </button>
          </div>
        </form>
      )}

      {/* Workspace Datasets Management (Duplicate, Edit Metadata, Open) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            {language === 'ar' ? 'مجموعات البيانات المحملة في الجلسة' : 'Workspace Chromatogram Library'}
          </h2>
          <span className="text-xs font-mono text-slate-500">
            {filteredDatasets.length} / {datasets.length} runs
          </span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
          {filteredDatasets.map((ds) => (
            <div
              key={ds.id}
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs"
            >
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{ds.name}</div>
                <div className="text-[11px] font-mono text-slate-500">
                  {ds.sampleRole.toUpperCase()} · {ds.technique} · {ds.times.length} raw pts · L={ds.columnLengthCm} cm
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditMetadata(ds)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Edit3 className="w-3 h-3" />
                  {language === 'ar' ? 'تعديل' : 'Metadata'}
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateDataset(ds.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3 h-3" />
                  {language === 'ar' ? 'نسخ' : 'Duplicate'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectDataset(ds.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40"
                >
                  <FolderOpen className="w-3 h-3" />
                  {language === 'ar' ? 'فتح' : 'Open'}
                </button>
              </div>
            </div>
          ))}
          {filteredDatasets.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              {language === 'ar' ? 'لا توجد نتائج مطابقة للبحث.' : 'No datasets match the current search filter.'}
            </div>
          )}
        </div>
      </div>

      {/* Saved Runs & Current Session Audit Trail */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'التحليلات المحفوظة (المستودع الدائم)' : 'Saved Analysis Snapshots'}
            </h2>
            <span className="text-xs font-mono text-slate-500">{filteredSaved.length} saved</span>
          </div>

          {filteredSaved.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar'
                ? 'لا توجد تحليلات محفوظة مطابقة. اضغط على زر "حفظ التحليل" في الشريط العلوي لحفظ التحليل النشط مع بياناته الخام.'
                : 'No matching saved runs. Click "Save Run" in the top bar to persist the active chromatogram, unmodified raw data, and audit trail.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {filteredSaved.map((rec) => (
                <div
                  key={rec.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {rec.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {new Date(rec.savedAt).toLocaleString()} · {rec.raw.times.length} raw pts ·{' '}
                      {rec.auditLog.length} audit events
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateRecord(rec)}
                      title="Duplicate saved analysis"
                      aria-label={`Duplicate ${rec.name}`}
                      className="p-1.5 text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 rounded"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadRecord(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {language === 'ar' ? 'فتح' : 'Load'}
                    </button>
                    {pendingDeleteId === rec.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteRecord(rec.id);
                            setPendingDeleteId(null);
                          }}
                          className="px-2 py-1 text-[11px] font-medium bg-rose-600 text-white rounded"
                        >
                          {language === 'ar' ? 'تأكيد' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          {language === 'ar' ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${rec.name}`}
                        onClick={() => setPendingDeleteId(rec.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Chronological Audit Log */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar' ? 'سجل التدقيق والمعالجة (Audit Trail)' : 'Active Processing Audit Log'}
            </h2>
            <span className="text-xs font-mono text-slate-500">{activeAuditLog.length} events</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {activeAuditLog.map((entry) => (
              <div key={entry.id} className="px-4 py-2.5 text-xs flex items-start gap-2.5">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {entry.action}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5">{entry.details}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Scientific Validation & Verification Suite */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {language === 'ar'
                ? 'مجموعة اختبارات الموثوقية والتحقق الخوارزمي (بيانات اصطناعية معروفة)'
                : 'Scientific Algorithm Verification Suite (Synthetic Ground-Truth Benchmarks)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {passedCount}/{validationResults.length}{' '}
              {language === 'ar' ? 'اختبارات مطابقة للمعايير الرياضية' : 'benchmarks passed'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRunValidation}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {t.actions.runValidation}
          </button>
        </div>

        <div className="px-4 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t.badges.notCertified}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'الحالة' : 'Status'}</th>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'الاختبار' : 'Benchmark Test'}</th>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'القيمة المتوقعة' : 'Expected Ground Truth'}</th>
                <th className="px-3 py-2 text-start font-medium">{language === 'ar' ? 'النتيجة المقاسة' : 'Measured Output'}</th>
                <th className="px-3 py-2 text-end font-medium">{language === 'ar' ? 'الخطأ النسبي' : 'Rel. Error'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {validationResults.map((v) => (
                <tr key={v.id}>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {v.passed ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        PASS
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                        <XCircle className="w-3.5 h-3.5" />
                        FAIL
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {language === 'ar' ? v.nameAr : v.nameEn}
                    </div>
                    <div className="text-[11px] text-slate-500">{v.details}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                    {v.expectedSummary}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-900 dark:text-slate-100">
                    {v.measuredSummary}
                  </td>
                  <td className="px-3 py-2.5 text-end font-mono tabular-nums">
                    {v.relativeErrorPercent.toFixed(3)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
