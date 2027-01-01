/**
 * ChromAI — Molecular Intelligence Backend Router (/api/molecules)
 *
 * Security & Reliability Architecture:
 * - Provider-based chemical database integration (PubChem PUG REST active; ChEBI, ChemSpider, NIST registered).
 * - Strict SSRF protection: outbound requests are restricted exclusively to hardcoded https://pubchem.ncbi.nlm.nih.gov/rest/pug paths.
 * - Polite rate throttling (<= 4 req/sec), LRU/TTL response cache (30 min), 8s timeout, exponential retry, and verified offline reference fallback.
 * - Workspace-isolated Molecular Library persistence in PostgreSQL (zero cross-organization exposure).
 * - Grounded server-side Gemini AI Molecular Explainer (API key never leaves server; never fabricates chemical identifiers).
 */
import crypto from 'node:crypto';
import express from 'express';
import { and, eq } from 'drizzle-orm';
import { GoogleGenAI } from '@google/genai';
import { db } from '../src/db/index.ts';
import { aiConsents, labWorkspacesState } from '../src/db/schema.ts';
import { appendAuditLog, AuthRequest, requireAuth, resolveAuthFromRequest } from './authMiddleware.ts';
import { createRateLimiter } from './securityCore.ts';
import {
  CHEMICAL_PROVIDERS,
  detectIdentifierType,
  enrichCompoundRecord,
  isValidCasNumber,
  VERIFIED_REFERENCE_COMPOUNDS,
} from '../src/engine/molecularEngine.ts';
import {
  MolecularCandidateSummary,
  MolecularCompoundRecord,
  MolecularIdentifierType,
  MolecularLibraryEntry,
  MolecularPropertiesBlock,
} from '../src/engine/molecularTypes.ts';

const PUBCHEM_BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const USER_AGENT = 'ChromAI-AI-Lab-Edition/5.0 (Analytical Chemistry Platform)';
const CACHE_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();
  constructor(private readonly maxSize: number) {}

  get(key: string): T | null {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU recency
    this.store.delete(key);
    this.store.set(key, hit);
    return hit.value;
  }

  set(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
    if (this.store.size >= this.maxSize) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  size(): number {
    return this.store.size;
  }
}

// Polite PubChem request queue (~4 req/s max)
let lastPubchemCallMs = 0;
async function throttlePubChem(): Promise<void> {
  const now = Date.now();
  const minGapMs = 240;
  const wait = lastPubchemCallMs + minGapMs - now;
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastPubchemCallMs = Date.now();
}

async function fetchPubChemText(
  relativePath: string,
  options?: { method?: 'GET' | 'POST'; formBody?: Record<string, string>; retries?: number }
): Promise<{ ok: boolean; status: number; text: string }> {
  // Strict allowlist check: relativePath must never contain scheme or host overrides
  if (!relativePath.startsWith('/') || relativePath.includes('..') || relativePath.includes('://')) {
    throw new Error('Invalid PubChem relative path.');
  }
  const url = `${PUBCHEM_BASE}${relativePath}`;
  const retries = options?.retries ?? 1;

  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttlePubChem();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain',
      };
      let body: string | undefined;
      if (options?.method === 'POST' && options.formBody) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = new URLSearchParams(options.formBody).toString();
      }
      const res = await fetch(url, {
        method: options?.method ?? 'GET',
        headers,
        body,
        signal: controller.signal,
      });
      const text = await res.text();
      if (res.ok || res.status === 404 || res.status === 400) {
        return { ok: res.ok, status: res.status, text };
      }
      // Retry transient 503 / 429 PubChem server busy responses
      if (attempt < retries && (res.status === 503 || res.status === 429 || res.status >= 500)) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      return { ok: false, status: res.status, text };
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: 503, text: '' };
}

export interface ChemicalDatabaseProvider {
  id: string;
  name: string;
  search(query: string, type: MolecularIdentifierType, limit: number): Promise<{
    candidates: MolecularCandidateSummary[];
    offlineFallback: boolean;
    warning?: string;
  }>;
  getCompoundByCid(cid: number): Promise<{
    compound: MolecularCompoundRecord | null;
    offlineFallback: boolean;
  }>;
}

const PROPERTY_FIELDS = [
  'Title',
  'MolecularFormula',
  'MolecularWeight',
  'ExactMass',
  'MonoisotopicMass',
  'CanonicalSMILES',
  'IsomericSMILES',
  'ConnectivitySMILES',
  'SMILES',
  'InChI',
  'InChIKey',
  'IUPACName',
  'XLogP',
  'TPSA',
  'HBondDonorCount',
  'HBondAcceptorCount',
  'RotatableBondCount',
  'Charge',
  'HeavyAtomCount',
  'Complexity',
].join(',');

function toNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function mapPubChemPropRow(row: Record<string, unknown>, matchReason?: string): MolecularCandidateSummary {
  const cid = Number(row['CID'] ?? 0);
  const canonicalSmiles = String(
    row['CanonicalSMILES'] ?? row['ConnectivitySMILES'] ?? row['SMILES'] ?? ''
  );
  const isomericSmiles = String(row['IsomericSMILES'] ?? row['SMILES'] ?? canonicalSmiles);
  return {
    cid,
    providerId: 'pubchem',
    providerName: 'PubChem PUG REST (Live)',
    name: String(row['Title'] ?? row['IUPACName'] ?? `PubChem CID ${cid}`),
    iupacName: row['IUPACName'] ? String(row['IUPACName']) : undefined,
    molecularFormula: String(row['MolecularFormula'] ?? ''),
    molecularWeight: toNum(row['MolecularWeight']) ?? 0,
    exactMass: toNum(row['ExactMass']) ?? toNum(row['MonoisotopicMass']),
    canonicalSmiles,
    isomericSmiles,
    inchi: row['InChI'] ? String(row['InChI']) : undefined,
    inchikey: row['InChIKey'] ? String(row['InChIKey']) : undefined,
    matchReason,
  };
}

function searchOfflineReference(query: string, type: MolecularIdentifierType): MolecularCandidateSummary[] {
  const q = query.trim().toLowerCase();
  return VERIFIED_REFERENCE_COMPOUNDS.filter((c) => {
    if (type === 'cid') return String(c.cid) === q;
    if (type === 'cas') return c.casNumber?.toLowerCase() === q;
    if (type === 'formula') return c.molecularFormula.toLowerCase() === q;
    if (type === 'inchikey') return c.inchikey?.toLowerCase() === q;
    if (type === 'inchi') return c.inchi?.toLowerCase() === q;
    if (type === 'smiles') return c.canonicalSmiles.toLowerCase() === q || c.isomericSmiles?.toLowerCase() === q;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.iupacName?.toLowerCase().includes(q) ?? false) ||
      (c.synonyms?.some((s) => s.toLowerCase().includes(q)) ?? false) ||
      c.molecularFormula.toLowerCase() === q ||
      c.casNumber?.toLowerCase() === q
    );
  }).map((c) => ({
    cid: c.cid,
    providerId: c.providerId,
    providerName: c.providerName,
    name: c.name,
    iupacName: c.iupacName,
    molecularFormula: c.molecularFormula,
    molecularWeight: c.molecularWeight,
    exactMass: c.exactMass,
    canonicalSmiles: c.canonicalSmiles,
    isomericSmiles: c.isomericSmiles,
    inchi: c.inchi,
    inchikey: c.inchikey,
    casNumber: c.casNumber,
    synonyms: c.synonyms,
    matchReason: 'Offline verified reference cache match',
  }));
}

const searchCache = new TtlCache<{ candidates: MolecularCandidateSummary[]; offlineFallback: boolean; warning?: string }>(200);
const compoundCache = new TtlCache<{ compound: MolecularCompoundRecord; offlineFallback: boolean }>(160);

class PubChemPugRestProvider implements ChemicalDatabaseProvider {
  id = 'pubchem';
  name = 'PubChem PUG REST (NCBI / NIH)';

  async search(
    query: string,
    type: MolecularIdentifierType,
    limit = 10
  ): Promise<{ candidates: MolecularCandidateSummary[]; offlineFallback: boolean; warning?: string }> {
    const clean = query.trim();
    const cacheKey = `${type}:${clean.toLowerCase()}:${limit}`;
    const cached = searchCache.get(cacheKey);
    if (cached) return cached;

    try {
      let cids: number[] = [];
      let matchReason = `PubChem ${type.toUpperCase()} match`;

      if (type === 'cid') {
        const cidNum = parseInt(clean, 10);
        if (Number.isFinite(cidNum) && cidNum > 0) cids = [cidNum];
      } else if (type === 'smiles') {
        const r = await fetchPubChemText('/compound/smiles/cids/JSON', {
          method: 'POST',
          formBody: { smiles: clean },
        });
        if (r.ok) {
          const parsed = JSON.parse(r.text);
          cids = parsed?.IdentifierList?.CID ?? [];
        }
      } else if (type === 'inchi') {
        const r = await fetchPubChemText('/compound/inchi/cids/JSON', {
          method: 'POST',
          formBody: { inchi: clean },
        });
        if (r.ok) {
          const parsed = JSON.parse(r.text);
          cids = parsed?.IdentifierList?.CID ?? [];
        }
      } else if (type === 'inchikey') {
        const r = await fetchPubChemText(`/compound/inchikey/${encodeURIComponent(clean)}/cids/JSON`);
        if (r.ok) {
          const parsed = JSON.parse(r.text);
          cids = parsed?.IdentifierList?.CID ?? [];
        }
      } else if (type === 'formula') {
        const r = await fetchPubChemText(
          `/compound/fastformula/${encodeURIComponent(clean)}/cids/JSON?MaxRecords=${Math.min(limit, 15)}`
        );
        if (r.ok) {
          const parsed = JSON.parse(r.text);
          cids = parsed?.IdentifierList?.CID ?? [];
          matchReason = `Molecular formula isomer match (${clean})`;
        }
      } else {
        // Name or CAS (PubChem indexes CAS registry numbers under name endpoint)
        const exact = await fetchPubChemText(`/compound/name/${encodeURIComponent(clean)}/cids/JSON`);
        if (exact.ok) {
          const parsed = JSON.parse(exact.text);
          cids = parsed?.IdentifierList?.CID ?? [];
        }
        // If few or zero exact matches for a text name, broaden with word match to catch synonyms/ambiguous names
        if (cids.length < 3 && type === 'name') {
          const broad = await fetchPubChemText(
            `/compound/name/${encodeURIComponent(clean)}/cids/JSON?name_type=word`
          );
          if (broad.ok) {
            const parsed = JSON.parse(broad.text);
            const wordCids: number[] = parsed?.IdentifierList?.CID ?? [];
            const seen = new Set(cids);
            for (const c of wordCids) {
              if (!seen.has(c)) {
                cids.push(c);
                seen.add(c);
              }
              if (cids.length >= limit) break;
            }
          }
        }
      }

      const slicedCids = cids.filter((c) => Number.isFinite(c) && c > 0).slice(0, limit);
      if (slicedCids.length === 0) {
        const emptyRes = { candidates: [], offlineFallback: false };
        searchCache.set(cacheKey, emptyRes, 5 * 60 * 1000);
        return emptyRes;
      }

      const propRes = await fetchPubChemText(
        `/compound/cid/${slicedCids.join(',')}/property/${PROPERTY_FIELDS}/JSON`
      );
      if (!propRes.ok) {
        throw new Error(`PubChem property lookup returned HTTP ${propRes.status}`);
      }
      const propJson = JSON.parse(propRes.text);
      const rows: Record<string, unknown>[] = propJson?.PropertyTable?.Properties ?? [];
      const candidates = rows.map((row) => mapPubChemPropRow(row, matchReason));
      const result = { candidates, offlineFallback: false };
      searchCache.set(cacheKey, result);
      return result;
    } catch (err) {
      const offline = searchOfflineReference(clean, type);
      return {
        candidates: offline,
        offlineFallback: true,
        warning:
          offline.length > 0
            ? 'Live PubChem PUG REST is temporarily unreachable; displaying verified offline reference cache entries.'
            : `Live PubChem lookup failed (${err instanceof Error ? err.message : 'network error'}). Try again shortly or search a verified reference compound (Aspirin, Caffeine, Benzene, Acetone, Ethanol, Glucose).`,
      };
    }
  }

  async getCompoundByCid(cid: number): Promise<{
    compound: MolecularCompoundRecord | null;
    offlineFallback: boolean;
  }> {
    const cacheKey = `cid:${cid}`;
    const cached = compoundCache.get(cacheKey);
    if (cached) return cached;

    try {
      const propRes = await fetchPubChemText(`/compound/cid/${cid}/property/${PROPERTY_FIELDS}/JSON`);
      if (!propRes.ok) {
        if (propRes.status === 404) return { compound: null, offlineFallback: false };
        throw new Error(`PubChem returned HTTP ${propRes.status}`);
      }
      const propJson = JSON.parse(propRes.text);
      const row: Record<string, unknown> | undefined = propJson?.PropertyTable?.Properties?.[0];
      if (!row) return { compound: null, offlineFallback: false };

      const base = mapPubChemPropRow(row);

      // Fetch synonyms (for CAS Registry Number + alternative names), 2D SDF, and 3D Conformer SDF
      let synonyms: string[] = [];
      let casNumber: string | undefined;
      try {
        const synRes = await fetchPubChemText(`/compound/cid/${cid}/synonyms/JSON`, { retries: 0 });
        if (synRes.ok) {
          const synJson = JSON.parse(synRes.text);
          const allSyns: string[] = synJson?.InformationList?.Information?.[0]?.Synonym ?? [];
          synonyms = allSyns.slice(0, 12);
          casNumber = allSyns.find((s) => isValidCasNumber(s));
        }
      } catch {
        // Synonyms are optional — never invent missing CAS
      }

      let sdf2d: string | undefined;
      try {
        const s2d = await fetchPubChemText(`/compound/cid/${cid}/SDF?record_type=2d`, { retries: 0 });
        if (s2d.ok && s2d.text.includes('M  END')) sdf2d = s2d.text;
      } catch {
        // 2D structure can still render deterministically via OpenChemLib from SMILES
      }

      let sdf3d: string | undefined;
      try {
        const s3d = await fetchPubChemText(`/compound/cid/${cid}/SDF?record_type=3d`, { retries: 0 });
        if (s3d.ok && s3d.text.includes('M  END')) sdf3d = s3d.text;
      } catch {
        // Missing 3D conformer handled honestly below
      }

      const props: MolecularPropertiesBlock = {};
      const mw = toNum(row['MolecularWeight']);
      const exactMass = toNum(row['ExactMass']);
      const monoMass = toNum(row['MonoisotopicMass']);
      const xLogP = toNum(row['XLogP']);
      const tpsa = toNum(row['TPSA']);
      const hbd = toNum(row['HBondDonorCount']);
      const hba = toNum(row['HBondAcceptorCount']);
      const rot = toNum(row['RotatableBondCount']);
      const charge = toNum(row['Charge']);
      const heavy = toNum(row['HeavyAtomCount']);
      const complexity = toNum(row['Complexity']);

      if (mw !== undefined)
        props.molecularWeight = { value: mw, unit: 'g/mol', provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (exactMass !== undefined)
        props.exactMass = { value: exactMass, unit: 'Da', provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (monoMass !== undefined)
        props.monoisotopicMass = { value: monoMass, unit: 'Da', provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (xLogP !== undefined)
        props.xLogP = { value: xLogP, provenance: 'computed-predicted', source: 'PubChem XLogP3-AA' };
      if (tpsa !== undefined)
        props.tpsa = { value: tpsa, unit: 'Å²', provenance: 'computed-predicted', source: 'PubChem Cactvs' };
      if (hbd !== undefined)
        props.hBondDonors = { value: hbd, provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (hba !== undefined)
        props.hBondAcceptors = { value: hba, provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (rot !== undefined)
        props.rotatableBonds = { value: rot, provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (charge !== undefined)
        props.formalCharge = { value: charge, provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (heavy !== undefined)
        props.heavyAtomCount = { value: heavy, provenance: 'database-reported', source: `PubChem CID ${cid}` };
      if (complexity !== undefined)
        props.complexity = { value: complexity, provenance: 'computed-predicted', source: 'PubChem Bertz/Hendrickson' };

      const record: MolecularCompoundRecord = enrichCompoundRecord({
        ...base,
        casNumber,
        synonyms,
        sdf2d,
        sdf3d,
        has3dConformer: Boolean(sdf3d),
        structureOrigin: sdf3d ? 'database-conformer' : '2d-only',
        structureOriginLabel: sdf3d
          ? 'Database-provided 3D conformer (PubChem3D / MMFF94s — not an experimental crystal geometry)'
          : '2D connectivity only (no 3D conformer record available on PubChem)',
        properties: props,
        sourceUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
        retrievedAt: new Date().toISOString(),
        isOfflineReference: false,
        references: [
          {
            label: `PubChem Compound Summary (CID ${cid})`,
            url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
            source: 'NCBI PubChem',
          },
          ...(base.inchikey
            ? [
                {
                  label: `NIST WebBook Lookup (InChIKey: ${base.inchikey})`,
                  url: `https://webbook.nist.gov/cgi/cbook.cgi?InChI=${encodeURIComponent(base.inchikey)}`,
                  source: 'NIST Reference Link',
                },
              ]
            : []),
        ],
      });

      const out = { compound: record, offlineFallback: false };
      compoundCache.set(cacheKey, out);
      return out;
    } catch {
      const ref = VERIFIED_REFERENCE_COMPOUNDS.find((c) => c.cid === cid);
      if (ref) {
        return { compound: enrichCompoundRecord(ref), offlineFallback: true };
      }
      return { compound: null, offlineFallback: true };
    }
  }
}

const activeProvider: ChemicalDatabaseProvider = new PubChemPugRestProvider();

/**
 * Generates a clean, standards-compliant A4 PDF binary for Compound Identification Reports
 * without external binaries or shell execution.
 */
function buildCompoundReportPdf(payload: {
  compound: MolecularCompoundRecord;
  identificationStatus: string;
  confidenceLabel?: string;
  evidence?: { technique?: string; summary?: string; observedMetric?: string }[];
  peakContext?: { peakId?: string; rt?: number; area?: number; datasetName?: string };
  notes?: string;
}): Buffer {
  const c = payload.compound;
  const sanitizePdfText = (input: unknown): string =>
    String(input ?? '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .slice(0, 110);

  const lines: { text: string; size: number; bold?: boolean; gap?: number }[] = [
    { text: 'ChromAI - AI Lab Edition | Compound Identification Report', size: 15, bold: true, gap: 22 },
    { text: `Generated: ${new Date().toISOString()}   |   Retrieved: ${c.retrievedAt}`, size: 8.5, gap: 16 },
    { text: '1. COMPOUND IDENTITY & IDENTIFICATION STATUS', size: 11, bold: true, gap: 16 },
    { text: `Compound Name: ${c.name}`, size: 9.5 },
    { text: `IUPAC Name: ${c.iupacName || 'Not reported'}`, size: 9.5 },
    { text: `Identification Status: ${payload.identificationStatus.toUpperCase()} (${payload.confidenceLabel || 'Analyst Review Required'})`, size: 9.5, bold: true },
    { text: `Molecular Formula: ${c.molecularFormula}   |   MW: ${c.molecularWeight} g/mol   |   Exact Mass: ${c.exactMass ?? 'N/A'} Da`, size: 9.5 },
    { text: `Database Source: ${c.providerName} (PubChem CID: ${c.cid})`, size: 9.5 },
    { text: `Structure Origin: ${c.structureOriginLabel}`, size: 9.5 },
    { text: `CAS Registry Number: ${c.casNumber || 'Not reported in retrieved synonyms'}`, size: 9.5, gap: 14 },
    { text: '2. CHEMICAL IDENTIFIERS', size: 11, bold: true, gap: 15 },
    { text: `Canonical SMILES: ${c.canonicalSmiles}`, size: 8.5 },
    { text: `InChIKey: ${c.inchikey || 'Not reported'}`, size: 8.5 },
    { text: `InChI: ${(c.inchi || 'Not reported').slice(0, 96)}`, size: 8.5 },
    { text: `Reference URL: ${c.sourceUrl}`, size: 8.5, gap: 14 },
    { text: '3. PHYSICOCHEMICAL PROPERTIES (WITH PROVENANCE)', size: 11, bold: true, gap: 15 },
    {
      text: `XLogP: ${c.properties.xLogP?.value ?? 'N/A'} (${c.properties.xLogP?.provenance ?? 'N/A'})   |   TPSA: ${c.properties.tpsa?.value ?? 'N/A'} A^2 (${c.properties.tpsa?.provenance ?? 'N/A'})`,
      size: 9,
    },
    {
      text: `H-Bond Donors: ${c.properties.hBondDonors?.value ?? 'N/A'}   |   H-Bond Acceptors: ${c.properties.hBondAcceptors?.value ?? 'N/A'}   |   Rotatable Bonds: ${c.properties.rotatableBonds?.value ?? 'N/A'}`,
      size: 9,
    },
    {
      text: `Formal Charge: ${c.properties.formalCharge?.value ?? 0}   |   Heavy Atoms: ${c.properties.heavyAtomCount?.value ?? 'N/A'}   |   Complexity: ${c.properties.complexity?.value ?? 'N/A'}`,
      size: 9,
      gap: 14,
    },
    { text: '4. DETECTED FUNCTIONAL GROUPS (COMPUTED FROM STRUCTURE GRAPH)', size: 11, bold: true, gap: 15 },
    {
      text:
        (c.functionalGroups?.length
          ? c.functionalGroups.map((g) => `${g.name} (x${g.count})`).join(', ')
          : 'None classified') + '',
      size: 9,
      gap: 14,
    },
    { text: '5. LINKED CHROMATOGRAPHIC PEAK & ANALYTICAL EVIDENCE', size: 11, bold: true, gap: 15 },
  ];

  if (payload.peakContext?.peakId) {
    lines.push({
      text: `Peak ${payload.peakContext.peakId} | RT: ${payload.peakContext.rt?.toFixed(3) ?? 'N/A'} min | Area: ${payload.peakContext.area?.toFixed(2) ?? 'N/A'} | Run: ${payload.peakContext.datasetName || 'Active'}`,
      size: 9,
    });
  }
  if (payload.evidence && payload.evidence.length > 0) {
    for (const ev of payload.evidence.slice(0, 6)) {
      lines.push({
        text: `- [${ev.technique || 'evidence'}] ${ev.summary || ''} ${ev.observedMetric ? `(${ev.observedMetric})` : ''}`,
        size: 8.5,
      });
    }
  } else {
    lines.push({ text: '- No orthogonal analytical evidence attached. Requires laboratory confirmation.', size: 8.5 });
  }

  if (payload.notes) {
    lines.push({ text: `Analyst Notes: ${payload.notes}`, size: 8.5, gap: 12 });
  }

  lines.push({ text: '6. SCIENTIFIC EVIDENCE & LIMITATIONS DISCLOSURE', size: 11, bold: true, gap: 16 });
  lines.push({
    text: 'Retention time alone cannot confirm compound identity. Database 3D conformers are computational geometries',
    size: 8.5,
  });
  lines.push({
    text: 'and not experimental crystal structures. Functional groups are computed from the proposed structure graph.',
    size: 8.5,
  });
  lines.push({
    text: 'Final analytical verification and regulatory validation remain the responsibility of the qualified chemist.',
    size: 8.5,
  });

  // Construct minimal deterministic PDF 1.4 stream
  let y = 795;
  const ops: string[] = [];
  for (const item of lines) {
    y -= item.gap ?? 13;
    if (y < 48) break;
    const fontRef = item.bold ? '/F2' : '/F1';
    ops.push(`BT ${fontRef} ${item.size} Tf 44 ${y.toFixed(1)} Td (${sanitizePdfText(item.text)}) Tj ET`);
  }
  const streamData = ops.join('\n');

  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamData, 'utf8')} >> stream\n${streamData}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function createMolecularRouter(options?: { disableRateLimits?: boolean }): express.Router {
  const router = express.Router();

  const passThrough: express.RequestHandler = (_req, _res, next) => next();
  const molRateLimit = options?.disableRateLimits
    ? passThrough
    : createRateLimiter({
        bucketName: 'molecules',
        windowMs: 60 * 1000,
        maxRequests: 60,
        message: 'Molecular lookup rate limit reached. Please pause briefly.',
      });

  // 1. Registered Database Providers & Reference Standards
  router.get('/providers', (_req, res) => {
    res.json({
      activeProviderId: activeProvider.id,
      providers: CHEMICAL_PROVIDERS,
      cacheEntries: {
        search: searchCache.size(),
        compounds: compoundCache.size(),
      },
      referenceCompounds: VERIFIED_REFERENCE_COMPOUNDS.map((c) => ({
        cid: c.cid,
        name: c.name,
        formula: c.molecularFormula,
        casNumber: c.casNumber,
      })),
    });
  });

  // 2. Chemical Database Search (Name, Formula, CAS, SMILES, InChI, InChIKey, CID)
  router.get('/search', molRateLimit, async (req, res) => {
    try {
      const q = String(req.query.q ?? '').trim();
      if (!q || q.length > 300) {
        res.status(400).json({ error: 'Search query is required (max 300 characters).' });
        return;
      }
      const requestedType = String(req.query.type ?? 'auto').toLowerCase();
      const validTypes: MolecularIdentifierType[] = ['name', 'formula', 'cas', 'smiles', 'inchi', 'inchikey', 'cid'];
      const detectedType: MolecularIdentifierType = validTypes.includes(requestedType as MolecularIdentifierType)
        ? (requestedType as MolecularIdentifierType)
        : detectIdentifierType(q);
      const limit = Math.max(1, Math.min(15, Number(req.query.limit ?? 10) || 10));

      const result = await activeProvider.search(q, detectedType, limit);
      res.json({
        query: q,
        detectedType,
        providerId: activeProvider.id,
        providerName: result.offlineFallback
          ? 'PubChem PUG REST (Offline Reference Cache)'
          : activeProvider.name,
        offlineFallback: result.offlineFallback,
        warning: result.warning,
        ambiguous: result.candidates.length > 1,
        candidates: result.candidates,
      });
    } catch (err) {
      console.error('[Molecular Search Error]', err);
      res.status(502).json({ error: 'Failed to query chemical database.' });
    }
  });

  // 3. Full Compound Retrieval by PubChem CID (Properties, Identifiers, 2D/3D SDF, Functional Groups)
  router.get('/compound/:cid', molRateLimit, async (req, res) => {
    try {
      const cid = Number.parseInt(String(req.params.cid ?? ''), 10);
      if (!Number.isFinite(cid) || cid <= 0 || cid > 999_999_999) {
        res.status(400).json({ error: 'Invalid PubChem CID.' });
        return;
      }
      const result = await activeProvider.getCompoundByCid(cid);
      if (!result.compound) {
        res.status(404).json({ error: `Compound CID ${cid} was not found.` });
        return;
      }
      res.json({
        compound: result.compound,
        offlineFallback: result.offlineFallback,
      });
    } catch (err) {
      console.error('[Molecular Compound Error]', err);
      res.status(502).json({ error: 'Failed to retrieve compound record.' });
    }
  });

  // 4. Workspace-Isolated Personal Compound Library (PostgreSQL, strict multi-tenant boundary)
  router.get('/library', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const rows = await db
        .select()
        .from(labWorkspacesState)
        .where(
          and(
            eq(labWorkspacesState.workspaceId, auth.workspaceId),
            eq(labWorkspacesState.ownerUserId, auth.userId)
          )
        )
        .limit(1);

      const state = (rows[0]?.stateJson ?? {}) as Record<string, unknown>;
      const library = Array.isArray(state['molecularLibrary'])
        ? (state['molecularLibrary'] as MolecularLibraryEntry[])
        : [];
      res.json({ workspaceId: auth.workspaceId, entries: library });
    } catch (err) {
      console.error('[Molecular Library GET Error]', err);
      res.status(500).json({ error: 'Failed to load workspace compound library.' });
    }
  });

  router.post('/library', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const body = req.body ?? {};
      const compound = body.compound as MolecularCompoundRecord | undefined;
      if (!compound || !compound.cid || !compound.molecularFormula) {
        res.status(400).json({ error: 'Valid compound record with CID and molecular formula is required.' });
        return;
      }

      const entry: MolecularLibraryEntry = {
        id: typeof body.id === 'string' && body.id.trim() ? body.id.trim().slice(0, 64) : `mol-${crypto.randomUUID()}`,
        workspaceId: auth.workspaceId,
        projectName: String(body.projectName ?? 'General Analytical Project').trim().slice(0, 120),
        notes: String(body.notes ?? '').trim().slice(0, 1500),
        linkedPeaks: Array.isArray(body.linkedPeaks) ? body.linkedPeaks.slice(0, 20) : [],
        attachedSpectra: Array.isArray(body.attachedSpectra) ? body.attachedSpectra.slice(0, 20) : [],
        compound,
        savedAt: new Date().toISOString(),
      };

      const rows = await db
        .select()
        .from(labWorkspacesState)
        .where(
          and(
            eq(labWorkspacesState.workspaceId, auth.workspaceId),
            eq(labWorkspacesState.ownerUserId, auth.userId)
          )
        )
        .limit(1);

      const currentState = ((rows[0]?.stateJson ?? {}) as Record<string, unknown>);
      const existing = Array.isArray(currentState['molecularLibrary'])
        ? (currentState['molecularLibrary'] as MolecularLibraryEntry[])
        : [];
      const updated = [entry, ...existing.filter((e) => e.id !== entry.id && e.compound.cid !== compound.cid)].slice(0, 250);
      const nextState = { ...currentState, molecularLibrary: updated };

      if (rows.length === 0) {
        await db.insert(labWorkspacesState).values({
          workspaceId: auth.workspaceId,
          ownerUserId: auth.userId,
          stateJson: nextState,
        });
      } else {
        await db
          .update(labWorkspacesState)
          .set({ stateJson: nextState, updatedAt: new Date() })
          .where(
            and(
              eq(labWorkspacesState.workspaceId, auth.workspaceId),
              eq(labWorkspacesState.ownerUserId, auth.userId)
            )
          );
      }

      await appendAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        workspaceId: auth.workspaceId,
        action: 'MOLECULAR_LIBRARY_SAVED',
        resourceType: 'molecular_compound',
        resourceId: `CID:${compound.cid}`,
        updatedValue: { name: compound.name, formula: compound.molecularFormula, projectName: entry.projectName },
      });

      res.status(201).json({ entry, entries: updated });
    } catch (err) {
      console.error('[Molecular Library POST Error]', err);
      res.status(500).json({ error: 'Failed to save compound to workspace library.' });
    }
  });

  router.delete('/library/:entryId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const auth = req.auth!;
      const entryId = String(req.params.entryId ?? '');
      const rows = await db
        .select()
        .from(labWorkspacesState)
        .where(
          and(
            eq(labWorkspacesState.workspaceId, auth.workspaceId),
            eq(labWorkspacesState.ownerUserId, auth.userId)
          )
        )
        .limit(1);

      if (rows.length === 0) {
        res.status(404).json({ error: 'Library entry not found.' });
        return;
      }
      const currentState = (rows[0].stateJson ?? {}) as Record<string, unknown>;
      const existing = Array.isArray(currentState['molecularLibrary'])
        ? (currentState['molecularLibrary'] as MolecularLibraryEntry[])
        : [];
      const next = existing.filter((e) => e.id !== entryId);

      await db
        .update(labWorkspacesState)
        .set({ stateJson: { ...currentState, molecularLibrary: next }, updatedAt: new Date() })
        .where(
          and(
            eq(labWorkspacesState.workspaceId, auth.workspaceId),
            eq(labWorkspacesState.ownerUserId, auth.userId)
          )
        );

      res.json({ ok: true, entries: next });
    } catch (err) {
      console.error('[Molecular Library DELETE Error]', err);
      res.status(500).json({ error: 'Failed to delete compound from workspace library.' });
    }
  });

  // 5. Grounded AI Molecular Explainer (strictly grounded in retrieved record & analytical evidence)
  router.post('/explain', molRateLimit, async (req: AuthRequest, res) => {
    try {
      const { question, compound, peakContext, evidence, language, aiAuthorized } = req.body ?? {};
      if (!aiAuthorized) {
        res.status(403).json({
          error: 'Explicit user authorization is required before transmitting compound data to AI Explainer.',
          consentRequired: true,
        });
        return;
      }

      const auth = await resolveAuthFromRequest(req);
      if (!auth) {
        res.status(401).json({
          error: 'Authentication is required to invoke the AI Molecular Explainer.',
        });
        return;
      }
      if (!auth.permissions.canUseAiWithConsent) {
        res.status(403).json({
          error: `Role "${auth.role}" is not permitted to invoke external AI analysis endpoints.`,
        });
        return;
      }

      const [consentRow] = await db
        .select()
        .from(aiConsents)
        .where(eq(aiConsents.userId, auth.userId))
        .limit(1);
      if (!consentRow || !consentRow.enabled) {
        res.status(403).json({
          error: 'Explicit server-recorded AI data-sharing consent is required in Privacy & Security Center before invoking AI Molecular Explainer.',
          consentRequired: true,
        });
        return;
      }

      if (!question || typeof question !== 'string' || !compound || !compound.molecularFormula) {
        res.status(400).json({ error: 'Question and retrieved compound record are required.' });
        return;
      }

      const lang = language === 'ar' ? 'ar' : 'en';

      // Build minimal, strictly factual grounding payload (never raw SDF coordinates)
      const groundedContext = {
        compoundIdentity: {
          name: compound.name,
          iupacName: compound.iupacName ?? 'Not provided',
          cid: compound.cid,
          databaseSource: compound.providerName,
          molecularFormula: compound.molecularFormula,
          molecularWeight: compound.molecularWeight,
          exactMass: compound.exactMass ?? 'Not provided',
          canonicalSmiles: compound.canonicalSmiles,
          inchikey: compound.inchikey ?? 'Not provided',
          casNumber: compound.casNumber ?? 'Not provided',
          structureOrigin: compound.structureOriginLabel,
        },
        computedFunctionalGroups: Array.isArray(compound.functionalGroups)
          ? compound.functionalGroups.map((g: { name: string; count: number; smartsLabel: string }) => ({
              name: g.name,
              count: g.count,
              motif: g.smartsLabel,
            }))
          : [],
        properties: compound.properties ?? {},
        linkedPeak: peakContext ?? null,
        analyticalEvidence: Array.isArray(evidence) ? evidence : [],
      };

      const systemInstruction = `You are ChromAI Molecular Intelligence Specialist — an analytical chemist and cheminformatics expert.
STRICT SCIENTIFIC RULES:
1. Base EVERY chemical statement strictly on the provided retrieved database record and analytical evidence JSON.
2. NEVER invent SMILES, molecular formulas, CAS numbers, InChIKeys, melting points, or experimental spectra not present in the input. If a value is missing, explicitly say it was not retrieved.
3. NEVER claim a compound is experimentally confirmed solely from retention time or database structure presence.
4. Clearly separate: (a) Database & Computed Structure Facts, (b) Analytical Evidence Assessment, and (c) AI Scientific Interpretation & Suggested Verification Experiments.
5. Respond in ${lang === 'ar' ? 'clear, rigorous scientific Arabic (with standard English chemical terms/formulas in parentheses)' : 'clear, concise scientific English'}.`;

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `RETRIEVED MOLECULAR & ANALYTICAL CONTEXT:\n${JSON.stringify(groundedContext, null, 2)}\n\nANALYST QUESTION:\n${question.slice(0, 800)}`,
        config: {
          systemInstruction,
          temperature: 0.2,
        },
      });

      const answer = response.text ?? 'Unable to generate molecular explanation.';

      if (auth) {
        await appendAuditLog({
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          workspaceId: auth.workspaceId,
          action: 'AI_MOLECULAR_EXPLAIN_CALLED',
          resourceType: 'molecular_compound',
          resourceId: `CID:${compound.cid}`,
          updatedValue: { compoundName: compound.name, formula: compound.molecularFormula },
        });
      }

      res.json({
        answer,
        groundedSource: `${compound.providerName} · CID ${compound.cid}`,
        disclaimer:
          lang === 'ar'
            ? 'تفسير ذكاء اصطناعي استشاري مستند إلى السجل المسترجع فقط — لا يُعد بديلاً عن التحقق المخبري أو حكم الكيميائي.'
            : 'Advisory AI interpretation grounded strictly in retrieved database records — not a substitute for experimental verification or chemist judgment.',
      });
    } catch (err) {
      console.error('[AI Molecular Explain Error]', err);
      res.status(502).json({
        error: 'AI Molecular Explainer request failed. Please try again shortly.',
      });
    }
  });

  // 6. Compound Identification A4 PDF Report Export
  router.post('/report-pdf', (req, res) => {
    try {
      const { compound, identificationStatus, confidenceLabel, evidence, peakContext, notes } = req.body ?? {};
      if (!compound || !compound.molecularFormula) {
        res.status(400).json({ error: 'Compound data is required to generate PDF report.' });
        return;
      }
      const pdfBuf = buildCompoundReportPdf({
        compound,
        identificationStatus: String(identificationStatus ?? 'tentative'),
        confidenceLabel: confidenceLabel ? String(confidenceLabel) : undefined,
        evidence: Array.isArray(evidence) ? evidence : [],
        peakContext,
        notes: notes ? String(notes) : undefined,
      });
      const safeSlug = String(compound.name || `cid_${compound.cid}`)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 48);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ChromAI_Compound_${safeSlug}.pdf"`);
      res.send(pdfBuf);
    } catch (err) {
      console.error('[Compound PDF Export Error]', err);
      res.status(500).json({ error: 'Failed to generate compound PDF report.' });
    }
  });

  return router;
}
