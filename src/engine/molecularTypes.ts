/**
 * ChromAI — Molecular Intelligence & 3D Structure Explorer Types
 * Scientifically rigorous types separating database-reported facts,
 * computed predictions, experimental evidence, and AI suggestions.
 */

export type MolecularIdentifierType =
  | 'name'
  | 'formula'
  | 'cas'
  | 'smiles'
  | 'inchi'
  | 'inchikey'
  | 'cid';

export type AnalyticalSourceTechnique =
  | 'chromatography-peak'
  | 'gc-ms'
  | 'lc-ms'
  | 'ftir'
  | 'raman'
  | 'uv-vis'
  | 'manual-query';

export type IdentificationStatus = 'unknown' | 'tentative' | 'confirmed';

export type EvidenceType =
  | 'gc-ms-spectrum'
  | 'lc-ms-accurate-mass'
  | 'lc-ms-msms'
  | 'ftir-bands'
  | 'raman-shift'
  | 'uv-vis-chromophore'
  | 'reference-standard'
  | 'retention-index'
  | 'retention-time-only';

export type StructureOrigin =
  | 'experimental-crystal'
  | 'database-conformer'
  | 'computed-conformer'
  | '2d-only';

export type ValueProvenance =
  | 'experimental'
  | 'database-reported'
  | 'computed-predicted';

export interface LabeledValue<T = number | string> {
  value: T;
  unit?: string;
  provenance: ValueProvenance;
  source: string;
}

export interface IdentificationEvidenceItem {
  id: string;
  type: EvidenceType;
  technique: AnalyticalSourceTechnique;
  summary: string;
  observedMetric?: string;
  referenceMetric?: string;
  matchScore?: number; // 0..100 if from spectral/MS library
  recordedAt: string;
}

export interface FunctionalGroupMatch {
  id: string;
  groupKey: string;
  name: string;
  nameAr: string;
  smartsLabel: string;
  atomIndices: number[];
  bondIndices: number[];
  count: number;
  description: string;
  descriptionAr: string;
  analyticalRelevance: string;
  analyticalRelevanceAr: string;
  experimentalNote: string;
}

export interface MolecularPropertiesBlock {
  molecularWeight?: LabeledValue<number>;
  exactMass?: LabeledValue<number>;
  monoisotopicMass?: LabeledValue<number>;
  xLogP?: LabeledValue<number>;
  tpsa?: LabeledValue<number>;
  hBondDonors?: LabeledValue<number>;
  hBondAcceptors?: LabeledValue<number>;
  rotatableBonds?: LabeledValue<number>;
  formalCharge?: LabeledValue<number>;
  heavyAtomCount?: LabeledValue<number>;
  complexity?: LabeledValue<number>;
  stereoCenterCount?: LabeledValue<number>;
  ringCount?: LabeledValue<number>;
  aromaticRingCount?: LabeledValue<number>;
}

export interface ChemicalReferenceLink {
  label: string;
  url: string;
  source: string;
}

export interface MolecularCandidateSummary {
  cid: number;
  providerId: string;
  providerName: string;
  name: string;
  iupacName?: string;
  molecularFormula: string;
  molecularWeight: number;
  exactMass?: number;
  canonicalSmiles: string;
  isomericSmiles?: string;
  inchi?: string;
  inchikey?: string;
  casNumber?: string;
  synonyms?: string[];
  matchReason?: string;
}

export interface MolecularCompoundRecord extends MolecularCandidateSummary {
  sdf2d?: string;
  sdf3d?: string;
  has3dConformer: boolean;
  structureOrigin: StructureOrigin;
  structureOriginLabel: string;
  properties: MolecularPropertiesBlock;
  functionalGroups?: FunctionalGroupMatch[];
  elementalComposition?: { element: string; count: number; massPercent: number }[];
  classification?: string;
  sourceUrl: string;
  retrievedAt: string;
  isOfflineReference?: boolean;
  references: ChemicalReferenceLink[];
}

export interface PeakCompoundLink {
  datasetId: string;
  peakId: string;
  status: IdentificationStatus;
  compound: MolecularCompoundRecord | null;
  candidates: MolecularCandidateSummary[];
  evidence: IdentificationEvidenceItem[];
  confidenceScore: number; // 0..100
  confidenceLabel: string;
  rationale: string;
  limitations: string;
  userConfirmed: boolean;
  assignedBy?: string;
  assignedAt: string;
}

export interface MolecularLibraryEntry {
  id: string;
  workspaceId: string;
  projectName: string;
  notes: string;
  linkedPeaks: { datasetId: string; datasetName: string; peakId: string; rt: number }[];
  attachedSpectra: { technique: string; summary: string }[];
  compound: MolecularCompoundRecord;
  savedAt: string;
}

export interface MolecularComparisonResult {
  compoundA: MolecularCompoundRecord;
  compoundB: MolecularCompoundRecord;
  formulaA: string;
  formulaB: string;
  sameFormula: boolean;
  mwDelta: number;
  exactMassDelta: number | null;
  tanimotoSimilarity: number | null;
  similarityAlgorithm: string;
  similarityCaveat: string;
  sharedFunctionalGroups: string[];
  uniqueToA: string[];
  uniqueToB: string[];
  descriptorComparison: {
    label: string;
    unit?: string;
    valueA: string;
    valueB: string;
    delta: string;
    provenance: string;
  }[];
}

export interface ChemicalProviderDescriptor {
  id: string;
  name: string;
  status: 'active' | 'planned' | 'requires-license';
  capabilities: string[];
  documentationUrl: string;
  notes: string;
}

export type Viewer3DStyle =
  | 'ball-and-stick'
  | 'space-filling'
  | 'stick'
  | 'wireframe'
  | 'vdw-surface'
  | 'sas-surface'
  | 'molecular-surface'
  | 'transparent-surface';

export type Viewer3DColorTheme =
  | 'cpk-standard'
  | 'studio-cyan'
  | 'element-soft'
  | 'monochrome-slate';

export type Viewer3DBackground =
  | 'deep-navy'
  | 'obsidian'
  | 'clinical-white'
  | 'lab-slate';

export type ViewerPresentationMode = 'scientific' | 'aesthetic';

export interface SelectedAtomInfo {
  index: number;
  serial: number;
  elem: string;
  x: number;
  y: number;
  z: number;
  bonds: number[];
  bondOrders: number[];
  formalCharge?: number;
}
