/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Brain,
  Building2,
  Calculator,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Code2,
  Compass,
  Cpu,
  FileText,
  FlaskConical,
  GitCompare,
  History,
  Languages,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Save,
  ScatterChart,
  Scissors,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sliders,
  Star,
  Sun,
  Upload,
  Waves,
  Wrench,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase } from './lib/firebase';
import {
  apiFetch,
  AuthUserProfile,
  clearMemorySessionToken,
  ServerAiConsent,
  setActiveTenantHeaders,
} from './lib/apiClient';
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
import {
  buildDefaultValidationState,
  evaluateMethodValidation,
  ValidationAcceptanceCriteria,
  ValidationInputData,
} from './engine/validationCenterEngine';
import {
  buildInitialLabState,
  evaluateWorkflowAutomation,
  LabWorkspaceState,
} from './engine/labOpsEngine';
import { Language, NavSection, TRANSLATIONS } from './i18n/translations';
import { DashboardView } from './components/DashboardView';
import { ImportView } from './components/ImportView';
import { ChromatogramWorkspaceView } from './components/ChromatogramWorkspaceView';
import { QuantitativeView } from './components/QuantitativeView';
import { QualityControlView } from './components/QualityControlView';
import { AiLabCopilotView } from './components/AiLabCopilotView';
import { SpectralIntelligenceView } from './components/SpectralIntelligenceView';
import { MethodDevelopmentView, MethodValidationView } from './components/MethodDevValidationView';
import { SmartLabToolkitView } from './components/SmartLabToolkitView';
import { ChemometricsView } from './components/ChemometricsView';
import { LabManagementView, WorkflowAutomationView } from './components/LabManagementView';
import { InstrumentIntelligenceView, TroubleshootingCenterView } from './components/InstrumentTroubleshootView';
import { ResearchAssistantView } from './components/ResearchAssistantView';
import { ComparisonView } from './components/ComparisonView';
import { HistoryValidationView } from './components/HistoryValidationView';
import { ReportsView, SettingsView } from './components/ReportsSettingsView';
import { DemoLandingView } from './components/DemoLandingView';
import { SecurityPrivacyView } from './components/SecurityPrivacyView';
import { OrgBillingView } from './components/OrgBillingView';
import { CustomerPortalView } from './components/CustomerPortalView';
import { ReviewWorkflowView } from './components/ReviewWorkflowView';
import { MethodLibraryView } from './components/MethodLibraryView';
import { LabBiView } from './components/LabBiView';
import { ApiIntegrationsView } from './components/ApiIntegrationsView';
import { OnboardingWizardView } from './components/OnboardingWizardView';
import { PlatformAdminView } from './components/PlatformAdminView';
import { OwnerControlCenterView } from './components/OwnerControlCenterView';
import { ChromatogramWorkflowBar, ContextualGuideStrip } from './components/ui/DesignSystem';
import { GuidedTourOverlay } from './components/GuidedTourOverlay';
import { ToastContainer, ToastItem, ToastVariant } from './components/ToastContainer';

type NavGroupKey = 'core' | 'science' | 'aiQuality' | 'labOps' | 'commercial' | 'records';

const NAV_GROUPS: {
  key: NavGroupKey;
  items: { id: NavSection; icon: React.ComponentType<{ className?: string }>; keywords: string }[];
}[] = [
  {
    key: 'core',
    items: [
      { id: 'dashboard', icon: LayoutDashboard, keywords: 'overview home summary kpi' },
      { id: 'import', icon: Upload, keywords: 'csv jcamp upload digitize new run' },
      { id: 'viewer', icon: Activity, keywords: 'chromatogram plot zoom baseline signal' },
      { id: 'peaks', icon: Layers, keywords: 'peak detection snr prominence resolution' },
      { id: 'integration', icon: Scissors, keywords: 'manual bounds area perpendicular tangent' },
      { id: 'quant', icon: FlaskConical, keywords: 'calibration regression lod loq recovery dilution' },
      { id: 'compare', icon: GitCompare, keywords: 'overlay batch shift drift compare' },
    ],
  },
  {
    key: 'science',
    items: [
      { id: 'spectral', icon: Waves, keywords: 'ftir uv-vis raman ms spectroscopy library match' },
      { id: 'method-dev', icon: Sliders, keywords: 'doe ccd rsm factorial response surface gradient method' },
      { id: 'validation', icon: ClipboardCheck, keywords: 'ich q2 q14 selectivity accuracy precision uncertainty' },
      { id: 'chemometrics', icon: ScatterChart, keywords: 'pca pls pls-da kmeans hotelling outliers multivariate' },
      { id: 'toolkit', icon: Calculator, keywords: 'molarity dilution c1v1 ppm beer-lambert gum extraction statistics' },
    ],
  },
  {
    key: 'aiQuality',
    items: [
      { id: 'ai', icon: Brain, keywords: 'copilot analyst tutor gemini assistant interpretation' },
      { id: 'qc', icon: ShieldCheck, keywords: 'westgard shewhart levey-jennings control chart drift' },
      { id: 'troubleshoot', icon: Wrench, keywords: 'backpressure tailing carryover bleed ghost peaks safety' },
      { id: 'research', icon: BookOpen, keywords: 'literature search citations usp epa aoac knowledge' },
    ],
  },
  {
    key: 'labOps',
    items: [
      { id: 'lims', icon: ClipboardList, keywords: 'samples qr reagents standards crm eln notebook inventory' },
      { id: 'instruments', icon: Cpu, keywords: 'hplc uhplc gc lc-ms icp-ms ftir mzml netcdf maintenance' },
      { id: 'workflows', icon: Bell, keywords: 'automation alerts reminders expiring standards queue' },
      { id: 'methods', icon: BookMarked, keywords: 'method library sop hplc gc ftir verified templates versions' },
      { id: 'reviews', icon: ClipboardCheck, keywords: 'scientific review approval signoff lock version qa' },
    ],
  },
  {
    key: 'commercial',
    items: [
      { id: 'owner-center', icon: ShieldCheck, keywords: 'owner control center saas users workspaces billing analytics audit config' },
      { id: 'organization', icon: Building2, keywords: 'organization billing plans subscription seats workspaces' },
      { id: 'portal', icon: Link2, keywords: 'customer portal sample orders share links external' },
      { id: 'bi', icon: BarChart3, keywords: 'business intelligence kpi turnaround qc rate utilization cost' },
      { id: 'developer', icon: Code2, keywords: 'api keys webhooks openapi rest v1 integration lims' },
      { id: 'onboarding', icon: Compass, keywords: 'setup wizard onboarding checklist guide' },
      { id: 'platform-admin', icon: Server, keywords: 'platform admin operator telemetry plans inquiries' },
    ],
  },
  {
    key: 'records',
    items: [
      { id: 'history', icon: History, keywords: 'saved runs audit log verification suite' },
      { id: 'reports', icon: FileText, keywords: 'pdf a4 report export csv excel' },
      { id: 'security', icon: Lock, keywords: 'security privacy consent mfa rbac backups audit trail export delete' },
      { id: 'settings', icon: Settings, keywords: 'theme language arabic english instruments' },
    ],
  },
];

export default function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // V4.0 Multi-User Authentication & Safe Isolated Demo Mode State
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [serverAiConsent, setServerAiConsent] = useState<ServerAiConsent | null>(null);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('demo') === '1';
  });
  const [guidedTourActive, setGuidedTourActive] = useState<boolean>(false);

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

  // AI Lab Edition state: Method Validation, LIMS/ELN/Workflows, AI consent & unified search
  const defaultValState = useMemo(() => buildDefaultValidationState(), []);
  const [validationData, setValidationData] = useState<ValidationInputData>(defaultValState.data);
  const [validationCriteria, setValidationCriteria] = useState<ValidationAcceptanceCriteria>(
    defaultValState.criteria
  );
  const [labState, setLabState] = useState<LabWorkspaceState>(() => buildInitialLabState());
  const [aiDataAuthorized, setAiDataAuthorized] = useState<boolean>(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<NavGroupKey, boolean>>({
    core: false,
    science: false,
    aiQuality: false,
    labOps: false,
    commercial: false,
    records: false,
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [navFilter, setNavFilter] = useState('');
  const [guideExpanded, setGuideExpanded] = useState(false);
  const [pinnedNavs, setPinnedNavs] = useState<NavSection[]>(() => {
    try {
      const saved = localStorage.getItem('chromai_pinned_navs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.slice(0, 6);
      }
    } catch {
      // ignore storage errors
    }
    return ['viewer', 'quant', 'ai'];
  });
  const [recentNavs, setRecentNavs] = useState<NavSection[]>(['dashboard', 'viewer', 'peaks']);

  const navigateTo = useCallback((sec: NavSection) => {
    setActiveNav(sec);
    setGuideExpanded(false);
    setMobileMenuOpen(false);
    setRecentNavs((prev) => [sec, ...prev.filter((item) => item !== sec)].slice(0, 4));
  }, []);

  const togglePinnedNav = useCallback((sec: NavSection) => {
    setPinnedNavs((prev) => {
      const next = prev.includes(sec) ? prev.filter((item) => item !== sec) : [...prev, sec].slice(0, 6);
      try {
        localStorage.setItem('chromai_pinned_navs', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const t = TRANSLATIONS[language];

  // Sync HTML dir/lang & dark mode class
  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Global Cmd/Ctrl+K shortcut for unified lab search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // V4.0 Auth Session Bootstrap (HttpOnly cookie or Firebase Auth — zero localStorage tokens)
  const refreshSessionProfile = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/session');
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setAuthUser(data.user);
          setServerAiConsent(data.aiConsent ?? null);
          setAiDataAuthorized(Boolean(data.aiConsent?.enabled));
        } else {
          setAuthUser(null);
          setServerAiConsent(null);
          setAiDataAuthorized(false);
        }
      } else {
        setAuthUser(null);
        setServerAiConsent(null);
        setAiDataAuthorized(false);
      }
    } catch {
      setAuthUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    if (isDemoMode) {
      setAuthChecked(true);
      return;
    }
    refreshSessionProfile();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        refreshSessionProfile();
      }
    });
    return () => unsub();
  }, [refreshSessionProfile, isDemoMode]);

  // Load owner-isolated history, reports, QC runs & lab workspace state ONLY when authenticated (never in Demo Mode)
  useEffect(() => {
    if (!authUser || isDemoMode) {
      setSavedHistory([]);
      setRecentReports([]);
      return;
    }

    apiFetch('/api/analyses')
      .then((res) => (res.ok ? res.json() : { records: [] }))
      .then((data) => {
        if (Array.isArray(data.records)) setSavedHistory(data.records);
      })
      .catch(() => {});

    apiFetch('/api/reports/history')
      .then((res) => (res.ok ? res.json() : { reports: [] }))
      .then((data) => {
        if (Array.isArray(data.reports)) setRecentReports(data.reports);
      })
      .catch(() => {});

    apiFetch('/api/qc')
      .then((res) => (res.ok ? res.json() : { records: [] }))
      .then((data) => {
        if (Array.isArray(data.records) && data.records.length > 0) {
          setQcMeasurements(data.records);
        }
      })
      .catch(() => {});

    apiFetch('/api/lab-state')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const s = data?.state ?? data?.labState;
        if (s && Array.isArray(s.samples)) {
          setLabState(s);
        }
      })
      .catch(() => {});
  }, [authUser, isDemoMode]);

  const handleToggleAiDataAuthorized = useCallback(
    async (next: boolean) => {
      if (isDemoMode || !authUser) {
        notify(
          'info',
          language === 'ar'
            ? 'الذكاء الاصطناعي يتطلب تسجيل الدخول والموافقة الصريحة'
            : 'Sign In Required for External AI',
          language === 'ar'
            ? 'وضع التجربة معزول عن خدمات Gemini الخارجية.'
            : 'Safe Demo Mode is isolated from external Gemini AI services.'
        );
        return;
      }
      setAiDataAuthorized(next);
      try {
        const res = await apiFetch('/api/privacy/consent', {
          method: 'PUT',
          body: JSON.stringify({
            enabled: next,
            redactPii: serverAiConsent?.redactPii ?? true,
            categories: {
              chromatogramMetrics: next,
              calibrationSummary: next,
              qcMetrics: next,
              spectralPeaks: next,
              troubleshootingSymptoms: next,
              researchQueries: next,
              imageDigitization: next,
            },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.consent) setServerAiConsent(data.consent);
        }
      } catch {
        // revert on failure handled in Security Center
      }
    },
    [isDemoMode, authUser, serverAiConsent, language, notify]
  );

  const handleResetDemoWorkspace = useCallback(() => {
    setDatasets(buildSyntheticDatasets());
    setActiveDatasetId('syn-gc-2030-mix');
    setParams(DEFAULT_PROCESSING_PARAMS);
    setOverridesByRun({});
    setCalibrationPoints(SYNTHETIC_CALIBRATION_POINTS);
    setQcMeasurements(buildInitialSyntheticQcSeries());
    setLabState(buildInitialLabState());
    setSavedHistory([]);
    setRecentReports([]);
    setSelectedPeakId('P3');
    notify(
      'info',
      language === 'ar' ? 'تمت إعادة ضبط بيانات العرض التجريبي' : 'Synthetic Demo Workspace Reset'
    );
  }, [language, notify]);

  const handleSignOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error
    }
    try {
      await logOutFirebase();
    } catch {
      // ignore firebase signOut error
    }
    clearMemorySessionToken();
    setAuthUser(null);
    setServerAiConsent(null);
    setAiDataAuthorized(false);
    setIsDemoMode(false);
    setSavedHistory([]);
    setRecentReports([]);
    setActiveNav('dashboard');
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

  const activeValidationReport = useMemo(
    () => evaluateMethodValidation(validationData, validationCriteria),
    [validationData, validationCriteria]
  );

  const workflowNotifications = useMemo(
    () =>
      evaluateWorkflowAutomation({
        labState,
        qcOutOfControlCount: qcEvaluation.violations.filter((v) => v.severity === 'reject').length,
        savedHistoryCount: savedHistory.length,
        activePeakCount: activeProcessed.peaks.length,
      }),
    [labState, qcEvaluation.violations, savedHistory.length, activeProcessed.peaks.length]
  );

  const handleUpdateLabState = useCallback(
    (next: LabWorkspaceState) => {
      setLabState(next);
      if (authUser && !isDemoMode) {
        apiFetch('/api/lab-state', {
          method: 'POST',
          body: JSON.stringify({ state: next }),
        }).catch(() => {});
      }
    },
    [authUser, isDemoMode]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const hits: {
      id: string;
      category: string;
      title: string;
      subtitle: string;
      onSelect: () => void;
    }[] = [];

    for (const grp of NAV_GROUPS) {
      for (const item of grp.items) {
        const label = t.nav[item.id];
        if (!q || label.toLowerCase().includes(q) || item.keywords.includes(q)) {
          hits.push({
            id: `nav-${item.id}`,
            category: t.navGroups[grp.key],
            title: label,
            subtitle: item.keywords,
            onSelect: () => {
              setActiveNav(item.id);
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      }
    }

    if (q) {
      datasets.forEach((ds) => {
        if (ds.name.toLowerCase().includes(q) || ds.technique.toLowerCase().includes(q)) {
          hits.push({
            id: `ds-${ds.id}`,
            category: 'Chromatogram',
            title: ds.name,
            subtitle: `${ds.technique} · ${ds.times.length} pts`,
            onSelect: () => {
              handleSelectDataset(ds.id);
              setActiveNav('viewer');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });

      labState.samples.forEach((s) => {
        if (
          s.sampleCode.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.matrix.toLowerCase().includes(q)
        ) {
          hits.push({
            id: `smp-${s.id}`,
            category: 'LIMS Sample',
            title: `${s.sampleCode} — ${s.name}`,
            subtitle: `${s.status} · ${s.matrix || 'Matrix TBD'}`,
            onSelect: () => {
              setActiveNav('lims');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });

      labState.reagents.forEach((r) => {
        if (r.name.toLowerCase().includes(q) || r.casNumber.toLowerCase().includes(q)) {
          hits.push({
            id: `reag-${r.id}`,
            category: 'Reagent',
            title: r.name,
            subtitle: `CAS ${r.casNumber} · Exp ${r.expirationDate}`,
            onSelect: () => {
              setActiveNav('lims');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });

      labState.standards.forEach((st) => {
        if (st.name.toLowerCase().includes(q) || st.certificateId.toLowerCase().includes(q)) {
          hits.push({
            id: `std-${st.id}`,
            category: 'CRM Standard',
            title: st.name,
            subtitle: `${st.certificateId} · Exp ${st.expirationDate}`,
            onSelect: () => {
              setActiveNav('lims');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });

      labState.elnEntries.forEach((e) => {
        if (e.title.toLowerCase().includes(q) || e.observations.toLowerCase().includes(q)) {
          hits.push({
            id: `eln-${e.id}`,
            category: 'ELN Notebook',
            title: e.title,
            subtitle: `${e.author} · ${e.status}`,
            onSelect: () => {
              setActiveNav('lims');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });

      labState.instrumentAssets.forEach((inst) => {
        if (inst.name.toLowerCase().includes(q) || inst.technique.toLowerCase().includes(q)) {
          hits.push({
            id: `inst-${inst.id}`,
            category: 'Instrument',
            title: inst.name,
            subtitle: `${inst.technique} · ${inst.status}`,
            onSelect: () => {
              setActiveNav('instruments');
              setSearchOpen(false);
              setSearchQuery('');
            },
          });
        }
      });
    }

    return hits.slice(0, 14);
  }, [searchQuery, t, datasets, labState]);

  const handleUpdateQcMeasurements = (next: QcMeasurement[]) => {
    setQcMeasurements(next);
    if (authUser && !isDemoMode) {
      apiFetch('/api/qc', {
        method: 'POST',
        body: JSON.stringify({ records: next }),
      }).catch(() => {});
    }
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

    if (authUser && !isDemoMode) {
      try {
        await apiFetch('/api/analyses', {
          method: 'POST',
          body: JSON.stringify(record),
        });
      } catch {
        // already stored in client state
      }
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
    if (authUser && !isDemoMode) {
      try {
        await apiFetch('/api/analyses', {
          method: 'POST',
          body: JSON.stringify(dup),
        });
      } catch {
        // ignore network error
      }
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
    if (authUser && !isDemoMode) {
      try {
        await apiFetch(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch {
        // ignore network error
      }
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

  if (!authChecked && !isDemoMode) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-xs font-mono">
        Verifying ChromAI secure workspace session…
      </div>
    );
  }

  if (!authUser && !isDemoMode) {
    return (
      <DemoLandingView
        language={language}
        onChangeLanguage={setLanguage}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={(user, consent) => {
          setAuthUser(user);
          setServerAiConsent(consent);
          setAiDataAuthorized(Boolean(consent?.enabled));
          setIsDemoMode(false);
          setAuthChecked(true);
          notify(
            'success',
            language === 'ar' ? 'مرحباً بك في مساحتك الخاصة' : 'Private Workspace Unlocked',
            user.email
          );
        }}
        onEnterDemoMode={(startTour) => {
          setIsDemoMode(true);
          setActiveNav(startTour ? 'viewer' : 'dashboard');
          setGuidedTourActive(Boolean(startTour));
          notify(
            'info',
            language === 'ar' ? 'وضع التجربة الاصطناعي المعزول' : 'Safe Synthetic Demo Active',
            language === 'ar'
              ? 'البيانات اصطناعية في الذاكرة فقط دون اتصال بقاعدة البيانات.'
              : 'Synthetic datasets in memory only — zero access to production accounts.'
          );
        }}
      />
    );
  }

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
            onClick={() => navigateTo('dashboard')}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap flex items-center gap-2"
            title="ChromAI"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="shrink-0 rounded-md"
            >
              <rect width="32" height="32" rx="7" fill="#0F172A" />
              <line x1="4" y1="24" x2="28" y2="24" stroke="#334155" strokeWidth="1" />
              <path
                d="M4 23.5 L8 23.5 C9.4 23.5 10.1 14 11.4 14 C12.7 14 13.4 23.5 14.8 23.5 L16 23.5 C17.6 23.5 18.5 7 20 7 C21.5 7 22.4 23.5 24 23.5 L28 23.5"
                stroke="#38BDF8"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="20" cy="7" r="2" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1" />
            </svg>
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

        {/* Sidebar Quick Module Filter */}
        {!sidebarCollapsed && (
          <div className="px-2.5 pt-2.5 pb-1">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
                aria-label={language === 'ar' ? 'تصفية الأدوات' : 'Filter workspace tools'}
                placeholder={language === 'ar' ? 'تصفية الأدوات...' : 'Filter tools...'}
                className="w-full ps-8 pe-6 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200 placeholder:text-slate-400"
              />
              {navFilter && (
                <button
                  type="button"
                  onClick={() => setNavFilter('')}
                  aria-label="Clear filter"
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-3" aria-label="Main navigation">
          {/* Pinned Favorites & Recently Used (only when expanded and not filtering) */}
          {!sidebarCollapsed && !navFilter.trim() && pinnedNavs.length > 0 && (
            <div className="space-y-0.5 pb-1 border-b border-slate-100 dark:border-slate-800/80">
              <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                <Star className="w-2.5 h-2.5 text-amber-500" />
                {language === 'ar' ? 'المفضلة المثبتة' : 'Pinned Tools'}
              </div>
              {pinnedNavs.map((sec) => {
                const active = activeNav === sec;
                return (
                  <div key={`pin-${sec}`} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => navigateTo(sec)}
                      className={`flex-1 flex items-center justify-between gap-2 px-2.5 py-1 text-xs font-medium rounded-md transition-colors truncate ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="truncate">{t.nav[sec]}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePinnedNav(sec)}
                      title={language === 'ar' ? 'إزالة من المفضلة' : 'Unpin'}
                      aria-label={`Unpin ${t.nav[sec]}`}
                      className="opacity-0 group-hover:opacity-100 p-1 text-amber-500 hover:text-slate-500 transition-opacity"
                    >
                      <Star className="w-3 h-3 fill-amber-400" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {!sidebarCollapsed && !navFilter.trim() && recentNavs.length > 0 && (
            <div className="space-y-0.5 pb-1 border-b border-slate-100 dark:border-slate-800/80">
              <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                <Clock className="w-2.5 h-2.5" />
                {language === 'ar' ? 'المستخدمة مؤخراً' : 'Recent'}
              </div>
              <div className="flex flex-wrap gap-1 px-1.5 pt-0.5">
                {recentNavs.slice(0, 3).map((sec) => (
                  <button
                    key={`rec-${sec}`}
                    type="button"
                    onClick={() => navigateTo(sec)}
                    className={`px-2 py-0.5 text-[11px] rounded border transition-colors truncate max-w-full ${
                      activeNav === sec
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-medium'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                    }`}
                  >
                    {t.nav[sec]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {NAV_GROUPS.map((group) => {
            const isCollapsed = collapsedGroups[group.key] && !navFilter.trim();
            const q = navFilter.trim().toLowerCase();
            const visibleItems = group.items.filter((item) => {
              if (item.id === 'platform-admin') {
                if (!authUser?.permissions.canAccessPlatformAdmin) return false;
              }
              if (item.id === 'owner-center') {
                const canOwner =
                  isDemoMode ||
                  authUser?.role === 'owner' ||
                  authUser?.role === 'admin' ||
                  Boolean(authUser?.permissions?.canManageOrganization);
                if (!canOwner) return false;
              }
              if (!q) return true;
              return (
                t.nav[item.id].toLowerCase().includes(q) ||
                item.keywords.toLowerCase().includes(q) ||
                item.id.toLowerCase().includes(q)
              );
            });

            if (visibleItems.length === 0) return null;

            return (
              <div key={group.key} className="space-y-0.5">
                {!sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    className="w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    <span>{t.navGroups[group.key]}</span>
                    {isCollapsed ? (
                      <ChevronRight className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                )}

                {(!isCollapsed || sidebarCollapsed) &&
                  visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    const isPinned = pinnedNavs.includes(item.id);
                    const alertCount =
                      item.id === 'workflows' ? workflowNotifications.length : 0;
                    return (
                      <div key={item.id} className="group flex items-center gap-0.5">
                        <button
                          type="button"
                          title={t.nav[item.id]}
                          aria-label={t.nav[item.id]}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => navigateTo(item.id)}
                          className={`flex-1 min-w-0 flex items-center ${
                            sidebarCollapsed ? 'lg:justify-center px-2' : 'justify-between gap-2 px-3'
                          } py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 shrink-0" />
                            {!sidebarCollapsed && <span className="truncate">{t.nav[item.id]}</span>}
                          </span>
                          {!sidebarCollapsed && alertCount > 0 && (
                            <span className="font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                              {alertCount}
                            </span>
                          )}
                        </button>
                        {!sidebarCollapsed && (
                          <button
                            type="button"
                            onClick={() => togglePinnedNav(item.id)}
                            title={isPinned ? 'Unpin tool' : 'Pin to favorites'}
                            aria-label={isPinned ? `Unpin ${t.nav[item.id]}` : `Pin ${t.nav[item.id]}`}
                            className={`p-1 rounded transition-opacity ${
                              isPinned
                                ? 'opacity-80 text-amber-500'
                                : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-amber-500'
                            }`}
                          >
                            <Star className={`w-3 h-3 ${isPinned ? 'fill-amber-400' : ''}`} />
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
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
        <header className="sticky top-0 z-20 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap hidden md:inline shrink-0">
              {t.nav[activeNav]}
            </span>
            <span className="text-slate-300 dark:text-slate-700 hidden md:inline shrink-0">/</span>
            <select
              aria-label="Active chromatogram dataset"
              value={activeRaw.id}
              onChange={(e) => handleSelectDataset(e.target.value)}
              className="min-w-0 w-full max-w-[140px] sm:max-w-[220px] xl:max-w-[320px] truncate px-2 sm:px-2.5 py-1 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
            >
              {datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isDemoMode ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('viewer');
                    setGuidedTourActive(true);
                  }}
                  title={language === 'ar' ? 'جولة تفاعلية' : 'Guided Tour'}
                  aria-label={language === 'ar' ? 'جولة تفاعلية' : 'Guided Tour'}
                  className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-md whitespace-nowrap"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{language === 'ar' ? 'جولة تفاعلية' : 'Guided Tour'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetDemoWorkspace}
                  title="Reset synthetic demo data"
                  aria-label={language === 'ar' ? 'إعادة ضبط التجربة' : 'Reset Demo'}
                  className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{language === 'ar' ? 'إعادة ضبط التجربة' : 'Reset Demo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGuidedTourActive(false);
                    setIsDemoMode(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 rounded-md whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{language === 'ar' ? 'تسجيل الدخول' : 'Sign In'}</span>
                </button>
              </>
            ) : (
              authUser && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveNav('security')}
                    title={`${authUser.email} (${authUser.role})`}
                    className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md max-w-[200px] truncate"
                  >
                    <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{authUser.displayName || authUser.email}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title={language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
                    aria-label="Sign Out"
                    className="p-1.5 text-slate-500 hover:text-red-700 dark:hover:text-red-400 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </>
              )
            )}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search modules and laboratory records"
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 hover:border-slate-400 rounded-md whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {language === 'ar' ? 'بحث موحد...' : 'Search Lab...'}
              </span>
              <kbd className="hidden md:inline font-mono text-[10px] px-1 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded">
                ⌘K
              </kbd>
            </button>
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
          <ChromatogramWorkflowBar
            activeNav={activeNav}
            language={language}
            onNavigate={navigateTo}
            peakCount={activeProcessed.peaks.length}
          />
          <ContextualGuideStrip
            nav={activeNav}
            language={language}
            expanded={guideExpanded}
            onToggle={() => setGuideExpanded((prev) => !prev)}
          />
          <div key={activeNav} className="chromai-view-enter">
          {activeNav === 'dashboard' && (
            <DashboardView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              datasets={datasets}
              activeId={activeRaw.id}
              activeProcessed={activeProcessed}
              activeCalibration={activeCalibration}
              qcEvaluation={qcEvaluation}
              instruments={instruments}
              savedHistory={savedHistory}
              recentReports={recentReports}
              validationResults={validationResults}
              workflowAlertCount={workflowNotifications.length}
              lastAiSummary={lastAiSummary}
              onSelectDataset={handleSelectDataset}
              onLoadSavedRecord={handleLoadSavedRecord}
              onNavigate={navigateTo}
              onStartGuidedTour={() => {
                if (isDemoMode) {
                  navigateTo('viewer');
                  setGuidedTourActive(true);
                } else {
                  navigateTo('onboarding');
                }
              }}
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
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
              onNotify={notify}
            />
          )}

          {activeNav === 'ai' && (
            <AiLabCopilotView
              language={language}
              processed={activeProcessed}
              instruments={instruments}
              calibration={activeCalibration}
              unknowns={unknowns}
              unknownResults={activeUnknownResults}
              replicateStats={activeReplicateStats}
              qcEvaluation={qcEvaluation}
              validationReport={activeValidationReport}
              selectedPeakId={selectedPeakId}
              initialPrompt={pendingAiPrompt}
              onClearInitialPrompt={() => setPendingAiPrompt(null)}
              onInspectPeak={handleInspectPeakFromAi}
              onSaveAiSummary={setLastAiSummary}
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
            />
          )}

          {activeNav === 'spectral' && (
            <SpectralIntelligenceView
              language={language}
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
              onNotify={notify}
            />
          )}

          {activeNav === 'method-dev' && (
            <MethodDevelopmentView
              language={language}
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
              onNotify={notify}
            />
          )}

          {activeNav === 'validation' && (
            <MethodValidationView
              language={language}
              validationData={validationData}
              criteria={validationCriteria}
              onChangeValidationData={setValidationData}
              onChangeCriteria={setValidationCriteria}
              onNotify={notify}
            />
          )}

          {activeNav === 'toolkit' && <SmartLabToolkitView language={language} />}

          {activeNav === 'chemometrics' && (
            <ChemometricsView language={language} onNotify={notify} />
          )}

          {activeNav === 'lims' && (
            <LabManagementView
              language={language}
              labState={labState}
              onUpdateLabState={handleUpdateLabState}
              activeDatasetName={activeRaw.name}
              onNotify={notify}
            />
          )}

          {activeNav === 'instruments' && (
            <InstrumentIntelligenceView
              language={language}
              labState={labState}
              onUpdateLabState={handleUpdateLabState}
            />
          )}

          {activeNav === 'troubleshoot' && (
            <TroubleshootingCenterView
              language={language}
              activeProcessed={activeProcessed}
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
            />
          )}

          {activeNav === 'research' && (
            <ResearchAssistantView
              language={language}
              aiDataAuthorized={aiDataAuthorized}
              onToggleAiDataAuthorized={handleToggleAiDataAuthorized}
            />
          )}

          {activeNav === 'workflows' && (
            <WorkflowAutomationView
              language={language}
              labState={labState}
              onUpdateLabState={handleUpdateLabState}
              qcOutOfControlCount={
                qcEvaluation.violations.filter((v) => v.severity === 'reject').length
              }
              savedHistoryCount={savedHistory.length}
              activePeakCount={activeProcessed.peaks.length}
              onNavigate={setActiveNav}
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

          {activeNav === 'security' && (
            <SecurityPrivacyView
              language={language}
              isDemoMode={isDemoMode}
              user={authUser}
              aiConsent={serverAiConsent}
              onConsentUpdated={(consent) => {
                setServerAiConsent(consent);
                setAiDataAuthorized(consent.enabled);
              }}
              onUserUpdated={setAuthUser}
              onAccountDeleted={() => {
                clearMemorySessionToken();
                setAuthUser(null);
                setServerAiConsent(null);
                setAiDataAuthorized(false);
                setIsDemoMode(false);
                setActiveNav('dashboard');
              }}
              onRequestSignIn={() => setIsDemoMode(false)}
              onNotify={notify}
            />
          )}

          {activeNav === 'organization' && (
            <OrgBillingView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onTenantChanged={(orgId, wsId) => {
                setActiveTenantHeaders(orgId || null, wsId || null);
                void refreshSessionProfile();
              }}
              onNotify={notify}
            />
          )}

          {activeNav === 'portal' && (
            <CustomerPortalView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onNotify={notify}
            />
          )}

          {activeNav === 'reviews' && (
            <ReviewWorkflowView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onNotify={notify}
            />
          )}

          {activeNav === 'methods' && (
            <MethodLibraryView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onNotify={notify}
            />
          )}

          {activeNav === 'bi' && (
            <LabBiView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onNotify={notify}
            />
          )}

          {activeNav === 'developer' && (
            <ApiIntegrationsView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              onNotify={notify}
            />
          )}

          {activeNav === 'onboarding' && (
            <OnboardingWizardView
              language={language}
              isDemoMode={isDemoMode}
              onNavigate={setActiveNav}
              onNotify={notify}
            />
          )}

          {activeNav === 'owner-center' && (
            <OwnerControlCenterView
              language={language}
              authUser={authUser}
              isDemoMode={isDemoMode}
              localAuditLog={auditLog}
              onTenantChanged={(orgId, wsId) => {
                setActiveTenantHeaders(orgId || null, wsId || null);
                void refreshSessionProfile();
              }}
              onNavigate={navigateTo}
              onNotify={notify}
            />
          )}

          {activeNav === 'platform-admin' && (
            <PlatformAdminView language={language} onNotify={notify} />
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
          </div>
        </main>
        <GuidedTourOverlay
          language={language}
          active={isDemoMode && guidedTourActive}
          onClose={() => setGuidedTourActive(false)}
          onNavigate={setActiveNav}
        />
      </div>

      {/* Unified Global Search Modal (Cmd/Ctrl+K) */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-start justify-center pt-16 px-4 no-print"
          onClick={() => setSearchOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Unified Laboratory Search"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  language === 'ar'
                    ? 'ابحث عن الوحدات، الحاسبات، العينات، الكواشف، الأجهزة، أو الدفتر المخبري...'
                    : 'Search modules, calculators (molarity, FTIR, PCA, ICH), samples, reagents, ELN...'
                }
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-hidden"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchResults.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No matching laboratory modules or records found.
                </div>
              ) : (
                searchResults.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={hit.onSelect}
                    className="w-full text-start px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {hit.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{hit.subtitle}</div>
                    </div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400 shrink-0">
                      {hit.category}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Global Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
