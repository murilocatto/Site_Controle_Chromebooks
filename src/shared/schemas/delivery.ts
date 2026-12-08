import { z } from 'zod';
import {
  equipmentCodeSchema,
  isValidEquipmentCode,
  normalizeEquipmentCode,
} from './inventory';

export const CUSTODY_MEDIA_PATH_REGEX =
  /^assignments\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(photo|signature|return_signature)\.(jpg|png|webp)$/;

export const SAFE_CUSTODY_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export const MAX_CUSTODY_DATA_URL_CHARS = 7_000_000;

export const safeCustodyDataUrlSchema = z
  .string()
  .max(MAX_CUSTODY_DATA_URL_CHARS, 'Arquivo de mídia excede o limite máximo de 5 MB.')
  .regex(
    SAFE_CUSTODY_DATA_URL_REGEX,
    'Formato de imagem inválido. Permitido apenas JPEG, PNG ou WebP em base64.'
  );

export const uuidSchema = z.string().uuid('Identificador UUID inválido.');

export const custodyMediaPathSchema = z
  .string()
  .regex(
    CUSTODY_MEDIA_PATH_REGEX,
    'Caminho de mídia inválido. Permitido apenas assignments/<uuid>/(photo|signature|return_signature).(jpg|png|webp).'
  );

export const returnConditionSchema = z.enum([
  '',
  'good',
  'damaged',
  'missing_charger',
  'damaged_and_missing_charger',
]);

export const assignmentModeSchema = z.enum(['fixed', 'reserve']);
export const loanReasonSchema = z.enum([
  'fixed_kit',
  'fixed_broken',
  'forgot_home',
  'class_single',
]);
export const deliveryProfileTypeSchema = z.enum(['student', 'teacher', 'staff', '']);

const optionalEquipmentCodeSchema = z
  .string()
  .transform((val) => normalizeEquipmentCode(val))
  .refine((val) => val === '' || isValidEquipmentCode(val), {
    message:
      'Informe um código válido (letras, números, ponto, traço, barra ou espaço, até 40 caracteres).',
  })
  .nullable()
  .optional();

export const maintenanceNoteSchema = z
  .string()
  .trim()
  .max(500, 'Observação de manutenção deve ter no máximo 500 caracteres.')
  .default('');

export const deliverEquipmentInputSchema = z
  .object({
    mode: assignmentModeSchema,
    equipmentCode: equipmentCodeSchema,
    chargerCode: optionalEquipmentCodeSchema,
    borrowerName: z
      .string()
      .trim()
      .min(2, 'Nome do solicitante deve ter pelo menos 2 caracteres.')
      .max(120, 'Nome do solicitante deve ter no máximo 120 caracteres.'),
    ra: z.string().trim().max(40, 'RA deve ter no máximo 40 caracteres.').optional().default(''),
    classOrSector: z
      .string()
      .trim()
      .max(80, 'Turma/Setor deve ter no máximo 80 caracteres.')
      .optional()
      .default(''),
    profileType: deliveryProfileTypeSchema.optional().default(''),
    reason: loanReasonSchema.optional().default('class_single'),
    linkedFixedCode: optionalEquipmentCodeSchema,
    notes: z
      .string()
      .trim()
      .max(500, 'Observações devem ter no máximo 500 caracteres.')
      .optional()
      .default(''),
    photoPath: custodyMediaPathSchema.nullable().optional(),
    signaturePath: custodyMediaPathSchema.nullable().optional(),
    photoDataUrl: safeCustodyDataUrlSchema.nullable().optional(),
    signatureDataUrl: safeCustodyDataUrlSchema.nullable().optional(),
    signatureTimestamp: z.string().nullable().optional(),
    clientMutationId: uuidSchema.nullable().optional(),
    expectedEquipmentVersion: z.number().int().min(1).nullable().optional(),
    expectedChargerVersion: z.number().int().min(1).nullable().optional(),
    deliveryContractAccepted: z.boolean().optional().default(false),
    deliveryContractVersion: z
      .string()
      .trim()
      .max(20, 'Versão do termo de entrega deve ter no máximo 20 caracteres.')
      .optional()
      .default(''),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.mode === 'fixed') {
      if (data.deliveryContractAccepted !== true) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryContractAccepted'],
          message: 'Confirme a ciência do Termo de Entrega para registrar o Kit Fixo.',
        });
      }
      if (data.deliveryContractVersion.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['deliveryContractVersion'],
          message: 'Versão do Termo de Entrega é obrigatória para Kits Fixos.',
        });
      }
    }

    if (data.mode === 'reserve' && data.reason === 'fixed_broken') {
      const linked = (data.linkedFixedCode ?? '').trim();
      if (!linked) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['linkedFixedCode'],
          message:
            'Informe o código do Chromebook Fixo que entrará em manutenção.',
        });
        return;
      }
      if (linked === data.equipmentCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['linkedFixedCode'],
          message:
            'O Chromebook Reserva não pode ter o mesmo código do Chromebook Fixo.',
        });
      }
    }
  });

export const updateAssignmentInputSchema = z
  .object({
    assignmentId: uuidSchema,
    borrowerName: z
      .string()
      .trim()
      .min(2, 'Nome do solicitante deve ter pelo menos 2 caracteres.')
      .max(120, 'Nome do solicitante deve ter no máximo 120 caracteres.'),
    ra: z.string().trim().max(40, 'RA deve ter no máximo 40 caracteres.').optional().default(''),
    classOrSector: z
      .string()
      .trim()
      .max(80, 'Turma/Setor deve ter no máximo 80 caracteres.')
      .optional()
      .default(''),
    profileType: deliveryProfileTypeSchema.optional().default(''),
    chargerCode: optionalEquipmentCodeSchema,
    notes: z
      .string()
      .trim()
      .max(500, 'Observações devem ter no máximo 500 caracteres.')
      .optional()
      .default(''),
    photoPath: custodyMediaPathSchema.nullable().optional(),
    signaturePath: custodyMediaPathSchema.nullable().optional(),
    photoDataUrl: safeCustodyDataUrlSchema.nullable().optional(),
    signatureDataUrl: safeCustodyDataUrlSchema.nullable().optional(),
    signatureTimestamp: z.string().nullable().optional(),
    expectedVersion: z.number().int().min(1).nullable().optional(),
  })
  .strict();

export const returnEquipmentInputSchema = z
  .object({
    equipmentId: uuidSchema,
    mode: assignmentModeSchema.optional(),
    restoreFixed: z.boolean().optional().default(true),
    expectedVersion: z.number().int().min(1).nullable().optional(),
    returnCondition: returnConditionSchema.optional().default(''),
    returnChargerReturned: z.boolean().nullable().optional().default(null),
    returnBoxReturned: z.boolean().nullable().optional().default(null),
    returnNotes: z
      .string()
      .trim()
      .max(500, 'Observações de devolução devem ter no máximo 500 caracteres.')
      .optional()
      .default(''),
    returnContractAccepted: z.boolean().optional().default(false),
    returnContractVersion: z
      .string()
      .trim()
      .max(20, 'Versão do termo de devolução deve ter no máximo 20 caracteres.')
      .optional()
      .default(''),
    returnSignaturePath: custodyMediaPathSchema.nullable().optional(),
    returnSignatureDataUrl: safeCustodyDataUrlSchema.nullable().optional(),
    returnSignatureTimestamp: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.mode === 'fixed') {
      if (data.returnContractAccepted !== true) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['returnContractAccepted'],
          message: 'Confirme o Termo de Devolução para encerrar um Chromebook Fixo.',
        });
      }
      if (data.returnContractVersion.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['returnContractVersion'],
          message: 'Versão do Termo de Devolução é obrigatória para Chromebooks Fixos.',
        });
      }
      if (data.returnCondition === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['returnCondition'],
          message: 'Informe a condição física do equipamento na devolução.',
        });
      }
    }
  });

export type DeliverEquipmentInput = z.input<typeof deliverEquipmentInputSchema>;
export type ParsedDeliverEquipmentInput = z.infer<typeof deliverEquipmentInputSchema>;
export type UpdateAssignmentInput = z.input<typeof updateAssignmentInputSchema>;
export type ParsedUpdateAssignmentInput = z.infer<typeof updateAssignmentInputSchema>;
export type ReturnEquipmentInput = z.input<typeof returnEquipmentInputSchema>;
export type ParsedReturnEquipmentInput = z.infer<typeof returnEquipmentInputSchema>;
