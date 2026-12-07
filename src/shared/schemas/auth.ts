import { z } from 'zod';

export const staffRoleSchema = z.enum(['admin', 'operator']);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const loginInputSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Informe um e-mail institucional válido.'),
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres.')
    .max(128, 'A senha excede o limite permitido.'),
});

export type LoginInput = z.infer<typeof loginInputSchema>;

export const staffProfileRowSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  full_name: z.string().min(1),
  role: staffRoleSchema,
  active: z.boolean(),
});

export interface AuthenticatedStaffUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
}
