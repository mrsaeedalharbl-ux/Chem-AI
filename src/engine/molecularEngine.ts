/**
 * ChromAI — Deterministic Molecular Intelligence & Cheminformatics Engine
 * Powered by OpenChemLib (Actelion) for authoritative 2D rendering, substructure
 * functional group analysis, molecular formula math, and FragFp Tanimoto similarity.
 *
 * Scientific Rules Enforced:
 * 1. Never identify a compound solely from retention time, peak area, or height.
 * 2. Never invent missing molecular properties, CAS numbers, or experimental confirmation.
 * 3. Distinguish experimental, database-reported, and computed/predicted values.
 */
import * as OCL from 'openchemlib';
import {
  ChemicalProviderDescriptor,
  FunctionalGroupMatch,
  IdentificationEvidenceItem,
  IdentificationStatus,
  MolecularComparisonResult,
  MolecularCompoundRecord,
  MolecularIdentifierType,
  MolecularPropertiesBlock,
  PeakCompoundLink,
} from './molecularTypes';

// Standard IUPAC atomic weights (standard relative & monoisotopic most abundant isotope)
const ATOMIC_MASSES: Record<string, { avg: number; mono: number }> = {
  H: { avg: 1.00794, mono: 1.007825 },
  He: { avg: 4.0026, mono: 4.002603 },
  Li: { avg: 6.941, mono: 7.016004 },
  B: { avg: 10.811, mono: 11.009305 },
  C: { avg: 12.0107, mono: 12.0 },
  N: { avg: 14.0067, mono: 14.003074 },
  O: { avg: 15.9994, mono: 15.994915 },
  F: { avg: 18.9984, mono: 18.998403 },
  Na: { avg: 22.9898, mono: 22.98977 },
  Mg: { avg: 24.305, mono: 23.985042 },
  Al: { avg: 26.9815, mono: 26.981538 },
  Si: { avg: 28.0855, mono: 27.976927 },
  P: { avg: 30.9738, mono: 30.973762 },
  S: { avg: 32.065, mono: 31.972071 },
  Cl: { avg: 35.453, mono: 34.968853 },
  K: { avg: 39.0983, mono: 38.963707 },
  Ca: { avg: 40.078, mono: 39.962591 },
  Fe: { avg: 55.845, mono: 55.934937 },
  Cu: { avg: 63.546, mono: 62.929597 },
  Zn: { avg: 65.38, mono: 63.929142 },
  Br: { avg: 79.904, mono: 78.918337 },
  I: { avg: 126.9045, mono: 126.904473 },
};

const SUBSCRIPT_DIGITS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

export const CHEMICAL_PROVIDERS: ChemicalProviderDescriptor[] = [
  {
    id: 'pubchem',
    name: 'PubChem PUG REST (NCBI / NIH)',
    status: 'active',
    capabilities: [
      'Name, Synonym, CAS, Formula, SMILES, InChI, InChIKey Search',
      'Compound Properties & Identifiers',
      '2D Structure Records (SDF)',
      '3D Database Conformers (MMFF94s / PubChem3D)',
    ],
    documentationUrl: 'https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest',
    notes: 'Primary live open chemical database accessed via server-side throttled proxy.',
  },
  {
    id: 'chebi',
    name: 'ChEBI (EMBL-EBI)',
    status: 'planned',
    capabilities: ['Biochemical Ontology', 'Curated Small Molecules'],
    documentationUrl: 'https://www.ebi.ac.uk/chebi/',
    notes: 'Registered provider interface ready for future ontology integration.',
  },
  {
    id: 'chemspider',
    name: 'ChemSpider (Royal Society of Chemistry)',
    status: 'requires-license',
    capabilities: ['Multi-source Chemical Records', 'Spectral References'],
    documentationUrl: 'https://developer.rsc.org/',
    notes: 'Subject to RSC API key and commercial licensing terms. Never scraped.',
  },
  {
    id: 'nist-webbook',
    name: 'NIST Chemistry WebBook',
    status: 'requires-license',
    capabilities: ['EI-MS Reference Spectra', 'Retention Indices', 'IR/UV Reference Data'],
    documentationUrl: 'https://webbook.nist.gov/chemistry/',
    notes: 'Referenced for scientific traceability only; subject to NIST licensing and usage conditions.',
  },
];

export interface ParsedFormulaResult {
  valid: boolean;
  canonical: string;
  formattedSubscript: string;
  tokens: { element: string; count: number }[];
  counts: Record<string, number>;
  molecularWeight: number;
  monoisotopicMass: number;
  elementalComposition: { element: string; count: number; massPercent: number }[];
  charge: number;
  error?: string;
}

/**
 * Parses a chemical molecular formula (including parentheses & trailing formal charge like SO4^2- or NH4+)
 * and computes exact elemental composition, average MW, and monoisotopic mass.
 */
export function parseMolecularFormula(raw: string): ParsedFormulaResult {
  const empty: ParsedFormulaResult = {
    valid: false,
    canonical: '',
    formattedSubscript: '',
    tokens: [],
    counts: {},
    molecularWeight: 0,
    monoisotopicMass: 0,
    elementalComposition: [],
    charge: 0,
  };
  if (!raw || typeof raw !== 'string') {
    return { ...empty, error: 'Formula is empty.' };
  }
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed || trimmed.length > 120) {
    return { ...empty, error: 'Invalid formula length.' };
  }

  // Extract optional trailing formal charge:
  //   - Explicit caret: SO4^2-, Ca^2+, NH4^+
  //   - Sign-first magnitude: Fe+3, SO4-2
  //   - Single trailing sign: NH4+, OH-, Cl-
  let charge = 0;
  let core = trimmed;
  const caretCharge = core.match(/\^(\d*)([+-])$/);
  const signFirstCharge = !caretCharge ? core.match(/([+-])(\d*)$/) : null;
  if (caretCharge) {
    const mag = caretCharge[1] ? parseInt(caretCharge[1], 10) : 1;
    charge = caretCharge[2] === '-' ? -mag : mag;
    core = core.slice(0, caretCharge.index);
  } else if (signFirstCharge) {
    const mag = signFirstCharge[2] ? parseInt(signFirstCharge[2], 10) : 1;
    charge = signFirstCharge[1] === '-' ? -mag : mag;
    core = core.slice(0, signFirstCharge.index);
  }

  if (!core || !/^[A-Za-z0-9()]+$/.test(core)) {
    return { ...empty, error: `Unsupported characters in formula "${raw}".` };
  }

  // Recursive descent parser supporting nested parentheses
  let pos = 0;
  const parseGroup = (): Record<string, number> | null => {
    const map: Record<string, number> = {};
    while (pos < core.length) {
      const ch = core[pos];
      if (ch === ')') {
        pos++;
        return map;
      }
      if (ch === '(') {
        pos++;
        const inner = parseGroup();
        if (!inner) return null;
        let numStr = '';
        while (pos < core.length && /[0-9]/.test(core[pos])) {
          numStr += core[pos++];
        }
        const mult = numStr ? parseInt(numStr, 10) : 1;
        for (const [el, cnt] of Object.entries(inner)) {
          map[el] = (map[el] ?? 0) + cnt * mult;
        }
      } else if (/[A-Z]/.test(ch)) {
        let el = ch;
        pos++;
        if (pos < core.length && /[a-z]/.test(core[pos])) {
          el += core[pos++];
        }
        if (!ATOMIC_MASSES[el]) {
          return null;
        }
        let numStr = '';
        while (pos < core.length && /[0-9]/.test(core[pos])) {
          numStr += core[pos++];
        }
        const count = numStr ? parseInt(numStr, 10) : 1;
        if (count <= 0) return null;
        map[el] = (map[el] ?? 0) + count;
      } else {
        return null;
      }
    }
    return map;
  };

  // Validate balanced parentheses
  let depth = 0;
  for (const c of core) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (depth < 0) return { ...empty, error: 'Unbalanced parentheses in formula.' };
  }
  if (depth !== 0) return { ...empty, error: 'Unbalanced parentheses in formula.' };

  const counts = parseGroup();
  if (!counts || Object.keys(counts).length === 0) {
    return { ...empty, error: `Could not parse molecular formula "${raw}".` };
  }

  // Hill system ordering: C first, then H (if C present), then alphabetical
  const keys = Object.keys(counts);
  const ordered: string[] = [];
  if (counts['C']) {
    ordered.push('C');
    if (counts['H']) ordered.push('H');
    for (const k of keys.filter((x) => x !== 'C' && x !== 'H').sort()) ordered.push(k);
  } else {
    for (const k of keys.sort()) ordered.push(k);
  }

  let mw = 0;
  let mono = 0;
  const tokens: { element: string; count: number }[] = [];
  for (const el of ordered) {
    const cnt = counts[el];
    tokens.push({ element: el, count: cnt });
    mw += ATOMIC_MASSES[el].avg * cnt;
    mono += ATOMIC_MASSES[el].mono * cnt;
  }

  const canonical = tokens.map((t) => `${t.element}${t.count > 1 ? t.count : ''}`).join('');
  const formattedSubscript = formatFormulaSubscripts(canonical);
  const elementalComposition = tokens.map((t) => ({
    element: t.element,
    count: t.count,
    massPercent: mw > 0 ? Number((((ATOMIC_MASSES[t.element].avg * t.count) / mw) * 100).toFixed(2)) : 0,
  }));

  return {
    valid: true,
    canonical,
    formattedSubscript,
    tokens,
    counts,
    molecularWeight: Number(mw.toFixed(4)),
    monoisotopicMass: Number(mono.toFixed(6)),
    elementalComposition,
    charge,
  };
}

export function formatFormulaSubscripts(formula: string): string {
  if (!formula) return '';
  return formula.replace(/([A-Za-z)])(\d+)/g, (_, prefix: string, digits: string) => {
    const sub = digits
      .split('')
      .map((d) => SUBSCRIPT_DIGITS[d] ?? d)
      .join('');
    return `${prefix}${sub}`;
  });
}

export function splitFormulaSegments(formula: string): { text: string; isSubscript: boolean }[] {
  if (!formula) return [];
  const out: { text: string; isSubscript: boolean }[] = [];
  const regex = /([A-Za-z()]+)|(\d+)|([+-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(formula)) !== null) {
    if (m[1]) out.push({ text: m[1], isSubscript: false });
    else if (m[2]) out.push({ text: m[2], isSubscript: true });
    else if (m[3]) out.push({ text: m[3], isSubscript: false });
  }
  return out;
}

/**
 * Validates CAS Registry Number check digit per Chemical Abstracts Service standard.
 */
export function isValidCasNumber(cas: string): boolean {
  const clean = cas.trim();
  const match = clean.match(/^(\d{2,7})-(\d{2})-(\d)$/);
  if (!match) return false;
  const digits = (match[1] + match[2]).split('').reverse().map(Number);
  const check = Number(match[3]);
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += digits[i] * (i + 1);
  }
  return sum % 10 === check;
}

export function isValidInchiKey(val: string): boolean {
  return /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/.test(val.trim());
}

export function isValidInchi(val: string): boolean {
  return /^InChI=1S?\/[A-Za-z0-9.+()\-/,;*?]+$/.test(val.trim());
}

/**
 * Detects the most likely chemical identifier type from user input.
 */
export function detectIdentifierType(rawQuery: string): MolecularIdentifierType {
  const q = rawQuery.trim();
  if (!q) return 'name';
  if (/^(?:cid[:\s]*)?\d{1,10}$/i.test(q)) return 'cid';
  if (isValidCasNumber(q)) return 'cas';
  if (isValidInchiKey(q)) return 'inchikey';
  if (q.startsWith('InChI=')) return 'inchi';

  // Distinguish molecular formula vs SMILES vs common name
  if (/^[A-Z][a-z]?\d*(?:[A-Z][a-z]?\d*)*$/.test(q) && /\d/.test(q)) {
    const parsed = parseMolecularFormula(q);
    if (parsed.valid) return 'formula';
  }

  // Heuristic for SMILES (contains bond/ring/branch tokens and parses cleanly in OpenChemLib)
  if (/[=#()[\]@/\\]/.test(q) || (/^[BCNOPSFIBrcnops0-9]+$/.test(q) && /[0-9]/.test(q))) {
    try {
      const m = OCL.Molecule.fromSmiles(q);
      if (m.getAllAtoms() > 0) return 'smiles';
    } catch {
      // Fall through to name
    }
  }

  return 'name';
}

export interface ParsedStructureInfo {
  valid: boolean;
  formula: string;
  molecularWeight: number;
  monoisotopicMass: number;
  canonicalSmiles: string;
  atomCount: number;
  heavyAtomCount: number;
  bondCount: number;
  formalCharge: number;
  stereoCenterCount: number;
  ringCount: number;
  aromaticRingCount: number;
  logP: number;
  tpsa: number;
  hBondDonors: number;
  hBondAcceptors: number;
  rotatableBonds: number;
  error?: string;
}

function loadOclMolecule(input: string): OCL.Molecule {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Empty molecular structure input.');
  if (trimmed.includes('V2000') || trimmed.includes('V3000') || trimmed.includes('M  END')) {
    const mol = OCL.Molecule.fromMolfile(trimmed);
    if (mol.getAllAtoms() === 0) throw new Error('Molfile contains zero atoms.');
    return mol;
  }
  const mol = OCL.Molecule.fromSmiles(trimmed);
  if (mol.getAllAtoms() === 0) throw new Error('SMILES contains zero atoms.');
  return mol;
}

export function parseStructure(smilesOrMolfile: string): ParsedStructureInfo {
  try {
    const mol = loadOclMolecule(smilesOrMolfile);
    mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
    const mf = mol.getMolecularFormula();
    const props = new OCL.MoleculeProperties(mol);
    const ringSet = mol.getRingSet();
    let aromaticRingCount = 0;
    for (let r = 0; r < ringSet.getSize(); r++) {
      if (ringSet.isAromatic(r)) aromaticRingCount++;
    }
    let formalCharge = 0;
    let heavyAtomCount = 0;
    let stereoCenterCount = 0;
    for (let a = 0; a < mol.getAllAtoms(); a++) {
      formalCharge += mol.getAtomCharge(a);
      if (mol.getAtomicNo(a) > 1) heavyAtomCount++;
      if (mol.getAtomParity(a) === OCL.Molecule.cAtomParity1 || mol.getAtomParity(a) === OCL.Molecule.cAtomParity2) {
        stereoCenterCount++;
      }
    }

    return {
      valid: true,
      formula: mf.formula,
      molecularWeight: Number(mf.relativeWeight.toFixed(4)),
      monoisotopicMass: Number(mf.absoluteWeight.toFixed(6)),
      canonicalSmiles: mol.toSmiles(),
      atomCount: mol.getAllAtoms(),
      heavyAtomCount,
      bondCount: mol.getAllBonds(),
      formalCharge,
      stereoCenterCount,
      ringCount: ringSet.getSize(),
      aromaticRingCount,
      logP: Number(props.logP.toFixed(2)),
      tpsa: Number(props.polarSurfaceArea.toFixed(2)),
      hBondDonors: props.donorCount,
      hBondAcceptors: props.acceptorCount,
      rotatableBonds: props.rotatableBondCount,
    };
  } catch (err) {
    return {
      valid: false,
      formula: '',
      molecularWeight: 0,
      monoisotopicMass: 0,
      canonicalSmiles: '',
      atomCount: 0,
      heavyAtomCount: 0,
      bondCount: 0,
      formalCharge: 0,
      stereoCenterCount: 0,
      ringCount: 0,
      aromaticRingCount: 0,
      logP: 0,
      tpsa: 0,
      hBondDonors: 0,
      hBondAcceptors: 0,
      rotatableBonds: 0,
      error: err instanceof Error ? err.message : 'Unable to parse structure.',
    };
  }
}

/**
 * Deterministic graph-based functional group analysis on OpenChemLib's molecular graph.
 * Returns exact matching atom indices and bond indices for interactive 2D/3D highlighting.
 */
export function detectFunctionalGroups(smilesOrMolfile: string): FunctionalGroupMatch[] {
  let mol: OCL.Molecule;
  try {
    mol = loadOclMolecule(smilesOrMolfile);
    mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
  } catch {
    return [];
  }

  const nAtoms = mol.getAllAtoms();
  const groupBuckets = new Map<
    string,
    {
      groupKey: string;
      name: string;
      nameAr: string;
      smartsLabel: string;
      atoms: Set<number>;
      bonds: Set<number>;
      count: number;
      description: string;
      descriptionAr: string;
      analyticalRelevance: string;
      analyticalRelevanceAr: string;
    }
  >();

  const addMatch = (
    groupKey: string,
    meta: {
      name: string;
      nameAr: string;
      smartsLabel: string;
      description: string;
      descriptionAr: string;
      analyticalRelevance: string;
      analyticalRelevanceAr: string;
    },
    atoms: number[],
    bonds: number[]
  ) => {
    let bucket = groupBuckets.get(groupKey);
    if (!bucket) {
      bucket = {
        groupKey,
        ...meta,
        atoms: new Set<number>(),
        bonds: new Set<number>(),
        count: 0,
      };
      groupBuckets.set(groupKey, bucket);
    }
    bucket.count += 1;
    atoms.forEach((a) => bucket!.atoms.add(a));
    bonds.forEach((b) => bucket!.bonds.add(b));
  };

  // Helper: collect all heavy neighbors & bond orders for atom a
  const getNeighbors = (a: number) => {
    const res: { atom: number; bond: number; atomicNo: number; order: number; isAromatic: boolean }[] = [];
    const deg = mol.getConnAtoms(a);
    for (let i = 0; i < deg; i++) {
      const nb = mol.getConnAtom(a, i);
      const bond = mol.getConnBond(a, i);
      res.push({
        atom: nb,
        bond,
        atomicNo: mol.getAtomicNo(nb),
        order: mol.getBondOrder(bond),
        isAromatic: mol.isAromaticAtom(nb),
      });
    }
    return res;
  };

  const claimedCarbonylOxygens = new Set<number>();
  const claimedAmideNitrogens = new Set<number>();
  const claimedEsterOxygens = new Set<number>();
  const claimedNitroNitrogens = new Set<number>();
  const claimedSulfoneSulfurs = new Set<number>();

  // 1. Aromatic Rings (from OpenChemLib RingSet)
  const ringSet = mol.getRingSet();
  for (let r = 0; r < ringSet.getSize(); r++) {
    if (ringSet.isAromatic(r)) {
      const ringAtoms = ringSet.getRingAtoms(r);
      const ringBonds = ringSet.getRingBonds(r);
      addMatch(
        'aromatic-ring',
        {
          name: 'Aromatic Ring',
          nameAr: 'حلقة عطرية',
          smartsLabel: 'c1ccccc1 / Ar',
          description: 'Conjugated cyclic pi-electron system exhibiting aromatic stability.',
          descriptionAr: 'نظام حلقي مترافق من إلكترونات باي يتميز بالثبات العطري.',
          analyticalRelevance: 'Strong UV-Vis absorbance (254–280 nm); FTIR C=C stretch at 1600 & 1475 cm⁻¹; diagnostic tropylium/phenyl fragments in MS.',
          analyticalRelevanceAr: 'امتصاص قوي في الأشعة فوق البنفسجية (254–280 نانومتر) وحزم FTIR عند 1600 و1475 سم⁻¹.',
        },
        Array.from(ringAtoms),
        Array.from(ringBonds)
      );
    }
  }

  // 2. Carbonyl family (Carboxylic Acid, Ester, Amide, Aldehyde, Ketone)
  for (let a = 0; a < nAtoms; a++) {
    if (mol.getAtomicNo(a) !== 6) continue;
    const nbs = getNeighbors(a);
    const dblO = nbs.find((nb) => nb.atomicNo === 8 && nb.order === 2);
    if (!dblO) continue;
    claimedCarbonylOxygens.add(dblO.atom);

    const singleO = nbs.find((nb) => nb.atomicNo === 8 && nb.order === 1);
    const singleN = nbs.find((nb) => nb.atomicNo === 7 && nb.order === 1);
    const carbonNbs = nbs.filter((nb) => nb.atomicNo === 6);

    if (singleO) {
      const oNbs = getNeighbors(singleO.atom).filter((nb) => nb.atom !== a && nb.atomicNo > 1);
      if (oNbs.length === 0) {
        // Carboxylic Acid (-COOH or -COO-)
        addMatch(
          'carboxylic-acid',
          {
            name: 'Carboxylic Acid',
            nameAr: 'حمض كربوكسيلي',
            smartsLabel: '-C(=O)OH',
            description: 'Acidic carbonyl-hydroxyl group capable of hydrogen bonding and deprotonation.',
            descriptionAr: 'مجموعة كربونيل-هيدروكسيل حمضية قادرة على تكوين روابط هيدروجينية والتأين.',
            analyticalRelevance: 'Broad FTIR O-H stretch (2500–3300 cm⁻¹) + C=O (1700–1725 cm⁻¹); strong [M-H]⁻ signal in ESI- LC-MS; pH-sensitive retention in RP-HPLC.',
            analyticalRelevanceAr: 'حزمة O-H عريضة في FTIR (2500–3300 سم⁻¹) مع C=O، وإشارة قوية في LC-MS السالب.',
          },
          [a, dblO.atom, singleO.atom],
          [dblO.bond, singleO.bond]
        );
        claimedEsterOxygens.add(singleO.atom);
      } else {
        // Ester (-C(=O)O-C)
        claimedEsterOxygens.add(singleO.atom);
        addMatch(
          'ester',
          {
            name: 'Ester',
            nameAr: 'إستر',
            smartsLabel: '-C(=O)O-R',
            description: 'Acyl group linked via an ester oxygen to an organic substituent.',
            descriptionAr: 'مجموعة أسيل مرتبطة عبر ذرة أكسجين بمجموعة عضوية.',
            analyticalRelevance: 'Sharp FTIR C=O stretch (1735–1750 cm⁻¹) + C-O stretch (1050–1300 cm⁻¹); susceptible to hydrolysis and acylium fragmentation in MS.',
            analyticalRelevanceAr: 'حزمة C=O حادة في FTIR عند 1735–1750 سم⁻¹ مع امتصاص C-O مميز.',
          },
          [a, dblO.atom, singleO.atom, oNbs[0].atom],
          [dblO.bond, singleO.bond, oNbs[0].bond]
        );
      }
      continue;
    }

    if (singleN) {
      claimedAmideNitrogens.add(singleN.atom);
      addMatch(
        'amide',
        {
          name: 'Amide / Lactam',
          nameAr: 'أميد / لاكتام',
          smartsLabel: '-C(=O)N-',
          description: 'Resonance-stabilized carbonyl bonded to nitrogen (acyclic amide, urea, or cyclic lactam).',
          descriptionAr: 'مجموعة كربونيل مرتبطة بذرة نيتروجين مستقرة بالرنين.',
          analyticalRelevance: 'FTIR Amide I C=O (1630–1690 cm⁻¹) and Amide II N-H bend; strong [M+H]⁺ proton affinity in positive ESI LC-MS.',
          analyticalRelevanceAr: 'حزمة الأميد الأولى (1630–1690 سم⁻¹) في FTIR وقابلية عالية للتأين الموجب في LC-MS.',
        },
        [a, dblO.atom, singleN.atom],
        [dblO.bond, singleN.bond]
      );
      continue;
    }

    const totalH = mol.getAllHydrogens(a);
    if (totalH >= 1 && carbonNbs.length <= 1) {
      addMatch(
        'aldehyde',
        {
          name: 'Aldehyde',
          nameAr: 'ألدهيد',
          smartsLabel: '-CH=O',
          description: 'Terminal carbonyl group bonded to at least one hydrogen atom.',
          descriptionAr: 'مجموعة كربونيل طرفية مرتبطة بذرة هيدروجين.',
          analyticalRelevance: 'Characteristic FTIR Fermi doublet C-H stretch (2720 & 2820 cm⁻¹) + C=O (~1725 cm⁻¹); [M-1]⁺ loss in EI-MS.',
          analyticalRelevanceAr: 'ثنائية C-H المميزة في FTIR (2720 و2820 سم⁻¹) مع حزمة C=O.',
        },
        [a, dblO.atom],
        [dblO.bond]
      );
    } else if (carbonNbs.length >= 2) {
      addMatch(
        'ketone',
        {
          name: 'Ketone',
          nameAr: 'كيتون',
          smartsLabel: 'R-C(=O)-R\'',
          description: 'Internal carbonyl carbon flanked by two carbon atoms.',
          descriptionAr: 'مجموعة كربونيل داخلية محاطة بذرتي كربون.',
          analyticalRelevance: 'Strong FTIR C=O stretch (~1715 cm⁻¹, lower if conjugated); McLafferty rearrangement and alpha-cleavage in GC-MS.',
          analyticalRelevanceAr: 'حزمة C=O قوية عند ~1715 سم⁻¹ وانشطار ألفا وإعادة ترتيب ماكلافيرتي في GC-MS.',
        },
        [a, dblO.atom, ...carbonNbs.map((c) => c.atom)],
        [dblO.bond, ...carbonNbs.map((c) => c.bond)]
      );
    }
  }

  // 3. Nitro, Nitrile, Sulfone, Sulfonamide
  for (let a = 0; a < nAtoms; a++) {
    const z = mol.getAtomicNo(a);
    const nbs = getNeighbors(a);

    if (z === 7) {
      const oNbs = nbs.filter((nb) => nb.atomicNo === 8);
      if (oNbs.length >= 2) {
        claimedNitroNitrogens.add(a);
        addMatch(
          'nitro',
          {
            name: 'Nitro Group',
            nameAr: 'مجموعة نيترو',
            smartsLabel: '-NO₂',
            description: 'Strongly electron-withdrawing nitrogen-dioxide substituent.',
            descriptionAr: 'مجموعة نيترو ساحبة قوية للإلكترونات.',
            analyticalRelevance: 'Strong FTIR asymmetric (~1525 cm⁻¹) and symmetric (~1350 cm⁻¹) stretches; characteristic [M-30]⁺ (NO) and [M-46]⁺ (NO₂) losses in MS.',
            analyticalRelevanceAr: 'حزم FTIR قوية عند 1525 و1350 سم⁻¹ وفقدان مميز لـ NO وNO₂ في مطيافية الكتلة.',
          },
          [a, ...oNbs.map((o) => o.atom)],
          oNbs.map((o) => o.bond)
        );
      }
      const tripleC = nbs.find((nb) => nb.atomicNo === 6 && nb.order === 3);
      if (tripleC) {
        addMatch(
          'nitrile',
          {
            name: 'Nitrile',
            nameAr: 'نيتريل',
            smartsLabel: '-C≡N',
            description: 'Linear carbon-nitrogen triple bond functional group.',
            descriptionAr: 'رابطة ثلاثية خطية بين الكربون والنيتروجين.',
            analyticalRelevance: 'Distinctive sharp FTIR and Raman C≡N stretch in the quiet 2210–2260 cm⁻¹ region.',
            analyticalRelevanceAr: 'حزمة C≡N حادة ومميزة في منطقة 2210–2260 سم⁻¹ في FTIR ورامان.',
          },
          [a, tripleC.atom],
          [tripleC.bond]
        );
      }
    }

    if (z === 16) {
      const dblOs = nbs.filter((nb) => nb.atomicNo === 8 && nb.order === 2);
      if (dblOs.length >= 2) {
        claimedSulfoneSulfurs.add(a);
        const nNb = nbs.find((nb) => nb.atomicNo === 7);
        if (nNb) {
          claimedAmideNitrogens.add(nNb.atom);
          addMatch(
            'sulfonamide',
            {
              name: 'Sulfonamide',
              nameAr: 'سلفوناميد',
              smartsLabel: '-SO₂-N-',
              description: 'Sulfonyl group bonded to an amine nitrogen, common in pharmaceutical scaffolds.',
              descriptionAr: 'مجموعة سلفونيل مرتبطة بنيتروجين أميني شائعة في المركبات الدوائية.',
              analyticalRelevance: 'Strong FTIR S=O stretches (1300–1370 & 1140–1180 cm⁻¹); diagnostic SO₂ loss (64 Da) in MS/MS.',
              analyticalRelevanceAr: 'حزم S=O قوية في FTIR وفقدان مميز لـ SO₂ (64 دالتون) في MS/MS.',
            },
            [a, ...dblOs.map((o) => o.atom), nNb.atom],
            [...dblOs.map((o) => o.bond), nNb.bond]
          );
        } else {
          addMatch(
            'sulfone',
            {
              name: 'Sulfone',
              nameAr: 'سلفون',
              smartsLabel: 'R-SO₂-R\'',
              description: 'Hexavalent sulfur doubly bonded to two oxygens and two carbons.',
              descriptionAr: 'ذرة كبريت مرتبطة برابطتين مزدوجتين مع الأكسجين ومجموعتين عضويتين.',
              analyticalRelevance: 'Strong FTIR asymmetric (~1320 cm⁻¹) and symmetric (~1140 cm⁻¹) S=O stretches.',
              analyticalRelevanceAr: 'حزم S=O غير متماثلة ومتماثلة قوية عند 1320 و1140 سم⁻¹ في FTIR.',
            },
            [a, ...dblOs.map((o) => o.atom)],
            dblOs.map((o) => o.bond)
          );
        }
      }
    }
  }

  // 4. Alcohol, Phenol, Ether, Amine, Halide
  for (let a = 0; a < nAtoms; a++) {
    const z = mol.getAtomicNo(a);
    const nbs = getNeighbors(a);

    if (z === 8 && !claimedCarbonylOxygens.has(a) && !claimedEsterOxygens.has(a)) {
      const heavyNbs = nbs.filter((nb) => nb.atomicNo > 1);
      if (heavyNbs.length === 1 && heavyNbs[0].atomicNo === 6 && heavyNbs[0].order === 1) {
        if (heavyNbs[0].isAromatic) {
          addMatch(
            'phenol',
            {
              name: 'Phenol',
              nameAr: 'فينول',
              smartsLabel: 'Ar-OH',
              description: 'Hydroxyl group directly attached to an aromatic ring carbon.',
              descriptionAr: 'مجموعة هيدروكسيل متصلة مباشرة بحلقة عطرية.',
              analyticalRelevance: 'FTIR O-H stretch (3200–3550 cm⁻¹) + C-O (~1220 cm⁻¹); bathochromic UV shift at high pH.',
              analyticalRelevanceAr: 'حزمة O-H في FTIR وإزاحة طيفية في الأشعة فوق البنفسجية عند تغير الأس الهيدروجيني.',
            },
            [a, heavyNbs[0].atom],
            [heavyNbs[0].bond]
          );
        } else {
          addMatch(
            'alcohol',
            {
              name: 'Alcohol (Hydroxyl)',
              nameAr: 'كحول (هيدروكسيل)',
              smartsLabel: 'R-OH',
              description: 'Polar sp³-carbon hydroxyl group enabling hydrogen bonding.',
              descriptionAr: 'مجموعة هيدروكسيل قطبية مرتبطة بكربون مشبع قادرة على الروابط الهيدروجينية.',
              analyticalRelevance: 'Broad FTIR O-H stretch (3200–3550 cm⁻¹) + C-O stretch (1000–1200 cm⁻¹); [M-18]⁺ (H₂O loss) in MS.',
              analyticalRelevanceAr: 'حزمة O-H عريضة في FTIR (3200–3550 سم⁻¹) وفقدان الماء [M-18] في مطيافية الكتلة.',
            },
            [a, heavyNbs[0].atom],
            [heavyNbs[0].bond]
          );
        }
      } else if (
        heavyNbs.length === 2 &&
        heavyNbs.every((nb) => nb.atomicNo === 6 && nb.order === 1)
      ) {
        addMatch(
          'ether',
          {
            name: 'Ether',
            nameAr: 'إيثر',
            smartsLabel: 'R-O-R\'',
            description: 'Oxygen atom bridging two carbon atoms (acyclic or cyclic ether/hemiacetal).',
            descriptionAr: 'ذرة أكسجين تربط بين ذرتي كربون (إيثر خطي أو حلقي).',
            analyticalRelevance: 'Strong FTIR C-O-C asymmetric stretch (1050–1150 cm⁻¹); alpha-cleavage oxonium ions in EI-MS.',
            analyticalRelevanceAr: 'حزمة C-O-C قوية عند 1050–1150 سم⁻¹ في FTIR وتكوين أيونات أوكسونيوم في MS.',
          },
          [a, heavyNbs[0].atom, heavyNbs[1].atom],
          [heavyNbs[0].bond, heavyNbs[1].bond]
        );
      }
    }

    if (
      z === 7 &&
      !claimedAmideNitrogens.has(a) &&
      !claimedNitroNitrogens.has(a) &&
      !nbs.some((nb) => nb.order === 3)
    ) {
      const cNbs = nbs.filter((nb) => nb.atomicNo === 6);
      if (cNbs.length >= 1) {
        const isHetero = mol.isAromaticAtom(a);
        addMatch(
          isHetero ? 'heteroaromatic-amine' : 'amine',
          {
            name: isHetero ? 'Heteroaromatic Nitrogen (Imine/Pyrrole-type)' : 'Amine',
            nameAr: isHetero ? 'نيتروجين حلقي عطري' : 'أمين',
            smartsLabel: isHetero ? 'Ar-N' : '-NR₁R₂',
            description: isHetero
              ? 'Nitrogen heteroatom embedded within an aromatic ring system.'
              : 'Basic nitrogen bonded to carbon substituents and/or hydrogen.',
            descriptionAr: isHetero
              ? 'ذرة نيتروجين مدمجة داخل نظام حلقي عطري.'
              : 'ذرة نيتروجين قاعدية مرتبطة بذرات كربون أو هيدروجين.',
            analyticalRelevance: 'Strong protonation ([M+H]⁺) in positive ESI LC-MS; nitrogen rule (odd MW for odd N count); can tail on acidic silica HPLC columns.',
            analyticalRelevanceAr: 'تأين موجب قوي [M+H]⁺ في LC-MS؛ قاعدة النيتروجين في الكتلة المولية؛ قد تسبب تذييلاً على أعمدة السيليكا.',
          },
          [a, ...cNbs.map((c) => c.atom)],
          cNbs.map((c) => c.bond)
        );
      }
    }

    if (z === 9 || z === 17 || z === 35 || z === 53) {
      const elemName = z === 9 ? 'Fluoro' : z === 17 ? 'Chloro' : z === 35 ? 'Bromo' : 'Iodo';
      addMatch(
        'halide',
        {
          name: `Organic Halide (${elemName})`,
          nameAr: `هاليد عضوي (${elemName})`,
          smartsLabel: 'C-X (F, Cl, Br, I)',
          description: 'Carbon-halogen covalent bond influencing lipophilicity and dipole moment.',
          descriptionAr: 'رابطة كربون-هالوجين تؤثر في القطبية والذوبانية.',
          analyticalRelevance: 'Cl (3:1 M:M+2) and Br (1:1 M:M+2) produce unmistakable isotope patterns in GC-MS/LC-MS; strong ECD sensitivity.',
          analyticalRelevanceAr: 'أنماط نظائرية واضحة للكلور (3:1) والبروم (1:1) في مطيافية الكتلة وحساسية عالية لكاشف ECD.',
        },
        [a, ...nbs.map((nb) => nb.atom)],
        nbs.map((nb) => nb.bond)
      );
    }
  }

  return Array.from(groupBuckets.values()).map((b) => ({
    id: `fg-${b.groupKey}`,
    groupKey: b.groupKey,
    name: b.name,
    nameAr: b.nameAr,
    smartsLabel: b.smartsLabel,
    atomIndices: Array.from(b.atoms).sort((x, y) => x - y),
    bondIndices: Array.from(b.bonds).sort((x, y) => x - y),
    count: b.count,
    description: b.description,
    descriptionAr: b.descriptionAr,
    analyticalRelevance: b.analyticalRelevance,
    analyticalRelevanceAr: b.analyticalRelevanceAr,
    experimentalNote:
      'Computed from the proposed structure graph only — experimental confirmation requires FTIR, Raman, NMR, or MS/MS verification.',
  }));
}

export interface Render2DOptions {
  width?: number;
  height?: number;
  theme?: 'dark' | 'light';
  highlightAtoms?: number[];
  highlightBonds?: number[];
  idPrefix?: string;
}

/**
 * Generates a sanitized, authoritative 2D chemical structure SVG via OpenChemLib.
 * Supports functional group atom & bond highlighting without AI-drawn approximations.
 */
export function renderStructure2DSvg(
  smilesOrMolfile: string,
  options: Render2DOptions = {}
): { svg: string; valid: boolean; error?: string } {
  const width = options.width ?? 420;
  const height = options.height ?? 290;
  const theme = options.theme ?? 'dark';
  const idPrefix = (options.idPrefix ?? 'mol2d').replace(/[^a-zA-Z0-9_-]/g, '');

  try {
    const mol = loadOclMolecule(smilesOrMolfile);
    mol.ensureHelperArrays(OCL.Molecule.cHelperNeighbours);
    // Ensure crisp 2D depiction coordinates (cleanly projects even 3D SDFs into clean 2D!)
    mol.inventCoordinates();

    const highlightAtomSet = new Set(options.highlightAtoms ?? []);
    const highlightBondSet = new Set(options.highlightBonds ?? []);

    // Color highlighted atoms in OpenChemLib before generating SVG
    if (highlightAtomSet.size > 0) {
      for (const idx of highlightAtomSet) {
        if (idx >= 0 && idx < mol.getAllAtoms()) {
          mol.setAtomColor(idx, OCL.Molecule.cAtomColorMagenta);
        }
      }
    }

    const rawSvg = mol.toSVG(width, height, idPrefix, {
      strokeWidth: 1.85,
      fontWeight: '600',
      noStereoProblem: true,
      suppressChiralText: false,
      autoCrop: true,
      autoCropMargin: 18,
    });

    // Inject safe theme styling and explicit cyan highlight rules for highlighted atoms/bonds
    const bondColor = theme === 'dark' ? '#cbd5e1' : '#1e293b';
    const textColor = theme === 'dark' ? '#f8fafc' : '#0f172a';
    const highlightCssRules: string[] = [];

    for (const bIdx of highlightBondSet) {
      highlightCssRules.push(
        `#${idPrefix} line[id$=":Bond:${bIdx}"], #${idPrefix} polygon[id$=":Bond:${bIdx}"] { stroke: #22d3ee !important; fill: #22d3ee !important; stroke-width: 3.4px !important; }`
      );
    }
    for (const aIdx of highlightAtomSet) {
      highlightCssRules.push(
        `#${idPrefix} text[id$=":Atom:${aIdx}"] { fill: #22d3ee !important; font-weight: 800 !important; }`
      );
    }

    let styledSvg = rawSvg
      // Normalize default black lines/text to theme-appropriate foreground while preserving heteroatom colors
      .replace(/stroke="rgb\(0,0,0\)"/g, `stroke="${bondColor}"`)
      .replace(/fill="rgb\(0,0,0\)"/g, `fill="${textColor}"`)
      .replace(/rgb\(160,0,160\)/g, '#22d3ee')
      .replace(/rgb\(0,0,255\)/g, theme === 'dark' ? '#60a5fa' : '#2563eb')
      .replace(/rgb\(255,0,0\)/g, theme === 'dark' ? '#f87171' : '#dc2626')
      .replace(/rgb\(0,128,0\)/g, theme === 'dark' ? '#4ade80' : '#16a34a')
      .replace(/rgb\(160,128,0\)/g, theme === 'dark' ? '#facc15' : '#ca8a04');

    if (highlightCssRules.length > 0) {
      styledSvg = styledSvg.replace('</style>', `\n${highlightCssRules.join('\n')}\n</style>`);
    }

    // Strict defense-in-depth sanitization: reject any script tags or event handlers
    const sanitized = styledSvg
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '');

    return { svg: sanitized, valid: true };
  } catch (err) {
    return {
      svg: '',
      valid: false,
      error: err instanceof Error ? err.message : '2D rendering failed.',
    };
  }
}

/**
 * Validated fingerprint-based Tanimoto similarity via OpenChemLib FragFp (512-bit substructure keys).
 */
export function computeMolecularSimilarity(
  smilesA: string,
  smilesB: string
): { score: number | null; algorithm: string; caveat: string } {
  const algorithm = 'OpenChemLib FragFp (512-bit substructure fingerprint) · Tanimoto coefficient';
  const caveat =
    'Structural fingerprint similarity quantifies shared 2D substructural features only; structurally similar compounds can exhibit distinct chromatographic retention, ionization, or chemical toxicity.';

  try {
    const molA = loadOclMolecule(smilesA);
    const molB = loadOclMolecule(smilesB);
    const idxA = molA.getIndex();
    const idxB = molB.getIndex();
    const raw = OCL.SSSearcherWithIndex.getSimilarityTanimoto(idxA, idxB);
    if (!Number.isFinite(raw)) {
      return { score: null, algorithm, caveat };
    }
    return {
      score: Number(Math.max(0, Math.min(1, raw)).toFixed(4)),
      algorithm,
      caveat,
    };
  } catch {
    return { score: null, algorithm, caveat };
  }
}

export function compareCompounds(
  compoundA: MolecularCompoundRecord,
  compoundB: MolecularCompoundRecord
): MolecularComparisonResult {
  const fgA = compoundA.functionalGroups ?? detectFunctionalGroups(compoundA.canonicalSmiles);
  const fgB = compoundB.functionalGroups ?? detectFunctionalGroups(compoundB.canonicalSmiles);
  const setA = new Set(fgA.map((g) => g.name));
  const setB = new Set(fgB.map((g) => g.name));

  const sharedFunctionalGroups = Array.from(setA).filter((x) => setB.has(x));
  const uniqueToA = Array.from(setA).filter((x) => !setB.has(x));
  const uniqueToB = Array.from(setB).filter((x) => !setA.has(x));

  const sim = computeMolecularSimilarity(compoundA.canonicalSmiles, compoundB.canonicalSmiles);
  const mwA = compoundA.properties.molecularWeight?.value ?? compoundA.molecularWeight;
  const mwB = compoundB.properties.molecularWeight?.value ?? compoundB.molecularWeight;
  const emA = compoundA.properties.exactMass?.value ?? compoundA.exactMass ?? null;
  const emB = compoundB.properties.exactMass?.value ?? compoundB.exactMass ?? null;

  const fmtNum = (val: number | undefined, digits = 2) =>
    typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : '—';
  const fmtDelta = (a: number | undefined, b: number | undefined, digits = 2) =>
    typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
      ? `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(digits)}`
      : '—';

  const descriptorComparison = [
    {
      label: 'Molecular Weight',
      unit: 'g/mol',
      valueA: fmtNum(mwA, 2),
      valueB: fmtNum(mwB, 2),
      delta: fmtDelta(mwA, mwB, 2),
      provenance: 'Database / Computed',
    },
    {
      label: 'Exact Mass',
      unit: 'Da',
      valueA: fmtNum(emA ?? undefined, 4),
      valueB: fmtNum(emB ?? undefined, 4),
      delta: fmtDelta(emA ?? undefined, emB ?? undefined, 4),
      provenance: 'Database / Computed',
    },
    {
      label: 'XLogP / cLogP',
      valueA: fmtNum(compoundA.properties.xLogP?.value, 2),
      valueB: fmtNum(compoundB.properties.xLogP?.value, 2),
      delta: fmtDelta(compoundA.properties.xLogP?.value, compoundB.properties.xLogP?.value, 2),
      provenance: 'Computed / Predicted',
    },
    {
      label: 'Topological Polar Surface Area (TPSA)',
      unit: 'Å²',
      valueA: fmtNum(compoundA.properties.tpsa?.value, 1),
      valueB: fmtNum(compoundB.properties.tpsa?.value, 1),
      delta: fmtDelta(compoundA.properties.tpsa?.value, compoundB.properties.tpsa?.value, 1),
      provenance: 'Computed / Predicted',
    },
    {
      label: 'H-Bond Donors / Acceptors',
      valueA: `${compoundA.properties.hBondDonors?.value ?? '—'} / ${compoundA.properties.hBondAcceptors?.value ?? '—'}`,
      valueB: `${compoundB.properties.hBondDonors?.value ?? '—'} / ${compoundB.properties.hBondAcceptors?.value ?? '—'}`,
      delta: '—',
      provenance: 'Computed',
    },
    {
      label: 'Rotatable Bonds',
      valueA: fmtNum(compoundA.properties.rotatableBonds?.value, 0),
      valueB: fmtNum(compoundB.properties.rotatableBonds?.value, 0),
      delta: fmtDelta(compoundA.properties.rotatableBonds?.value, compoundB.properties.rotatableBonds?.value, 0),
      provenance: 'Computed',
    },
    {
      label: 'Heavy Atoms',
      valueA: fmtNum(compoundA.properties.heavyAtomCount?.value, 0),
      valueB: fmtNum(compoundB.properties.heavyAtomCount?.value, 0),
      delta: fmtDelta(compoundA.properties.heavyAtomCount?.value, compoundB.properties.heavyAtomCount?.value, 0),
      provenance: 'Database / Computed',
    },
  ];

  return {
    compoundA,
    compoundB,
    formulaA: compoundA.molecularFormula,
    formulaB: compoundB.molecularFormula,
    sameFormula: compoundA.molecularFormula === compoundB.molecularFormula,
    mwDelta: Number((mwB - mwA).toFixed(4)),
    exactMassDelta: emA !== null && emB !== null ? Number((emB - emA).toFixed(6)) : null,
    tanimotoSimilarity: sim.score,
    similarityAlgorithm: sim.algorithm,
    similarityCaveat: sim.caveat,
    sharedFunctionalGroups,
    uniqueToA,
    uniqueToB,
    descriptorComparison,
  };
}

/**
 * Enforces analytical chemistry identification standards (Schymanski-inspired confidence levels):
 * - Zero evidence -> "unknown" ("Unknown Compound — Identification Required")
 * - Retention time / area / height alone -> NEVER "confirmed"! Strictly capped at "tentative" (Low).
 * - Orthogonal spectral/MS + standard/RI evidence + explicit user confirmation -> "confirmed".
 */
export function evaluateIdentificationEvidence(
  evidence: IdentificationEvidenceItem[],
  userConfirmed: boolean
): {
  status: IdentificationStatus;
  confidenceScore: number;
  confidenceLabel: string;
  rationale: string;
  limitations: string;
} {
  if (!evidence || evidence.length === 0) {
    return {
      status: 'unknown',
      confidenceScore: 0,
      confidenceLabel: 'Unidentified (Level 5)',
      rationale: 'No orthogonal analytical identification evidence is attached to this peak.',
      limitations:
        'Unknown Compound — Identification Required. Retention time, peak area, and peak height alone cannot identify a chemical substance.',
    };
  }

  const types = new Set(evidence.map((e) => e.type));
  const hasOnlyRt = types.size === 1 && types.has('retention-time-only');

  if (hasOnlyRt) {
    return {
      status: 'tentative',
      confidenceScore: 22,
      confidenceLabel: 'Tentative — Insufficient Evidence (RT Only)',
      rationale:
        'Only chromatographic retention behavior has been recorded. Multiple structural isomers and unrelated compounds can co-elute at identical retention times.',
      limitations:
        'Retention time alone CANNOT confirm compound identity. Add GC-MS / LC-MS/MS fragmentation, FTIR/Raman spectral matching, or an authentic reference standard co-injection.',
    };
  }

  const hasRefStandard = types.has('reference-standard');
  const hasMsEvidence =
    types.has('gc-ms-spectrum') || types.has('lc-ms-msms') || types.has('lc-ms-accurate-mass');
  const hasSpectroscopy =
    types.has('ftir-bands') || types.has('raman-shift') || types.has('uv-vis-chromophore');
  const hasRi = types.has('retention-index');

  const orthogonalCount =
    (hasRefStandard ? 1 : 0) +
    (types.has('gc-ms-spectrum') || types.has('lc-ms-msms') ? 1 : 0) +
    (types.has('lc-ms-accurate-mass') ? 1 : 0) +
    (hasSpectroscopy ? 1 : 0) +
    (hasRi ? 1 : 0);

  if (hasRefStandard && (hasMsEvidence || hasSpectroscopy || hasRi) && userConfirmed) {
    return {
      status: 'confirmed',
      confidenceScore: 95,
      confidenceLabel: 'Confirmed by Reference Standard & Orthogonal Evidence (Level 1)',
      rationale:
        'Authentic reference standard matching is corroborated by orthogonal spectral/mass spectrometric evidence and verified by the analyst.',
      limitations:
        'Confirmation reflects analyst-reviewed laboratory evidence; formal regulatory method validation remains the responsibility of the laboratory.',
    };
  }

  if (orthogonalCount >= 2 && userConfirmed) {
    return {
      status: 'confirmed',
      confidenceScore: 86,
      confidenceLabel: 'Probable / High-Confidence Match (Level 2)',
      rationale:
        'Multiple orthogonal analytical signals (e.g., accurate mass, fragmentation, spectral fingerprint, or retention index) support this structure.',
      limitations:
        'Co-injection with an authentic reference standard is recommended for unequivocal stereoisomer and positional isomer confirmation.',
    };
  }

  const score = hasRefStandard ? 74 : hasMsEvidence ? 68 : hasSpectroscopy ? 58 : 40;
  return {
    status: 'tentative',
    confidenceScore: score,
    confidenceLabel: userConfirmed
      ? 'Tentative Candidate (Single Evidence Line)'
      : 'Tentative Candidate — Pending Analyst Confirmation',
    rationale:
      'Single-technique analytical evidence narrows the candidate list, but additional orthogonal confirmation is required before definitive assignment.',
    limitations:
      'Treat as a tentative candidate until corroborated by an authentic reference standard or secondary orthogonal technique.',
  };
}

export function createUnknownPeakLink(datasetId: string, peakId: string): PeakCompoundLink {
  const evalRes = evaluateIdentificationEvidence([], false);
  return {
    datasetId,
    peakId,
    status: evalRes.status,
    compound: null,
    candidates: [],
    evidence: [],
    confidenceScore: evalRes.confidenceScore,
    confidenceLabel: evalRes.confidenceLabel,
    rationale: evalRes.rationale,
    limitations: evalRes.limitations,
    userConfirmed: false,
    assignedAt: new Date().toISOString(),
  };
}

/**
 * Enriches a database-retrieved compound record with deterministic OpenChemLib
 * functional groups, elemental composition, and clearly labeled computed fallback properties
 * (never overwriting database-reported values or inventing experimental values).
 */
export function enrichCompoundRecord(record: MolecularCompoundRecord): MolecularCompoundRecord {
  const parsed = parseStructure(record.sdf2d || record.isomericSmiles || record.canonicalSmiles);
  const formulaInfo = parseMolecularFormula(record.molecularFormula || parsed.formula);
  const functionalGroups = detectFunctionalGroups(
    record.isomericSmiles || record.canonicalSmiles || record.sdf2d || ''
  );

  const props: MolecularPropertiesBlock = { ...record.properties };
  if (!props.molecularWeight && parsed.valid) {
    props.molecularWeight = {
      value: parsed.molecularWeight,
      unit: 'g/mol',
      provenance: 'computed-predicted',
      source: 'OpenChemLib (computed from structure)',
    };
  }
  if (!props.exactMass && parsed.valid) {
    props.exactMass = {
      value: parsed.monoisotopicMass,
      unit: 'Da',
      provenance: 'computed-predicted',
      source: 'OpenChemLib (monoisotopic)',
    };
  }
  if (!props.monoisotopicMass && parsed.valid) {
    props.monoisotopicMass = {
      value: parsed.monoisotopicMass,
      unit: 'Da',
      provenance: 'computed-predicted',
      source: 'OpenChemLib (monoisotopic)',
    };
  }
  if (!props.xLogP && parsed.valid) {
    props.xLogP = {
      value: parsed.logP,
      provenance: 'computed-predicted',
      source: 'OpenChemLib cLogP',
    };
  }
  if (!props.tpsa && parsed.valid) {
    props.tpsa = {
      value: parsed.tpsa,
      unit: 'Å²',
      provenance: 'computed-predicted',
      source: 'OpenChemLib TPSA',
    };
  }
  if (!props.hBondDonors && parsed.valid) {
    props.hBondDonors = {
      value: parsed.hBondDonors,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }
  if (!props.hBondAcceptors && parsed.valid) {
    props.hBondAcceptors = {
      value: parsed.hBondAcceptors,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }
  if (!props.rotatableBonds && parsed.valid) {
    props.rotatableBonds = {
      value: parsed.rotatableBonds,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }
  if (!props.formalCharge && parsed.valid) {
    props.formalCharge = {
      value: parsed.formalCharge,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }
  if (!props.heavyAtomCount && parsed.valid) {
    props.heavyAtomCount = {
      value: parsed.heavyAtomCount,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }
  if (parsed.valid) {
    props.stereoCenterCount = {
      value: parsed.stereoCenterCount,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
    props.ringCount = {
      value: parsed.ringCount,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
    props.aromaticRingCount = {
      value: parsed.aromaticRingCount,
      provenance: 'computed-predicted',
      source: 'OpenChemLib',
    };
  }

  return {
    ...record,
    functionalGroups,
    elementalComposition: formulaInfo.valid ? formulaInfo.elementalComposition : undefined,
    properties: props,
  };
}

/**
 * Verified Reference Standards Cache (PubChem CIDs & authoritative chemistry metadata).
 * Used strictly as an offline/resilience fallback when live PubChem PUG REST is unreachable,
 * and for deterministic scientific validation tests.
 */
export const VERIFIED_REFERENCE_COMPOUNDS: MolecularCompoundRecord[] = [
  {
    cid: 2244,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'Aspirin',
    iupacName: '2-acetyloxybenzoic acid',
    molecularFormula: 'C9H8O4',
    molecularWeight: 180.16,
    exactMass: 180.042259,
    canonicalSmiles: 'CC(=O)OC1=CC=CC=C1C(=O)O',
    isomericSmiles: 'CC(=O)OC1=CC=CC=C1C(=O)O',
    inchi: 'InChI=1S/C9H8O4/c1-6(10)13-8-5-3-2-4-7(8)9(11)12/h2-5H,1H3,(H,11,12)',
    inchikey: 'BSYNRYMUTXBXSQ-UHFFFAOYSA-N',
    casNumber: '50-78-2',
    synonyms: ['Aspirin', 'Acetylsalicylic acid', '2-Acetoxybenzoic acid', '50-78-2'],
    classification: 'Benzoic acid derivative · Salicylate ester',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/2244',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `2244
  -OEChem-01012600003D

 21 21  0     0  0  0  0  0  0999 V2000
    2.4991   -0.9628    0.2738 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.1066    1.6227    0.9455 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.8588    1.5646   -1.3204 O   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2693   -0.8408    0.0439 O   0  0  0  0  0  0  0  0  0  0  0  0
   -1.9163   -2.4664   -1.3376 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.2194   -0.6194    0.1302 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.2512   -1.5778   -0.1322 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.0842   -1.2400   -0.2583 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.4563    0.0976   -0.1190 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.4892    1.0561    0.1434 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.8482    0.7183    0.2695 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.9854    1.2812   -0.1235 C   0  0  0  0  0  0  0  0  0  0  0  0
   -2.2091   -1.5522   -0.5918 C   0  0  0  0  0  0  0  0  0  0  0  0
   -3.5754   -1.0539   -0.2226 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.5389   -2.6152   -0.2402 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.4955    0.3652   -0.2141 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.7791    2.0934    0.2515 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.5918    1.4666    0.4701 H   0  0  0  0  0  0  0  0  0  0  0  0
   -3.9511   -1.5641    0.6651 H   0  0  0  0  0  0  0  0  0  0  0  0
   -4.2640   -1.2423   -1.0493 H   0  0  0  0  0  0  0  0  0  0  0  0
   -3.5326    0.0209   -0.0273 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  6  1  0  0  0  0
  2 12  2  0  0  0  0
  3 12  1  0  0  0  0
  4  8  1  0  0  0  0
  4 13  1  0  0  0  0
  5 13  2  0  0  0  0
  6  7  2  0  0  0  0
  6 11  1  0  0  0  0
  7  8  1  0  0  0  0
  7 15  1  0  0  0  0
  8  9  2  0  0  0  0
  9 10  1  0  0  0  0
  9 16  1  0  0  0  0
 10 11  2  0  0  0  0
 10 17  1  0  0  0  0
 11 12  1  0  0  0  0
 11 18  1  0  0  0  0
 13 14  1  0  0  0  0
 14 19  1  0  0  0  0
 14 20  1  0  0  0  0
 14 21  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 180.16, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 2244' },
      exactMass: { value: 180.042259, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 2244' },
      monoisotopicMass: { value: 180.042259, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 2244' },
      xLogP: { value: 1.2, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 63.6, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 1, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 4, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 3, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 13, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 212, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 2244)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/2244', source: 'PubChem' },
    ],
  },
  {
    cid: 2519,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'Caffeine',
    iupacName: '1,3,7-trimethylpurine-2,6-dione',
    molecularFormula: 'C8H10N4O2',
    molecularWeight: 194.19,
    exactMass: 194.080376,
    canonicalSmiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C',
    isomericSmiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C',
    inchi: 'InChI=1S/C8H10N4O2/c1-10-4-9-6-5(10)7(13)12(3)8(14)11(6)2/h4H,1-3H3',
    inchikey: 'RYYVLZVUVIJVGH-UHFFFAOYSA-N',
    casNumber: '58-08-2',
    synonyms: ['Caffeine', '1,3,7-Trimethylxanthine', 'Guaranine', '58-08-2'],
    classification: 'Methylxanthine alkaloid · Purine dione',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/2519',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `2519
  -OEChem-01012600003D

 24 25  0     0  0  0  0  0  0999 V2000
    0.4700    2.5688    0.0006 O   0  0  0  0  0  0  0  0  0  0  0  0
   -3.1271   -0.4436   -0.0003 O   0  0  0  0  0  0  0  0  0  0  0  0
   -0.9686   -1.3125   -0.0001 N   0  0  0  0  0  0  0  0  0  0  0  0
    2.2182    0.1412   -0.0003 N   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3477    1.0797   -0.0001 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.4119   -1.9372    0.0002 N   0  0  0  0  0  0  0  0  0  0  0  0
    0.8579    0.2592   -0.0003 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.3897   -1.0264   -0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.9061   -0.2495   -0.0002 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0307    1.4220    0.0002 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5032   -1.1998    0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.4276   -2.6956    0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
    3.1926    1.2061    0.0003 C   0  0  0  0  0  0  0  0  0  0  0  0
   -2.2969    2.1859    0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
    3.5240   -1.5648    0.0002 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5761   -3.3770    0.0005 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.0365   -2.8884   -0.8861 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.0369   -2.8880    0.8862 H   0  0  0  0  0  0  0  0  0  0  0  0
    4.2054    0.8005    0.0005 H   0  0  0  0  0  0  0  0  0  0  0  0
    3.0481    1.8169    0.8926 H   0  0  0  0  0  0  0  0  0  0  0  0
    3.0483    1.8173   -0.8917 H   0  0  0  0  0  0  0  0  0  0  0  0
   -3.3143    1.7924    0.0001 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1422    2.7966   -0.8901 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1421    2.7966    0.8903 H   0  0  0  0  0  0  0  0  0  0  0  0
  1 10  2  0  0  0  0
  2  9  2  0  0  0  0
  3  8  1  0  0  0  0
  3  9  1  0  0  0  0
  3 12  1  0  0  0  0
  4  7  1  0  0  0  0
  4 11  1  0  0  0  0
  4 13  1  0  0  0  0
  5  9  1  0  0  0  0
  5 10  1  0  0  0  0
  5 14  1  0  0  0  0
  6  8  1  0  0  0  0
  6 11  2  0  0  0  0
  7  8  2  0  0  0  0
  7 10  1  0  0  0  0
 11 15  1  0  0  0  0
 12 16  1  0  0  0  0
 12 17  1  0  0  0  0
 12 18  1  0  0  0  0
 13 19  1  0  0  0  0
 13 20  1  0  0  0  0
 13 21  1  0  0  0  0
 14 22  1  0  0  0  0
 14 23  1  0  0  0  0
 14 24  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 194.19, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 2519' },
      exactMass: { value: 194.080376, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 2519' },
      monoisotopicMass: { value: 194.080376, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 2519' },
      xLogP: { value: -0.1, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 58.4, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 3, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 14, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 293, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 2519)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/2519', source: 'PubChem' },
    ],
  },
  {
    cid: 241,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'Benzene',
    iupacName: 'benzene',
    molecularFormula: 'C6H6',
    molecularWeight: 78.11,
    exactMass: 78.04695,
    canonicalSmiles: 'C1=CC=CC=C1',
    isomericSmiles: 'C1=CC=CC=C1',
    inchi: 'InChI=1S/C6H6/c1-2-4-6-5-3-1/h1-6H',
    inchikey: 'UHOVQNZJYSORNB-UHFFFAOYSA-N',
    casNumber: '71-43-2',
    synonyms: ['Benzene', 'Benzol', 'Cyclohexatriene', '71-43-2'],
    classification: 'Monocyclic aromatic hydrocarbon',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/241',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `241
  -OEChem-01012600003D

 12 12  0     0  0  0  0  0  0999 V2000
    1.2131   -0.6884    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2028    0.7064    0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0103   -1.3948    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0104    1.3948    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2131   -0.6884   -0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2028    0.7064   -0.0001 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.1577   -1.2244    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
    2.1393    1.2564    0.0001 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0184   -2.4809    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0184    2.4809    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1577   -1.2244   -0.0001 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1393    1.2564   -0.0001 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  1  3  1  0  0  0  0
  1  7  1  0  0  0  0
  2  4  1  0  0  0  0
  2  8  1  0  0  0  0
  3  5  2  0  0  0  0
  3  9  1  0  0  0  0
  4  6  2  0  0  0  0
  4 10  1  0  0  0  0
  5  6  1  0  0  0  0
  5 11  1  0  0  0  0
  6 12  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 78.11, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 241' },
      exactMass: { value: 78.04695, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 241' },
      monoisotopicMass: { value: 78.04695, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 241' },
      xLogP: { value: 2.1, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 0, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 6, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 15.5, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 241)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/241', source: 'PubChem' },
    ],
  },
  {
    cid: 180,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'Acetone',
    iupacName: 'propan-2-one',
    molecularFormula: 'C3H6O',
    molecularWeight: 58.08,
    exactMass: 58.041865,
    canonicalSmiles: 'CC(=O)C',
    isomericSmiles: 'CC(=O)C',
    inchi: 'InChI=1S/C3H6O/c1-3(2)4/h1-2H3',
    inchikey: 'CSCPPACGZOOCGX-UHFFFAOYSA-N',
    casNumber: '67-64-1',
    synonyms: ['Acetone', 'Propan-2-one', 'Dimethyl ketone', '67-64-1'],
    classification: 'Aliphatic ketone · Polar aprotic solvent',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/180',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `180
  -OEChem-01012600003D

 10  9  0     0  0  0  0  0  0999 V2000
    0.0000    1.3911    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.1683    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2925   -0.6141    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2925   -0.6141    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3511   -1.2464    0.8902 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3511   -1.2464   -0.8902 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1489    0.0623    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.3511   -1.2464   -0.8902 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.3511   -1.2464    0.8902 H   0  0  0  0  0  0  0  0  0  0  0  0
    2.1489    0.0623    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  3  5  1  0  0  0  0
  3  6  1  0  0  0  0
  3  7  1  0  0  0  0
  4  8  1  0  0  0  0
  4  9  1  0  0  0  0
  4 10  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 58.08, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 180' },
      exactMass: { value: 58.041865, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 180' },
      monoisotopicMass: { value: 58.041865, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 180' },
      xLogP: { value: -0.2, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 17.1, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 1, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 4, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 26.3, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 180)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/180', source: 'PubChem' },
    ],
  },
  {
    cid: 702,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'Ethanol',
    iupacName: 'ethanol',
    molecularFormula: 'C2H6O',
    molecularWeight: 46.07,
    exactMass: 46.041865,
    canonicalSmiles: 'CCO',
    isomericSmiles: 'CCO',
    inchi: 'InChI=1S/C2H6O/c1-2-3/h3H,2H2,1H3',
    inchikey: 'LFQSCWFLJHTTHZ-UHFFFAOYSA-N',
    casNumber: '64-17-5',
    synonyms: ['Ethanol', 'Ethyl alcohol', 'Alcohol', '64-17-5'],
    classification: 'Primary aliphatic alcohol · Polar protic solvent',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/702',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `702
  -OEChem-01012600003D

  9  8  0     0  0  0  0  0  0999 V2000
    1.1869   -0.2416    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0110    0.5250    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2248   -0.3827    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0369    1.1610    0.8898 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.0369    1.1610   -0.8898 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1449    0.2072    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2134   -1.0169    0.8896 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2134   -1.0169   -0.8896 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.9502    0.3526    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  1  9  1  0  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  2  5  1  0  0  0  0
  3  6  1  0  0  0  0
  3  7  1  0  0  0  0
  3  8  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 46.07, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 702' },
      exactMass: { value: 46.041865, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 702' },
      monoisotopicMass: { value: 46.041865, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 702' },
      xLogP: { value: -0.1, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 20.2, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 1, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 1, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 3, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 2.8, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 702)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/702', source: 'PubChem' },
    ],
  },
  {
    cid: 5793,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Offline Reference Cache)',
    name: 'D-Glucose',
    iupacName: '(3R,4S,5S,6R)-6-(hydroxymethyl)oxane-2,3,4,5-tetrol',
    molecularFormula: 'C6H12O6',
    molecularWeight: 180.16,
    exactMass: 180.063388,
    canonicalSmiles: 'C(C1C(C(C(C(O1)O)O)O)O)O',
    isomericSmiles: 'C([C@@H]1[C@H]([C@@H]([C@H](C(O1)O)O)O)O)O',
    inchi: 'InChI=1S/C6H12O6/c7-1-2-3(8)4(9)5(10)6(11)12-2/h2-11H,1H2/t2-,3-,4+,5-,6?/m1/s1',
    inchikey: 'WQZGKKKJIJFFOK-GASJEMHNSA-N',
    casNumber: '50-99-7',
    synonyms: ['D-Glucose', 'Glucose', 'Dextrose', 'Grape sugar', '50-99-7'],
    classification: 'Aldohexose monosaccharide · Pyranose carbohydrate',
    has3dConformer: true,
    structureOrigin: 'database-conformer',
    structureOriginLabel: 'Database-provided 3D conformer (PubChem3D / MMFF94s)',
    sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/5793',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    isOfflineReference: true,
    sdf3d: `5793
  -OEChem-01012600003D

 24 24  0     0  0  0  0  0  0999 V2000
    0.5880    1.1782   -0.2562 O   0  0  0  0  0  0  0  0  0  0  0  0
   -1.8825   -0.8313    1.3005 O   0  0  0  0  0  0  0  0  0  0  0  0
   -2.4633    0.6630   -1.0127 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.1303   -1.7879   -1.1585 O   0  0  0  0  0  0  0  0  0  0  0  0
    2.6258   -0.1931   -0.2194 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.1904    1.8323    1.9585 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.0446    0.5621    0.9225 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3765    0.1112    0.6056 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3510   -0.5582   -0.7689 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.1066   -1.4307   -0.9163 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.1235   -0.5432   -0.7501 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0750    1.5641    2.0772 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.6596   -0.2995    1.2133 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.0125    0.9999    0.5734 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.3674    0.2054   -1.5535 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.1294   -2.2259   -0.1650 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.3095   -0.0251   -1.6967 H   0  0  0  0  0  0  0  0  0  0  0  0
   -0.8328    2.1743    2.0497 H   0  0  0  0  0  0  0  0  0  0  0  0
    0.0981    1.0457    3.0408 H   0  0  0  0  0  0  0  0  0  0  0  0
   -1.8559   -0.4601    2.1991 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.4307    1.1066   -1.8744 H   0  0  0  0  0  0  0  0  0  0  0  0
    0.8548   -2.4264   -1.2587 H   0  0  0  0  0  0  0  0  0  0  0  0
    3.1202   -0.9613   -0.5469 H   0  0  0  0  0  0  0  0  0  0  0  0
    1.2248    2.4959    2.6682 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  7  1  0  0  0  0
  1 11  1  0  0  0  0
  2  8  1  0  0  0  0
  2 20  1  0  0  0  0
  3  9  1  0  0  0  0
  3 21  1  0  0  0  0
  4 10  1  0  0  0  0
  4 22  1  0  0  0  0
  5 11  1  0  0  0  0
  5 23  1  0  0  0  0
  6 12  1  0  0  0  0
  6 24  1  0  0  0  0
  7  8  1  0  0  0  0
  7 12  1  0  0  0  0
  7 13  1  0  0  0  0
  8  9  1  0  0  0  0
  8 14  1  0  0  0  0
  9 10  1  0  0  0  0
  9 15  1  0  0  0  0
 10 11  1  0  0  0  0
 10 16  1  0  0  0  0
 11 17  1  0  0  0  0
 12 18  1  0  0  0  0
 12 19  1  0  0  0  0
M  END
$$$$`,
    properties: {
      molecularWeight: { value: 180.16, unit: 'g/mol', provenance: 'database-reported', source: 'PubChem CID 5793' },
      exactMass: { value: 180.063388, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 5793' },
      monoisotopicMass: { value: 180.063388, unit: 'Da', provenance: 'database-reported', source: 'PubChem CID 5793' },
      xLogP: { value: -2.6, provenance: 'computed-predicted', source: 'PubChem XLogP3' },
      tpsa: { value: 110, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' },
      hBondDonors: { value: 5, provenance: 'database-reported', source: 'PubChem' },
      hBondAcceptors: { value: 6, provenance: 'database-reported', source: 'PubChem' },
      rotatableBonds: { value: 1, provenance: 'database-reported', source: 'PubChem' },
      formalCharge: { value: 0, provenance: 'database-reported', source: 'PubChem' },
      heavyAtomCount: { value: 12, provenance: 'database-reported', source: 'PubChem' },
      complexity: { value: 151, provenance: 'computed-predicted', source: 'PubChem' },
    },
    references: [
      { label: 'PubChem Compound Summary (CID 5793)', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/5793', source: 'PubChem' },
    ],
  },
];
