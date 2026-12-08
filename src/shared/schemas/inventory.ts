import { z } from 'zod';

export const MAX_EQUIPMENT_CODE_LENGTH = 40;
export const MAX_BATCH_CREATE_SIZE = 500;

export const EQUIPMENT_CODE_REGEX = /^[A-Z0-9][A-Z0-9._/ -]{0,39}$/;

export const equipmentTypeSchema = z.enum(['chromebook', 'charger']);
export const equipmentStatusSchema = z.enum([
  'available',
  'fixed_in_use',
  'reserve_in_use',
  'maintenance',
]);

/**
 * Normalizes an equipment code: converts to string, trims, collapses internal whitespace, and uppercases.
 */
export function normalizeEquipmentCode(raw: number | string): string {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return String(raw).trim().replace(/\s+/g, ' ').toUpperCase();
  }
  return String(raw ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Checks whether a value normalizes to a safe equipment code (1 to 40 safe alphanumeric chars).
 */
export function isValidEquipmentCode(raw: number | string): boolean {
  const norm = normalizeEquipmentCode(raw);
  return norm.length > 0 && !norm.includes('..') && EQUIPMENT_CODE_REGEX.test(norm);
}

export const equipmentCodeSchema = z
  .string()
  .transform((v) => normalizeEquipmentCode(v))
  .refine(
    (v) => isValidEquipmentCode(v),
    'Informe um código válido (letras, números, ponto, traço, barra ou espaço, até 40 caracteres).'
  );

/**
 * Parses a strictly positive integer (>= 1) for sequential batch creation (rejects zero, negatives, decimals, and letters).
 */
export function parseStrictTagNumber(value: number | string): number | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      return null;
    }
    return value;
  }

  const trimmed = value.trim();
  if (!/^\d{1,9}$/.test(trimmed)) {
    return null;
  }
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(num) || num < 1) {
    return null;
  }
  return num;
}

export interface ParsedScannedTag {
  code: string;
  detectedType: z.infer<typeof equipmentTypeSchema> | null;
  valid: boolean;
}

function hasUnsafeScanChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  if (/[<>]/.test(value)) return true;
  if (/javascript:/i.test(value)) return true;
  return false;
}

function hasDangerousLeadingChar(value: string): boolean {
  return /^[-=+@]/.test(value);
}

/**
 * Parser for QR codes, barcodes, and manual equipment code input.
 * Accepts free alphanumeric codes (e.g. "NXH8YAL001", "5CD2410KLM", "A1-B2/3", "1024"),
 * legacy prefixed tags ("CB-012", "CAR-500"), and HTTP/HTTPS URLs whose last path segment is a valid code.
 * Rejects empty strings, control chars, HTML brackets, javascript: URIs, and leading formula/sign chars (-, =, +, @).
 */
export function parseScannedEquipmentTag(raw: string): ParsedScannedTag {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || hasUnsafeScanChars(trimmed) || hasDangerousLeadingChar(trimmed)) {
    return { code: '', detectedType: null, valid: false };
  }

  let candidate = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const segments = url.pathname.split('/').filter(Boolean);
      const lastSegment = segments[segments.length - 1];
      if (!lastSegment) {
        return { code: '', detectedType: null, valid: false };
      }
      const cleanSegment = lastSegment.split(/[?#]/)[0] ?? lastSegment;
      try {
        candidate = decodeURIComponent(cleanSegment).trim();
      } catch {
        candidate = cleanSegment.trim();
      }
    } catch {
      return { code: '', detectedType: null, valid: false };
    }
  }

  if (!candidate || candidate.includes('..') || hasUnsafeScanChars(candidate) || hasDangerousLeadingChar(candidate)) {
    return { code: '', detectedType: null, valid: false };
  }

  const prefixedMatch = candidate.match(
    /^(CB|CHROME|CAR|CHG)[-_\s]+(00[1-9]|0[1-9]\d|[1-4]\d{2}|500)$/i
  );

  if (prefixedMatch) {
    const prefix = prefixedMatch[1].toUpperCase();
    const detectedType: z.infer<typeof equipmentTypeSchema> =
      prefix === 'CAR' || prefix === 'CHG' ? 'charger' : 'chromebook';
    const code = normalizeEquipmentCode(prefixedMatch[2]);
    return {
      code,
      detectedType,
      valid: isValidEquipmentCode(code),
    };
  }

  const normalized = normalizeEquipmentCode(candidate);
  if (isValidEquipmentCode(normalized)) {
    return {
      code: normalized,
      detectedType: null,
      valid: true,
    };
  }

  return { code: '', detectedType: null, valid: false };
}

export const wmacSchema = z
  .string()
  .trim()
  .toUpperCase()
  .max(40, 'Endereço MAC (WMAC) deve ter no máximo 40 caracteres.')
  .refine(
    (v) => v === '' || (!v.includes('..') && /^[A-Z0-9][A-Z0-9:._ -]{0,39}$/.test(v)),
    'Informe um WMAC válido (letras, números, dois-pontos ou traço).'
  );

/**
 * Strips disallowed ASCII control characters ([\x00-\x08\x0B\x0C\x0E-\x1F\x7F]) while preserving tabs and newlines.
 */
export function stripAsciiControlChars(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += s[i];
  }
  return out;
}

const sanitizedEquipmentModelSchema = z
  .string()
  .transform(stripAsciiControlChars)
  .transform((v) => v.trim())
  .refine((v) => v.length <= 100, 'Modelo deve ter no máximo 100 caracteres.')
  .default('');

const sanitizedEquipmentNotesSchema = z
  .string()
  .transform(stripAsciiControlChars)
  .transform((v) => v.trim())
  .refine((v) => v.length <= 500, 'Observações devem ter no máximo 500 caracteres.')
  .default('');

export const createEquipmentInputSchema = z
  .object({
    type: equipmentTypeSchema,
    code: equipmentCodeSchema,
    model: sanitizedEquipmentModelSchema,
    serialNumber: z
      .string()
      .trim()
      .max(80, 'Número de série deve ter no máximo 80 caracteres.')
      .default(''),
    wmac: wmacSchema.default(''),
    notes: sanitizedEquipmentNotesSchema,
  })
  .strict();

export const updateEquipmentDetailsInputSchema = z
  .object({
    equipmentId: z.string().uuid('Identificador de equipamento inválido.'),
    model: sanitizedEquipmentModelSchema,
    wmac: wmacSchema.default(''),
    notes: sanitizedEquipmentNotesSchema,
    expectedVersion: z.number().int().min(1).nullable().optional(),
  })
  .strict();

export const batchCreateEquipmentsInputSchema = z
  .object({
    type: equipmentTypeSchema,
    startNum: z
      .number()
      .int('Código inicial deve ser inteiro.')
      .min(1, 'Código inicial deve ser um inteiro positivo (mínimo 1).'),
    endNum: z
      .number()
      .int('Código final deve ser inteiro.')
      .min(1, 'Código final deve ser um inteiro positivo (mínimo 1).'),
    model: z.string().trim().max(100, 'Modelo deve ter no máximo 100 caracteres.').default(''),
  })
  .strict()
  .refine((data) => data.startNum <= data.endNum, {
    message: 'O código inicial deve ser menor ou igual ao código final.',
    path: ['endNum'],
  })
  .refine((data) => data.endNum - data.startNum + 1 <= MAX_BATCH_CREATE_SIZE, {
    message: 'Cada lote pode gerar no máximo 500 equipamentos por vez.',
    path: ['endNum'],
  });

export type CreateEquipmentInput = z.input<typeof createEquipmentInputSchema>;
export type UpdateEquipmentDetailsInput = z.input<typeof updateEquipmentDetailsInputSchema>;
export type BatchCreateEquipmentsInput = z.infer<typeof batchCreateEquipmentsInputSchema>;
