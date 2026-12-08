import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  exportEquipmentImportTemplateExcel,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  parseCsvRows,
  parseEquipmentImportFile,
  parseEquipmentImportRows,
  parseXlsxRows,
} from './spreadsheetImport';
import { createZipBlob } from './zipBuilder';

const toFileMock = vi.fn().mockResolvedValue(undefined);
const writeXlsxFileMock = vi.fn(() => ({ toFile: toFileMock }));

vi.mock('write-excel-file/browser', () => ({
  default: writeXlsxFileMock,
}));

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('parseCsvRows', () => {
  it('parses pt-BR semicolon CSV with UTF-8 BOM, quoted fields, and escaped quotes', () => {
    const raw =
      '\uFEFFTipo;Código;Modelo;WMAC;Observações\r\n' +
      'Chromebook;"NXH8YAL001";"Acer C733 ""2026""";aa:bb:cc:11:22:33;"Sala 1; Bloco B"\r\n' +
      'Carregador;CHG901;Fonte USB-C;;"Uso reserva"\r\n\r\n';

    const rows = parseCsvRows(raw);
    expect(rows).toEqual([
      ['Tipo', 'Código', 'Modelo', 'WMAC', 'Observações'],
      ['Chromebook', 'NXH8YAL001', 'Acer C733 "2026"', 'aa:bb:cc:11:22:33', 'Sala 1; Bloco B'],
      ['Carregador', 'CHG901', 'Fonte USB-C', '', 'Uso reserva'],
    ]);
  });

  it('auto-detects comma delimiter when comma-separated', () => {
    const raw = 'code,type,model,wmac,notes\n"5CD2410KLM",cb,"HP G8",11:22:33:44:55:66,"Obs, com virgula"\n';
    const rows = parseCsvRows(raw);
    expect(rows).toEqual([
      ['code', 'type', 'model', 'wmac', 'notes'],
      ['5CD2410KLM', 'cb', 'HP G8', '11:22:33:44:55:66', 'Obs, com virgula'],
    ]);
  });
});

describe('parseEquipmentImportRows', () => {
  it('supports header aliases, pt-BR type synonyms, deduplication, and clears WMAC on chargers', () => {
    const rows = [
      ['Etiqueta', 'Categoria', 'Modelo', 'Endereço MAC', 'Notas'],
      ['nxh8yal001', 'chrome', 'Acer C733', '  aa:bb:cc:11:22:33 ', 'Sala 1'],
      ['NXH8YAL001', 'Chromebook', 'Acer C733', 'AA:BB:CC:11:22:33', 'Duplicado'],
      ['chg901', 'Fonte', 'USB-C 45W', 'AA:BB:CC:DD:EE:FF', 'Carregador reserva'],
    ];

    const res = parseEquipmentImportRows(rows);
    expect(res.errors).toEqual([]);
    expect(res.duplicateCount).toBe(1);
    expect(res.items).toEqual([
      {
        type: 'chromebook',
        code: 'NXH8YAL001',
        model: 'Acer C733',
        wmac: 'AA:BB:CC:11:22:33',
        notes: 'Sala 1',
      },
      {
        type: 'charger',
        code: 'CHG901',
        model: 'USB-C 45W',
        wmac: '',
        notes: 'Carregador reserva',
      },
    ]);
  });

  it('falls back to positional columns when no header row is present', () => {
    const rows = [
      ['NXH8YAL002', 'notebook', 'Lenovo 100e', '11:22:33:44:55:66', 'Unidade 2'],
      ['CHG902', 'car'],
    ];

    const res = parseEquipmentImportRows(rows);
    expect(res.errors).toEqual([]);
    expect(res.items).toEqual([
      {
        type: 'chromebook',
        code: 'NXH8YAL002',
        model: 'Lenovo 100e',
        wmac: '11:22:33:44:55:66',
        notes: 'Unidade 2',
      },
      {
        type: 'charger',
        code: 'CHG902',
        model: '',
        wmac: '',
        notes: '',
      },
    ]);
  });

  it('collects row-level errors for formula injection codes, negative codes, and invalid WMAC', () => {
    const rows = [
      ['Tipo', 'Codigo', 'Modelo', 'WMAC', 'Observacoes'],
      ['Chromebook', '-5', 'Acer', '', 'Negativo'],
      ['Chromebook', '=CMD', 'Acer', '', 'Formula'],
      ['Chromebook', 'NXH8YAL003', 'Acer', '-BAD', 'WMAC invalido'],
      ['Chromebook', 'NXH8YAL004', 'Acer', 'AA..BB', 'Traversal'],
      ['Desconhecido', 'NXH8YAL005', 'Acer', '', 'Tipo invalido'],
      ['Chromebook', 'NXH8YAL006', 'Acer C733', 'AA:BB:CC:DD:EE:FF', 'Valido'],
    ];

    const res = parseEquipmentImportRows(rows);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].code).toBe('NXH8YAL006');
    expect(res.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6]);
  });

  it('rejects spreadsheets exceeding MAX_IMPORT_ROWS (500)', () => {
    const rows: string[][] = [['Codigo']];
    for (let i = 1; i <= MAX_IMPORT_ROWS + 1; i += 1) {
      rows.push([`EQ${i}`]);
    }
    const res = parseEquipmentImportRows(rows);
    expect(res.items).toEqual([]);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].reason).toMatch(/500/);
  });
});

describe('parseXlsxRows', () => {
  it('parses an XLSX ZIP (Store method) with sharedStrings.xml, inlineStr, and sparse column refs', async () => {
    const encoder = new TextEncoder();
    const sharedStringsXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6">',
      '<si><t>Codigo</t></si>',
      '<si><t>Tipo</t></si>',
      '<si><t>Modelo</t></si>',
      '<si><t>WMAC</t></si>',
      '<si><t>NXH8YAL010</t></si>',
      '<si><r><t>Acer </t></r><r><t>C733</t></r></si>',
      '</sst>',
    ].join('');

    // Row 2 omits B2 (empty Tipo -> falls back to defaultType) and jumps from A2 to C2 & D2!
    // Row 3 tests inlineStr + numeric code
    const sheet1Xml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetData>',
      '<row r="1">',
      '<c r="A1" t="s"><v>0</v></c>',
      '<c r="B1" t="s"><v>1</v></c>',
      '<c r="C1" t="s"><v>2</v></c>',
      '<c r="D1" t="s"><v>3</v></c>',
      '</row>',
      '<row r="2">',
      '<c r="A2" t="s"><v>4</v></c>',
      '<c r="C2" t="s"><v>5</v></c>',
      '<c r="D2" t="inlineStr"><is><t>aa:bb:cc:11:22:33</t></is></c>',
      '</row>',
      '<row r="3">',
      '<c r="A3"><v>1024</v></c>',
      '<c r="B3" t="str"><v>Carregador</v></c>',
      '<c r="C3" t="inlineStr"><is><t>USB-C</t></is></c>',
      '</row>',
      '</sheetData>',
      '</worksheet>',
    ].join('');

    const zipBlob = createZipBlob([
      { filename: 'xl/sharedStrings.xml', data: encoder.encode(sharedStringsXml) },
      { filename: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
    ]);

    const buffer = await blobToArrayBuffer(zipBlob);
    const rows = await parseXlsxRows(buffer);

    expect(rows).toEqual([
      ['Codigo', 'Tipo', 'Modelo', 'WMAC'],
      ['NXH8YAL010', '', 'Acer C733', 'aa:bb:cc:11:22:33'],
      ['1024', 'Carregador', 'USB-C'],
    ]);

    const parsed = parseEquipmentImportRows(rows, 'chromebook');
    expect(parsed.errors).toEqual([]);
    expect(parsed.items).toEqual([
      {
        type: 'chromebook',
        code: 'NXH8YAL010',
        model: 'Acer C733',
        wmac: 'AA:BB:CC:11:22:33',
        notes: '',
      },
      {
        type: 'charger',
        code: '1024',
        model: 'USB-C',
        wmac: '',
        notes: '',
      },
    ]);
  });

  it('rejects buffers larger than MAX_IMPORT_FILE_BYTES (5 MB)', async () => {
    const oversized = new ArrayBuffer(MAX_IMPORT_FILE_BYTES + 1);
    await expect(parseXlsxRows(oversized)).rejects.toThrow(/5 MB/);
  });

  it('rejects extreme column refs like <c r="ZZZZZZZ1"> and columns >= MAX_IMPORT_COLUMNS before array expansion', async () => {
    const encoder = new TextEncoder();
    const evilSheetXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetData>',
      '<row r="1">',
      '<c r="ZZZZZZZ1"><v>123</v></c>',
      '</row>',
      '</sheetData>',
      '</worksheet>',
    ].join('');

    const zipBlob = createZipBlob([
      { filename: 'xl/worksheets/sheet1.xml', data: encoder.encode(evilSheetXml) },
    ]);
    const buffer = await blobToArrayBuffer(zipBlob);
    await expect(parseXlsxRows(buffer)).rejects.toThrow(
      'A planilha excede o limite máximo de colunas suportado.'
    );

    expect(MAX_IMPORT_COLUMNS).toBe(256);
    const boundarySheetXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetData>',
      '<row r="1">',
      '<c r="IW1"><v>123</v></c>',
      '</row>',
      '</sheetData>',
      '</worksheet>',
    ].join('');
    const boundaryBlob = createZipBlob([
      { filename: 'xl/worksheets/sheet1.xml', data: encoder.encode(boundarySheetXml) },
    ]);
    await expect(parseXlsxRows(await blobToArrayBuffer(boundaryBlob))).rejects.toThrow(
      'A planilha excede o limite máximo de colunas suportado.'
    );
  });

  it('rejects XML containing <!DOCTYPE or <!ENTITY before calling DOMParser', async () => {
    const encoder = new TextEncoder();
    const parseSpy = vi.spyOn(DOMParser.prototype, 'parseFromString');

    const doctypeSheetXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<!DOCTYPE worksheet [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>',
      '</worksheet>',
    ].join('');

    const doctypeBlob = createZipBlob([
      { filename: 'xl/worksheets/sheet1.xml', data: encoder.encode(doctypeSheetXml) },
    ]);
    await expect(parseXlsxRows(await blobToArrayBuffer(doctypeBlob))).rejects.toThrow(
      'Arquivo .xlsx contém declarações XML não permitidas.'
    );
    expect(parseSpy).not.toHaveBeenCalled();

    const entityStringsXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<!ENTITY secret "abc">',
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"></sst>',
    ].join('');
    const validSheetXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>',
      '</worksheet>',
    ].join('');
    const entityBlob = createZipBlob([
      { filename: 'xl/sharedStrings.xml', data: encoder.encode(entityStringsXml) },
      { filename: 'xl/worksheets/sheet1.xml', data: encoder.encode(validSheetXml) },
    ]);
    await expect(parseXlsxRows(await blobToArrayBuffer(entityBlob))).rejects.toThrow(
      'Arquivo .xlsx contém declarações XML não permitidas.'
    );
    expect(parseSpy).not.toHaveBeenCalled();

    parseSpy.mockRestore();
  });
});

describe('parseEquipmentImportFile & template export', () => {
  beforeEach(() => {
    writeXlsxFileMock.mockClear();
    toFileMock.mockClear();
  });

  it('rejects unsupported extensions and oversized files in parseEquipmentImportFile', async () => {
    const badExt = new File(['abc'], 'equipamentos.txt', { type: 'text/plain' });
    const badRes = await parseEquipmentImportFile(badExt);
    expect(badRes.items).toEqual([]);
    expect(badRes.errors[0].reason).toMatch(/\.xlsx|\.csv/i);

    const fakeOversized = {
      name: 'equipamentos.csv',
      size: MAX_IMPORT_FILE_BYTES + 1,
    } as File;
    const sizeRes = await parseEquipmentImportFile(fakeOversized);
    expect(sizeRes.items).toEqual([]);
    expect(sizeRes.errors[0].reason).toMatch(/5 MB/);
  });

  it('exports template xlsx with worker:false and illustrative non-sensitive rows', async () => {
    await exportEquipmentImportTemplateExcel();
    expect(writeXlsxFileMock).toHaveBeenCalledTimes(1);
    const [sheetData, sheetOpts, globalOpts] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<Array<{ value: string }>>,
      { sheet: string },
      { worker: boolean }
    ];
    expect(globalOpts).toEqual({ worker: false });
    expect(sheetOpts.sheet).toBe('Modelo Importação');
    expect(sheetData[0].map((c) => c.value)).toEqual([
      'Tipo',
      'Codigo',
      'Modelo',
      'WMAC',
      'Observacoes',
    ]);
    expect(sheetData).toHaveLength(3);
    expect(toFileMock).toHaveBeenCalledWith('Anglo_Modelo_Importacao_Equipamentos.xlsx');
  });
});
