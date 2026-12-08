import { z } from 'zod';
import {
  equipmentCodeSchema,
  isValidEquipmentCode,
  normalizeEquipmentCode,
} from './inventory';

export const CUSTODY_MEDIA_PATH_REGEX =
  /^assignments\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(photo|signature)\.(jpg|png|webp)$/;

export const uuidSchema = z.string().uuid('Identificador UUID inválido.');

export const custodyMediaPathSchema = z
  .string()
  .regex(
    CUSTODY_MEDIA_PATH_REGEX,
    'Caminho de mídia inválido. Permitido apenas assignments/<uuid>/(photo|signature).(jpg|png|webp).'
  );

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
    photoDataUrl: z.string().nullable().optional(),
    signatureDataUrl: z.string().nullable().optional(),
    signatureTimestamp: z.string().nullable().optional(),
    clientMutationId: uuidSchema.nullable().optional(),
    expectedEquipmentVersion: z.number().int().min(1).nullable().optional(),
    expectedChargerVersion: z.number().int().min(1).nullable().optional(),
  })
  .superRefine((data, ctx) => {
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

export const updateAssignmentInputSchema = z.object({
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
  photoDataUrl: z.string().nullable().optional(),
  signatureDataUrl: z.string().nullable().optional(),
  signatureTimestamp: z.string().nullable().optional(),
  expectedVersion: z.number().int().min(1).nullable().optional(),
});

export type DeliverEquipmentInput = z.input<typeof deliverEquipmentInputSchema>;
export type ParsedDeliverEquipmentInput = z.infer<typeof deliverEquipmentInputSchema>;
export type UpdateAssignmentInput = z.input<typeof updateAssignmentInputSchema>;
export type ParsedUpdateAssignmentInput = z.infer<typeof updateAssignmentInputSchema>;
