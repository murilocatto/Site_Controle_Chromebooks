import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  changeOwnEmail,
  changeOwnPassword,
  clearPendingRecoveryFlag,
  completePasswordRecovery,
  getVerifiedSessionUser,
  hasActiveRecoverySession,
  hasPendingRecoveryFlag,
  isRecoverySessionAccessToken,
  LoginRateLimiter,
  parseAuthCallbackUrl,
  PENDING_RECOVERY_STORAGE_KEY,
  requestPasswordReset,
  setPendingRecoveryFlag,
  signInStaff,
  signOutStaff,
  TransientAuthError,
} from './authService';

function encodeBase64Url(obj: Record<string, unknown>): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeTestJwt(payload: Record<string, unknown>): string {
  return `${encodeBase64Url({ alg: 'HS256', typ: 'JWT' })}.${encodeBase64Url(payload)}.sig`;
}

function createMockSupabase(options: {
  authUserId?: string | null;
  authUserError?: { message: string; name?: string; status?: number } | null;
  accessToken?: string | null;
  signInUserId?: string | null;
  signInError?: string | null;
  signOutError?: Error | null;
  signOutReturnError?: { message: string } | null;
  resetPasswordError?: { message: string; status?: number; code?: string } | null;
  updateUserError?: { message: string; status?: number; code?: string } | null;
  profileRow?: Record<string, unknown> | null;
  profileError?: { message: string } | null;
}) {
  const signOut = options.signOutError
    ? vi.fn().mockRejectedValue(options.signOutError)
    : options.signOutReturnError
      ? vi
          .fn()
          .mockResolvedValueOnce({ error: options.signOutReturnError })
          .mockResolvedValueOnce({ error: null })
      : vi.fn().mockResolvedValue({ error: null });
  const getSession = vi.fn().mockResolvedValue({
    data: {
      session: options.accessToken ? { access_token: options.accessToken } : null,
    },
    error: null,
  });
  const getUser = vi.fn().mockResolvedValue({
    data: {
      user: options.authUserId ? { id: options.authUserId } : null,
    },
    error: options.authUserError ?? null,
  });
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: {
      user: options.signInUserId ? { id: options.signInUserId } : null,
    },
    error: options.signInError ? { message: options.signInError } : null,
  });
  const resetPasswordForEmail = vi.fn().mockResolvedValue({
    data: {},
    error: options.resetPasswordError ?? null,
  });
  const updateUser = vi.fn().mockResolvedValue({
    data: { user: options.updateUserError ? null : { id: 'updated-user' } },
    error: options.updateUserError ?? null,
  });
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options.profileRow ?? null,
    error: options.profileError ?? null,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  return {
    client: {
      auth: { getSession, getUser, signInWithPassword, signOut, resetPasswordForEmail, updateUser },
      from,
    } as unknown as SupabaseClient,
    spies: {
      signOut,
      getSession,
      getUser,
      signInWithPassword,
      resetPasswordForEmail,
      updateUser,
      from,
    },
  };
}

describe('authService', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('scrubs legacy forgeable localStorage session and denies when client is null', async () => {
    localStorage.setItem(
      'anglo_ti_session_user',
      JSON.stringify({ email: 'attacker@evil.com', name: 'Fake Admin', role: 'admin' })
    );

    const user = await getVerifiedSessionUser(null);
    expect(user).toBeNull();
    expect(localStorage.getItem('anglo_ti_session_user')).toBeNull();
  });

  it('denies, signs out and wipes cache for authenticated users with inactive staff profile', async () => {
    localStorage.setItem('anglo_fallback_state', '{"equipments":[]}');
    const { client, spies } = createMockSupabase({
      authUserId: '11111111-1111-4111-8111-111111111111',
      profileRow: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'ex-tech@anglopinda.com.br',
        full_name: 'Ex Tecnico',
        role: 'operator',
        active: false,
      },
    });

    const user = await getVerifiedSessionUser(client);
    expect(user).toBeNull();
    expect(spies.signOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
  });

  it('throws TransientAuthError without signing out when profile lookup fails due to network/5xx', async () => {
    const { client, spies } = createMockSupabase({
      authUserId: '11111111-1111-4111-8111-111111111111',
      profileError: { message: 'Failed to fetch' },
    });

    await expect(getVerifiedSessionUser(client)).rejects.toBeInstanceOf(TransientAuthError);
    expect(spies.signOut).not.toHaveBeenCalled();
  });

  it('returns verified staff profile on valid credentials and clears pending recovery flag', async () => {
    setPendingRecoveryFlag();
    const uid = '22222222-2222-4222-8222-222222222222';
    const { client } = createMockSupabase({
      signInUserId: uid,
      profileRow: {
        id: uid,
        email: 'admin@anglopinda.com.br',
        full_name: 'TI Admin',
        role: 'admin',
        active: true,
      },
    });

    const res = await signInStaff(
      client,
      'admin@anglopinda.com.br',
      'SenhaSegura123',
      new LoginRateLimiter()
    );
    expect(res.ok).toBe(true);
    expect(hasPendingRecoveryFlag()).toBe(false);
    expect(res.user).toEqual({
      id: uid,
      email: 'admin@anglopinda.com.br',
      name: 'TI Admin',
      role: 'admin',
    });
  });

  it('rejects recovery-only JWTs and pending recovery flag in getVerifiedSessionUser without calling signOut', async () => {
    const recoveryJwt = makeTestJwt({ amr: [{ method: 'recovery', timestamp: 1700000000 }] });
    const passwordJwt = makeTestJwt({ amr: [{ method: 'password', timestamp: 1700000000 }] });
    const mixedJwt = makeTestJwt({
      amr: [{ method: 'recovery' }, { method: 'password' }],
    });

    expect(isRecoverySessionAccessToken(recoveryJwt)).toBe(true);
    expect(isRecoverySessionAccessToken(passwordJwt)).toBe(false);
    expect(isRecoverySessionAccessToken(mixedJwt)).toBe(false);
    expect(isRecoverySessionAccessToken('malformed.token')).toBe(false);
    expect(isRecoverySessionAccessToken(null)).toBe(false);

    const uid = '22222222-2222-4222-8222-222222222222';
    const { client: recoveryClient, spies: recoverySpies } = createMockSupabase({
      authUserId: uid,
      accessToken: recoveryJwt,
      profileRow: {
        id: uid,
        email: 'admin@anglopinda.com.br',
        full_name: 'TI Admin',
        role: 'admin',
        active: true,
      },
    });

    expect(await hasActiveRecoverySession(recoveryClient)).toBe(true);
    expect(await getVerifiedSessionUser(recoveryClient)).toBeNull();
    expect(recoverySpies.signOut).not.toHaveBeenCalled();

    setPendingRecoveryFlag();
    const { client: flaggedClient, spies: flaggedSpies } = createMockSupabase({
      authUserId: uid,
      accessToken: passwordJwt,
      profileRow: {
        id: uid,
        email: 'admin@anglopinda.com.br',
        full_name: 'TI Admin',
        role: 'admin',
        active: true,
      },
    });
    expect(await getVerifiedSessionUser(flaggedClient)).toBeNull();
    expect(flaggedSpies.signOut).not.toHaveBeenCalled();
    clearPendingRecoveryFlag();

    expect(await getVerifiedSessionUser(flaggedClient)).toEqual({
      id: uid,
      email: 'admin@anglopinda.com.br',
      name: 'TI Admin',
      role: 'admin',
    });
  });

  it('persists progressive rate limit across limiter instances in sessionStorage', async () => {
    const limiter1 = new LoginRateLimiter();
    const { client, spies } = createMockSupabase({ signInError: 'Invalid login credentials' });

    const invalid = await signInStaff(client, 'nao-e-email', '123', limiter1);
    expect(invalid.ok).toBe(false);
    expect(spies.signInWithPassword).not.toHaveBeenCalled();

    await signInStaff(client, 'ti@anglopinda.com.br', 'WrongPass1', limiter1);
    await signInStaff(client, 'ti@anglopinda.com.br', 'WrongPass2', limiter1);
    const third = await signInStaff(client, 'ti@anglopinda.com.br', 'WrongPass3', limiter1);
    expect(third.ok).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(15);

    // Simulate reload with a fresh limiter instance
    const limiterAfterReload = new LoginRateLimiter();
    const blocked = await signInStaff(client, 'ti@anglopinda.com.br', 'WrongPass4', limiterAfterReload);
    expect(blocked.ok).toBe(false);
    expect(spies.signInWithPassword).toHaveBeenCalledTimes(3);
  });

  it('always clears local cache and falls back to local signOut when remote signOut errors or rejects', async () => {
    localStorage.setItem('anglo_fallback_state', '{"equipments":[]}');
    sessionStorage.setItem(PENDING_RECOVERY_STORAGE_KEY, '1');
    const { client, spies } = createMockSupabase({ signOutError: new Error('network down') });

    await expect(signOutStaff(client)).rejects.toThrow('network down');
    expect(spies.signOut).toHaveBeenNthCalledWith(1);
    expect(spies.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
    expect(hasPendingRecoveryFlag()).toBe(false);

    sessionStorage.setItem(PENDING_RECOVERY_STORAGE_KEY, '1');
    const { client: errClient, spies: errSpies } = createMockSupabase({
      signOutReturnError: { message: 'session revoked' },
    });
    await signOutStaff(errClient);
    expect(errSpies.signOut).toHaveBeenNthCalledWith(1);
    expect(errSpies.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(hasPendingRecoveryFlag()).toBe(false);
  });

  describe('parseAuthCallbackUrl', () => {
    it('detects recovery and email_change callback params from hash and search', () => {
      const recovery = parseAuthCallbackUrl({
        search: '',
        hash: '#access_token=tok&type=recovery&expires_in=3600',
      });
      expect(recovery).toEqual({
        isRecovery: true,
        isEmailChange: false,
        isUnsupportedType: false,
        errorMessage: null,
        hasAuthParams: true,
      });

      const emailChange = parseAuthCallbackUrl({
        search: '?code=pkce-code&type=email_change',
        hash: '',
      });
      expect(emailChange).toEqual({
        isRecovery: false,
        isEmailChange: true,
        isUnsupportedType: false,
        errorMessage: null,
        hasAuthParams: true,
      });
    });

    it('returns isRecovery false when type=recovery is combined with error and rejects unsupported types', () => {
      const recoveryWithError = parseAuthCallbackUrl({
        search: '',
        hash: '#type=recovery&error=access_denied',
      });
      expect(recoveryWithError).toEqual({
        isRecovery: false,
        isEmailChange: false,
        isUnsupportedType: false,
        errorMessage: 'Link inválido ou já utilizado. Solicite um novo link.',
        hasAuthParams: true,
      });

      const unsupported = parseAuthCallbackUrl({
        search: '?type=magiclink&code=abc',
        hash: '',
      });
      expect(unsupported).toEqual({
        isRecovery: false,
        isEmailChange: false,
        isUnsupportedType: true,
        errorMessage: 'Tipo de link de autenticação não suportado neste sistema.',
        hasAuthParams: true,
      });
    });

    it('maps allowlisted error codes and never echoes untrusted error_description', () => {
      const expired = parseAuthCallbackUrl({
        search: '',
        hash: '#error=access_denied&error_code=otp_expired&error_description=Injected%20phishing%20text',
      });
      expect(expired.errorMessage).toBe('O link de confirmação expirou. Solicite um novo link.');
      expect(expired.errorMessage).not.toContain('Injected');

      const denied = parseAuthCallbackUrl({
        search: '?error=access_denied&error_description=EvilPayload',
        hash: '',
      });
      expect(denied.errorMessage).toBe('Link inválido ou já utilizado. Solicite um novo link.');
      expect(denied.errorMessage).not.toContain('EvilPayload');

      const unknown = parseAuthCallbackUrl({
        search: '?error=server_error&error_description=StackTraceHere',
        hash: '',
      });
      expect(unknown.errorMessage).toBe(
        'Não foi possível validar o link de autenticação. Solicite um novo link.'
      );
      expect(unknown.errorMessage).not.toContain('StackTraceHere');
      expect(unknown.hasAuthParams).toBe(true);
    });
  });

  describe('requestPasswordReset', () => {
    it('returns neutral anti-enumeration success even on non-429 backend error and persists rate limit', async () => {
      const limiter = new LoginRateLimiter({
        storageKey: 'test_reset_limiter',
        maxAttempts: 3,
        baseLockSeconds: 30,
      });
      const { client, spies } = createMockSupabase({
        resetPasswordError: { message: 'User not found', status: 400 },
      });

      const r1 = await requestPasswordReset(
        client,
        'NaoExiste@anglopinda.com.br',
        limiter,
        'https://app.anglo.local/'
      );
      expect(r1.ok).toBe(true);
      expect(r1.message).toContain('Se este e-mail estiver cadastrado e ativo');
      expect(spies.resetPasswordForEmail).toHaveBeenCalledWith('naoexiste@anglopinda.com.br', {
        redirectTo: 'https://app.anglo.local/',
      });

      await requestPasswordReset(client, 'a@anglo.com.br', limiter);
      const r3 = await requestPasswordReset(client, 'b@anglo.com.br', limiter);
      expect(r3.ok).toBe(true);
      expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(30);

      // Fresh instance hydrates persisted lock
      const limiterAfterReload = new LoginRateLimiter({
        storageKey: 'test_reset_limiter',
        maxAttempts: 3,
        baseLockSeconds: 30,
      });
      const r4 = await requestPasswordReset(client, 'c@anglo.com.br', limiterAfterReload);
      expect(r4.ok).toBe(false);
      expect(r4.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(spies.resetPasswordForEmail).toHaveBeenCalledTimes(3);
    });

    it('returns neutral ok: true with cooldown even on 429 / over_email_send_rate_limit', async () => {
      const limiter = new LoginRateLimiter({
        persist: false,
        maxAttempts: 1,
        baseLockSeconds: 60,
      });
      const { client } = createMockSupabase({
        resetPasswordError: {
          message: 'Email rate limit exceeded',
          status: 429,
          code: 'over_email_send_rate_limit',
        },
      });

      const res = await requestPasswordReset(client, 'ti@anglopinda.com.br', limiter);
      expect(res.ok).toBe(true);
      expect(res.message).toBe(
        'Se este e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha em instantes.'
      );
      expect(res.error).toBeUndefined();
      expect(res.retryAfterSeconds).toBe(60);
    });
  });

  describe('completePasswordRecovery', () => {
    it('validates password confirmation mismatch before calling Supabase', async () => {
      const { client, spies } = createMockSupabase({});
      const res = await completePasswordRecovery(client, 'NovaSenha123', 'Diferente123');
      expect(res.ok).toBe(false);
      expect(res.error).toBe('As senhas informadas não coincidem.');
      expect(spies.updateUser).not.toHaveBeenCalled();
    });

    it('updates password, signs out and wipes cache on success', async () => {
      localStorage.setItem('anglo_fallback_state', '{"equipments":[]}');
      const { client, spies } = createMockSupabase({});

      const res = await completePasswordRecovery(client, 'NovaSenhaSegura1', 'NovaSenhaSegura1');
      expect(res.ok).toBe(true);
      expect(spies.updateUser).toHaveBeenCalledWith({ password: 'NovaSenhaSegura1' });
      expect(spies.signOut).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
    });

    it('returns safe message when updateUser rejects', async () => {
      const { client } = createMockSupabase({
        updateUserError: { message: 'Same password', code: 'same_password' },
      });
      const sameRes = await completePasswordRecovery(client, 'SenhaIgual123', 'SenhaIgual123');
      expect(sameRes.ok).toBe(false);
      expect(sameRes.error).toBe('A nova senha deve ser diferente da senha atual.');

      const { client: expiredClient } = createMockSupabase({
        updateUserError: { message: 'Session expired' },
      });
      const expiredRes = await completePasswordRecovery(
        expiredClient,
        'NovaSenha123',
        'NovaSenha123'
      );
      expect(expiredRes.ok).toBe(false);
      expect(expiredRes.error).toContain('Não foi possível redefinir a senha');
    });
  });

  describe('changeOwnPassword', () => {
    it('rejects same password locally without calling Supabase', async () => {
      const limiter = new LoginRateLimiter({ persist: false });
      const { client, spies } = createMockSupabase({});
      const res = await changeOwnPassword(
        client,
        'ti@anglopinda.com.br',
        'SenhaIgual123',
        'SenhaIgual123',
        'SenhaIgual123',
        limiter
      );
      expect(res.ok).toBe(false);
      expect(res.error).toBe('A nova senha deve ser diferente da senha atual.');
      expect(spies.signInWithPassword).not.toHaveBeenCalled();
    });

    it('enforces reauthentication and rate limit on wrong current password', async () => {
      const limiter = new LoginRateLimiter({ persist: false, maxAttempts: 3, baseLockSeconds: 15 });
      const { client, spies } = createMockSupabase({ signInError: 'Invalid login credentials' });

      await changeOwnPassword(
        client,
        'ti@anglopinda.com.br',
        'Errada123',
        'NovaSenha123',
        'NovaSenha123',
        limiter
      );
      await changeOwnPassword(
        client,
        'ti@anglopinda.com.br',
        'Errada123',
        'NovaSenha123',
        'NovaSenha123',
        limiter
      );
      const third = await changeOwnPassword(
        client,
        'ti@anglopinda.com.br',
        'Errada123',
        'NovaSenha123',
        'NovaSenha123',
        limiter
      );
      expect(third.ok).toBe(false);
      expect(third.retryAfterSeconds).toBe(15);

      const fourth = await changeOwnPassword(
        client,
        'ti@anglopinda.com.br',
        'Errada123',
        'NovaSenha123',
        'NovaSenha123',
        limiter
      );
      expect(fourth.ok).toBe(false);
      expect(spies.signInWithPassword).toHaveBeenCalledTimes(3);
      expect(spies.updateUser).not.toHaveBeenCalled();
    });

    it('reauthenticates, updates password and resets limiter on success', async () => {
      const limiter = new LoginRateLimiter({ persist: false });
      limiter.recordFailure();
      const { client, spies } = createMockSupabase({ signInUserId: 'uid-1' });

      const res = await changeOwnPassword(
        client,
        'TI@anglopinda.com.br',
        'Senha12345',
        'NovaSenha123',
        'NovaSenha123',
        limiter
      );
      expect(res.ok).toBe(true);
      expect(res.message).toBe(
        'Senha alterada com sucesso. As demais sessões foram encerradas.'
      );
      expect(spies.signInWithPassword).toHaveBeenCalledWith({
        email: 'ti@anglopinda.com.br',
        password: 'Senha12345',
      });
      expect(spies.updateUser).toHaveBeenCalledWith({ password: 'NovaSenha123' });
      expect(limiter.getRemainingLockSeconds()).toBe(0);
    });
  });

  describe('changeOwnEmail', () => {
    it('rejects same email locally and checks reauthentication failure', async () => {
      const limiter = new LoginRateLimiter({ persist: false });
      const { client, spies } = createMockSupabase({ signInError: 'Invalid login credentials' });

      const same = await changeOwnEmail(
        client,
        'ti@anglopinda.com.br',
        'SenhaAtual123',
        'TI@anglopinda.com.br',
        limiter
      );
      expect(same.ok).toBe(false);
      expect(same.error).toBe('O novo e-mail deve ser diferente do e-mail atual.');
      expect(spies.signInWithPassword).not.toHaveBeenCalled();

      const badPw = await changeOwnEmail(
        client,
        'ti@anglopinda.com.br',
        'SenhaErrada1',
        'novo@anglopinda.com.br',
        limiter
      );
      expect(badPw.ok).toBe(false);
      expect(badPw.error).toBe('Senha atual incorreta.');
      expect(spies.updateUser).not.toHaveBeenCalled();
    });

    it('reauthenticates and requests email change with emailRedirectTo on success', async () => {
      const limiter = new LoginRateLimiter({ persist: false });
      const { client, spies } = createMockSupabase({ signInUserId: 'uid-1' });

      const res = await changeOwnEmail(
        client,
        'ti@anglopinda.com.br',
        'SenhaAtual123',
        'Novo.Email@anglopinda.com.br',
        limiter,
        'https://app.anglo.local/'
      );
      expect(res.ok).toBe(true);
      expect(spies.updateUser).toHaveBeenCalledWith(
        { email: 'novo.email@anglopinda.com.br' },
        { emailRedirectTo: 'https://app.anglo.local/' }
      );
    });
  });
});
