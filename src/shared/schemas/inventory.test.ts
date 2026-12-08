import { describe, expect, it } from 'vitest';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  isValidEquipmentCode,
  normalizeEquipmentCode,
  parseScannedEquipmentTag,
  parseStrictTagNumber,
  stripAsciiControlChars,
  updateEquipmentDetailsInputSchema,
} from './inventory';

describe('inventory free alphanumeric code schemas and parsers', () => {
  it('normalizes and validates safe alphanumeric codes up to 40 chars', () => {
    expect(normalizeEquipmentCode('  nxh8  yal001  ')).toBe('NXH8 YAL001');
    expect(normalizeEquipmentCode('a1-b2/3.4')).toBe('A1-B2/3.4');
    expect(isValidEquipmentCode('NXH8YAL001')).toBe(true);
    expect(isValidEquipmentCode('5CD2410KLM')).toBe(true);
    expect(isValidEquipmentCode('A1-B2/3')).toBe(true);
    expect(isValidEquipmentCode('1024')).toBe(true);
    expect(isValidEquipmentCode('A'.repeat(40))).toBe(true);

    expect(isValidEquipmentCode('')).toBe(false);
    expect(isValidEquipmentCode('   ')).toBe(false);
    expect(isValidEquipmentCode('-5')).toBe(false);
    expect(isValidEquipmentCode('=SUM(1)')).toBe(false);
    expect(isValidEquipmentCode('+123')).toBe(false);
    expect(isValidEquipmentCode('@CMD')).toBe(false);
    expect(isValidEquipmentCode('A'.repeat(41))).toBe(false);
    expect(isValidEquipmentCode('BAD<TAG>')).toBe(false);
    expect(isValidEquipmentCode('A/../B')).toBe(false);
    expect(isValidEquipmentCode('CB..01')).toBe(false);
  });

  it('parses positive batch tag numbers without 500 ceiling and rejects invalid integers', () => {
    expect(parseStrictTagNumber(1)).toBe(1);
    expect(parseStrictTagNumber('001')).toBe(1);
    expect(parseStrictTagNumber(500)).toBe(500);
    expect(parseStrictTagNumber(1024)).toBe(1024);
    expect(parseStrictTagNumber('2500')).toBe(2500);

    expect(parseStrictTagNumber(0)).toBeNull();
    expect(parseStrictTagNumber('000')).toBeNull();
    expect(parseStrictTagNumber(-5)).toBeNull();
    expect(parseStrictTagNumber('-5')).toBeNull();
    expect(parseStrictTagNumber('12a34')).toBeNull();
    expect(parseStrictTagNumber(12.5)).toBeNull();
  });

  it('parses free alphanumeric barcodes, legacy prefixed tags, and safe URLs', () => {
    expect(parseScannedEquipmentTag('NXH8YAL001')).toEqual({
      code: 'NXH8YAL001',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('5cd2410klm')).toEqual({
      code: '5CD2410KLM',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('A1-B2/3')).toEqual({
      code: 'A1-B2/3',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('1024')).toEqual({
      code: '1024',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('CB12345')).toEqual({
      code: 'CB12345',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('CB-012')).toEqual({
      code: '012',
      detectedType: 'chromebook',
      valid: true,
    });
    expect(parseScannedEquipmentTag('CAR-500')).toEqual({
      code: '500',
      detectedType: 'charger',
      valid: true,
    });
    expect(parseScannedEquipmentTag('CB-LAB1')).toEqual({
      code: 'CB-LAB1',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('CB-2026')).toEqual({
      code: 'CB-2026',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('CAR-45W')).toEqual({
      code: 'CAR-45W',
      detectedType: null,
      valid: true,
    });
    expect(parseScannedEquipmentTag('https://anglo.edu.br/v1/CB-012?src=qr')).toEqual({
      code: '012',
      detectedType: 'chromebook',
      valid: true,
    });
    expect(parseScannedEquipmentTag('https://anglo.edu.br/v1/NXH8YAL001?src=qr')).toEqual({
      code: 'NXH8YAL001',
      detectedType: null,
      valid: true,
    });
  });

  it('rejects empty, control chars, formula-leading, XSS, and >40 char scanned strings', () => {
    expect(parseScannedEquipmentTag('').valid).toBe(false);
    expect(parseScannedEquipmentTag('-5').valid).toBe(false);
    expect(parseScannedEquipmentTag('=SUM(1)').valid).toBe(false);
    expect(parseScannedEquipmentTag('+CMD()').valid).toBe(false);
    expect(parseScannedEquipmentTag('@SUM(A1)').valid).toBe(false);
    expect(parseScannedEquipmentTag('javascript:alert(1)').valid).toBe(false);
    expect(parseScannedEquipmentTag('<script>').valid).toBe(false);
    expect(parseScannedEquipmentTag('A\x00B').valid).toBe(false);
    expect(parseScannedEquipmentTag('A'.repeat(41)).valid).toBe(false);
    expect(parseScannedEquipmentTag('A/../B').valid).toBe(false);
    expect(parseScannedEquipmentTag('https://anglo.edu.br/v1/A%2F..%2FB').valid).toBe(false);
    expect(parseScannedEquipmentTag('https://anglo.edu.br/').valid).toBe(false);
  });

  it('validates single creation and batch cap (500 items per batch without value ceiling)', () => {
    const okSingle = createEquipmentInputSchema.safeParse({
      type: 'chromebook',
      code: '  nxh8yal001 ',
      wmac: ' aa:bb:cc:dd:ee:ff ',
    });
    expect(okSingle.success).toBe(true);
    if (okSingle.success) {
      expect(okSingle.data.code).toBe('NXH8YAL001');
      expect(okSingle.data.wmac).toBe('AA:BB:CC:DD:EE:FF');
    }

    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: 'A'.repeat(41),
      }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: '<script>',
      }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: '-BAD',
      }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: '=CMD',
      }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: 'AA..BB',
      }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({
        type: 'chromebook',
        code: '1024',
        wmac: 'AA:BB:CC:11:22:33',
      }).success
    ).toBe(true);

    expect(
      createEquipmentInputSchema.safeParse({ type: 'chromebook', code: '1024' }).success
    ).toBe(true);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'chromebook', code: '' }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'charger', code: '-5' }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'charger', code: '=SUM(1)' }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'chromebook', code: 'A'.repeat(41) }).success
    ).toBe(false);

    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 501,
        endNum: 1000,
        model: 'Lenovo',
      }).success
    ).toBe(true);
    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 1,
        endNum: 501,
        model: '',
      }).success
    ).toBe(false);
    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 0,
        endNum: 10,
        model: '',
      }).success
    ).toBe(false);
    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 20,
        endNum: 10,
        model: '',
      }).success
    ).toBe(false);
  });

  it('strips ASCII control chars from model and notes in create and update schemas', () => {
    expect(stripAsciiControlChars('A\x00B\x08C\tD\nE\x0BF\x0CG\rH\x1FI\x7FJ')).toBe(
      'ABC\tD\nEFG\rHIJ'
    );

    const created = createEquipmentInputSchema.safeParse({
      type: 'chromebook',
      code: 'NXH8YAL001',
      model: '  \x00Acer\x07 C733\x1F  ',
      notes: '\x00Linha 1\nLinha 2\x7F',
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.data.model).toBe('Acer C733');
      expect(created.data.notes).toBe('Linha 1\nLinha 2');
    }

    const updated = updateEquipmentDetailsInputSchema.safeParse({
      equipmentId: '11111111-1111-4111-8111-111111111111',
      model: 'Lenovo\x0B 100e\x0C',
      wmac: 'AA:BB:CC:11:22:33',
      notes: '  Sem\x01 avaria\tconfirmada\x1B  ',
    });
    expect(updated.success).toBe(true);
    if (updated.success) {
      expect(updated.data.model).toBe('Lenovo 100e');
      expect(updated.data.notes).toBe('Sem avaria\tconfirmada');
    }
  });
});
