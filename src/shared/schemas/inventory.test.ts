import { describe, expect, it } from 'vitest';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  formatStrictCode3,
  parseScannedEquipmentTag,
  parseStrictTagNumber,
} from './inventory';

describe('inventory strict 001..500 schemas and parsers', () => {
  it('accepts valid tag numbers between 1 and 500 and rejects out-of-range or malformed values', () => {
    expect(parseStrictTagNumber(1)).toBe(1);
    expect(parseStrictTagNumber('001')).toBe(1);
    expect(parseStrictTagNumber(500)).toBe(500);
    expect(formatStrictCode3(12)).toBe('012');

    expect(parseStrictTagNumber(0)).toBeNull();
    expect(parseStrictTagNumber('000')).toBeNull();
    expect(parseStrictTagNumber(501)).toBeNull();
    expect(parseStrictTagNumber('-5')).toBeNull();
    expect(parseStrictTagNumber('12a34')).toBeNull();
    expect(parseStrictTagNumber(12.5)).toBeNull();
    expect(formatStrictCode3('-5')).toBe('');
    expect(formatStrictCode3('501')).toBe('');
  });

  it('parses anchored QR tags including URLs without mixing version digits', () => {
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
    expect(parseScannedEquipmentTag('https://anglo.edu.br/v1/CB-012?src=qr')).toEqual({
      code: '012',
      detectedType: 'chromebook',
      valid: true,
    });
    expect(parseScannedEquipmentTag('007')).toEqual({
      code: '007',
      detectedType: null,
      valid: true,
    });
  });

  it('rejects negative, out-of-range, and multi-number QR strings', () => {
    expect(parseScannedEquipmentTag('-5').valid).toBe(false);
    expect(parseScannedEquipmentTag('CB-000').valid).toBe(false);
    expect(parseScannedEquipmentTag('CB-501').valid).toBe(false);
    expect(parseScannedEquipmentTag('CB-12-X-34').valid).toBe(false);
    expect(parseScannedEquipmentTag('https://anglo.edu.br/v1/not-a-tag').valid).toBe(false);
  });

  it('enforces 001..500 on single and batch creation Zod schemas', () => {
    expect(
      createEquipmentInputSchema.safeParse({ type: 'chromebook', code: '001' }).success
    ).toBe(true);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'chromebook', code: '501' }).success
    ).toBe(false);
    expect(
      createEquipmentInputSchema.safeParse({ type: 'charger', code: '000' }).success
    ).toBe(false);

    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 1,
        endNum: 500,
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
        startNum: 20,
        endNum: 10,
        model: '',
      }).success
    ).toBe(false);
  });
});
