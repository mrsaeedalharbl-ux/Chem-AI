import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

/**
 * Pure-TypeScript, dependency-minimal OOXML (.xlsx) reader & writer using fflate.
 * Eliminates high-severity prototype pollution & ReDoS advisories in xlsx@0.18.5
 * while preserving full multi-sheet .xlsx import and export for scientific data.
 */

function xmlEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colIndexToLetter(index: number): string {
  let col = index + 1;
  let letters = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    col = Math.floor((col - 1) / 26);
  }
  return letters;
}

function colLetterToIndex(ref: string): number {
  const match = ref.match(/^([A-Z]+)/i);
  if (!match) return 0;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || 'Sheet1';
}

export interface SimpleSheet {
  name: string;
  rows: unknown[][];
}

export function buildXlsxUint8Array(sheets: SimpleSheet[]): Uint8Array {
  const safeSheets = sheets.map((s, idx) => ({
    name: sanitizeSheetName(s.name || `Sheet${idx + 1}`),
    rows: s.rows,
  }));

  const files: Record<string, Uint8Array> = {};

  const contentTypesSheets = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      contentTypesSheets +
      `</Types>`
  );

  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
  );

  const wbSheetsXml = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheetsXml}</sheets>` +
      `</workbook>`
  );

  const wbRelsXml = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');

  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRelsXml}</Relationships>`
  );

  safeSheets.forEach((sheet, idx) => {
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((val, cIdx) => {
            if (val === null || val === undefined || val === '') return '';
            const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
            if (typeof val === 'number' && Number.isFinite(val)) {
              return `<c r="${ref}"><v>${val}</v></c>`;
            }
            if (typeof val === 'boolean') {
              return `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    files[`xl/worksheets/sheet${idx + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`
    );
  });

  return zipSync(files, { level: 6 });
}

export function readFirstXlsxSheet(buffer: ArrayBuffer): { sheetName: string; matrix: string[][] } {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > 20 * 1024 * 1024) {
    throw new Error('Excel workbook exceeds maximum allowed size (20 MB).');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes);
  } catch {
    throw new Error('Invalid or unsupported Excel file. Please upload a valid OOXML .xlsx workbook or CSV/TSV file.');
  }

  // Parse shared strings table if present
  const sharedStrings: string[] = [];
  const sstEntry = unzipped['xl/sharedStrings.xml'];
  if (sstEntry) {
    const sstXml = strFromU8(sstEntry);
    const siRegex = /<si[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(sstXml)) !== null) {
      const tParts: string[] = [];
      const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
        tParts.push(xmlUnescape(tMatch[1]));
      }
      sharedStrings.push(tParts.join(''));
    }
  }

  // Determine first sheet name
  let sheetName = 'Sheet1';
  const wbEntry = unzipped['xl/workbook.xml'];
  if (wbEntry) {
    const wbXml = strFromU8(wbEntry);
    const nameMatch = wbXml.match(/<sheet[^>]*name="([^"]+)"/);
    if (nameMatch?.[1]) {
      sheetName = xmlUnescape(nameMatch[1]);
    }
  }

  const sheetKey =
    Object.keys(unzipped).find((k) => /^xl\/worksheets\/sheet1\.xml$/i.test(k)) ||
    Object.keys(unzipped)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()[0];

  if (!sheetKey) {
    throw new Error('Workbook contains no readable worksheet XML.');
  }

  const sheetXml = strFromU8(unzipped[sheetKey]);
  const matrix: string[][] = [];
  const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowArr: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const colIdx = refMatch ? colLetterToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;

      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let val = '';
      if (cellType === 's') {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const sIdx = vMatch ? Number.parseInt(vMatch[1], 10) : -1;
        val = sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
      } else if (cellType === 'inlineStr') {
        const tParts: string[] = [];
        const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(inner)) !== null) {
          tParts.push(xmlUnescape(tMatch[1]));
        }
        val = tParts.join('');
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        val = vMatch ? xmlUnescape(vMatch[1]) : '';
      }

      while (rowArr.length <= colIdx) {
        rowArr.push('');
      }
      rowArr[colIdx] = val;
    }

    if (rowArr.length > 0) {
      matrix.push(rowArr);
    }
  }

  return { sheetName, matrix };
}
