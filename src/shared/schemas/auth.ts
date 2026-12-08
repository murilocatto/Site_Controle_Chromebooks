import { z } from 'zod';

export const staffRoleSchema = z.enum(['admin', 'operator']);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const MIN_LOGIN_PASSWORD_LENGTH = 8;
export const MIN_NEW_PASSWORD_LENGTH = 12;

const COMMON_WEAK_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  'password1234',
  'senha1234567',
  'qwerty123456',
  'anglopinda12',
  'anglopinda2026',
  'chromecontrol',
  'administrador',
  '000000000000',
  '111111111111',
  'aaaaaaaaaaaa',
]);

export function isCommonWeakPassword(password: string): boolean {
  const normalized = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized)) {
    return true;
  }
  // Reject trivial single-character repetition (e.g. "aaaaaaaaaaaa")
  if (normalized.length > 0 && new Set(normalized).size <= 2) {
    return true;
  }
  return false;
}

export const emailFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Informe um e-mail institucional válido.')
  .max(254, 'O e-mail excede o limite permitido.');

/**
 * Login / current password schema keeps 8-char floor so legacy staff accounts are not locked out.
 */
export const passwordFieldSchema = z
  .string()
  .min(MIN_LOGIN_PASSWORD_LENGTH, 'A senha deve ter pelo menos 8 caracteres.')
  .max(128, 'A senha excede o limite permitido.');

/**
 * New password policy (NIST SP 800-63B / Padrão-Ouro Anglo): minimum 12 chars, no composition rules, blocks common/trivial passwords.
 */
export const newPasswordFieldSchema = z
  .string()
  .min(
    MIN_NEW_PASSWORD_LENGTH,
    `A nova senha deve ter pelo menos ${MIN_NEW_PASSWORD_LENGTH} caracteres.`
  )
  .max(128, 'A senha excede o limite permitido.')
  .refine(
    (value) => !isCommonWeakPassword(value),
    'Esta senha é muito comum ou previsível. Escolha uma frase ou combinação mais segura.'
  );

export const loginInputSchema = z
  .object({
    email: emailFieldSchema,
    password: passwordFieldSchema,
  })
  .strict();

export type LoginInput = z.infer<typeof loginInputSchema>;

export const passwordResetRequestSchema = z
  .object({
    email: emailFieldSchema,
  })
  .strict();

export const newPasswordConfirmSchema = z
  .object({
    newPassword: newPasswordFieldSchema,
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'As senhas informadas não coincidem.',
  });

export const changePasswordInputSchema = z
  .object({
    currentPassword: passwordFieldSchema,
    newPassword: newPasswordFieldSchema,
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'As senhas informadas não coincidem.',
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ['newPassword'],
    message: 'A nova senha deve ser diferente da senha atual.',
  });

export const changeEmailInputSchema = z
  .object({
    currentPassword: passwordFieldSchema,
    newEmail: emailFieldSchema,
  })
  .strict();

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
