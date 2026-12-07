import { z } from 'zod';

export const MIN_EQUIPMENT_CODE = 1;
export const MAX_EQUIPMENT_CODE = 500;

export const EQUIPMENT_CODE_REGEX = /^(00[1-9]|0[1-9]\d|[1-4]\d{2}|500)$/;

export const equipmentTypeSchema = z.enum(['chromebook', 'charger']);
export const equipmentStatusSchema = z.enum([
  'available',
  'fixed_in_use',
  'reserve_in_use',
  'maintenance',
]);

export const equipmentCodeSchema = z
  .string()
  .trim()
  .regex(EQUIPMENT_CODE_REGEX, 'Etiqueta deve estar estritamente entre 001 e 500.');

/**
 * Parses a strictly positive integer between 1 and 500 (rejects negatives, decimals, and extra letters).
 */
export function parseStrictTagNumber(value: number | string): number | null {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < MIN_EQUIPMENT_CODE || value > MAX_EQUIPMENT_CODE) {
      return null;
    }
    return value;
  }

  const trimmed = value.trim();
  if (!/^\d{1,3}$/.test(trimmed)) {
    return null;
  }
  const num = Number.parseInt(trimmed, 10);
  if (num < MIN_EQUIPMENT_CODE || num > MAX_EQUIPMENT_CODE) {
    return null;
  }
  return num;
}

export function formatStrictCode3(value: number | string): string {
  const num = parseStrictTagNumber(value);
  if (num === null) return '';
  return String(num).padStart(3, '0');
}

export interface ParsedScannedTag {
  code: string;
  detectedType: z.infer<typeof equipmentTypeSchema> | null;
  valid: boolean;
}

/**
 * Anchored tag parser for QR codes and manual input.
 * Accepts: "012", "12", "CB-012", "CAR-500", "https://school.edu/v1/CB-012".
 * Rejects: "-5", "000", "501", "CB-12-X-34", arbitrary multi-number strings.
 */
export function parseScannedEquipmentTag(raw: string): ParsedScannedTag {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { code: '', detectedType: null, valid: false };
  }

  // Case 1: Pure digits 1..3 chars (no minus sign or extra symbols)
  if (/^\d{1,3}$/.test(trimmed)) {
    const code = formatStrictCode3(trimmed);
    return { code, detectedType: null, valid: Boolean(code) };
  }

  // Case 2: Anchored prefix tag (standalone or as last segment of a URL path)
  const candidate = trimmed.includes('/') ? trimmed.split('/').filter(Boolean).pop() ?? trimmed : trimmed;
  const cleanCandidate = candidate.split(/[?#]/)[0] ?? candidate;
  const prefixedMatch = cleanCandidate.match(/^(CB|CHROME|CAR|CHG)[-_\s]?(\d{1,3})$/i);

  if (prefixedMatch) {
    const prefix = prefixedMatch[1].toUpperCase();
    const detectedType: z.infer<typeof equipmentTypeSchema> =
      prefix === 'CAR' || prefix === 'CHG' ? 'charger' : 'chromebook';
    const code = formatStrictCode3(prefixedMatch[2]);
    return {
      code,
      detectedType,
      valid: Boolean(code),
    };
  }

  return { code: '', detectedType: null, valid: false };
}

export const createEquipmentInputSchema = z.object({
  type: equipmentTypeSchema,
  code: equipmentCodeSchema,
  model: z.string().trim().max(100, 'Modelo deve ter no máximo 100 caracteres.').default(''),
  serialNumber: z
    .string()
    .trim()
    .max(80, 'Número de série deve ter no máximo 80 caracteres.')
    .default(''),
  notes: z.string().trim().max(500, 'Observações devem ter no máximo 500 caracteres.').default(''),
});

export const batchCreateEquipmentsInputSchema = z
  .object({
    type: equipmentTypeSchema,
    startNum: z
      .number()
      .int('Código inicial deve ser inteiro.')
      .min(MIN_EQUIPMENT_CODE, 'Código inicial mínimo é 001.')
      .max(MAX_EQUIPMENT_CODE, 'Código inicial máximo é 500.'),
    endNum: z
      .number()
      .int('Código final deve ser inteiro.')
      .min(MIN_EQUIPMENT_CODE, 'Código final mínimo é 001.')
      .max(MAX_EQUIPMENT_CODE, 'Código final máximo é 500.'),
    model: z.string().trim().max(100, 'Modelo deve ter no máximo 100 caracteres.').default(''),
  })
  .refine((data) => data.startNum <= data.endNum, {
    message: 'O código inicial deve ser menor ou igual ao código final.',
    path: ['endNum'],
  });

export type CreateEquipmentInput = z.infer<typeof createEquipmentInputSchema>;
export type BatchCreateEquipmentsInput = z.infer<typeof batchCreateEquipmentsInputSchema>;
