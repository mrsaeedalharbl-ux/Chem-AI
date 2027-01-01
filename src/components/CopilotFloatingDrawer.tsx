import React from 'react';
import {
  CalibrationResult,
  InstrumentProfile,
  ProcessedChromatogram,
  QcEvaluationResult,
  ReplicateStats,
  UnknownQuantResult,
  UnknownSampleEntry,
} from '../engine/types';
import { MethodValidationReport } from '../engine/validationCenterEngine';
import { MolecularCompoundRecord, PeakCompoundLink } from '../engine/molecularTypes';
import { Language } from '../i18n/translations';
import { useCopilotConversation } from '../context/CopilotConversationContext';
import { AiLabCopilotView } from './AiLabCopilotView';
import { AiLabCopilotIcon } from './ui/ScientificIcons';

interface CopilotFloatingDrawerProps {
  language: Language;
  activeNav: string;
  processed: ProcessedChromatogram;
  instruments: InstrumentProfile[];
  calibration: CalibrationResult | null;
  unknowns: UnknownSampleEntry[];
  unknownResults: UnknownQuantResult[];
  replicateStats: ReplicateStats;
  qcEvaluation: QcEvaluationResult;
  validationReport: MethodValidationReport;
  selectedPeakId: string | null;
  onInspectPeak: (peakId: string) => void;
  onSaveAiSummary?: (summary: string) => void;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
  activeCompound?: MolecularCompoundRecord | null;
  peakLinks?: Record<string, PeakCompoundLink>;
  onOpenFullCopilot: () => void;
  onOpenMolecularExplorer?: () => void;
}

export const CopilotHeaderButton: React.FC<{
  language: Language;
  activeNav: string;
}> = ({ language, activeNav }) => {
  const { drawerOpen, toggleDrawer, activeMessages } = useCopilotConversation();
  if (activeNav === 'ai') return null;

  return (
    <button
      type="button"
      data-testid="header-copilot-drawer-btn"
      onClick={toggleDrawer}
      aria-expanded={drawerOpen}
      aria-label={language === 'ar' ? 'فتح المساعد الذكي' : 'Open AI Lab Copilot'}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
        drawerOpen
          ? 'bg-blue-700 text-white border-blue-700'
          : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-950/70'
      }`}
    >
      <AiLabCopilotIcon className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden sm:inline">
        {language === 'ar' ? 'المساعد الذكي' : 'AI Copilot'}
      </span>
      {activeMessages.length > 0 && (
        <span
          className={`font-mono text-[10px] px-1.5 py-0.2 rounded-sm ${
            drawerOpen
              ? 'bg-white/20 text-white'
              : 'bg-blue-700 text-white dark:bg-blue-500'
          }`}
        >
          {activeMessages.length}
        </span>
      )}
    </button>
  );
};

export const CopilotFloatingDrawer: React.FC<CopilotFloatingDrawerProps> = ({
  language,
  activeNav,
  processed,
  instruments,
  calibration,
  unknowns,
  unknownResults,
  replicateStats,
  qcEvaluation,
  validationReport,
  selectedPeakId,
  onInspectPeak,
  onSaveAiSummary,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
  activeCompound,
  peakLinks,
  onOpenFullCopilot,
  onOpenMolecularExplorer,
}) => {
  const { drawerOpen, setDrawerOpen } = useCopilotConversation();

  if (!drawerOpen || activeNav === 'ai') return null;

  return (
    <div
      data-testid="copilot-floating-drawer"
      className="fixed inset-0 z-40 flex justify-end no-print pointer-events-none"
    >
      {/* Subtle backdrop that closes drawer when clicked */}
      <div
        className="fixed inset-0 bg-slate-950/25 backdrop-blur-[1px] pointer-events-auto"
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label={language === 'ar' ? 'المساعد الذكي للمختبر' : 'AI Lab Copilot Drawer'}
        className="relative z-10 pointer-events-auto w-full max-w-md sm:max-w-lg h-full bg-white dark:bg-slate-900 border-s border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
      >
        <AiLabCopilotView
          variant="drawer"
          language={language}
          processed={processed}
          instruments={instruments}
          calibration={calibration}
          unknowns={unknowns}
          unknownResults={unknownResults}
          replicateStats={replicateStats}
          qcEvaluation={qcEvaluation}
          validationReport={validationReport}
          selectedPeakId={selectedPeakId}
          onInspectPeak={(pid) => {
            onInspectPeak(pid);
            setDrawerOpen(false);
          }}
          onSaveAiSummary={onSaveAiSummary}
          aiDataAuthorized={aiDataAuthorized}
          onToggleAiDataAuthorized={onToggleAiDataAuthorized}
          activeCompound={activeCompound}
          peakLinks={peakLinks}
          onOpenMolecularExplorer={() => {
            onOpenMolecularExplorer?.();
            setDrawerOpen(false);
          }}
          onExpandToFullPage={() => {
            setDrawerOpen(false);
            onOpenFullCopilot();
          }}
          onCloseDrawer={() => setDrawerOpen(false)}
        />
      </aside>
    </div>
  );
};
