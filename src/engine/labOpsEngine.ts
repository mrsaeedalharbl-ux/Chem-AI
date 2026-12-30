/**
 * Laboratory Operations Engine (Modules 7, 8, 9, 12):
 * - Lightweight LIMS & ELN data structures + deterministic QR matrix generator
 * - 12-Technique Instrument Intelligence Registry & File Format Recognizer
 * - Evidence-Based Analytical Troubleshooting Knowledge Base with mandatory safety warnings
 * - Configurable Workflow Automation Rules Evaluator
 *
 * DISCLAIMER: Lightweight research/laboratory organization tool — NOT a certified LIMS or 21 CFR Part 11 system.
 * Instrument module is offline data-workflow only and never sends commands to physical instruments.
 */

export type SampleWorkflowStatus =
  | 'Received'
  | 'In Preparation'
  | 'Queued for Analysis'
  | 'Analyzed'
  | 'Pending Review'
  | 'Completed';

export interface LimsSampleRecord {
  id: string;
  sampleCode: string;
  name: string;
  sampleType: string;
  matrix: string;
  collectionDate: string;
  receivedDate: string;
  analyst: string;
  status: SampleWorkflowStatus;
  storageLocation: string;
  linkedDatasetId?: string;
  notes?: string;
  isSynthetic?: boolean;
}

export interface ReagentRecord {
  id: string;
  name: string;
  casNumber: string;
  lotNumber: string;
  supplier: string;
  expirationDate: string;
  storageRequirements: string;
  safetyHazard: string;
  quantity: string;
  isSynthetic?: boolean;
}

export interface ReferenceStandardRecord {
  id: string;
  name: string;
  isCrm: boolean;
  certificateId: string;
  purityPercent: number;
  lotNumber: string;
  expirationDate: string;
  traceability: string;
  storageLocation: string;
  isSynthetic?: boolean;
}

export interface InstrumentAssetRecord {
  id: string;
  name: string;
  technique:
    | 'HPLC'
    | 'UHPLC'
    | 'GC'
    | 'GC-MS'
    | 'LC-MS'
    | 'ICP-OES'
    | 'ICP-MS'
    | 'IC'
    | 'FTIR'
    | 'UV-Vis'
    | 'Raman'
    | 'NMR';
  manufacturer: string;
  model: string;
  serialNumber: string;
  status: 'Operational' | 'Calibration Due' | 'Maintenance Required' | 'Offline';
  lastCalibrationDate: string;
  nextCalibrationDue: string;
  nextMaintenanceDue: string;
  supportedOpenFormats: string[];
  serviceNotes: string;
  performanceTrendRsd: number[]; // Recent check-standard %RSD trend
  isSynthetic?: boolean;
}

export interface ElnEntryRecord {
  id: string;
  title: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  procedure: string;
  observations: string;
  linkedSampleCodes: string[];
  linkedDatasetName?: string;
  attachments: string[];
  status: 'Draft' | 'Submitted for Review' | 'Reviewed';
  isSynthetic?: boolean;
}

export interface WorkflowRuleConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  thresholdDays?: number;
}

export interface WorkflowNotificationItem {
  id: string;
  ruleId: string;
  severity: 'info' | 'warning' | 'action-required';
  title: string;
  details: string;
  targetNav: string;
}

export interface LabWorkspaceState {
  samples: LimsSampleRecord[];
  reagents: ReagentRecord[];
  standards: ReferenceStandardRecord[];
  instrumentAssets: InstrumentAssetRecord[];
  elnEntries: ElnEntryRecord[];
  workflowRules: WorkflowRuleConfig[];
}

// ============================================================================
// DETERMINISTIC MINI QR MATRIX GENERATOR (FOR SAMPLE BARCODE/QR LABELS)
// ============================================================================

export function buildDeterministicQrMatrix(code: string, size = 15): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  // Draw 3 finder corners (5x5)
  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const edge = r === 0 || r === 4 || c === 0 || c === 4;
        const center = r === 2 && c === 2;
        grid[r0 + r][c0 + c] = edge || center;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 5);
  drawFinder(size - 5, 0);

  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 6 && c < 6) || (r < 6 && c >= size - 6) || (r >= size - 6 && c < 6);
      if (inFinder) continue;
      hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

// ============================================================================
// MODULE 8: OPEN FILE FORMAT RECOGNITION & VALIDATION
// ============================================================================

export interface FormatInspectionResult {
  fileName: string;
  recognizedFormat: string;
  suggestedTechnique: string;
  isOpenDocumentedFormat: boolean;
  validationStatus: 'Supported (Open Format)' | 'Vendor Proprietary (Export to Open Format Required)' | 'Unknown Format';
  guidance: string;
}

export function inspectAnalyticalFileFormat(fileName: string, headerSnippet = ''): FormatInspectionResult {
  const lower = fileName.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  const head = headerSnippet.slice(0, 600);

  if (ext === '.jdx' || ext === '.dx' || head.includes('##JCAMP-DX')) {
    return {
      fileName,
      recognizedFormat: 'JCAMP-DX (IUPAC Open Spectral/Chromatographic Exchange)',
      suggestedTechnique: head.includes('INFRARED') ? 'FTIR' : head.includes('MASS') ? 'MS' : 'Chromatography / Spectroscopy',
      isOpenDocumentedFormat: true,
      validationStatus: 'Supported (Open Format)',
      guidance: 'Directly importable in ChromAI via New Analysis or Spectral Intelligence.',
    };
  }
  if (ext === '.mzml' || ext === '.mzxml' || head.includes('<mzML')) {
    return {
      fileName,
      recognizedFormat: 'HUPO-PSI mzML / mzXML (Open Mass Spectrometry XML)',
      suggestedTechnique: 'LC-MS / GC-MS',
      isOpenDocumentedFormat: true,
      validationStatus: 'Supported (Open Format)',
      guidance: 'Open MS exchange standard; export TIC or extracted ion trace (CSV) for peak integration in ChromAI.',
    };
  }
  if (ext === '.cdf' || ext === '.nc') {
    return {
      fileName,
      recognizedFormat: 'ANDI / NetCDF (ASTM E1947 Chromatography Exchange)',
      suggestedTechnique: 'GC / HPLC / GC-MS',
      isOpenDocumentedFormat: true,
      validationStatus: 'Supported (Open Format)',
      guidance: 'Open ASTM binary exchange format; convert to ASCII/CSV from vendor CDS for direct curve loading.',
    };
  }
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt' || ext === '.xlsx') {
    const isLabSolutions = head.includes('[Header]') || head.includes('R.Time') || head.includes('LabSolutions');
    return {
      fileName,
      recognizedFormat: isLabSolutions ? 'Shimadzu LabSolutions ASCII/CSV Export' : 'Delimited Analytical Table (CSV/TSV/XLSX)',
      suggestedTechnique: 'GC / HPLC / IC / FTIR / UV-Vis / Raman',
      isOpenDocumentedFormat: true,
      validationStatus: 'Supported (Open Format)',
      guidance: 'Fully supported with automatic column & metadata extraction in New Analysis and Spectral Intelligence.',
    };
  }
  if (['.gcd', '.lcd', '.raw', '.d', '.wiff', '.qgd', '.spc', '.fid'].includes(ext)) {
    return {
      fileName,
      recognizedFormat: `Proprietary Vendor Binary (${ext.toUpperCase()})`,
      suggestedTechnique: 'Vendor CDS / Instrument Suite',
      isOpenDocumentedFormat: false,
      validationStatus: 'Vendor Proprietary (Export to Open Format Required)',
      guidance:
        'ChromAI does not claim unsupported native binary decoding for this vendor file. Export as CSV, TXT, JCAMP-DX, or mzML from the instrument CDS software first.',
    };
  }

  return {
    fileName,
    recognizedFormat: ext ? `Unrecognized Extension (${ext})` : 'Unknown File',
    suggestedTechnique: 'Unknown',
    isOpenDocumentedFormat: false,
    validationStatus: 'Unknown Format',
    guidance: 'Verify file encoding and export as two-column CSV (X, Y) or JCAMP-DX.',
  };
}

// ============================================================================
// MODULE 9: EVIDENCE-BASED TROUBLESHOOTING KNOWLEDGE BASE
// ============================================================================

export interface TroubleshootingSymptomEntry {
  id: string;
  technique: 'HPLC' | 'GC' | 'UV-Vis' | 'FTIR';
  symptom: string;
  safetyWarning: string;
  possibleCauses: {
    cause: string;
    evidenceIndicator: string;
    safeVerificationSteps: string[];
    distinguishingObservation: string;
    referenceDoc: string;
  }[];
}

export const TROUBLESHOOTING_KB: TroubleshootingSymptomEntry[] = [
  {
    id: 'hplc-high-backpressure',
    technique: 'HPLC',
    symptom: 'High Backpressure / Pressure Spike',
    safetyWarning:
      'SAFETY WARNING: HPLC/UHPLC systems operate at 200–1000+ bar. Always stop pump flow and verify 0 bar on the pressure transducer before loosening fittings. Wear eye protection and nitrile gloves.',
    possibleCauses: [
      {
        cause: 'Plugged inline filter, guard column, or column inlet frit',
        evidenceIndicator: 'Gradual or sudden pressure rise independent of mobile phase viscosity change.',
        safeVerificationSteps: [
          'Disconnect column outlet and observe pressure; if pressure remains high, disconnect column inlet safely at 0 bar.',
          'Run pump at low flow (0.2 mL/min) into waste container to isolate blockage upstream vs. inside column.',
        ],
        distinguishingObservation: 'If pressure drops to near-zero when the column is disconnected, blockage is localized in the guard/analytical column inlet frit.',
        referenceDoc: 'Snyder, Kirkland & Dolan — Introduction to Modern Liquid Chromatography; Vendor HPLC Maintenance Guide.',
      },
      {
        cause: 'Buffer salt precipitation in high organic mobile phase',
        evidenceIndicator: 'Pressure spike occurs shortly after gradient reaches high % acetonitrile/methanol with phosphate buffer.',
        safeVerificationSteps: [
          'Check buffer solubility at peak %B organic composition.',
          'Flush system thoroughly with 100% HPLC-grade water at reduced flow rate before introducing organic solvent.',
        ],
        distinguishingObservation: 'Pressure recovers after warm aqueous flush (100% water) and white crystalline residue may appear near pump seals.',
        referenceDoc: 'USP <621> Chromatography — Mobile Phase Preparation Best Practices.',
      },
    ],
  },
  {
    id: 'hplc-peak-tailing',
    technique: 'HPLC',
    symptom: 'Peak Tailing (USP Tf > 1.5) or Peak Splitting',
    safetyWarning:
      'SAFETY WARNING: Depressurize system before opening column oven or swapping guard cartridges. Ensure heated column compartment has cooled below 40 °C.',
    possibleCauses: [
      {
        cause: 'Secondary silanol interactions with basic analytes or aged stationary phase',
        evidenceIndicator: 'Basic/polar peaks show elevated USP Tf (>1.5) while neutral markers remain symmetric (Tf ≈ 1.0–1.2).',
        safeVerificationSteps: [
          'Verify mobile phase buffer pH and ionic strength.',
          'Inject a neutral column test mix (e.g., uracil/toluene/naphthalene) to benchmark column plate count N and Tf.',
        ],
        distinguishingObservation: 'If neutral test probes are symmetric but basic analytes tail, silanol interaction or inadequate buffering is indicated.',
        referenceDoc: 'ICH Q14 Analytical Procedure Development; Column Care & Use Manual.',
      },
      {
        cause: 'Column inlet void or poorly seated capillary fitting (extra-column dead volume)',
        evidenceIndicator: 'ALL peaks across the chromatogram exhibit simultaneous tailing, fronting, or doublets/splitting.',
        safeVerificationSteps: [
          'Inspect tube-end seating depth against ferrule/nut manufacturer specification.',
          'Replace guard cartridge and re-test peak symmetry.',
        ],
        distinguishingObservation: 'Splitting affecting every peak equally strongly points to a physical void at the column head or bad connection.',
        referenceDoc: 'Agilent / Waters / Shimadzu HPLC Troubleshooting Reference.',
      },
    ],
  },
  {
    id: 'hplc-carryover',
    technique: 'HPLC',
    symptom: 'Carryover in Blank Injections / Retention Time Shift',
    safetyWarning:
      'SAFETY WARNING: Handle strong needle-wash solvents (methanol, acetonitrile, isopropanol) in a ventilated area away from ignition sources.',
    possibleCauses: [
      {
        cause: 'Insufficient autosampler needle wash or worn rotor seal',
        evidenceIndicator: 'Blank run immediately following high-concentration standard shows ghost peak at exact analyte RT.',
        safeVerificationSteps: [
          'Run two consecutive solvent blanks after high standard and compare residual peak area decay.',
          'Verify wash solvent solubility for the target analyte.',
        ],
        distinguishingObservation: 'Exponentially decaying peak area across sequential blanks confirms carryover rather than solvent contamination.',
        referenceDoc: 'FDA Bioanalytical Method Validation Guidance — Carryover Assessment.',
      },
      {
        cause: 'Mobile phase degasser failure or gradient proportioning valve drift',
        evidenceIndicator: 'Retention times drift systematically across batch or pressure fluctuates rhythmically.',
        safeVerificationSteps: [
          'Verify fresh mobile phase degassing and check pump pressure ripple (< 2% of nominal pressure).',
          'Run an isocratic premixed mobile phase test to isolate proportioning valve accuracy.',
        ],
        distinguishingObservation: 'If premixed isocratic RT is stable while online-mixed RT drifts, proportioning valve calibration is suspect.',
        referenceDoc: 'Vendor Gradient Proportioning Verification Procedure.',
      },
    ],
  },
  {
    id: 'gc-baseline-drift-ghost',
    technique: 'GC',
    symptom: 'GC Baseline Drift, Column Bleed, or Ghost Peaks',
    safetyWarning:
      'SAFETY WARNING: GC inlets, ovens, and FID/MS transfer lines exceed 250–350 °C (severe burn hazard). If hydrogen carrier/fuel gas is used, check for leaks with an electronic leak detector before heating — NEVER use open flame.',
    possibleCauses: [
      {
        cause: 'Septum bleed, contaminated inlet liner, or stationary phase thermal bleed',
        evidenceIndicator: 'Rising baseline during high-temperature ramp (>220 °C) or recurring late-eluting ghost peaks in blank runs.',
        safeVerificationSteps: [
          'Perform a "no-injection" blank temperature program run to separate inlet/syringe contamination from column bleed.',
          'Inspect liner for charred sample deposits and replace high-temperature low-bleed septum after cooling inlet < 50 °C.',
        ],
        distinguishingObservation: 'Ghost peaks appearing during a no-injection blank indicate septum or column contamination rather than syringe/vial carryover.',
        referenceDoc: 'Shimadzu Nexis GC-2030 Maintenance Manual; ASTM E260 Gas Chromatography Practice.',
      },
      {
        cause: 'Carrier gas leak or oxygen/moisture trap exhaustion',
        evidenceIndicator: 'Retention time instability paired with elevated baseline noise and accelerated column degradation.',
        safeVerificationSteps: [
          'Check carrier gas cylinder pressure, trap color indicators, and perform pressure-decay leak test at ambient temperature.',
        ],
        distinguishingObservation: 'Failed pressure-decay check or elevated m/z 28/32 (N₂/O₂ on GC-MS) confirms an air leak.',
        referenceDoc: 'GC Carrier Gas Purity & Leak Detection Standard Operating Guidelines.',
      },
    ],
  },
  {
    id: 'gc-peak-tailing-sensitivity',
    technique: 'GC',
    symptom: 'GC Peak Tailing or Sudden Loss of Sensitivity',
    safetyWarning:
      'SAFETY WARNING: Cool GC injector and FID/TCD detector completely and shut off H₂/Air gases before replacing liners, gold seals, or trimming capillary columns.',
    possibleCauses: [
      {
        cause: 'Active sites in inlet liner, broken glass wool, or un-deactivated column head',
        evidenceIndicator: 'Active/polar analytes show strong tailing (Tf > 1.5) and reduced response factor compared to alkanes.',
        safeVerificationSteps: [
          'Replace inlet liner with deactivated wool liner and trim 30–50 cm from the column inlet end cleanly using a ceramic wafer.',
        ],
        distinguishingObservation: 'Immediate restoration of peak symmetry and sensitivity after liner swap confirms inlet activity.',
        referenceDoc: 'Grob Test Mix Capillary Column Evaluation Protocol.',
      },
    ],
  },
  {
    id: 'uvvis-stray-light-baseline',
    technique: 'UV-Vis',
    symptom: 'Unstable UV-Vis Baseline, Stray Light, or Blank Mismatch',
    safetyWarning:
      'SAFETY WARNING: Deuterium UV lamps emit intense short-wave UV radiation (eye/skin hazard) and operate at high temperature. Never view energized lamp directly.',
    possibleCauses: [
      {
        cause: 'Cuvette material cutoff (plastic/glass used below 320 nm) or dirty optical faces',
        evidenceIndicator: 'Steep absorbance wall below 300 nm or irreproducible baseline offsets.',
        safeVerificationSteps: [
          'Confirm fused silica / quartz cuvettes (190–2500 nm) are used for UV measurements.',
          'Run matched empty/solvent cuvette blank scan across target wavelength range.',
        ],
        distinguishingObservation: 'Switching to verified quartz cuvettes removes the <300 nm absorption cutoff immediately.',
        referenceDoc: 'USP <857> Ultraviolet-Visible Spectroscopy.',
      },
      {
        cause: 'High absorbance nonlinearity (> 1.5–2.0 AU) approaching stray-light ceiling',
        evidenceIndicator: 'Calibration curve bends downward (negative curvature) at high concentration standards.',
        safeVerificationSteps: [
          'Dilute sample volumetrically so peak absorbance falls within 0.2–1.0 AU.',
        ],
        distinguishingObservation: 'Linearity returns once sample absorbance is brought below 1.0 AU.',
        referenceDoc: 'ASTM E387 Stray Radiant Power Ratio Method.',
      },
    ],
  },
  {
    id: 'ftir-background-atmosphere',
    technique: 'FTIR',
    symptom: 'FTIR Atmospheric CO₂/H₂O Interference or Weak ATR Signal',
    safetyWarning:
      'SAFETY WARNING: Never apply excessive mechanical force on fragile Ge/ZnSe ATR crystals; consult crystal hardness limits before clamping hard solids.',
    possibleCauses: [
      {
        cause: 'Stale background spectrum or fluctuating purge/room humidity',
        evidenceIndicator: 'Sharp fine-structure water vapor bands (3500–3900 & 1400–1800 cm⁻¹) or CO₂ doublet at ~2349 cm⁻¹ (positive or inverted).',
        safeVerificationSteps: [
          'Clean ATR crystal with isopropanol, allow complete evaporation, and acquire a fresh background scan immediately prior to sample measurement.',
        ],
        distinguishingObservation: 'Inverted (negative) peaks at 2349 cm⁻¹ specifically indicate higher CO₂ during background than during sample acquisition.',
        referenceDoc: 'ASTM E1421 FTIR Performance Verification Practice.',
      },
      {
        cause: 'Poor sample-to-ATR crystal optical contact',
        evidenceIndicator: 'Uniformly weak absorbance (< 0.05 AU) and low S/N across entire spectrum.',
        safeVerificationSteps: [
          'Apply calibrated anvil pressure for solid samples or ensure full droplet coverage of the ATR crystal face for liquids.',
        ],
        distinguishingObservation: 'Band intensity increases reproducibly upon re-seating sample contact without shifting peak wavenumbers.',
        referenceDoc: 'Griffiths & de Haseth — Fourier Transform Infrared Spectrometry.',
      },
    ],
  },
];

// ============================================================================
// MODULE 12: CONFIGURABLE WORKFLOW AUTOMATION ENGINE
// ============================================================================

export function evaluateWorkflowAutomation(params: {
  labState: LabWorkspaceState;
  qcOutOfControlCount: number;
  savedHistoryCount: number;
  activePeakCount: number;
  nowIso?: string;
}): WorkflowNotificationItem[] {
  const { labState, qcOutOfControlCount, savedHistoryCount, activePeakCount } = params;
  const nowMs = params.nowIso ? new Date(params.nowIso).getTime() : Date.now();
  const dayMs = 86400000;
  const items: WorkflowNotificationItem[] = [];

  const isEnabled = (id: string) => labState.workflowRules.find((r) => r.id === id)?.enabled ?? false;
  const getDays = (id: string, fallback: number) =>
    labState.workflowRules.find((r) => r.id === id)?.thresholdDays ?? fallback;

  // 1. Expiring standards & reagents
  if (isEnabled('rule-expiring-standards')) {
    const windowDays = getDays('rule-expiring-standards', 30);
    for (const std of labState.standards) {
      const daysLeft = Math.ceil((new Date(std.expirationDate).getTime() - nowMs) / dayMs);
      if (daysLeft <= windowDays) {
        items.push({
          id: `wf-std-${std.id}`,
          ruleId: 'rule-expiring-standards',
          severity: daysLeft <= 0 ? 'action-required' : 'warning',
          title:
            daysLeft <= 0
              ? `Expired Standard: ${std.name}`
              : `Standard Expiring in ${daysLeft}d: ${std.name}`,
          details: `Lot ${std.lotNumber} (CoA ${std.certificateId}) expires ${std.expirationDate}. Quarantine or re-order before quantitative runs.`,
          targetNav: 'lims',
        });
      }
    }
    for (const r of labState.reagents) {
      const daysLeft = Math.ceil((new Date(r.expirationDate).getTime() - nowMs) / dayMs);
      if (daysLeft <= windowDays) {
        items.push({
          id: `wf-reag-${r.id}`,
          ruleId: 'rule-expiring-standards',
          severity: daysLeft <= 0 ? 'action-required' : 'warning',
          title:
            daysLeft <= 0
              ? `Expired Reagent: ${r.name}`
              : `Reagent Expiring in ${daysLeft}d: ${r.name}`,
          details: `CAS ${r.casNumber} · Lot ${r.lotNumber} expires ${r.expirationDate}.`,
          targetNav: 'lims',
        });
      }
    }
  }

  // 2. Instrument calibration & maintenance reminders
  if (isEnabled('rule-instrument-cal')) {
    const windowDays = getDays('rule-instrument-cal', 21);
    for (const inst of labState.instrumentAssets) {
      const daysLeft = Math.ceil((new Date(inst.nextCalibrationDue).getTime() - nowMs) / dayMs);
      if (daysLeft <= windowDays || inst.status !== 'Operational') {
        items.push({
          id: `wf-inst-${inst.id}`,
          ruleId: 'rule-instrument-cal',
          severity: daysLeft <= 0 || inst.status === 'Maintenance Required' ? 'action-required' : 'warning',
          title: `Instrument Calibration / Service: ${inst.name}`,
          details: `Status: ${inst.status} · Next calibration due ${inst.nextCalibrationDue} (${daysLeft}d).`,
          targetNav: 'instruments',
        });
      }
    }
  }

  // 3. Missing sample metadata & pending sample reviews
  if (isEnabled('rule-missing-metadata')) {
    for (const s of labState.samples) {
      const missing: string[] = [];
      if (!s.matrix.trim()) missing.push('Matrix');
      if (!s.analyst.trim()) missing.push('Analyst');
      if (!s.storageLocation.trim()) missing.push('Storage Location');
      if (missing.length > 0) {
        items.push({
          id: `wf-meta-${s.id}`,
          ruleId: 'rule-missing-metadata',
          severity: 'warning',
          title: `Incomplete Sample Metadata: ${s.sampleCode}`,
          details: `Missing fields: ${missing.join(', ')}. Complete before final analytical sign-off.`,
          targetNav: 'lims',
        });
      }
    }
  }

  if (isEnabled('rule-pending-reviews')) {
    const pendingSamples = labState.samples.filter((s) => s.status === 'Pending Review');
    if (pendingSamples.length > 0) {
      items.push({
        id: 'wf-pending-samples',
        ruleId: 'rule-pending-reviews',
        severity: 'info',
        title: `${pendingSamples.length} Sample(s) Pending Analyst Review`,
        details: `Samples awaiting review: ${pendingSamples.map((s) => s.sampleCode).join(', ')}.`,
        targetNav: 'lims',
      });
    }
    const draftElns = labState.elnEntries.filter((e) => e.status === 'Draft');
    if (draftElns.length > 0) {
      items.push({
        id: 'wf-draft-eln',
        ruleId: 'rule-pending-reviews',
        severity: 'info',
        title: `${draftElns.length} Draft ELN Notebook Entry(s) Incomplete`,
        details: `Review and submit: ${draftElns.map((e) => e.title).join('; ')}.`,
        targetNav: 'lims',
      });
    }
  }

  // 4. Daily QC Summary & Auto-Report Readiness
  if (isEnabled('rule-daily-qc') && qcOutOfControlCount > 0) {
    items.push({
      id: 'wf-qc-alert',
      ruleId: 'rule-daily-qc',
      severity: 'action-required',
      title: `Daily QC Summary: ${qcOutOfControlCount} Westgard Rule Flag(s)`,
      details: 'Review Shewhart/Levey-Jennings control chart and run AI QC Assistant investigation before releasing batch results.',
      targetNav: 'qc',
    });
  }

  if (isEnabled('rule-auto-report-ready') && activePeakCount > 0) {
    items.push({
      id: 'wf-report-ready',
      ruleId: 'rule-auto-report-ready',
      severity: 'info',
      title: 'Analysis Ready for A4 PDF Report Generation',
      details: `Active chromatogram (${activePeakCount} integrated peaks) and ${savedHistoryCount} saved run(s) ready for review and export.`,
      targetNav: 'reports',
    });
  }

  return items;
}

// ============================================================================
// INITIAL SYNTHETIC LAB OPERATIONS WORKSPACE STATE
// ============================================================================

export function buildInitialLabState(): LabWorkspaceState {
  return {
    samples: [
      {
        id: 'smp-1',
        sampleCode: 'LAB-2026-0104',
        name: '[Sample Record] Pharmaceutical Tablet Extract — Lot A',
        sampleType: 'Finished Product Assay',
        matrix: 'Aqueous Methanol (50:50 v/v)',
        collectionDate: '2026-12-26',
        receivedDate: '2026-12-27',
        analyst: 'Dr. S. Al-Mansoor',
        status: 'Pending Review',
        storageLocation: 'Cold Cabinet B2 (4 °C)',
        linkedDatasetId: 'syn-gc-2030-mix',
        notes: 'Filtered through 0.22 µm PTFE syringe filter prior to injection.',
        isSynthetic: true,
      },
      {
        id: 'smp-2',
        sampleCode: 'LAB-2026-0105',
        name: '[Sample Record] Surface Water VOC Grab — Site W3',
        sampleType: 'Environmental Screening',
        matrix: 'Surface Water (Preserved pH < 2)',
        collectionDate: '2026-12-27',
        receivedDate: '2026-12-28',
        analyst: 'M. Hassan',
        status: 'Analyzed',
        storageLocation: 'VOC Refrigerator R1 (4 °C)',
        linkedDatasetId: 'syn-batch-sample-2',
        notes: 'Observed mild RT shift in Batch Comparison — flagged for column check.',
        isSynthetic: true,
      },
      {
        id: 'smp-3',
        sampleCode: 'LAB-2026-0106',
        name: '[Sample Record] Olive Oil Authenticity Blend — B12',
        sampleType: 'Food Quality',
        matrix: 'Lipid / Hexane Extract',
        collectionDate: '2026-12-28',
        receivedDate: '2026-12-29',
        analyst: '',
        status: 'In Preparation',
        storageLocation: 'Amber Vial Rack A4',
        notes: 'Pending analyst assignment.',
        isSynthetic: true,
      },
    ],
    reagents: [
      {
        id: 'reag-1',
        name: 'Acetonitrile (HPLC Gradient Grade ≥99.9%)',
        casNumber: '75-05-8',
        lotNumber: 'ACN-26109',
        supplier: 'Merck Supelco',
        expirationDate: '2027-08-31',
        storageRequirements: 'Flammable Solvent Cabinet (Ambient)',
        safetyHazard: 'Flammable liquid; Acute toxicity (H225, H302+H312+H332, H319)',
        quantity: '2.5 L (1.8 L remaining)',
        isSynthetic: true,
      },
      {
        id: 'reag-2',
        name: 'Formic Acid (LC-MS Grade 99%)',
        casNumber: '64-18-6',
        lotNumber: 'FA-25041',
        supplier: 'Fisher Optima',
        expirationDate: '2027-01-14',
        storageRequirements: 'Corrosive Acid Cabinet (15–25 °C)',
        safetyHazard: 'Corrosive; Severe skin burns & eye damage (H226, H314)',
        quantity: '100 mL (35 mL remaining)',
        isSynthetic: true,
      },
      {
        id: 'reag-3',
        name: 'Methanol (GC/HPLC Grade)',
        casNumber: '67-56-1',
        lotNumber: 'ME-26018',
        supplier: 'Honeywell Burdick & Jackson',
        expirationDate: '2027-11-30',
        storageRequirements: 'Flammable Solvent Cabinet',
        safetyHazard: 'Flammable; Toxic if swallowed/inhaled (H225, H301, H370)',
        quantity: '4.0 L (3.2 L remaining)',
        isSynthetic: true,
      },
    ],
    standards: [
      {
        id: 'std-1',
        name: 'BTEX Multi-Component Calibration Mix (2000 µg/mL)',
        isCrm: true,
        certificateId: 'CRM-NIST-84912',
        purityPercent: 99.4,
        lotNumber: 'BTX-2026-04',
        expirationDate: '2027-01-18',
        traceability: 'NIST SRM 1584a (Gravimetric)',
        storageLocation: 'Freezer F1 (-20 °C)',
        isSynthetic: true,
      },
      {
        id: 'std-2',
        name: 'Caffeine Analytical Reference Standard',
        isCrm: true,
        certificateId: 'CRM-USP-1085003',
        purityPercent: 99.8,
        lotNumber: 'CAF-2026-11',
        expirationDate: '2028-04-30',
        traceability: 'USP Reference Standard Lot R09120',
        storageLocation: 'Desiccator D2 (Ambient)',
        isSynthetic: true,
      },
    ],
    instrumentAssets: [
      {
        id: 'asset-gc-2030',
        name: 'Shimadzu Nexis GC-2030 #1',
        technique: 'GC',
        manufacturer: 'Shimadzu',
        model: 'Nexis GC-2030 (FID/TCD)',
        serialNumber: 'C12485901124',
        status: 'Operational',
        lastCalibrationDate: '2026-10-15',
        nextCalibrationDue: '2027-04-15',
        nextMaintenanceDue: '2027-01-20',
        supportedOpenFormats: ['LabSolutions ASCII/CSV', 'ANDI NetCDF', 'JCAMP-DX'],
        serviceNotes: 'Inlet liner & septum replaced 2026-12-10. FID jet cleaned.',
        performanceTrendRsd: [0.82, 0.91, 0.78, 1.05, 1.12, 0.94],
        isSynthetic: true,
      },
      {
        id: 'asset-hplc-1260',
        name: 'Agilent 1260 Infinity II DAD',
        technique: 'HPLC',
        manufacturer: 'Agilent',
        model: '1260 Infinity II (Quat Pump + DAD)',
        serialNumber: 'DEAEQ44219',
        status: 'Calibration Due',
        lastCalibrationDate: '2026-07-05',
        nextCalibrationDue: '2027-01-08',
        nextMaintenanceDue: '2027-01-12',
        supportedOpenFormats: ['CSV/TSV Export', 'ANDI NetCDF', 'JCAMP-DX'],
        serviceNotes: 'Holmium oxide wavelength accuracy check due within 10 days.',
        performanceTrendRsd: [0.45, 0.51, 0.62, 0.58, 0.89, 1.34],
        isSynthetic: true,
      },
      {
        id: 'asset-lcms-8060',
        name: 'LC-MS/MS Triple Quad (Offline Data Workflow)',
        technique: 'LC-MS',
        manufacturer: 'Shimadzu',
        model: 'LCMS-8060NX',
        serialNumber: 'O2194830041',
        status: 'Operational',
        lastCalibrationDate: '2026-11-20',
        nextCalibrationDue: '2027-05-20',
        nextMaintenanceDue: '2027-02-15',
        supportedOpenFormats: ['mzML', 'mzXML', 'CSV TIC/XIC'],
        serviceNotes: 'ESI capillary cleaned; mass axis tuning verified with PPG standard.',
        performanceTrendRsd: [1.4, 1.25, 1.32, 1.18, 1.44, 1.29],
        isSynthetic: true,
      },
      {
        id: 'asset-ftir-nicolet',
        name: 'ATR-FTIR Benchtop Spectrometer',
        technique: 'FTIR',
        manufacturer: 'Thermo Scientific',
        model: 'Nicolet iS20 (Diamond ATR)',
        serialNumber: 'AHX2201844',
        status: 'Operational',
        lastCalibrationDate: '2026-11-01',
        nextCalibrationDue: '2027-05-01',
        nextMaintenanceDue: '2027-03-01',
        supportedOpenFormats: ['CSV (Wavenumber, Abs/%T)', 'JCAMP-DX'],
        serviceNotes: 'Polystyrene film wavenumber check passed within ±0.4 cm⁻¹.',
        performanceTrendRsd: [0.32, 0.29, 0.35, 0.31, 0.28, 0.33],
        isSynthetic: true,
      },
      {
        id: 'asset-icpms-7900',
        name: 'ICP-MS Trace Metals Analyzer',
        technique: 'ICP-MS',
        manufacturer: 'Agilent',
        model: '7900 ICP-MS',
        serialNumber: 'JP20411892',
        status: 'Operational',
        lastCalibrationDate: '2026-12-01',
        nextCalibrationDue: '2027-06-01',
        nextMaintenanceDue: '2027-02-01',
        supportedOpenFormats: ['CSV Batch Summary', 'XLSX'],
        serviceNotes: 'Helium collision cell tuning verified (CeO/Ce < 1.2%).',
        performanceTrendRsd: [1.8, 1.6, 1.9, 1.7, 1.5, 1.65],
        isSynthetic: true,
      },
    ],
    elnEntries: [
      {
        id: 'eln-1',
        title: 'GC-2030 FID Critical Pair (P3/P4) Resolution Investigation',
        author: 'Dr. S. Al-Mansoor',
        createdAt: '2026-12-28T10:15:00Z',
        updatedAt: '2026-12-28T15:40:00Z',
        procedure:
          'Injected 1.0 µL multi-analyte test mix (Split 20:1, He 35 cm/s, oven 50 °C → 240 °C @ 12 °C/min). Applied Savitzky-Golay (w=7) and AsLS baseline (λ=1e6, p=0.001).',
        observations:
          'Peaks P3 (6.46 min) and P4 (6.74 min) showed partial overlap (Rs = 0.57 < 1.50). Peak P4 exhibited USP Tf = 1.98. Recommend slower oven ramp (8 °C/min) and deactivated liner check in next DoE block.',
        linkedSampleCodes: ['LAB-2026-0104'],
        linkedDatasetName: '[Synthetic] Nexis GC-2030 FID — Multi-Analyte Test Mix',
        attachments: ['GC2030_Method_v1.0.csv'],
        status: 'Submitted for Review',
        isSynthetic: true,
      },
      {
        id: 'eln-2',
        title: 'ATR-FTIR Verification of Tablet Extract Batch A',
        author: 'M. Hassan',
        createdAt: '2026-12-29T09:05:00Z',
        updatedAt: '2026-12-29T09:45:00Z',
        procedure:
          'Acquired 32 co-added scans (4000–400 cm⁻¹, 4 cm⁻¹ resolution) on Diamond ATR after isopropanol cleaning and fresh background scan.',
        observations:
          'Observed characteristic carbonyl doublet at 1752 & 1688 cm⁻¹ plus C–O bands at 1304 & 1186 cm⁻¹. Sloped baseline corrected cleanly with AsLS prior to reference screening.',
        linkedSampleCodes: ['LAB-2026-0104'],
        linkedDatasetName: '[Synthetic] Tablet Extract — ATR-FTIR',
        attachments: [],
        status: 'Draft',
        isSynthetic: true,
      },
    ],
    workflowRules: [
      {
        id: 'rule-expiring-standards',
        name: 'Expiring Standards & Reagents Alert',
        description: 'Notify analysts when reference standards (CRMs) or reagents are within threshold days of expiration.',
        enabled: true,
        thresholdDays: 30,
      },
      {
        id: 'rule-instrument-cal',
        name: 'Instrument Calibration & Maintenance Reminder',
        description: 'Flag analytical instruments approaching scheduled calibration or requiring maintenance.',
        enabled: true,
        thresholdDays: 21,
      },
      {
        id: 'rule-missing-metadata',
        name: 'Missing Sample Metadata Audit',
        description: 'Identify sample records lacking required matrix, analyst, or storage location fields.',
        enabled: true,
      },
      {
        id: 'rule-pending-reviews',
        name: 'Pending Sample & ELN Review Tracker',
        description: 'Surface samples in Pending Review status and unsubmitted Draft ELN notebook entries.',
        enabled: true,
      },
      {
        id: 'rule-daily-qc',
        name: 'Daily QC Westgard Exception Summary',
        description: 'Escalate any active Westgard out-of-control flags in the laboratory workflow queue.',
        enabled: true,
      },
      {
        id: 'rule-auto-report-ready',
        name: 'Post-Processing Report Readiness Cue',
        description: 'Notify when active chromatogram processing completes and A4 PDF reporting is ready for review.',
        enabled: true,
      },
    ],
  };
}
