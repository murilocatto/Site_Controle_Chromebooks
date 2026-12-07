import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AuthenticatedStaffUser,
  loginInputSchema,
  staffProfileRowSchema,
} from '../../shared/schemas/auth';
import { clearLegacyLocalSession, clearLocalCacheOnLogout } from '../../db/storage';
import { clearSignedUrlCache } from '../deliveries/custodyMediaService';
import { clearSyncQueue } from '../sync/syncQueue';

export interface LoginResult {
  ok: boolean;
  user?: AuthenticatedStaffUser;
  error?: string;
  retryAfterSeconds?: number;
}

const MAX_ATTEMPTS_BEFORE_LOCK = 3;
const BASE_LOCK_SECONDS = 15;
const RATE_LIMIT_STORAGE_KEY = 'anglo_login_rate_limit';

interface PersistedRateLimitState {
  failedAttempts: number;
  lockedUntilMs: number;
}

export class LoginRateLimiter {
  private failedAttempts = 0;
  private lockedUntilMs = 0;
  private readonly persist: boolean;

  constructor(options?: { persist?: boolean }) {
    this.persist = options?.persist ?? true;
    this.hydrate();
  }

  private hydrate(): void {
    if (!this.persist) return;
    try {
      const raw = sessionStorage.getItem(RATE_LIMIT_STORAGE_KEY);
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
      sessionStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(payload));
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
    if (this.failedAttempts >= MAX_ATTEMPTS_BEFORE_LOCK) {
      const exponent = Math.min(this.failedAttempts - MAX_ATTEMPTS_BEFORE_LOCK, 4);
      lockSeconds = BASE_LOCK_SECONDS * 2 ** exponent;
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
      sessionStorage.removeItem(RATE_LIMIT_STORAGE_KEY);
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
      error:
        'Autenticação indisponível: configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env local.',
    };
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    const lockSec = limiter.recordFailure();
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
      limiter.recordFailure();
      return {
        ok: false,
        error: 'Conta sem permissão ativa na equipe de TI. Solicite liberação ao administrador.',
      };
    }

    limiter.reset();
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
      await client.auth.signOut();
    }
  } finally {
    await clearAuthLocalCache();
  }
}
