/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Brain,
  FileText,
  FlaskConical,
  GitCompare,
  History,
  Languages,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Scissors,
  Settings,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import {
  AuditEntry,
  CalibrationPoint,
  GeneratedReportRecord,
  InstrumentProfile,
  ManualPeakOverride,
  ProcessingParams,
  QcMeasurement,
  QuantitativeMethod,
  RawChromatogram,
  SampleRole,
  SavedAnalysisRecord,
  UnknownSampleEntry,
  WeightingScheme,
} from './engine/types';
import { BUILT_IN_INSTRUMENTS, DEFAULT_PROCESSING_PARAMS } from './engine/instruments';
import { processChromatogram } from './engine/peakEngine';
import { computeCalibration, computeReplicateStats, quantifyUnknowns } from './engine/quantitation';
import { buildInitialSyntheticQcSeries, evaluateQcSeries } from './engine/qcEngine';
import { buildSyntheticDatasets, SYNTHETIC_CALIBRATION_POINTS } from './engine/syntheticDatasets';
import { runScientificValidationSuite } from './engine/validationSuite';
import { Language, NavSection, TRANSLATIONS } from './i18n/translations';
import { DashboardView } from './components/DashboardView';
import { ImportView } from './components/ImportView';
import { ChromatogramWorkspaceView } from './components/ChromatogramWorkspaceView';
import { QuantitativeView } from './components/QuantitativeView';
import { QualityControlView } from './components/QualityControlView';
import { AiAnalystTutorView } from './components/AiAnalystTutorView';
import { ComparisonView } from './components/ComparisonView';
import { HistoryValidationView } from './components/HistoryValidationView';
import { ReportsView, SettingsView } from './components/ReportsSettingsView';
import { ToastContainer, ToastItem, ToastVariant } from './components/ToastContainer';

const NAV_ITEMS: { id: NavSection; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'import', icon: Upload },
  { id: 'viewer', icon: Activity },
  { id: 'peaks', icon: Layers },
  { id: 'integration', icon: Scissors },
  { id: 'quant', icon: FlaskConical },
  { id: 'qc', icon: ShieldCheck },
  { id: 'ai', icon: Brain },
  { id: 'compare', icon: GitCompare },
  { id: 'history', icon: History },
  { id: 'reports', icon: FileText },
  { id: 'settings', icon: Settings },
];

export default function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((variant: ToastVariant, title: string, message?: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, variant, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Extensible instrument registry (built-in + custom persisted)
  const [instruments, setInstruments] = useState<InstrumentProfile[]>(() => {
    try {
      const saved = localStorage.getItem('chromai_custom_instruments');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return [...BUILT_IN_INSTRUMENTS, ...parsed];
      }
    } catch {
      // ignore storage errors
    }
    return BUILT_IN_INSTRUMENTS;
  });

  // Datasets (starts with deterministic clearly-labeled synthetic test runs)
  const [datasets, setDatasets] = useState<RawChromatogram[]>(() => buildSyntheticDatasets());
  const [activeDatasetId, setActiveDatasetId] = useState<string>('syn-gc-2030-mix');

  // Processing state & per-dataset manual overrides
  const [params, setParams] = useState<ProcessingParams>(DEFAULT_PROCESSING_PARAMS);
  const [overridesByRun, setOverridesByRun] = useState<Record<string, ManualPeakOverride[]>>({});
  const [selectedPeakId, setSelectedPeakId] = useState<string | null>('P3');

  // Audit Log
  const [auditLog, setAuditLog] = useState<AuditEntry[]>(() => [
    {
      id: 'audit-init',
      timestamp: new Date().toISOString(),
      action: 'Session Initialized',
      details:
        'Loaded synthetic reference datasets with Savitzky-Golay (w=7) & AsLS baseline (λ=1e6, p=0.001). Raw data preserved unmodified.',
    },
  ]);

  // Quantitative calibration shared state
  const [calibrationPoints, setCalibrationPoints] = useState<CalibrationPoint[]>(
    SYNTHETIC_CALIBRATION_POINTS
  );
  const [quantMethod, setQuantMethod] = useState<QuantitativeMethod>('external-standard');
  const [quantWeighting, setQuantWeighting] = useState<WeightingScheme>('none');
  const [concentrationUnit, setConcentrationUnit] = useState<string>('mg/L');
  const [unknowns, setUnknowns] = useState<UnknownSampleEntry[]>([
    {
      id: 'unk-syn-1',
      name: '[Synthetic] Sample 1 — P2',
      response: 44.8,
      internalStdResponse: 50.0,
      dilutionFactor: 1,
      knownSpikeConcentration: 18.5,
    },
    {
      id: 'unk-syn-2',
      name: '[Synthetic] Sample 1 — Replicate B',
      response: 45.2,
      internalStdResponse: 50.1,
      dilutionFactor: 1,
      knownSpikeConcentration: 18.5,
    },
  ]);

  // Quality Control series (Shewhart / Levey-Jennings)
  const [qcMeasurements, setQcMeasurements] = useState<QcMeasurement[]>(() =>
    buildInitialSyntheticQcSeries()
  );

  // AI Analyst prompt bridge & captured summary
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [lastAiSummary, setLastAiSummary] = useState<string>('');

  // Saved analysis history, recent generated PDF reports & verification suite
  const [savedHistory, setSavedHistory] = useState<SavedAnalysisRecord[]>([]);
  const [recentReports, setRecentReports] = useState<GeneratedReportRecord[]>([]);
  const [saveFeedback, setSaveFeedback] = useState<boolean>(false);
  const [validationResults, setValidationResults] = useState(() => runScientificValidationSuite());

  const t = TRANSLATIONS[language];

  // Sync HTML dir/lang & dark mode class
  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Load persisted history, reports & QC runs from server on mount
  useEffect(() => {
    fetch('/api/analyses')
      .then((res) => (res.ok ? res.json() : { records: [] }))
      .then((data) => {
        if (Array.isArray(data.records)) setSavedHistory(data.records);
      })
      .catch(() => {});

    fetch('/api/reports/history')
      .then((res) => (res.ok ? res.json() : { reports: [] }))
      .then((data) => {
        if (Array.isArray(data.reports)) setRecentReports(data.reports);
      })
      .catch(() => {});

    fetch('/api/qc')
      .then((res) => (res.ok ? res.json() : { records: [] }))
      .then((data) => {
        if (Array.isArray(data.records) && data.records.length > 0) {
          setQcMeasurements(data.records);
        }
      })
      .catch(() => {});
  }, []);

  const appendAudit = (action: string, details: string) => {
    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        action,
        details,
      },
      ...prev,
    ]);
  };

  const activeRaw = useMemo(
    () => datasets.find((d) => d.id === activeDatasetId) ?? datasets[0],
    [datasets, activeDatasetId]
  );

  const activeOverrides = overridesByRun[activeRaw.id] ?? [];

  const activeProcessed = useMemo(
    () => processChromatogram(activeRaw, params, activeOverrides),
    [activeRaw, params, activeOverrides]
  );

  const activeCalibration = useMemo(
    () => computeCalibration(calibrationPoints, quantMethod, quantWeighting),
    [calibrationPoints, quantMethod, quantWeighting]
  );

  const activeUnknownResults = useMemo(
    () => quantifyUnknowns(activeCalibration, calibrationPoints, unknowns),
    [activeCalibration, calibrationPoints, unknowns]
  );

  const activeReplicateStats = useMemo(() => {
    const validConcs = activeUnknownResults
      .map((u) => u.calculatedConcentration)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return computeReplicateStats(validConcs);
  }, [activeUnknownResults]);

  const qcEvaluation = useMemo(
    () => evaluateQcSeries(qcMeasurements, 100.0, 2.0),
    [qcMeasurements]
  );

  const handleUpdateQcMeasurements = (next: QcMeasurement[]) => {
    setQcMeasurements(next);
    fetch('/api/qc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: next }),
    }).catch(() => {});
  };

  const handleSelectDataset = (id: string) => {
    setActiveDatasetId(id);
    setSelectedPeakId(null);
    const ds = datasets.find((d) => d.id === id);
    if (ds) {
      appendAudit('Dataset Switched', `Opened "${ds.name}" (${ds.times.length} raw points).`);
    }
  };

  const handleDuplicateDataset = (id: string) => {
    const source = datasets.find((d) => d.id === id);
    if (!source) return;
    const copy: RawChromatogram = {
      ...source,
      id: `${source.id}-copy-${Date.now()}`,
      name: `${source.name} (Copy)`,
      times: [...source.times],
      signals: [...source.signals],
      createdAt: new Date().toISOString(),
    };
    setDatasets((prev) => [copy, ...prev]);
    setActiveDatasetId(copy.id);
    appendAudit('Analysis Duplicated', `Created independent copy "${copy.name}" preserving immutable raw arrays.`);
    notify('success', language === 'ar' ? 'تم نسخ التحليل' : 'Analysis Duplicated', copy.name);
  };

  const handleUpdateDatasetMetadata = (
    id: string,
    patch: { name: string; sampleRole: SampleRole; columnLengthCm: number; instrumentId: string; detectorId: string }
  ) => {
    const inst = instruments.find((i) => i.id === patch.instrumentId);
    setDatasets((prev) =>
      prev.map((ds) =>
        ds.id === id
          ? {
              ...ds,
              name: patch.name,
              sampleRole: patch.sampleRole,
              columnLengthCm: patch.columnLengthCm,
              instrumentId: patch.instrumentId,
              detectorId: patch.detectorId,
              technique: inst ? inst.technique : ds.technique,
            }
          : ds
      )
    );
    appendAudit('Metadata Updated', `Updated sample metadata for "${patch.name}" (raw signal untouched).`);
    notify('success', language === 'ar' ? 'تم تحديث البيانات الوصفية' : 'Metadata Updated', patch.name);
  };

  const handleImportChromatogram = (raw: RawChromatogram) => {
    setDatasets((prev) => [raw, ...prev]);
    setActiveDatasetId(raw.id);
    setSelectedPeakId(null);
    setActiveNav('viewer');
    appendAudit(
      'Data Imported',
      `Imported "${raw.name}" (${raw.sourceFormat}, ${raw.times.length} pts${
        raw.isImageApproximate ? ', approximate image digitization' : ''
      }).`
    );
    notify('success', language === 'ar' ? 'تم استيراد الكروماتوجرام' : 'Chromatogram Imported', raw.name);
  };

  const handleChangeParams = (next: ProcessingParams, reason: string) => {
    setParams(next);
    appendAudit('Processing Updated', reason);
  };

  const handleUpdateManualOverride = (override: ManualPeakOverride) => {
    setOverridesByRun((prev) => {
      const list = prev[activeRaw.id] ?? [];
      const filtered = list.filter((o) => o.peakId !== override.peakId);
      return { ...prev, [activeRaw.id]: [...filtered, override] };
    });
    appendAudit(
      'Manual Integration',
      `Adjusted ${override.peakId} bounds to [${override.startTime.toFixed(3)}, ${override.endTime.toFixed(
        3
      )}] ${activeRaw.timeUnit}.`
    );
  };

  const handleResetManualOverride = (peakId: string) => {
    setOverridesByRun((prev) => {
      const list = prev[activeRaw.id] ?? [];
      return { ...prev, [activeRaw.id]: list.filter((o) => o.peakId !== peakId) };
    });
    appendAudit('Integration Reset', `Restored automatic integration for ${peakId}.`);
  };

  const handleAskAiAboutPeak = (peakId: string) => {
    const pk = activeProcessed.peaks.find((p) => p.id === peakId);
    const prompt = pk
      ? language === 'ar'
        ? `فسّر القمة ${pk.id} عند زمن احتجاز ${pk.retentionTime.toFixed(3)} ${activeRaw.timeUnit} (المساحة ${pk.area.toFixed(2)}، معامل التذييل Tf=${pk.tailingFactor.toFixed(2)}، S/N=${pk.snr.toFixed(1)}). ما الأسباب المحتملة لشكلها وهل تحتاج إعادة تكامل؟`
        : `Analyze peak ${pk.id} at RT ${pk.retentionTime.toFixed(3)} ${activeRaw.timeUnit} (Area ${pk.area.toFixed(2)}, USP Tf=${pk.tailingFactor.toFixed(2)}, S/N=${pk.snr.toFixed(1)}). Explain its shape, separation reliability, and any troubleshooting actions.`
      : `Analyze peak ${peakId}.`;
    setSelectedPeakId(peakId);
    setPendingAiPrompt(prompt);
    setActiveNav('ai');
  };

  const handleInspectPeakFromAi = (peakId: string) => {
    setSelectedPeakId(peakId);
    setActiveNav('viewer');
  };

  const handleSaveCurrentRun = async () => {
    const record: SavedAnalysisRecord = {
      id: `save-${activeRaw.id}-${Date.now()}`,
      name: activeRaw.name,
      raw: activeRaw,
      params,
      manualOverrides: activeOverrides,
      auditLog: auditLog.slice(0, 30),
      aiSummary: lastAiSummary,
      savedAt: new Date().toISOString(),
    };

    setSavedHistory((prev) => [record, ...prev]);
    setSaveFeedback(true);
    setTimeout(() => setSaveFeedback(false), 1800);
    appendAudit('Analysis Saved', `Saved snapshot "${record.name}" with immutable raw data.`);
    notify('success', language === 'ar' ? 'تم حفظ التحليل' : 'Analysis Saved', record.name);

    try {
      await fetch('/api/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
    } catch {
      // already stored in client state
    }
  };

  const handleDuplicateSavedRecord = async (record: SavedAnalysisRecord) => {
    const dup: SavedAnalysisRecord = {
      ...record,
      id: `save-dup-${Date.now()}`,
      name: `${record.name} (Copy)`,
      raw: {
        ...record.raw,
        id: `${record.raw.id}-copy-${Date.now()}`,
        name: `${record.raw.name} (Copy)`,
      },
      savedAt: new Date().toISOString(),
    };
    setSavedHistory((prev) => [dup, ...prev]);
    notify('success', language === 'ar' ? 'تم نسخ السجل المحفوظ' : 'Saved Snapshot Duplicated', dup.name);
    try {
      await fetch('/api/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dup),
      });
    } catch {
      // ignore network error
    }
  };

  const handleLoadSavedRecord = (record: SavedAnalysisRecord) => {
    setDatasets((prev) =>
      prev.some((d) => d.id === record.raw.id) ? prev : [record.raw, ...prev]
    );
    setActiveDatasetId(record.raw.id);
    setParams(record.params);
    setOverridesByRun((prev) => ({ ...prev, [record.raw.id]: record.manualOverrides }));
    setAuditLog(record.auditLog);
    if (record.aiSummary) setLastAiSummary(record.aiSummary);
    setActiveNav('viewer');
    notify('info', language === 'ar' ? 'تم تحميل التحليل المحفوظ' : 'Analysis Loaded', record.name);
  };

  const handleDeleteSavedRecord = async (id: string) => {
    setSavedHistory((prev) => prev.filter((r) => r.id !== id));
    notify('info', language === 'ar' ? 'تم حذف السجل المحفوظ' : 'Saved Analysis Deleted');
    try {
      await fetch(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // ignore network error
    }
  };

  const handleAddInstrument = (profile: InstrumentProfile) => {
    setInstruments((prev) => {
      const next = [...prev, profile];
      try {
        const customOnly = next.filter((i) => i.isCustom);
        localStorage.setItem('chromai_custom_instruments', JSON.stringify(customOnly));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    appendAudit(
      'Instrument Registered',
      `Added ${profile.manufacturer} ${profile.model} (${profile.technique}).`
    );
    notify(
      'success',
      language === 'ar' ? 'تم تسجيل الجهاز الجديد' : 'Instrument Profile Added',
      `${profile.manufacturer} ${profile.model}`
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Left/Start Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 start-0 z-40 h-screen shrink-0 bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-200 no-print ${
          sidebarCollapsed ? 'lg:w-16' : 'w-60'
        } ${
          mobileMenuOpen
            ? 'translate-x-0 w-60'
            : '-translate-x-full rtl:translate-x-full lg:translate-x-0 lg:rtl:translate-x-0'
        }`}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveNav('dashboard');
              setMobileMenuOpen(false);
            }}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap flex items-center gap-1.5"
            title="ChromAI"
          >
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-900 dark:bg-blue-700 text-white text-xs font-mono font-bold shrink-0">
              CA
            </span>
            {!sidebarCollapsed && (
              <span>
                Chrom<span className="text-blue-700 dark:text-blue-400">AI</span>
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:inline-flex p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={t.nav[item.id]}
                aria-label={t.nav[item.id]}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setActiveNav(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'lg:justify-center px-2' : 'gap-2.5 px-3'
                } py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{t.nav[item.id]}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom Compact Controls (Language + Theme) */}
        <div
          className={`p-2.5 border-t border-slate-200 dark:border-slate-800 flex ${
            sidebarCollapsed ? 'lg:flex-col items-center gap-1.5' : 'items-center gap-1.5'
          }`}
        >
          <button
            type="button"
            onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}
            title={t.actions.switchLang}
            aria-label={t.actions.switchLang}
            className={`${
              sidebarCollapsed ? 'w-full p-1.5' : 'flex-1 px-2.5 py-1.5'
            } inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap`}
          >
            <Languages className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && t.actions.switchLang}
          </button>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            title={darkMode ? t.actions.lightTheme : t.actions.darkTheme}
            aria-label={darkMode ? t.actions.lightTheme : t.actions.darkTheme}
            className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp Single-Row Top Header */}
        <header className="sticky top-0 z-20 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:inline">
              {t.nav[activeNav]}
            </span>
            <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
            <select
              aria-label="Active chromatogram dataset"
              value={activeRaw.id}
              onChange={(e) => handleSelectDataset(e.target.value)}
              className="max-w-[230px] sm:max-w-[340px] truncate px-2.5 py-1 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
            >
              {datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveCurrentRun}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {saveFeedback ? t.actions.saved : t.actions.saveRun}
            </button>
          </div>
        </header>

        {/* Active Section Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardView
              language={language}
              datasets={datasets}
              activeId={activeRaw.id}
              activeProcessed={activeProcessed}
              activeCalibration={activeCalibration}
              qcEvaluation={qcEvaluation}
              instruments={instruments}
              savedHistory={savedHistory}
              recentReports={recentReports}
              validationResults={validationResults}
              onSelectDataset={handleSelectDataset}
              onLoadSavedRecord={handleLoadSavedRecord}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'import' && (
            <ImportView
              language={language}
              instruments={instruments}
              onImportChromatogram={handleImportChromatogram}
            />
          )}

          {(activeNav === 'viewer' || activeNav === 'peaks' || activeNav === 'integration') && (
            <ChromatogramWorkspaceView
              mode={activeNav}
              language={language}
              processed={activeProcessed}
              params={params}
              manualOverrides={activeOverrides}
              selectedPeakId={selectedPeakId}
              onSelectPeak={setSelectedPeakId}
              onChangeParams={handleChangeParams}
              onUpdateManualOverride={handleUpdateManualOverride}
              onResetManualOverride={handleResetManualOverride}
              onAskAiAboutPeak={handleAskAiAboutPeak}
              onNotify={notify}
            />
          )}

          {activeNav === 'quant' && (
            <QuantitativeView
              language={language}
              activeProcessed={activeProcessed}
              calibrationPoints={calibrationPoints}
              onChangeCalibrationPoints={setCalibrationPoints}
              method={quantMethod}
              onChangeMethod={setQuantMethod}
              weighting={quantWeighting}
              onChangeWeighting={setQuantWeighting}
              unknowns={unknowns}
              onChangeUnknowns={setUnknowns}
              concentrationUnit={concentrationUnit}
              onChangeConcentrationUnit={setConcentrationUnit}
              onNotify={notify}
            />
          )}

          {activeNav === 'qc' && (
            <QualityControlView
              language={language}
              measurements={qcMeasurements}
              onChangeMeasurements={handleUpdateQcMeasurements}
              activeProcessed={activeProcessed}
              onNotify={notify}
            />
          )}

          {activeNav === 'ai' && (
            <AiAnalystTutorView
              language={language}
              processed={activeProcessed}
              instruments={instruments}
              calibration={activeCalibration}
              selectedPeakId={selectedPeakId}
              initialPrompt={pendingAiPrompt}
              onClearInitialPrompt={() => setPendingAiPrompt(null)}
              onInspectPeak={handleInspectPeakFromAi}
              onSaveAiSummary={setLastAiSummary}
            />
          )}

          {activeNav === 'compare' && (
            <ComparisonView
              language={language}
              datasets={datasets}
              params={params}
              calibration={activeCalibration}
            />
          )}

          {activeNav === 'history' && (
            <HistoryValidationView
              language={language}
              datasets={datasets}
              instruments={instruments}
              savedHistory={savedHistory}
              activeAuditLog={auditLog}
              validationResults={validationResults}
              onSelectDataset={(id) => {
                handleSelectDataset(id);
                setActiveNav('viewer');
              }}
              onDuplicateDataset={handleDuplicateDataset}
              onUpdateDatasetMetadata={handleUpdateDatasetMetadata}
              onLoadRecord={handleLoadSavedRecord}
              onDuplicateRecord={handleDuplicateSavedRecord}
              onDeleteRecord={handleDeleteSavedRecord}
              onRunValidation={() => {
                setValidationResults(runScientificValidationSuite());
                appendAudit(
                  'Validation Executed',
                  'Ran 7 deterministic synthetic ground-truth verification benchmarks.'
                );
                notify('success', language === 'ar' ? 'اكتملت اختبارات التحقق' : 'Verification Suite Executed');
              }}
            />
          )}

          {activeNav === 'reports' && (
            <ReportsView
              language={language}
              processed={activeProcessed}
              instruments={instruments}
              calibration={activeCalibration}
              unknownResults={activeUnknownResults}
              replicateStats={activeReplicateStats}
              concentrationUnit={concentrationUnit}
              auditLog={auditLog}
              aiInterpretation={lastAiSummary}
              recentReports={recentReports}
              onReportGenerated={(rec) => setRecentReports((prev) => [rec, ...prev])}
              onNotify={notify}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              language={language}
              onChangeLanguage={setLanguage}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              instruments={instruments}
              onAddInstrument={handleAddInstrument}
            />
          )}
        </main>
      </div>

      {/* Global Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
