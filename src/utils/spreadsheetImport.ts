import {
  createEquipmentInputSchema,
  normalizeEquipmentCode,
} from '../shared/schemas/inventory';
import type { EquipmentType } from '../types';
import { sanitizeSpreadsheetCell } from './reports';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_XML_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_COLUMNS = 256;

export interface EquipmentImportRow {
  type: EquipmentType;
  code: string;
  model: string;
  wmac: string;
  notes: string;
}

export interface EquipmentImportParseResult {
  items: EquipmentImportRow[];
  errors: Array<{ row: number; reason: string }>;
  duplicateCount: number;
}

const CODE_HEADER_ALIASES = new Set([
  'codigo',
  'codigo / n',
  'codigo/n',
  'code',
  'serial',
  'etiqueta',
  'patrimonio',
]);

const TYPE_HEADER_ALIASES = new Set(['tipo', 'type', 'categoria']);
const MODEL_HEADER_ALIASES = new Set(['modelo', 'model']);
const WMAC_HEADER_ALIASES = new Set([
  'wmac',
  'mac',
  'endereco mac',
  'mac address',
  'wifi mac',
]);
const NOTES_HEADER_ALIASES = new Set([
  'observacoes',
  'observacao',
  'obs',
  'notas',
  'notes',
]);

interface ColumnMap {
  code: number;
  type: number;
  model: number;
  wmac: number;
  notes: number;
}

function stripTrailingEmptyRows(rows: string[][]): string[][] {
  const result = [...rows];
  while (
    result.length > 0 &&
    result[result.length - 1].every((cell) => cell.trim() === '')
  ) {
    result.pop();
  }
  return result;
}

function detectCsvDelimiter(normalizedText: string): ',' | ';' {
  let inQuotes = false;
  let semicolonCount = 0;
  let commaCount = 0;
  let seenContentOnLine = false;

  for (let i = 0; i < normalizedText.length; i += 1) {
    const ch = normalizedText[i];
    if (ch === '"') {
      if (inQuotes && normalizedText[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      seenContentOnLine = true;
      continue;
    }

    if (!inQuotes && ch === '\n') {
      if (seenContentOnLine) {
        break;
      }
      continue;
    }

    if (!inQuotes) {
      if (ch === ';') {
        semicolonCount += 1;
      } else if (ch === ',') {
        commaCount += 1;
      }
    }

    if (ch.trim() !== '') {
      seenContentOnLine = true;
    }
  }

  if (semicolonCount > 0 && semicolonCount >= commaCount) {
    return ';';
  }
  return ',';
}

/**
 * Parses RFC 4180 CSV text (auto-detecting `;` vs `,`, stripping UTF-8 BOM, handling quoted fields and `""` escapes).
 */
export function parseCsvRows(rawText: string): string[][] {
  const cleanText = String(rawText ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (!cleanText.trim()) {
    return [];
  }

  const delimiter = detectCsvDelimiter(cleanText);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let justClosedQuote = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0 && !justClosedQuote) {
      inQuotes = true;
      continue;
    }

    justClosedQuote = false;

    if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      continue;
    }

    currentField += ch;
  }

  if (inQuotes) {
    throw new Error('Arquivo CSV inválido: existem aspas não fechadas.');
  }

  currentRow.push(currentField);
  rows.push(currentRow);

  return stripTrailingEmptyRows(rows);
}

interface ZipEntryMeta {
  filename: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  if (bytes.length < 22) return -1;
  const minPos = Math.max(0, bytes.length - 22 - 0xffff);
  for (let pos = bytes.length - 22; pos >= minPos; pos -= 1) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === bytes.length) {
        return pos;
      }
    }
  }
  return -1;
}

function readZipCentralDirectory(bytes: Uint8Array): ZipEntryMeta[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdPos = findEocdOffset(bytes, view);
  if (eocdPos < 0) {
    throw new Error('Arquivo .xlsx inválido: cabeçalho ZIP não encontrado.');
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);

  if (cdOffset + cdSize > eocdPos) {
    throw new Error('Arquivo .xlsx corrompido: diretório central inválido.');
  }

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryMeta[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new Error('Arquivo .xlsx corrompido: entrada de diretório truncada.');
    }
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Arquivo .xlsx inválido: assinatura de diretório central incorreta.');
    }

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Arquivo .xlsx corrompido: metadados de entrada inválidos.');
    }

    const filename = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.push({
      filename,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function inflateRawWithByteLimit(
  compressed: Uint8Array,
  maxBytes: number
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Descompressão de arquivos .xlsx não suportada neste ambiente. Use CSV UTF-8 ou um navegador atualizado.'
    );
  }

  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let abortedForSize = false;

  const writePromise = (async () => {
    try {
      await writer.write(new Uint8Array(compressed));
      await writer.close();
    } catch (err) {
      if (!abortedForSize) {
        throw err;
      }
    }
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          abortedForSize = true;
          await reader.cancel().catch(() => undefined);
          await writer.abort().catch(() => undefined);
          throw new Error(
            'Arquivo .xlsx rejeitado por exceder o limite de segurança após descompressão (10 MB).'
          );
        }
        chunks.push(value);
      }
    }
  })();

  await Promise.all([writePromise, readPromise]);

  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

async function extractZipEntryText(
  bytes: Uint8Array,
  entry: ZipEntryMeta
): Promise<string> {
  if (entry.uncompressedSize > MAX_IMPORT_XML_BYTES) {
    throw new Error(
      'Planilha .xlsx rejeitada: conteúdo interno excede o limite de segurança de 10 MB.'
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = entry.localHeaderOffset;

  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== 0x04034b50) {
    throw new Error('Arquivo .xlsx corrompido: cabeçalho local inválido.');
  }

  const nameLen = view.getUint16(offset + 26, true);
  const extraLen = view.getUint16(offset + 28, true);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > bytes.length) {
    throw new Error('Arquivo .xlsx corrompido: bloco de dados truncado.');
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  const decoder = new TextDecoder('utf-8');

  if (entry.compressionMethod === 0) {
    if (payload.byteLength > MAX_IMPORT_XML_BYTES) {
      throw new Error(
        'Planilha .xlsx rejeitada: conteúdo interno excede o limite de segurança de 10 MB.'
      );
    }
    return decoder.decode(payload);
  }

  if (entry.compressionMethod === 8) {
    const inflated = await inflateRawWithByteLimit(payload, MAX_IMPORT_XML_BYTES);
    return decoder.decode(inflated);
  }

  throw new Error(
    `Método de compressão ZIP (${entry.compressionMethod}) não suportado no arquivo .xlsx.`
  );
}

function parseXmlDocument(xmlText: string): Document {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('Arquivo .xlsx contém declarações XML não permitidas.');
  }
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Arquivo .xlsx contém XML inválido.');
  }
  return doc;
}

function extractSharedStrings(xmlText: string): string[] {
  const doc = parseXmlDocument(xmlText);
  const siNodes = doc.getElementsByTagNameNS('*', 'si');
  const strings: string[] = [];

  for (let i = 0; i < siNodes.length; i += 1) {
    const si = siNodes[i];
    const tNodes = si.getElementsByTagNameNS('*', 't');
    let text = '';
    for (let j = 0; j < tNodes.length; j += 1) {
      const tNode = tNodes[j];
      if (tNode.parentElement?.localName === 'rPh') {
        continue;
      }
      text += tNode.textContent ?? '';
    }
    strings.push(text);
  }

  return strings;
}

function excelColRefToIndex(cellRef: string | null): number | null {
  if (!cellRef) return null;
  const match = cellRef.trim().match(/^([A-Za-z]+)\d+$/);
  if (!match) return null;
  const letters = match[1].toUpperCase();
  if (letters.length > 3) {
    throw new Error('A planilha excede o limite máximo de colunas suportado.');
  }
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  const zeroBased = index - 1;
  if (zeroBased >= MAX_IMPORT_COLUMNS) {
    throw new Error('A planilha excede o limite máximo de colunas suportado.');
  }
  return zeroBased;
}

function readCellText(cell: Element, sharedStrings: string[]): string {
  const cellType = cell.getAttribute('t');

  if (cellType === 'e') {
    const vNodes = cell.getElementsByTagNameNS('*', 'v');
    const errText = vNodes.length > 0 ? vNodes[0].textContent ?? '#ERROR' : '#ERROR';
    throw new Error(`A planilha contém célula com erro de fórmula (${errText}). Corrija antes de importar.`);
  }

  if (cellType === 'inlineStr') {
    const tNodes = cell.getElementsByTagNameNS('*', 't');
    let text = '';
    for (let i = 0; i < tNodes.length; i += 1) {
      // Skip phonetic guide runs (<rPh>) inside inline strings
      let parent = tNodes[i].parentNode;
      let insidePhonetic = false;
      while (parent && parent !== cell) {
        if ((parent as Element).localName === 'rPh') {
          insidePhonetic = true;
          break;
        }
        parent = parent.parentNode;
      }
      if (!insidePhonetic) {
        text += tNodes[i].textContent ?? '';
      }
    }
    return text;
  }

  const vNodes = cell.getElementsByTagNameNS('*', 'v');
  const rawValue = vNodes.length > 0 ? vNodes[0].textContent ?? '' : '';

  if (cellType === 's') {
    const idx = Number.parseInt(rawValue, 10);
    if (!Number.isNaN(idx) && idx >= 0 && idx < sharedStrings.length) {
      return sharedStrings[idx];
    }
    return '';
  }

  if (cellType === 'b') {
    return rawValue === '1' ? 'TRUE' : 'FALSE';
  }

  return rawValue;
}

function extractWorksheetRows(xmlText: string, sharedStrings: string[]): string[][] {
  const doc = parseXmlDocument(xmlText);
  const rowNodes = doc.getElementsByTagNameNS('*', 'row');
  const rows: string[][] = [];

  for (let r = 0; r < rowNodes.length; r += 1) {
    const rowEl = rowNodes[r];
    const cellNodes = rowEl.getElementsByTagNameNS('*', 'c');
    const rowValues: string[] = [];
    let fallbackColIdx = 0;

    for (let c = 0; c < cellNodes.length; c += 1) {
      const cellEl = cellNodes[c];
      const refIdx = excelColRefToIndex(cellEl.getAttribute('r'));
      const colIdx = refIdx !== null ? refIdx : fallbackColIdx;
      if (colIdx >= MAX_IMPORT_COLUMNS) {
        throw new Error('A planilha excede o limite máximo de colunas suportado.');
      }
      fallbackColIdx = colIdx + 1;

      while (rowValues.length <= colIdx) {
        rowValues.push('');
      }
      rowValues[colIdx] = readCellText(cellEl, sharedStrings);
    }

    rows.push(rowValues);
  }

  return stripTrailingEmptyRows(rows);
}

/**
 * Zero-dependency `.xlsx` reader with ZIP-bomb protection (`MAX_IMPORT_FILE_BYTES` & streaming `MAX_IMPORT_XML_BYTES`).
 */
export async function parseXlsxRows(buffer: ArrayBuffer): Promise<string[][]> {
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new Error('O arquivo .xlsx excede o limite máximo de 5 MB.');
  }

  const bytes = new Uint8Array(buffer);
  const entries = readZipCentralDirectory(bytes);

  const normalizeEntryName = (name: string) => name.replace(/^\/+/, '').toLowerCase();

  const sharedStringsEntry = entries.find(
    (entry) => normalizeEntryName(entry.filename) === 'xl/sharedstrings.xml'
  );

  // Resolve active first sheet target via xl/workbook.xml + xl/_rels/workbook.xml.rels when available
  let resolvedSheetPath: string | null = null;
  const workbookEntry = entries.find(
    (entry) => normalizeEntryName(entry.filename) === 'xl/workbook.xml'
  );
  const relsEntry = entries.find(
    (entry) => normalizeEntryName(entry.filename) === 'xl/_rels/workbook.xml.rels'
  );
  if (workbookEntry && relsEntry) {
    try {
      const wbDoc = parseXmlDocument(await extractZipEntryText(bytes, workbookEntry));
      const relsDoc = parseXmlDocument(await extractZipEntryText(bytes, relsEntry));
      const firstSheet = wbDoc.getElementsByTagNameNS('*', 'sheet')[0];
      const relId =
        firstSheet?.getAttribute('r:id') ??
        firstSheet?.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id'
        );
      if (relId) {
        const relNodes = relsDoc.getElementsByTagNameNS('*', 'Relationship');
        for (let i = 0; i < relNodes.length; i += 1) {
          if (relNodes[i].getAttribute('Id') === relId) {
            const target = (relNodes[i].getAttribute('Target') ?? '').replace(/^\/+/, '');
            if (target) {
              resolvedSheetPath = target.toLowerCase().startsWith('xl/')
                ? target.toLowerCase()
                : `xl/${target.replace(/^\.\//, '')}`.toLowerCase();
            }
            break;
          }
        }
      }
    } catch {
      resolvedSheetPath = null;
    }
  }

  const sheet1Entry =
    (resolvedSheetPath
      ? entries.find((entry) => normalizeEntryName(entry.filename) === resolvedSheetPath)
      : undefined) ??
    entries.find(
      (entry) => normalizeEntryName(entry.filename) === 'xl/worksheets/sheet1.xml'
    ) ??
    entries.find((entry) =>
      /^xl\/worksheets\/sheet\d*\.xml$/.test(normalizeEntryName(entry.filename))
    );

  if (!sheet1Entry) {
    throw new Error('Nenhuma planilha encontrada no arquivo .xlsx.');
  }

  const sharedStrings = sharedStringsEntry
    ? extractSharedStrings(await extractZipEntryText(bytes, sharedStringsEntry))
    : [];

  const sheetXml = await extractZipEntryText(bytes, sheet1Entry);
  return extractWorksheetRows(sheetXml, sharedStrings);
}

function normalizeHeaderKey(raw: string): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[º°.]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectHeaderColumnMap(headerRow: string[]): ColumnMap | null {
  const map: ColumnMap = { code: -1, type: -1, model: -1, wmac: -1, notes: -1 };

  headerRow.forEach((cell, idx) => {
    const key = normalizeHeaderKey(cell);
    if (!key) return;
    if (map.code === -1 && CODE_HEADER_ALIASES.has(key)) {
      map.code = idx;
    } else if (map.type === -1 && TYPE_HEADER_ALIASES.has(key)) {
      map.type = idx;
    } else if (map.model === -1 && MODEL_HEADER_ALIASES.has(key)) {
      map.model = idx;
    } else if (map.wmac === -1 && WMAC_HEADER_ALIASES.has(key)) {
      map.wmac = idx;
    } else if (map.notes === -1 && NOTES_HEADER_ALIASES.has(key)) {
      map.notes = idx;
    }
  });

  if (map.code !== -1) {
    return map;
  }

  const matchedCount = [map.type, map.model, map.wmac, map.notes].filter(
    (idx) => idx !== -1
  ).length;
  return matchedCount >= 2 ? map : null;
}

function parseEquipmentTypeCell(
  rawType: string,
  defaultType: EquipmentType
): { ok: true; type: EquipmentType } | { ok: false; reason: string } {
  const key = normalizeHeaderKey(rawType);
  if (!key) {
    return { ok: true, type: defaultType };
  }
  if (
    key === 'chromebook' ||
    key === 'chromebooks' ||
    key === 'chrome' ||
    key === 'cb' ||
    key === 'notebook'
  ) {
    return { ok: true, type: 'chromebook' };
  }
  if (
    key === 'carregador' ||
    key === 'carregadores' ||
    key === 'fonte' ||
    key === 'fontes' ||
    key === 'charger' ||
    key === 'car'
  ) {
    return { ok: true, type: 'charger' };
  }
  return {
    ok: false,
    reason: `Tipo inválido ("${rawType.trim()}"). Use Chromebook ou Carregador.`,
  };
}

function getCell(row: string[], colIdx: number): string {
  if (colIdx < 0 || colIdx >= row.length) return '';
  return String(row[colIdx] ?? '');
}

/**
 * Validates, normalizes, and deduplicates parsed spreadsheet rows into equipment import items.
 */
export function parseEquipmentImportRows(
  rows: string[][],
  defaultType: EquipmentType = 'chromebook'
): EquipmentImportParseResult {
  const firstNonEmptyIdx = rows.findIndex((row) =>
    row.some((cell) => cell.trim() !== '')
  );

  if (firstNonEmptyIdx === -1) {
    return {
      items: [],
      errors: [{ row: 1, reason: 'A planilha está vazia.' }],
      duplicateCount: 0,
    };
  }

  const headerMap = detectHeaderColumnMap(rows[firstNonEmptyIdx]);
  const colMap: ColumnMap = headerMap ?? {
    code: 0,
    type: 1,
    model: 2,
    wmac: 3,
    notes: 4,
  };
  const dataStartIdx = headerMap ? firstNonEmptyIdx + 1 : firstNonEmptyIdx;

  const nonEmptyDataRows: Array<{ rowNumber: number; cells: string[] }> = [];
  for (let i = dataStartIdx; i < rows.length; i += 1) {
    const cells = rows[i];
    if (cells.every((cell) => cell.trim() === '')) {
      continue;
    }
    nonEmptyDataRows.push({ rowNumber: i + 1, cells });
  }

  if (nonEmptyDataRows.length === 0) {
    return {
      items: [],
      errors: [{ row: dataStartIdx + 1, reason: 'Nenhuma linha de equipamento encontrada.' }],
      duplicateCount: 0,
    };
  }

  if (nonEmptyDataRows.length > MAX_IMPORT_ROWS) {
    return {
      items: [],
      errors: [
        {
          row: MAX_IMPORT_ROWS + 1,
          reason: `A planilha contém ${nonEmptyDataRows.length} linhas, acima do limite máximo de ${MAX_IMPORT_ROWS} equipamentos por importação.`,
        },
      ],
      duplicateCount: 0,
    };
  }

  const items: EquipmentImportRow[] = [];
  const errors: Array<{ row: number; reason: string }> = [];
  const seenKeys = new Set<string>();
  let duplicateCount = 0;

  for (const entry of nonEmptyDataRows) {
    const rawCode = getCell(entry.cells, colMap.code);
    const rawType = getCell(entry.cells, colMap.type);
    const rawModel = getCell(entry.cells, colMap.model);
    const rawWmac = getCell(entry.cells, colMap.wmac);
    const rawNotes = getCell(entry.cells, colMap.notes);

    const typeRes = parseEquipmentTypeCell(rawType, defaultType);
    if (!typeRes.ok) {
      errors.push({ row: entry.rowNumber, reason: typeRes.reason });
      continue;
    }

    const normalizedCode = normalizeEquipmentCode(rawCode);
    const parsed = createEquipmentInputSchema.safeParse({
      type: typeRes.type,
      code: normalizedCode,
      model: rawModel,
      serialNumber: '',
      wmac: typeRes.type === 'chromebook' ? rawWmac : '',
      notes: rawNotes,
    });

    if (!parsed.success) {
      errors.push({
        row: entry.rowNumber,
        reason: parsed.error.issues[0]?.message ?? 'Dados inválidos na linha.',
      });
      continue;
    }

    const dedupKey = `${parsed.data.type}:${parsed.data.code}`;
    if (seenKeys.has(dedupKey)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(dedupKey);

    items.push({
      type: parsed.data.type,
      code: parsed.data.code,
      model: parsed.data.model,
      wmac: typeRes.type === 'chromebook' ? parsed.data.wmac : '',
      notes: parsed.data.notes,
    });
  }

  return { items, errors, duplicateCount };
}

/**
 * Parses an uploaded `.csv` or `.xlsx` file (max 5 MB, max 500 data rows) into validated equipment rows.
 */
export async function parseEquipmentImportFile(
  file: File,
  defaultType: EquipmentType = 'chromebook'
): Promise<EquipmentImportParseResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      items: [],
      errors: [{ row: 0, reason: 'O arquivo excede o limite máximo de 5 MB.' }],
      duplicateCount: 0,
    };
  }

  const lowerName = file.name.trim().toLowerCase();
  if (!lowerName.endsWith('.csv') && !lowerName.endsWith('.xlsx')) {
    return {
      items: [],
      errors: [{ row: 0, reason: 'Formato inválido. Selecione uma planilha .xlsx ou .csv.' }],
      duplicateCount: 0,
    };
  }

  try {
    let rows: string[][];
    if (lowerName.endsWith('.csv')) {
      const buffer = await file.arrayBuffer();
      const rawBytes = new Uint8Array(buffer);
      let csvText: string;
      try {
        csvText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
      } catch {
        // Fallback for Brazilian Excel CSVs saved in Windows-1252 / Latin-1
        csvText = new TextDecoder('windows-1252').decode(rawBytes);
      }
      rows = parseCsvRows(csvText);
    } else {
      rows = await parseXlsxRows(await file.arrayBuffer());
    }
    return parseEquipmentImportRows(rows, defaultType);
  } catch (err) {
    return {
      items: [],
      errors: [
        {
          row: 0,
          reason:
            err instanceof Error && err.message
              ? err.message
              : 'Não foi possível ler o arquivo enviado.',
        },
      ],
      duplicateCount: 0,
    };
  }
}

/**
 * Exports a clean illustrative `.xlsx` import template with `worker: false` and Formula Injection sanitization.
 */
export async function exportEquipmentImportTemplateExcel(): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');

  const headers = ['Tipo', 'Codigo', 'Modelo', 'WMAC', 'Observacoes'].map((label) => ({
    value: sanitizeSpreadsheetCell(label),
    type: String,
    fontWeight: 'bold' as const,
  }));

  const sampleRows = [
    ['Chromebook', 'NXH8YAL001', 'Acer C733', 'AA:BB:CC:11:22:33', 'Lote laboratório'],
    ['Carregador', 'CHG901', 'Carregador USB-C 45W', '', 'Reserva TI'],
  ].map((row) =>
    row.map((cell) => ({
      value: sanitizeSpreadsheetCell(cell),
      type: String,
    }))
  );

  const columns = [
    { width: 14 },
    { width: 18 },
    { width: 24 },
    { width: 22 },
    { width: 32 },
  ];

  await writeXlsxFile(
    [headers, ...sampleRows],
    {
      sheet: 'Modelo Importação',
      columns,
    },
    { worker: false }
  ).toFile('Anglo_Modelo_Importacao_Equipamentos.xlsx');
}
