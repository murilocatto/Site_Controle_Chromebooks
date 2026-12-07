import { z } from 'zod';

export const staffRoleSchema = z.enum(['admin', 'operator']);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const emailFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Informe um e-mail institucional válido.')
  .max(254, 'O e-mail excede o limite permitido.');

export const passwordFieldSchema = z
  .string()
  .min(8, 'A senha deve ter pelo menos 8 caracteres.')
  .max(128, 'A senha excede o limite permitido.');

export const loginInputSchema = z.object({
  email: emailFieldSchema,
  password: passwordFieldSchema,
});

export type LoginInput = z.infer<typeof loginInputSchema>;

export const passwordResetRequestSchema = z.object({
  email: emailFieldSchema,
});

export const newPasswordConfirmSchema = z
  .object({
    newPassword: passwordFieldSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'As senhas informadas não coincidem.',
  });

export const changePasswordInputSchema = z
  .object({
    currentPassword: passwordFieldSchema,
    newPassword: passwordFieldSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'As senhas informadas não coincidem.',
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ['newPassword'],
    message: 'A nova senha deve ser diferente da senha atual.',
  });

export const changeEmailInputSchema = z.object({
  currentPassword: passwordFieldSchema,
  newEmail: emailFieldSchema,
});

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
