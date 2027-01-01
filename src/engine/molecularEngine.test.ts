import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  CHEMICAL_PROVIDERS,
  compareCompounds,
  computeMolecularSimilarity,
  createUnknownPeakLink,
  detectFunctionalGroups,
  detectIdentifierType,
  enrichCompoundRecord,
  evaluateIdentificationEvidence,
  formatFormulaSubscripts,
  isValidCasNumber,
  isValidInchi,
  isValidInchiKey,
  parseMolecularFormula,
  parseStructure,
  renderStructure2DSvg,
  splitFormulaSegments,
  VERIFIED_REFERENCE_COMPOUNDS,
} from './molecularEngine.ts';
import type { IdentificationEvidenceItem, MolecularCompoundRecord } from './molecularTypes.ts';

/**
 * ChromAI — Molecular Intelligence & 3D Structure Explorer
 * Scientific Validation & Integrity Test Suite
 */

const EXPECTED_REFERENCES: {
  name: string;
  cid: number;
  formula: string;
  mw: number;
  exactMass: number;
  cas: string;
  expectedGroups: string[];
  minStereocenters?: number;
}[] = [
  {
    name: 'Aspirin',
    cid: 2244,
    formula: 'C9H8O4',
    mw: 180.16,
    exactMass: 180.0423,
    cas: '50-78-2',
    expectedGroups: ['Carboxylic Acid', 'Ester', 'Aromatic Ring'],
  },
  {
    name: 'Caffeine',
    cid: 2519,
    formula: 'C8H10N4O2',
    mw: 194.19,
    exactMass: 194.0804,
    cas: '58-08-2',
    expectedGroups: ['Amide / Lactam', 'Heteroaromatic Nitrogen (Imine/Pyrrole-type)'],
  },
  {
    name: 'Benzene',
    cid: 241,
    formula: 'C6H6',
    mw: 78.11,
    exactMass: 78.04695,
    cas: '71-43-2',
    expectedGroups: ['Aromatic Ring'],
  },
  {
    name: 'Acetone',
    cid: 180,
    formula: 'C3H6O',
    mw: 58.08,
    exactMass: 58.0419,
    cas: '67-64-1',
    expectedGroups: ['Ketone'],
  },
  {
    name: 'Ethanol',
    cid: 702,
    formula: 'C2H6O',
    mw: 46.07,
    exactMass: 46.0419,
    cas: '64-17-5',
    expectedGroups: ['Alcohol (Hydroxyl)'],
  },
  {
    name: 'D-Glucose',
    cid: 5793,
    formula: 'C6H12O6',
    mw: 180.16,
    exactMass: 180.0634,
    cas: '50-99-7',
    expectedGroups: ['Alcohol (Hydroxyl)'],
    minStereocenters: 4,
  },
];

describe('Molecular Formula Parser & Subscript Formatting', () => {
  it('parses all 6 reference formulas with accurate MW, exact mass, and elemental % summing to 100%', () => {
    for (const ref of EXPECTED_REFERENCES) {
      const parsed = parseMolecularFormula(ref.formula);
      assert.equal(parsed.valid, true, `${ref.name} formula should be valid`);
      assert.ok(
        Math.abs(parsed.molecularWeight - ref.mw) < 0.08,
        `${ref.name} MW expected ~${ref.mw}, got ${parsed.molecularWeight}`
      );
      assert.ok(
        Math.abs(parsed.monoisotopicMass - ref.exactMass) < 0.01,
        `${ref.name} exact mass expected ~${ref.exactMass}, got ${parsed.monoisotopicMass}`
      );
      const sumPct = parsed.elementalComposition.reduce((acc, el) => acc + el.massPercent, 0);
      assert.ok(
        Math.abs(sumPct - 100) < 0.25,
        `${ref.name} elemental composition should sum to 100%, got ${sumPct}`
      );
    }
  });

  it('formats chemical subscripts accurately for Caffeine and Aspirin', () => {
    assert.equal(formatFormulaSubscripts('C8H10N4O2'), 'C₈H₁₀N₄O₂');
    assert.equal(formatFormulaSubscripts('C9H8O4'), 'C₉H₈O₄');
    const segs = splitFormulaSegments('C8H10N4O2');
    assert.deepEqual(segs, [
      { text: 'C', isSubscript: false },
      { text: '8', isSubscript: true },
      { text: 'H', isSubscript: false },
      { text: '10', isSubscript: true },
      { text: 'N', isSubscript: false },
      { text: '4', isSubscript: true },
      { text: 'O', isSubscript: false },
      { text: '2', isSubscript: true },
    ]);
  });

  it('handles parenthesized formulas, charges, and rejects invalid formulas', () => {
    const caoh2 = parseMolecularFormula('Ca(OH)2');
    assert.equal(caoh2.valid, true);
    assert.equal(caoh2.counts.Ca, 1);
    assert.equal(caoh2.counts.O, 2);
    assert.equal(caoh2.counts.H, 2);

    const nh4 = parseMolecularFormula('NH4+');
    assert.equal(nh4.valid, true);
    assert.equal(nh4.charge, 1);

    const so4 = parseMolecularFormula('SO4^2-');
    assert.equal(so4.valid, true);
    assert.equal(so4.charge, -2);

    const invalid = parseMolecularFormula('Zz99Qx');
    assert.equal(invalid.valid, false);
  });
});

describe('Identifier Validation & Auto-Detection', () => {
  it('validates CAS Registry Numbers via official check-digit algorithm', () => {
    for (const ref of EXPECTED_REFERENCES) {
      assert.equal(isValidCasNumber(ref.cas), true, `${ref.name} CAS ${ref.cas} must be valid`);
    }
    assert.equal(isValidCasNumber('50-78-9'), false, 'corrupted check digit must fail');
    assert.equal(isValidCasNumber('not-a-cas'), false);
  });

  it('validates InChI and InChIKey formats', () => {
    assert.equal(isValidInchiKey('BSYNRYMUTXBXSQ-UHFFFAOYSA-N'), true);
    assert.equal(isValidInchiKey('RYYVLZVUVIJVGH-UHFFFAOYSA-N'), true);
    assert.equal(isValidInchiKey('BADKEY-123'), false);

    assert.equal(isValidInchi('InChI=1S/C6H6/c1-2-4-6-5-3-1/h1-6H'), true);
    assert.equal(isValidInchi('C6H6'), false);
  });

  it('auto-detects CAS, InChIKey, InChI, PubChem CID, formula, SMILES, and common names', () => {
    assert.equal(detectIdentifierType('50-78-2'), 'cas');
    assert.equal(detectIdentifierType('BSYNRYMUTXBXSQ-UHFFFAOYSA-N'), 'inchikey');
    assert.equal(detectIdentifierType('InChI=1S/C6H6/c1-2-4-6-5-3-1/h1-6H'), 'inchi');
    assert.equal(detectIdentifierType('2244'), 'cid');
    assert.equal(detectIdentifierType('CID: 2244'), 'cid');
    assert.equal(detectIdentifierType('C8H10N4O2'), 'formula');
    assert.equal(detectIdentifierType('CC(=O)OC1=CC=CC=C1C(=O)O'), 'smiles');
    assert.equal(detectIdentifierType('Aspirin'), 'name');
  });
});

describe('OpenChemLib Structure Parsing, Stereochemistry, Charges & Functional Groups', () => {
  it('validates all 6 curated reference compounds end-to-end', () => {
    for (const expected of EXPECTED_REFERENCES) {
      const base = VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === expected.cid);
      assert.ok(base, `Reference compound ${expected.name} (CID ${expected.cid}) must exist`);
      const enriched = enrichCompoundRecord(base);

      const parsed = parseStructure(enriched.isomericSmiles || enriched.canonicalSmiles);
      assert.equal(parsed.valid, true, `${expected.name} SMILES must parse cleanly`);
      assert.equal(parsed.formula, expected.formula, `${expected.name} formula mismatch`);
      assert.ok(Math.abs(parsed.molecularWeight - expected.mw) < 0.08);
      assert.equal(enriched.has3dConformer, true);
      assert.equal(enriched.structureOrigin, 'database-conformer');

      if (expected.minStereocenters) {
        assert.ok(
          parsed.stereoCenterCount >= expected.minStereocenters,
          `${expected.name} should have >= ${expected.minStereocenters} stereocenters, got ${parsed.stereoCenterCount}`
        );
      }

      const groups = enriched.functionalGroups ?? [];
      const groupNames = groups.map((g) => g.name);
      for (const reqGroup of expected.expectedGroups) {
        assert.ok(
          groupNames.includes(reqGroup),
          `${expected.name} must detect "${reqGroup}"; found [${groupNames.join(', ')}]`
        );
      }
      for (const fg of groups) {
        assert.ok(fg.atomIndices.length > 0, `${expected.name} -> ${fg.name} must return exact atom indices`);
      }
    }
  });

  it('handles formal charges and ionic species accurately', () => {
    const acetate = parseStructure('CC(=O)[O-]');
    assert.equal(acetate.valid, true);
    assert.equal(acetate.formalCharge, -1);

    const ammonium = parseStructure('[NH4+]');
    assert.equal(ammonium.valid, true);
    assert.equal(ammonium.formalCharge, 1);

    const nitrobenzene = detectFunctionalGroups('O=[N+]([O-])c1ccccc1');
    const names = nitrobenzene.map((g) => g.name);
    assert.ok(names.includes('Nitro Group'), `Expected Nitro Group, got [${names.join(', ')}]`);
    assert.ok(names.includes('Aromatic Ring'), `Expected Aromatic Ring, got [${names.join(', ')}]`);
  });

  it('gracefully rejects invalid or malformed SMILES strings without crashing', () => {
    const bad = parseStructure('NOT_A_VALID_SMILES_((((');
    assert.equal(bad.valid, false);
    assert.equal(detectFunctionalGroups('NOT_A_VALID_SMILES_((((').length, 0);
  });

  it('renders authoritative OpenChemLib 2D SVG with functional group highlighting and no XSS vectors', () => {
    const aspirin = enrichCompoundRecord(
      VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === 2244)!
    );
    const acid = (aspirin.functionalGroups ?? []).find((g) => g.name === 'Carboxylic Acid');
    assert.ok(acid, 'Aspirin must have Carboxylic Acid group');

    const rendered = renderStructure2DSvg(aspirin.canonicalSmiles, {
      width: 420,
      height: 300,
      theme: 'dark',
      highlightAtoms: acid.atomIndices,
      highlightBonds: acid.bondIndices,
    });
    assert.equal(rendered.valid, true, '2D SVG rendering must succeed');
    assert.ok(rendered.svg.startsWith('<svg'), 'Must produce valid SVG markup');
    assert.ok(!/<script/i.test(rendered.svg), 'SVG must never contain <script>');
    assert.ok(!/\son\w+=/i.test(rendered.svg), 'SVG must never contain inline event handlers');
  });

  it('preserves honest 2D-only origin when 3D conformer is unavailable', () => {
    const saltRecord: MolecularCompoundRecord = {
      cid: 5234,
      providerId: 'pubchem',
      providerName: 'PubChem PUG REST',
      name: 'Sodium Chloride',
      molecularFormula: 'ClNa',
      molecularWeight: 58.44,
      canonicalSmiles: '[Na+].[Cl-]',
      synonyms: ['NaCl'],
      properties: {},
      functionalGroups: [],
      structureOrigin: '2d-only',
      structureOriginLabel: '2D structure only (no 3D conformer available)',
      has3dConformer: false,
      sourceUrl: 'https://pubchem.ncbi.nlm.nih.gov/compound/5234',
      retrievedAt: new Date().toISOString(),
      references: [],
    };
    const enriched = enrichCompoundRecord(saltRecord);
    assert.equal(enriched.has3dConformer, false);
    assert.equal(enriched.structureOrigin, '2d-only');
  });
});

describe('Structural Fingerprint Similarity & Side-by-Side Comparison', () => {
  it('computes calibrated FragFp Tanimoto similarity with transparent algorithm metadata', () => {
    const aspirin = enrichCompoundRecord(VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === 2244)!);
    const caffeine = enrichCompoundRecord(VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === 2519)!);

    const selfSim = computeMolecularSimilarity(aspirin.canonicalSmiles, aspirin.canonicalSmiles);
    assert.equal(selfSim.score, 1);
    assert.ok(selfSim.algorithm.includes('FragFp'));
    assert.ok(selfSim.caveat.length > 20);

    const cmp = compareCompounds(aspirin, caffeine);
    assert.ok(cmp.tanimotoSimilarity !== null && cmp.tanimotoSimilarity > 0 && cmp.tanimotoSimilarity < 1);
    assert.equal(cmp.sameFormula, false);
    assert.ok(cmp.descriptorComparison.length >= 6);
  });
});

describe('Analytical Chemistry Identification Rules (Peak-to-Compound Integrity)', () => {
  it('defaults unlinked peaks to Unknown Compound — Identification Required', () => {
    const link = createUnknownPeakLink('ds-1', 'P3');
    assert.equal(link.status, 'unknown');
    assert.equal(link.compound, null);
    assert.equal(link.confidenceScore, 0);
    assert.ok(link.limitations.includes('Unknown Compound — Identification Required'));
  });

  it('STRICTLY forbids confirming a compound from retention time alone', () => {
    const rtOnly: IdentificationEvidenceItem[] = [
      {
        id: 'ev-1',
        type: 'retention-time-only',
        technique: 'chromatography-peak',
        summary: 'RT = 6.42 min',
        recordedAt: new Date().toISOString(),
      },
    ];
    // Even if userConfirmed = true, RT-only MUST NEVER reach confirmed status
    const evalRt = evaluateIdentificationEvidence(rtOnly, true);
    assert.notEqual(evalRt.status, 'confirmed');
    assert.equal(evalRt.status, 'tentative');
    assert.ok(evalRt.confidenceScore <= 30);
    assert.ok(evalRt.limitations.toLowerCase().includes('retention time alone cannot confirm'));
  });

  it('requires orthogonal analytical evidence AND explicit user confirmation for confirmed status', () => {
    const strongEvidence: IdentificationEvidenceItem[] = [
      {
        id: 'ev-ms',
        type: 'gc-ms-spectrum',
        technique: 'gc-ms',
        summary: 'M+ 194, fragments 109, 82, 67',
        recordedAt: new Date().toISOString(),
      },
      {
        id: 'ev-std',
        type: 'reference-standard',
        technique: 'chromatography-peak',
        summary: 'Authentic caffeine CRM co-injection ΔRT = 0.004 min',
        recordedAt: new Date().toISOString(),
      },
    ];

    const unconfirmed = evaluateIdentificationEvidence(strongEvidence, false);
    assert.equal(unconfirmed.status, 'tentative');

    const confirmed = evaluateIdentificationEvidence(strongEvidence, true);
    assert.equal(confirmed.status, 'confirmed');
    assert.ok(confirmed.confidenceScore >= 90);
  });

  it('registers active PubChem plus extensible provider definitions (ChEBI, ChemSpider, NIST)', () => {
    const ids = CHEMICAL_PROVIDERS.map((p) => p.id);
    assert.ok(ids.includes('pubchem'));
    assert.ok(ids.includes('chebi'));
    assert.ok(ids.includes('chemspider'));
    assert.ok(ids.includes('nist-webbook'));
    assert.equal(CHEMICAL_PROVIDERS.find((p) => p.id === 'pubchem')?.status, 'active');
  });
});

describe('Molecular API Security & Workspace Isolation Integration', () => {
  let server: http.Server | null = null;
  let baseUrl = '';

  before(async () => {
    const { createChromAiExpressApp } = await import('../../server/appFactory.ts');
    const app = createChromAiExpressApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server!.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  });

  it('returns registered providers at GET /api/molecules/providers', async () => {
    const res = await fetch(`${baseUrl}/api/molecules/providers`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.providers) && data.providers.length >= 4);
  });

  it('enforces authentication on workspace-isolated library endpoints', async () => {
    const getRes = await fetch(`${baseUrl}/api/molecules/library`);
    assert.equal(getRes.status, 401, 'Unauthenticated GET /api/molecules/library must return 401');

    const postRes = await fetch(`${baseUrl}/api/molecules/library`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ compound: VERIFIED_REFERENCE_COMPOUNDS[0] }),
    });
    assert.equal(postRes.status, 401, 'Unauthenticated POST /api/molecules/library must return 401');

    const delRes = await fetch(`${baseUrl}/api/molecules/library/any-id`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 401, 'Unauthenticated DELETE /api/molecules/library/:id must return 401');
  });

  it('validates invalid queries and rejects malformed PubChem CIDs safely', async () => {
    const emptySearch = await fetch(`${baseUrl}/api/molecules/search?q=`);
    assert.equal(emptySearch.status, 400);

    const badCid = await fetch(`${baseUrl}/api/molecules/compound/not-a-number`);
    assert.equal(badCid.status, 400);

    const aiNoConsent = await fetch(`${baseUrl}/api/molecules/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Explain aspirin',
        compound: VERIFIED_REFERENCE_COMPOUNDS[0],
        userAuthorizedDataShare: false,
      }),
    });
    assert.equal(aiNoConsent.status, 403, 'AI explainer must reject requests without explicit user authorization');
  });

  it('generates a valid PDF compound identification report at POST /api/molecules/report-pdf', async () => {
    const aspirin = enrichCompoundRecord(VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === 2244)!);
    const res = await fetch(`${baseUrl}/api/molecules/report-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compound: aspirin,
        peakLink: createUnknownPeakLink('ds-test', 'P1'),
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.subarray(0, 5).toString('utf-8') === '%PDF-', 'Output must be a valid PDF binary');
    assert.ok(buf.length > 500);
  });
});
