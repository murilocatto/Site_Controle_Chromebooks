import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Equipment } from '../types';
import {
  buildClassGroups,
  exportByClassExcel,
  exportContractsBundlePdf,
  exportContractsBundleZip,
  exportContractsSummaryExcel,
  exportFixedDeliveryContractPdf,
  exportFixedReturnContractPdf,
  exportGeneralExcel,
  exportIndividualPdf,
  fitImageInBox,
  formatLocalDateStamp,
  preparePdfImage,
  resolveMediaForPdf,
  sanitizeSheetName,
  sanitizeSpreadsheetCell,
} from './reports';

const toFileMock = vi.fn().mockResolvedValue(undefined);
const writeXlsxFileMock = vi.fn(() => ({ toFile: toFileMock }));

vi.mock('write-excel-file/browser', () => ({
  default: writeXlsxFileMock,
}));

const pdfSaveMock = vi.fn();
const pdfTextMock = vi.fn();
const pdfAddImageMock = vi.fn();
const pdfAddPageMock = vi.fn();
const pdfOutputMock = vi.fn(() => new TextEncoder().encode('%PDF-1.4\n').buffer);
const autoTableMock = vi.fn();

vi.mock('jspdf-autotable', () => ({
  default: autoTableMock,
}));

vi.mock('jspdf', () => ({
  jsPDF: class MockJsPDF {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    setFillColor = vi.fn();
    rect = vi.fn();
    setTextColor = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    text = pdfTextMock;
    setDrawColor = vi.fn();
    roundedRect = vi.fn();
    splitTextToSize = vi.fn((t: string) => [t]);
    addImage = pdfAddImageMock;
    addPage = pdfAddPageMock;
    line = vi.fn();
    output = pdfOutputMock;
    save = pdfSaveMock;
  },
}));

function makeEquipment(overrides: Partial<Equipment> = {}): Equipment {
  return {
    id: 'CB-001',
    code: '001',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: 'SN-001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: 'asg-1',
    mode: 'fixed',
    equipmentId: 'CB-001',
    chargerId: 'CAR-001',
    borrowerName: 'Ana Clara Silva',
    ra: '12345',
    classOrSector: '9º Ano A',
    profile: 'student',
    photoDataUrl: null,
    signatureDataUrl: null,
    signatureTimestamp: null,
    notes: '',
    reason: 'fixed_kit',
    linkedFixedEquipmentId: null,
    deliveredAt: '2026-12-07T10:00:00.000Z',
    returnedAt: null,
    active: true,
    deliveredBy: 'TI Anglo',
    ...overrides,
  };
}

describe('sanitizeSpreadsheetCell', () => {
  it('prefixes Excel/CSV formula triggers with single quote', () => {
    expect(sanitizeSpreadsheetCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell('\t=1')).toBe("'\t=1");
    expect(sanitizeSpreadsheetCell('\r+1')).toBe("'\r+1");
    expect(sanitizeSpreadsheetCell('  =1+1')).toBe("'  =1+1");
  });

  it('strips XML-forbidden ASCII control chars including 0x7f DEL and handles nullish values', () => {
    expect(sanitizeSpreadsheetCell(null)).toBe('');
    expect(sanitizeSpreadsheetCell(undefined)).toBe('');
    expect(sanitizeSpreadsheetCell('Olá\x00Mundo\x07\x0B\x0C\x1F\x7F!')).toBe('OláMundo!');
  });

  it('keeps normal accented text and numbers intact', () => {
    expect(sanitizeSpreadsheetCell('João Pedro 9º Ano')).toBe('João Pedro 9º Ano');
    expect(sanitizeSpreadsheetCell(42)).toBe('42');
  });
});

describe('sanitizeSheetName', () => {
  it('strips invalid characters, trims border single quotes, and caps at 31 chars', () => {
    const used = new Set<string>();
    expect(sanitizeSheetName("'[Turma]/9º:*?\\A'", used)).toBe('Turma9ºA');
    expect(sanitizeSheetName('///???', used)).toBe('Sem Turma');
    const longName = sanitizeSheetName('12345678901234567890123456789012345', used);
    expect(longName.length).toBe(31);
  });

  it('deduplicates sheet names case-insensitively', () => {
    const used = new Set<string>();
    expect(sanitizeSheetName('9º Ano A', used)).toBe('9º Ano A');
    expect(sanitizeSheetName('9º ano a', used)).toBe('9º ano a (2)');
    expect(sanitizeSheetName('9º ANO A', used)).toBe('9º ANO A (3)');
    expect(used.size).toBe(3);
  });
});

describe('formatLocalDateStamp', () => {
  it('formats YYYY-MM-DD using local calendar fields without UTC shift', () => {
    const lateNightLocal = new Date(2026, 2, 5, 23, 55, 0);
    expect(formatLocalDateStamp(lateNightLocal)).toBe('2026-03-05');
  });
});

describe('fitImageInBox', () => {
  it('preserves aspect ratio and centers portrait, landscape, and square images', () => {
    expect(fitImageInBox(300, 600, 100, 100)).toEqual({
      xOffset: 25,
      yOffset: 0,
      width: 50,
      height: 100,
    });
    expect(fitImageInBox(600, 300, 100, 100)).toEqual({
      xOffset: 0,
      yOffset: 25,
      width: 100,
      height: 50,
    });
    expect(fitImageInBox(200, 200, 100, 50)).toEqual({
      xOffset: 25,
      yOffset: 0,
      width: 50,
      height: 50,
    });
  });

  it('handles zero, negative, or non-finite values safely', () => {
    expect(fitImageInBox(0, 100, 50, 40)).toEqual({
      xOffset: 0,
      yOffset: 0,
      width: 50,
      height: 40,
    });
    expect(fitImageInBox(100, 100, -10, 40)).toEqual({
      xOffset: 0,
      yOffset: 0,
      width: 0,
      height: 0,
    });
    expect(fitImageInBox(Number.NaN, 100, 50, 40)).toEqual({
      xOffset: 0,
      yOffset: 0,
      width: 50,
      height: 40,
    });
  });
});

describe('buildClassGroups', () => {
  it('preserves class names containing :: and separates homonyms with empty RA', () => {
    const equipments = [
      makeEquipment({ id: 'CB-001', code: '001', status: 'fixed_in_use' }),
      makeEquipment({ id: 'CB-002', code: '002', status: 'reserve_in_use' }),
    ];
    const assignments = [
      makeAssignment({
        id: 'a1',
        borrowerName: 'João Silva',
        ra: '',
        classOrSector: 'TI::Manutenção',
        equipmentId: 'CB-001',
        chargerId: 'CAR-001',
      }),
      makeAssignment({
        id: 'a2',
        borrowerName: 'João Silva',
        ra: '',
        classOrSector: 'TI::Manutenção',
        mode: 'reserve',
        equipmentId: 'CB-002',
        chargerId: 'CAR-002',
      }),
    ];

    const groups = buildClassGroups({ equipments, assignments, history: [] });
    expect(groups.has('TI::Manutenção')).toBe(true);
    const rows = groups.get('TI::Manutenção') ?? [];
    expect(rows).toHaveLength(2);
    expect(rows[0].chromeCodes).toBe('Fixo 001');
    expect(rows[1].chromeCodes).toBe('Reserva 002');
  });

  it('groups fixed + reserve via linkedFixedEquipmentId even when RA is empty', () => {
    const equipments = [
      makeEquipment({ id: 'CB-010', code: '010', status: 'maintenance' }),
      makeEquipment({ id: 'CB-099', code: '099', status: 'reserve_in_use' }),
    ];
    const assignments = [
      makeAssignment({
        id: 'fix-1',
        mode: 'fixed',
        equipmentId: 'CB-010',
        chargerId: 'CAR-010',
        borrowerName: 'Maria Souza',
        ra: '',
        classOrSector: '8º Ano B',
        signaturePath: 'assignments/11111111-1111-4111-8111-111111111111/signature.png',
      }),
      makeAssignment({
        id: 'res-1',
        mode: 'reserve',
        equipmentId: 'CB-099',
        chargerId: 'CAR-099',
        linkedFixedEquipmentId: 'CB-010',
        borrowerName: 'Maria Souza',
        ra: '',
        classOrSector: '8º Ano B',
      }),
    ];

    const groups = buildClassGroups({ equipments, assignments, history: [] });
    const rows = groups.get('8º Ano B') ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].chromeCodes).toBe('Fixo 010 / Reserva 099');
    expect(rows[0].chargerCode).toBe('010, 099');
    expect(rows[0].hasSignature).toBe(true);
    expect(rows[0].signaturePath).toBe(
      'assignments/11111111-1111-4111-8111-111111111111/signature.png'
    );
  });

  it('preserves all chromebooks and chargers when same person has multiple loans with RA', () => {
    const equipments = [
      makeEquipment({ id: 'CB-001', code: '001', status: 'fixed_in_use' }),
      makeEquipment({ id: 'CB-002', code: '002', status: 'reserve_in_use' }),
      makeEquipment({ id: 'CB-003', code: '003', status: 'reserve_in_use' }),
    ];
    const assignments = [
      makeAssignment({
        id: 'a1',
        mode: 'fixed',
        equipmentId: 'CB-001',
        chargerId: 'CAR-001',
        borrowerName: 'Pedro Henrique',
        ra: '99887',
        classOrSector: '1º EM',
      }),
      makeAssignment({
        id: 'a2',
        mode: 'reserve',
        equipmentId: 'CB-002',
        chargerId: 'CAR-002',
        borrowerName: 'Pedro Henrique',
        ra: '99887',
        classOrSector: '1º EM',
      }),
      makeAssignment({
        id: 'a3',
        mode: 'reserve',
        equipmentId: 'CB-003',
        chargerId: 'CAR-003',
        borrowerName: 'Pedro Henrique',
        ra: '99887',
        classOrSector: '1º EM',
      }),
    ];

    const groups = buildClassGroups({ equipments, assignments, history: [] });
    const rows = groups.get('1º EM') ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0].chromeCodes).toBe('Fixo 001 / Reserva 002 / Reserva 003');
    expect(rows[0].chargerCode).toBe('001, 002, 003');
  });
});

describe('Excel exports', () => {
  beforeEach(() => {
    writeXlsxFileMock.mockClear();
    toFileMock.mockClear();
  });

  it('exportGeneralExcel sanitizes formula injection cells and marks signaturePath as signed', async () => {
    const eq = makeEquipment({
      id: 'CB-001',
      code: '001',
      status: 'fixed_in_use',
      currentAssignmentId: 'asg-evil',
    });
    const asg = makeAssignment({
      id: 'asg-evil',
      borrowerName: '=1+1',
      classOrSector: '@SUM(A1)',
      signaturePath: 'assignments/11111111-1111-4111-8111-111111111111/signature.png',
      signatureTimestamp: '2026-12-07T14:30:00.000Z',
    });

    await exportGeneralExcel({
      equipments: [eq],
      assignments: [asg],
      history: [],
    });

    expect(writeXlsxFileMock).toHaveBeenCalledTimes(1);
    const [sheetData, sheetOptions, globalOptions] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<Array<{ value: string; type: unknown }>>,
      { sheet: string },
      { worker: boolean }
    ];
    expect(sheetOptions.sheet).toBe('Inventário Geral');
    expect(globalOptions).toEqual({ worker: false });
    expect(sheetData[1][3]).toEqual({ value: "'=1+1", type: String });
    expect(sheetData[1][4]).toEqual({ value: "'@SUM(A1)", type: String });
    expect(sheetData[1][6].value).toMatch(/^Assinado em /);
    expect(toFileMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Relatorio_Geral_\d{4}-\d{2}-\d{2}\.xlsx$/)
    );
  });

  it('exportByClassExcel passes sanitized multi-sheet payload with worker:false to writeXlsxFile', async () => {
    const equipments = [
      makeEquipment({ id: 'CB-001', code: '001', status: 'fixed_in_use' }),
      makeEquipment({ id: 'CB-002', code: '002', status: 'reserve_in_use' }),
    ];
    const assignments = [
      makeAssignment({
        id: 'a1',
        borrowerName: '+CMD()',
        classOrSector: '9º Ano [A]/Manhã',
        notes: '-2+3',
      }),
      makeAssignment({
        id: 'a2',
        equipmentId: 'CB-002',
        borrowerName: 'Lucas Lima',
        classOrSector: '9º ano [a]/manhã',
      }),
    ];

    await exportByClassExcel({ equipments, assignments, history: [] });

    expect(writeXlsxFileMock).toHaveBeenCalledTimes(1);
    const [sheets, globalOptions] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<{ sheet: string; data: Array<Array<{ value: string; type: unknown }>> }>,
      { worker: boolean }
    ];
    expect(globalOptions).toEqual({ worker: false });
    expect(sheets).toHaveLength(2);
    expect(sheets[0].sheet).toBe('9º Ano AManhã');
    expect(sheets[1].sheet).toBe('9º ano amanhã (2)');
    expect(sheets[0].data[3][1]).toEqual({ value: "'+CMD()", type: String });
    expect(sheets[0].data[3][6]).toEqual({ value: "'-2+3", type: String });
    expect(toFileMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Relatorio_Por_Turma_\d{4}-\d{2}-\d{2}\.xlsx$/)
    );
  });
});

describe('PDF media validation & sheet control chars', () => {
  it('strips ASCII control chars in sanitizeSheetName', () => {
    const used = new Set<string>();
    expect(sanitizeSheetName('9º\u0000\nAno\u0007 A', used)).toBe('9ºAno A');
  });

  it('rejects external URLs and non-image schemes in resolveMediaForPdf and preparePdfImage', async () => {
    expect(await resolveMediaForPdf('https://evil.example/img.png', null)).toBeNull();
    expect(await resolveMediaForPdf('javascript:alert(1)', null)).toBeNull();
    expect(await preparePdfImage('https://evil.example/img.png')).toBeNull();
    expect(await preparePdfImage('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
  });

  it('supports alphanumeric codes and sorts them naturally in exportGeneralExcel and buildClassGroups', async () => {
    const equipments = [
      makeEquipment({ id: 'CB-1024', code: '1024', status: 'available' }),
      makeEquipment({
        id: 'CB-NXH8YAL001',
        code: 'NXH8YAL001',
        status: 'fixed_in_use',
        currentAssignmentId: 'asg-alpha',
      }),
      makeEquipment({ id: 'CB-2', code: '2', status: 'available' }),
    ];
    const assignments = [
      makeAssignment({
        id: 'asg-alpha',
        equipmentId: 'CB-NXH8YAL001',
        chargerId: 'CAR-5CD2410KLM',
        borrowerName: 'Beatriz Alves',
        classOrSector: '2º EM',
      }),
    ];

    const groups = buildClassGroups({ equipments, assignments, history: [] });
    const rows = groups.get('2º EM') ?? [];
    expect(rows[0].chromeCodes).toBe('Fixo NXH8YAL001');
    expect(rows[0].chargerCode).toBe('5CD2410KLM');

    await exportGeneralExcel({ equipments, assignments, history: [] });
    const [sheetData] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<Array<{ value: string; type: unknown }>>,
    ];
    expect(sheetData[1][0].value).toBe('2');
    expect(sheetData[2][0].value).toBe('1024');
    expect(sheetData[3][0].value).toBe('NXH8YAL001');
  });

  it('generates official v2.0 Comodato & Return PDFs with full clauses, model, WMAC, original box, and 15-day review', async () => {
    pdfSaveMock.mockClear();
    pdfTextMock.mockClear();
    pdfAddImageMock.mockClear();
    pdfAddPageMock.mockClear();

    const equipments = [
      makeEquipment({
        id: 'CB-NXH8YAL001',
        code: 'NXH8YAL001',
        model: 'Acer C733',
        wmac: 'AA:BB:CC:11:22:33',
        status: 'fixed_in_use',
      }),
      makeEquipment({ id: 'CAR-CH10', code: 'CH10', type: 'charger', status: 'fixed_in_use' }),
    ];
    const asg = makeAssignment({
      id: 'asg-contract-1',
      equipmentId: 'CB-NXH8YAL001',
      chargerId: 'CAR-CH10',
      borrowerName: 'Ana Clara Silva',
      ra: '20260142',
      classOrSector: '9º Ano A',
      deliveryContractAccepted: true,
      deliveryContractVersion: 'v2.0',
      returnCondition: 'missing_charger',
      returnChargerReturned: false,
      returnBoxReturned: true,
      returnNotes: 'Carregador não devolvido no ato.',
      returnContractAccepted: true,
      returnContractVersion: 'v2.0',
      returnedAt: '2026-12-08T14:00:00.000Z',
    });

    await exportFixedDeliveryContractPdf(asg, { equipments, assignments: [asg], history: [] });
    expect(pdfSaveMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Termo_Entrega_Ana_Clara_Silva_\d{4}-\d{2}-\d{2}\.pdf$/)
    );
    const deliveryTexts = pdfTextMock.mock.calls.map((c) => String(c[0]));
    expect(deliveryTexts).toContain('TERMO DE COMODATO');
    expect(deliveryTexts).toContain(
      'Organização Gama Atividades Educacionais Ltda. | CNPJ 06.219.875/0001-65'
    );
    for (const heading of [
      '1. OBJETO',
      '2. DESTINAÇÃO ESPECÍFICA',
      '3. VIGÊNCIA',
      '4. ENTREGA',
      '5. OBRIGAÇÕES DO COMODATÁRIO',
      '6. RESPONSABILIDADE PELOS PREJUÍZOS',
      '7. FORO E FORMALIZAÇÃO',
    ]) {
      expect(deliveryTexts).toContain(heading);
    }
    expect(deliveryTexts.some((t) => t.includes('R$ 1.500,00'))).toBe(true);
    expect(deliveryTexts.some((t) => t.includes('SOMOS SISTEMAS DE ENSINO S/A'))).toBe(true);
    expect(
      deliveryTexts.some(
        (t) =>
          t.includes('Acer C733') &&
          t.includes('NXH8YAL001') &&
          t.includes('AA:BB:CC:11:22:33')
      )
    ).toBe(true);

    pdfSaveMock.mockClear();
    pdfTextMock.mockClear();

    await exportFixedReturnContractPdf(asg, { equipments, assignments: [asg], history: [] });
    expect(pdfSaveMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Termo_Devolucao_Ana_Clara_Silva_\d{4}-\d{2}-\d{2}\.pdf$/)
    );
    const returnTexts = pdfTextMock.mock.calls.map((c) => String(c[0]));
    expect(returnTexts).toContain('TERMO DE DEVOLUÇÃO DE CHROMEBOOK');
    expect(returnTexts.some((t) => t.includes('15 (quinze) dias úteis'))).toBe(true);
    expect(
      returnTexts.some((t) => t.includes('(X) Embalagem original (caixa de papelão)'))
    ).toBe(true);
    expect(returnTexts).toContain('Estado verificado: Sem carregador devolvido');
  });

  it('exports coordination batch PDF, ZIP archive, and contracts summary Excel', async () => {
    pdfSaveMock.mockClear();
    pdfTextMock.mockClear();
    pdfAddPageMock.mockClear();
    pdfOutputMock.mockClear();
    autoTableMock.mockClear();
    writeXlsxFileMock.mockClear();
    toFileMock.mockClear();

    const equipments = [
      makeEquipment({
        id: 'CB-101',
        code: '101',
        model: 'Lenovo 100e',
        wmac: '11:22:33:44:55:66',
        status: 'fixed_in_use',
      }),
      makeEquipment({
        id: 'CB-102',
        code: '102',
        model: 'Acer C733',
        wmac: 'AA:BB:CC:DD:EE:FF',
        status: 'available',
      }),
    ];
    const activeAsg = makeAssignment({
      id: 'asg-act',
      equipmentId: 'CB-101',
      chargerId: null,
      borrowerName: 'Bruno Costa',
      ra: '55110',
      classOrSector: '8º Ano B',
      active: true,
      returnedAt: null,
    });
    const returnedAsg = makeAssignment({
      id: 'asg-ret',
      equipmentId: 'CB-102',
      chargerId: null,
      borrowerName: 'Carla Mendes',
      ra: '55111',
      classOrSector: '9º Ano A',
      active: false,
      returnedAt: '2026-12-08T15:00:00.000Z',
      returnCondition: 'good',
      returnBoxReturned: true,
      returnContractAccepted: true,
      returnContractVersion: 'v2.0',
    });

    const ctx = { equipments, assignments: [activeAsg, returnedAsg], history: [] };

    // Should throw if filtering return-only on active-only assignments
    await expect(
      exportContractsBundlePdf([activeAsg], ctx, { bundleType: 'return' })
    ).rejects.toThrow('Nenhum contrato encontrado para o filtro selecionado.');

    // Consolidated PDF with both delivery & return
    await exportContractsBundlePdf([activeAsg, returnedAsg], ctx, {
      bundleType: 'both',
      filterLabel: 'Todos',
    });
    expect(autoTableMock).toHaveBeenCalledTimes(1);
    expect(pdfAddPageMock).toHaveBeenCalled();
    expect(pdfSaveMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Contratos_Coordenacao_\d{4}-\d{2}-\d{2}\.pdf$/)
    );

    // ZIP Bundle
    let capturedBlob: Blob | null = null;
    const createObjectURLSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation((obj: Blob | MediaSource) => {
        capturedBlob = obj as Blob;
        return 'blob:zip-test';
      });
    const revokeObjectURLSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const scheduledTimers: Array<() => void> = [];
    const setTimeoutSpy = vi
      .spyOn(window, 'setTimeout')
      .mockImplementation(((fn: TimerHandler) => {
        if (typeof fn === 'function') scheduledTimers.push(fn as () => void);
        return 1 as unknown as number;
      }) as typeof window.setTimeout);

    await exportContractsBundleZip([activeAsg, returnedAsg], ctx, {
      bundleType: 'both',
    });

    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(scheduledTimers.length).toBeGreaterThanOrEqual(1);
    scheduledTimers.forEach((fn) => fn());
    setTimeoutSpy.mockRestore();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:zip-test');
    expect(capturedBlob).not.toBeNull();
    const zipBuffer =
      typeof capturedBlob!.arrayBuffer === 'function'
        ? await capturedBlob!.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as ArrayBuffer);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(capturedBlob!);
          });
    const zipBytes = new Uint8Array(zipBuffer);
    const zipText = new TextDecoder('utf-8', { fatal: false }).decode(zipBytes);
    expect(zipText).toContain('PK\x03\x04');
    expect(zipText).toContain('Comodatos/Termo_Comodato_8_Ano_B_Bruno_Costa_101.pdf');
    expect(zipText).toContain('Comodatos/Termo_Comodato_9_Ano_A_Carla_Mendes_102.pdf');
    expect(zipText).toContain('Devolucoes/Termo_Devolucao_9_Ano_A_Carla_Mendes_102.pdf');

    createObjectURLSpy.mockRestore();
    revokeObjectURLSpy.mockRestore();
    clickSpy.mockRestore();

    // Summary Excel
    await exportContractsSummaryExcel([activeAsg, returnedAsg], ctx);
    expect(writeXlsxFileMock).toHaveBeenCalledTimes(1);
    const [sheets, globalOpts] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<{ sheet: string; data: Array<Array<{ value: string }>> }>,
      { worker: boolean }
    ];
    expect(globalOpts).toEqual({ worker: false });
    expect(sheets).toHaveLength(2);
    expect(sheets[0].sheet).toBe('Contratos de Comodato');
    expect(sheets[1].sheet).toBe('Devolucoes Registradas');
    expect(sheets[0].data).toHaveLength(3); // header + 2 fixed assignments
    expect(sheets[1].data).toHaveLength(2); // header + 1 returned assignment
    expect(toFileMock).toHaveBeenCalledWith(
      expect.stringMatching(/^Anglo_Contratos_Coordenacao_\d{4}-\d{2}-\d{2}\.xlsx$/)
    );
  });

  it('filters exportGeneralExcel by equipment status and includes Modelo, WMAC, Modalidade, Carregador, Status Termo', async () => {
    writeXlsxFileMock.mockClear();
    toFileMock.mockClear();

    const eq1 = makeEquipment({
      id: 'CB-001',
      code: '001',
      model: 'Lenovo 100e',
      wmac: 'AA:11:22:33:44:55',
      status: 'fixed_in_use',
      currentAssignmentId: 'asg-1',
    });
    const eq2 = makeEquipment({
      id: 'CB-002',
      code: '002',
      status: 'available',
    });
    const asg = makeAssignment({
      id: 'asg-1',
      equipmentId: 'CB-001',
      chargerId: 'CAR-001',
      deliveryContractAccepted: true,
      deliveryContractVersion: 'v2.0',
    });

    await exportGeneralExcel(
      { equipments: [eq1, eq2], assignments: [asg], history: [] },
      'fixed_in_use'
    );

    const [sheetData] = writeXlsxFileMock.mock.calls[0] as unknown as [
      Array<Array<{ value: string }>>
    ];
    expect(sheetData).toHaveLength(2); // header + 1 filtered row
    expect(sheetData[0][7].value).toBe('Modelo');
    expect(sheetData[0][8].value).toBe('WMAC');
    expect(sheetData[0][9].value).toBe('Modalidade');
    expect(sheetData[0][10].value).toBe('Carregador');
    expect(sheetData[0][11].value).toBe('Status Termo');
    expect(sheetData[1][7].value).toBe('Lenovo 100e');
    expect(sheetData[1][8].value).toBe('AA:11:22:33:44:55');
    expect(sheetData[1][9].value).toBe('Fixo');
    expect(sheetData[1][10].value).toBe('001');
    expect(sheetData[1][11].value).toBe('Aceito (v2.0)');
  });

  it('isolates returned assignment in exportIndividualPdf from newer active assignment of the same student', async () => {
    pdfSaveMock.mockClear();
    pdfTextMock.mockClear();
    autoTableMock.mockClear();

    const oldReturnedEq = makeEquipment({
      id: 'CB-OLD1',
      code: 'OLD1',
      status: 'available',
    });
    const newActiveEq = makeEquipment({
      id: 'CB-NEW2',
      code: 'NEW2',
      status: 'fixed_in_use',
      currentAssignmentId: 'asg-new-active',
    });
    const returnedAsg = makeAssignment({
      id: 'asg-old-returned',
      mode: 'fixed',
      equipmentId: 'CB-OLD1',
      chargerId: 'CAR-C10',
      borrowerName: 'João Pedro Lima',
      ra: '77777',
      active: false,
      returnedAt: '2026-12-05T14:00:00.000Z',
    });
    const newerActiveAsg = makeAssignment({
      id: 'asg-new-active',
      mode: 'reserve',
      equipmentId: 'CB-NEW2',
      chargerId: 'CAR-C99',
      borrowerName: 'João Pedro Lima',
      ra: '77777',
      active: true,
      returnedAt: null,
    });

    await exportIndividualPdf(
      {
        equipments: [oldReturnedEq, newActiveEq],
        assignments: [returnedAsg, newerActiveAsg],
        history: [],
      },
      returnedAsg
    );

    const renderedTexts = pdfTextMock.mock.calls.map((c) => String(c[0]));
    expect(renderedTexts.some((t) => t.includes('Chrome OLD1'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('Carregador Nº: C10'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('NEW2'))).toBe(false);
    expect(renderedTexts.some((t) => t.includes('C99'))).toBe(false);
  });
});
