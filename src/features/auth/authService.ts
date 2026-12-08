import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AuthenticatedStaffUser,
  changeEmailInputSchema,
  changePasswordInputSchema,
  loginInputSchema,
  newPasswordConfirmSchema,
  passwordResetRequestSchema,
  staffProfileRowSchema,
} from '../../shared/schemas/auth';
import { clearLegacyLocalSession, clearLocalCacheOnLogout } from '../../db/storage';
import { logSecurityEvent } from '../../shared/security/securityLogger';
import { clearSignedUrlCache } from '../deliveries/custodyMediaService';
import { clearSyncQueue } from '../sync/syncQueue';

export interface LoginResult {
  ok: boolean;
  user?: AuthenticatedStaffUser;
  error?: string;
  retryAfterSeconds?: number;
}

export interface AuthActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  retryAfterSeconds?: number;
}

export interface AuthCallbackInfo {
  isRecovery: boolean;
  isEmailChange: boolean;
  isUnsupportedType: boolean;
  errorMessage: string | null;
  hasAuthParams: boolean;
}

const DEFAULT_MAX_ATTEMPTS_BEFORE_LOCK = 3;
const DEFAULT_BASE_LOCK_SECONDS = 15;
const DEFAULT_RATE_LIMIT_STORAGE_KEY = 'anglo_login_rate_limit';
export const PENDING_RECOVERY_STORAGE_KEY = 'anglo_pending_recovery';
const UNAVAILABLE_AUTH_ERROR =
  'Autenticação indisponível: configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env local.';

const AUTH_URL_PARAM_KEYS = [
  'access_token',
  'refresh_token',
  'type',
  'code',
  'error',
  'error_code',
  'error_description',
  'token_hash',
  'expires_in',
  'expires_at',
  'token_type',
] as const;

interface PersistedRateLimitState {
  failedAttempts: number;
  lockedUntilMs: number;
}

export class LoginRateLimiter {
  private failedAttempts = 0;
  private lockedUntilMs = 0;
  private readonly persist: boolean;
  private readonly storageKey: string;
  private readonly maxAttempts: number;
  private readonly baseLockSeconds: number;

  constructor(options?: {
    persist?: boolean;
    storageKey?: string;
    maxAttempts?: number;
    baseLockSeconds?: number;
  }) {
    this.persist = options?.persist ?? true;
    this.storageKey = options?.storageKey ?? DEFAULT_RATE_LIMIT_STORAGE_KEY;
    this.maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS_BEFORE_LOCK;
    this.baseLockSeconds = options?.baseLockSeconds ?? DEFAULT_BASE_LOCK_SECONDS;
    this.hydrate();
  }

  private hydrate(): void {
    if (!this.persist) return;
    try {
      const raw = sessionStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedRateLimitState>;
      if (typeof parsed.failedAttempts === 'number' && parsed.failedAttempts >= 0) {
        this.failedAttempts = parsed.failedAttempts;
      }
      if (typeof parsed.lockedUntilMs === 'number' && parsed.lockedUntilMs >= 0) {
        this.lockedUntilMs = parsed.lockedUntilMs;
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  private save(): void {
    if (!this.persist) return;
    try {
      const payload: PersistedRateLimitState = {
        failedAttempts: this.failedAttempts,
        lockedUntilMs: this.lockedUntilMs,
      };
      sessionStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
  }

  getRemainingLockSeconds(nowMs = Date.now()): number {
    if (nowMs >= this.lockedUntilMs) return 0;
    return Math.ceil((this.lockedUntilMs - nowMs) / 1000);
  }

  recordFailure(nowMs = Date.now()): number {
    this.failedAttempts += 1;
    let lockSeconds = 0;
    if (this.failedAttempts >= this.maxAttempts) {
      const exponent = Math.min(this.failedAttempts - this.maxAttempts, 4);
      lockSeconds = this.baseLockSeconds * 2 ** exponent;
      this.lockedUntilMs = nowMs + lockSeconds * 1000;
    }
    this.save();
    return lockSeconds;
  }

  reset(): void {
    this.failedAttempts = 0;
    this.lockedUntilMs = 0;
    if (!this.persist) return;
    try {
      sessionStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors
    }
  }
}

export class TransientAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientAuthError';
  }
}

function parseQueryString(raw: string, prefix: '?' | '#'): URLSearchParams {
  let trimmed = raw.startsWith(prefix) ? raw.slice(1) : raw;
  if (prefix === '#' && trimmed.startsWith('?')) {
    trimmed = trimmed.slice(1);
  }
  return new URLSearchParams(trimmed);
}

function mapAllowlistedAuthError(errorCode: string | null, errorParam: string | null): string | null {
  const candidates = [errorCode, errorParam].filter((v): v is string => Boolean(v));
  if (candidates.length === 0) return null;

  if (candidates.includes('otp_expired')) {
    return 'O link de confirmação expirou. Solicite um novo link.';
  }
  if (candidates.includes('access_denied')) {
    return 'Link inválido ou já utilizado. Solicite um novo link.';
  }
  return 'Não foi possível validar o link de autenticação. Solicite um novo link.';
}

export function parseAuthCallbackUrl(locationLike: {
  search: string;
  hash: string;
}): AuthCallbackInfo {
  const searchParams = parseQueryString(locationLike.search || '', '?');
  const hashParams = parseQueryString(locationLike.hash || '', '#');

  const getParam = (key: string): string | null =>
    hashParams.get(key) ?? searchParams.get(key);

  const type = getParam('type');
  const errorCode = getParam('error_code');
  const errorParam = getParam('error');

  const rawErrorMessage = mapAllowlistedAuthError(errorCode, errorParam);
  const isUnsupportedType = Boolean(type && type !== 'recovery' && type !== 'email_change');
  const errorMessage =
    rawErrorMessage ??
    (isUnsupportedType ? 'Tipo de link de autenticação não suportado neste sistema.' : null);

  const hasAuthParams = AUTH_URL_PARAM_KEYS.some(
    (key) => hashParams.has(key) || searchParams.has(key)
  );

  return {
    isRecovery: type === 'recovery' && !errorMessage,
    isEmailChange: type === 'email_change' && !errorMessage,
    isUnsupportedType,
    errorMessage,
    hasAuthParams,
  };
}

export function cleanAuthUrl(): void {
  if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') {
    return;
  }

  const searchParams = parseQueryString(window.location.search || '', '?');
  const hashParams = parseQueryString(window.location.hash || '', '#');

  let searchChanged = false;
  let hashChanged = false;

  for (const key of AUTH_URL_PARAM_KEYS) {
    if (searchParams.has(key)) {
      searchParams.delete(key);
      searchChanged = true;
    }
    if (hashParams.has(key)) {
      hashParams.delete(key);
      hashChanged = true;
    }
  }

  if (!searchChanged && !hashChanged) {
    return;
  }

  const nextSearch = searchParams.toString();
  const nextHash = hashChanged
    ? hashParams.toString()
      ? `#${hashParams.toString()}`
      : ''
    : window.location.hash;

  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
  window.history.replaceState(null, '', nextUrl);
}

export async function fetchVerifiedStaffProfile(
  client: SupabaseClient,
  userId: string
): Promise<AuthenticatedStaffUser | null> {
  const { data, error } = await client
    .from('profiles')
    .select('id, email, full_name, role, active')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new TransientAuthError(error.message || 'Falha ao consultar perfil.');
  }

  if (!data) {
    return null;
  }

  const parsed = staffProfileRowSchema.safeParse(data);
  if (!parsed.success || !parsed.data.active) {
    return null;
  }

  return {
    id: parsed.data.id,
    email: parsed.data.email,
    name: parsed.data.full_name,
    role: parsed.data.role,
  };
}

export function setPendingRecoveryFlag(): void {
  try {
    sessionStorage.setItem(PENDING_RECOVERY_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function hasPendingRecoveryFlag(): boolean {
  try {
    return sessionStorage.getItem(PENDING_RECOVERY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPendingRecoveryFlag(): void {
  try {
    sessionStorage.removeItem(PENDING_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function isRecoverySessionAccessToken(accessToken: string | null | undefined): boolean {
  if (!accessToken || typeof accessToken !== 'string') return false;
  const parts = accessToken.split('.');
  if (parts.length !== 3 || !parts[1]) return false;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const binary = atob(padded);
    let json: string;
    if (typeof TextDecoder !== 'undefined') {
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      json = new TextDecoder().decode(bytes);
    } else {
      json = binary;
    }

    const payload = JSON.parse(json) as { amr?: unknown };
    if (!Array.isArray(payload.amr)) return false;

    const methods = payload.amr
      .map((entry) =>
        entry && typeof entry === 'object' && 'method' in entry
          ? (entry as { method?: unknown }).method
          : null
      )
      .filter((method): method is string => typeof method === 'string');

    return methods.includes('recovery') && !methods.includes('password');
  } catch {
    return false;
  }
}

export async function hasActiveRecoverySession(
  client: SupabaseClient | null
): Promise<boolean> {
  if (hasPendingRecoveryFlag()) {
    return true;
  }
  if (!client || typeof client.auth.getSession !== 'function') {
    return false;
  }
  try {
    const { data } = await client.auth.getSession();
    return isRecoverySessionAccessToken(data?.session?.access_token);
  } catch {
    return false;
  }
}

export async function clearAuthLocalCache(): Promise<void> {
  clearSignedUrlCache();
  await clearSyncQueue();
  await clearLocalCacheOnLogout();
}

export async function getVerifiedSessionUser(
  client: SupabaseClient | null
): Promise<AuthenticatedStaffUser | null> {
  // Always scrub legacy forgeable localStorage session key
  clearLegacyLocalSession();

  if (!client) {
    return null;
  }

  // Isolate pending recovery sessions without signing out so updateUser() keeps working
  if (await hasActiveRecoverySession(client)) {
    return null;
  }

  // Verify token server-side via getUser() rather than trusting local storage alone
  const { data, error } = await client.auth.getUser();
  if (error) {
    const status = (error as { status?: number }).status;
    const isNetworkOrServer =
      error.name === 'AuthRetryableFetchError' || (typeof status === 'number' && status >= 500);
    if (isNetworkOrServer) {
      throw new TransientAuthError(error.message || 'Falha de rede ao verificar sessao.');
    }
    await clearAuthLocalCache();
    return null;
  }

  if (!data.user) {
    await clearAuthLocalCache();
    return null;
  }

  const profile = await fetchVerifiedStaffProfile(client, data.user.id);
  if (!profile) {
    // Deny by default: confirmed missing or inactive staff profile is signed out and local cache wiped
    try {
      await client.auth.signOut();
    } finally {
      await clearAuthLocalCache();
    }
    return null;
  }

  return profile;
}

export async function signInStaff(
  client: SupabaseClient | null,
  rawEmail: string,
  rawPassword: string,
  limiter: LoginRateLimiter
): Promise<LoginResult> {
  const remaining = limiter.getRemainingLockSeconds();
  if (remaining > 0) {
    logSecurityEvent('auth.login.locked', 'warn', { retryAfterSeconds: remaining });
    return {
      ok: false,
      error: `Muitas tentativas consecutivas. Aguarde ${remaining}s para tentar novamente.`,
      retryAfterSeconds: remaining,
    };
  }

  const parsed = loginInputSchema.safeParse({
    email: rawEmail,
    password: rawPassword,
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? 'Verifique e-mail e senha.';
    return { ok: false, error: firstIssue };
  }

  if (!client) {
    return {
      ok: false,
      error: UNAVAILABLE_AUTH_ERROR,
    };
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    const lockSec = limiter.recordFailure();
    logSecurityEvent('auth.login.failure', 'warn', { locked: lockSec > 0 });
    return {
      ok: false,
      error:
        lockSec > 0
          ? `E-mail ou senha inválidos. Novo acesso liberado em ${lockSec}s.`
          : 'E-mail ou senha inválidos.',
      retryAfterSeconds: lockSec > 0 ? lockSec : undefined,
    };
  }

  try {
    const profile = await fetchVerifiedStaffProfile(client, data.user.id);
    if (!profile) {
      try {
        await client.auth.signOut();
      } finally {
        await clearAuthLocalCache();
      }
      const lockSec = limiter.recordFailure();
      logSecurityEvent('auth.login.failure', 'warn', {
        reason: 'profile_denied',
        locked: lockSec > 0,
      });
      // Anti-enumeration: identical message for invalid credentials and inactive/unprofiled accounts
      return {
        ok: false,
        error:
          lockSec > 0
            ? `E-mail ou senha inválidos. Novo acesso liberado em ${lockSec}s.`
            : 'E-mail ou senha inválidos.',
        retryAfterSeconds: lockSec > 0 ? lockSec : undefined,
      };
    }

    limiter.reset();
    clearPendingRecoveryFlag();
    logSecurityEvent('auth.login.success', 'info', { role: profile.role });
    return { ok: true, user: profile };
  } catch {
    await client.auth.signOut().catch(() => {});
    return {
      ok: false,
      error: 'Não foi possível validar suas permissões agora. Tente novamente em instantes.',
    };
  }
}

export async function signOutStaff(client: SupabaseClient | null): Promise<void> {
  try {
    if (client) {
      try {
        const res = await client.auth.signOut();
        if (res?.error) {
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
        }
      } catch (err) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        throw err;
      }
    }
  } finally {
    clearPendingRecoveryFlag();
    await clearAuthLocalCache();
    logSecurityEvent('auth.logout', 'info');
  }
}

export async function requestPasswordReset(
  client: SupabaseClient | null,
  rawEmail: string,
  limiter: LoginRateLimiter,
  redirectTo?: string
): Promise<AuthActionResult> {
  const remaining = limiter.getRemainingLockSeconds();
  if (remaining > 0) {
    return {
      ok: false,
      error: `Muitas solicitações de recuperação. Aguarde ${remaining}s antes de tentar novamente.`,
      retryAfterSeconds: remaining,
    };
  }

  const parsed = passwordResetRequestSchema.safeParse({ email: rawEmail });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Informe um e-mail institucional válido.',
    };
  }

  if (!client) {
    return {
      ok: false,
      error: UNAVAILABLE_AUTH_ERROR,
    };
  }

  const { error } = await client.auth.resetPasswordForEmail(
    parsed.data.email,
    redirectTo ? { redirectTo } : undefined
  );

  // Throttle repeated reset requests regardless of whether the address exists
  const lockSec = limiter.recordFailure();
  logSecurityEvent('auth.password_reset.requested', 'info');

  if (error) {
    const errObj = error as { status?: number; code?: string };
    if (errObj.status === 429 || errObj.code === 'over_email_send_rate_limit') {
      return {
        ok: true,
        message:
          'Se este e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha em instantes.',
        retryAfterSeconds: lockSec || 60,
      };
    }
  }

  return {
    ok: true,
    message:
      'Se este e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha em instantes.',
    retryAfterSeconds: lockSec > 0 ? lockSec : undefined,
  };
}

export async function completePasswordRecovery(
  client: SupabaseClient | null,
  newPassword: string,
  confirmPassword: string
): Promise<AuthActionResult> {
  const parsed = newPasswordConfirmSchema.safeParse({ newPassword, confirmPassword });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Verifique os campos da nova senha.',
    };
  }

  if (!client) {
    return {
      ok: false,
      error: UNAVAILABLE_AUTH_ERROR,
    };
  }

  const { error } = await client.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (error) {
    if ((error as { code?: string }).code === 'same_password') {
      return {
        ok: false,
        error: 'A nova senha deve ser diferente da senha atual.',
      };
    }
    return {
      ok: false,
      error: 'Não foi possível redefinir a senha. O link pode ter expirado; solicite um novo link.',
    };
  }

  // Force a fresh login with the new password so profiles.active is verified server-side
  await signOutStaff(client).catch(() => clearAuthLocalCache());
  logSecurityEvent('auth.password_recovery.completed', 'info');

  return {
    ok: true,
    message: 'Senha redefinida com sucesso. Entre com sua nova senha.',
  };
}

async function reauthenticateCurrentStaff(
  client: SupabaseClient,
  currentEmail: string,
  currentPassword: string,
  limiter: LoginRateLimiter
): Promise<AuthActionResult> {
  const { data, error } = await client.auth.signInWithPassword({
    email: currentEmail.trim().toLowerCase(),
    password: currentPassword,
  });

  if (error || !data.user) {
    const lockSec = limiter.recordFailure();
    return {
      ok: false,
      error:
        lockSec > 0
          ? `Senha atual incorreta. Tente novamente em ${lockSec}s.`
          : 'Senha atual incorreta.',
      retryAfterSeconds: lockSec > 0 ? lockSec : undefined,
    };
  }

  return { ok: true };
}

export async function changeOwnPassword(
  client: SupabaseClient | null,
  currentEmail: string,
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
  limiter: LoginRateLimiter
): Promise<AuthActionResult> {
  const remaining = limiter.getRemainingLockSeconds();
  if (remaining > 0) {
    logSecurityEvent('auth.login.locked', 'warn', { retryAfterSeconds: remaining });
    return {
      ok: false,
      error: `Muitas tentativas consecutivas. Aguarde ${remaining}s para tentar novamente.`,
      retryAfterSeconds: remaining,
    };
  }

  const parsed = changePasswordInputSchema.safeParse({
    currentPassword,
    newPassword,
    confirmPassword,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Verifique os campos de senha.',
    };
  }

  if (!client) {
    return {
      ok: false,
      error: UNAVAILABLE_AUTH_ERROR,
    };
  }

  const reauth = await reauthenticateCurrentStaff(
    client,
    currentEmail,
    parsed.data.currentPassword,
    limiter
  );
  if (!reauth.ok) {
    return reauth;
  }

  const { error } = await client.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (error) {
    if ((error as { code?: string }).code === 'same_password') {
      return {
        ok: false,
        error: 'A nova senha deve ser diferente da senha atual.',
      };
    }
    return {
      ok: false,
      error: 'Não foi possível alterar a senha. Tente novamente.',
    };
  }

  // Revoke other active sessions after password rotation (seguranca-dev.md #9)
  await client.auth.signOut({ scope: 'others' }).catch(() => {});

  limiter.reset();
  logSecurityEvent('auth.password.changed', 'info');
  return {
    ok: true,
    message: 'Senha alterada com sucesso. As demais sessões foram encerradas.',
  };
}

export async function changeOwnEmail(
  client: SupabaseClient | null,
  currentEmail: string,
  currentPassword: string,
  newEmail: string,
  limiter: LoginRateLimiter,
  emailRedirectTo?: string
): Promise<AuthActionResult> {
  const remaining = limiter.getRemainingLockSeconds();
  if (remaining > 0) {
    logSecurityEvent('auth.login.locked', 'warn', { retryAfterSeconds: remaining });
    return {
      ok: false,
      error: `Muitas tentativas consecutivas. Aguarde ${remaining}s para tentar novamente.`,
      retryAfterSeconds: remaining,
    };
  }

  const parsed = changeEmailInputSchema.safeParse({
    currentPassword,
    newEmail,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Verifique os campos informados.',
    };
  }

  const normalizedCurrent = currentEmail.trim().toLowerCase();
  if (parsed.data.newEmail === normalizedCurrent) {
    return {
      ok: false,
      error: 'O novo e-mail deve ser diferente do e-mail atual.',
    };
  }

  if (!client) {
    return {
      ok: false,
      error: UNAVAILABLE_AUTH_ERROR,
    };
  }

  const reauth = await reauthenticateCurrentStaff(
    client,
    normalizedCurrent,
    parsed.data.currentPassword,
    limiter
  );
  if (!reauth.ok) {
    return reauth;
  }

  const { error } = await client.auth.updateUser(
    { email: parsed.data.newEmail },
    emailRedirectTo ? { emailRedirectTo } : undefined
  );

  if (error) {
    return {
      ok: false,
      error:
        'Não foi possível iniciar a alteração de e-mail. Verifique se o endereço já está em uso ou tente novamente.',
    };
  }

  limiter.reset();
  logSecurityEvent('auth.email.change_requested', 'info');
  return {
    ok: true,
    message:
      'Confirmação enviada. Abra o link enviado para o novo e-mail (e para o e-mail atual, se solicitado) para concluir a troca.',
  };
}
