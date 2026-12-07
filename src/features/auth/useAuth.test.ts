import { act, renderHook, waitFor } from '@testing-library/react';
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetSupabaseClient = vi.fn<() => SupabaseClient | null>();
const mockIsSupabaseConfigured = vi.fn<() => boolean>();
const mockGetAppEnv = vi.fn(() => ({
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: null as string | null,
  allowedOrigins: [] as string[],
}));

vi.mock('../../shared/lib/supabase', () => ({
  getSupabaseClient: () => mockGetSupabaseClient(),
}));

vi.mock('../../shared/config/env', () => ({
  isSupabaseConfigured: () => mockIsSupabaseConfigured(),
  getAppEnv: () => mockGetAppEnv(),
}));

import { hasPendingRecoveryFlag, PENDING_RECOVERY_STORAGE_KEY } from './authService';
import { useAuth } from './useAuth';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHarness(overrides?: {
  getUserImpl?: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
  getSessionImpl?: () => Promise<{
    data: { session: { access_token?: string } | null };
    error: unknown;
  }>;
  signInImpl?: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
  profileRow?: Record<string, unknown> | null;
}) {
  let authListener: ((event: AuthChangeEvent, session: Session | null) => void | Promise<void>) | null =
    null;

  const unsubscribe = vi.fn();
  const getSession = vi.fn(
    overrides?.getSessionImpl ??
      (async () => ({
        data: { session: null },
        error: null,
      }))
  );
  const getUser = vi.fn(
    overrides?.getUserImpl ??
      (async () => ({
        data: { user: null },
        error: null,
      }))
  );
  const signInWithPassword = vi.fn(
    overrides?.signInImpl ??
      (async () => ({
        data: { user: null },
        error: { message: 'Invalid login credentials' },
      }))
  );
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const resetPasswordForEmail = vi.fn().mockResolvedValue({ data: {}, error: null });
  const updateUser = vi.fn().mockResolvedValue({ data: { user: { id: 'u-1' } }, error: null });
  const onAuthStateChange = vi.fn(
    (cb: (event: AuthChangeEvent, session: Session | null) => void | Promise<void>) => {
      authListener = cb;
      return { data: { subscription: { unsubscribe } } };
    }
  );

  const maybeSingle = vi.fn().mockResolvedValue({
    data:
      overrides?.profileRow === undefined
        ? {
            id: '11111111-1111-4111-8111-111111111111',
            email: 'admin@anglopinda.com.br',
            full_name: 'Admin TI',
            role: 'admin',
            active: true,
          }
        : overrides.profileRow,
    error: null,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  const client = {
    auth: {
      getSession,
      getUser,
      signInWithPassword,
      signOut,
      resetPasswordForEmail,
      updateUser,
      onAuthStateChange,
    },
    from,
  } as unknown as SupabaseClient;

  return {
    client,
    spies: {
      getSession,
      getUser,
      signInWithPassword,
      signOut,
      resetPasswordForEmail,
      updateUser,
      unsubscribe,
    },
    triggerAuthEvent: async (event: AuthChangeEvent, session: Session | null) => {
      await authListener?.(event, session);
    },
  };
}

describe('useAuth edge cases & race conditions', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    mockIsSupabaseConfigured.mockReturnValue(true);
    mockGetAppEnv.mockReturnValue({
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: null,
      allowedOrigins: [],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('prevents stale login response from resurrecting session if logout occurs mid-flight', async () => {
    const signInDeferred = createDeferred<{
      data: { user: { id: string } | null };
      error: unknown;
    }>();

    const harness = createHarness({
      signInImpl: () => signInDeferred.promise,
    });
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let loginPromise!: ReturnType<typeof result.current.login>;
    act(() => {
      loginPromise = result.current.login('admin@anglopinda.com.br', 'SenhaSegura123');
    });

    await act(async () => {
      await result.current.logout();
    });

    await act(async () => {
      signInDeferred.resolve({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      });
      await loginPromise;
    });

    expect(result.current.user).toBeNull();
  });

  it('blocks in-flight syncSession from mounting workspace when PASSWORD_RECOVERY fires', async () => {
    const getUserDeferred = createDeferred<{
      data: { user: { id: string } | null };
      error: unknown;
    }>();

    const harness = createHarness({
      getUserImpl: () => getUserDeferred.promise,
    });
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());

    await act(async () => {
      await harness.triggerAuthEvent('PASSWORD_RECOVERY', {
        user: { id: '11111111-1111-4111-8111-111111111111' },
      } as unknown as Session);
    });

    await act(async () => {
      getUserDeferred.resolve({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      });
      await Promise.resolve();
    });

    expect(result.current.recoveryMode).toBe(true);
    expect(result.current.user).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it('keeps authenticated user intact on TransientAuthError during session re-sync (offline)', async () => {
    let callCount = 0;
    const harness = createHarness({
      getUserImpl: async () => {
        callCount += 1;
        if (callCount === 1) {
          return { data: { user: null }, error: null };
        }
        return {
          data: { user: null },
          error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
        };
      },
      signInImpl: async () => ({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    });
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      const res = await result.current.login('admin@anglopinda.com.br', 'SenhaSegura123');
      expect(res.ok).toBe(true);
    });
    expect(result.current.user?.email).toBe('admin@anglopinda.com.br');

    await act(async () => {
      await harness.triggerAuthEvent('TOKEN_REFRESHED', {
        user: { id: '11111111-1111-4111-8111-111111111111' },
      } as unknown as Session);
    });

    expect(result.current.user?.email).toBe('admin@anglopinda.com.br');
  });

  it('cleans spoofed error URL hash on mount and exposes only allowlisted pt-BR message', async () => {
    window.history.replaceState(
      null,
      '',
      '/#error=access_denied&error_description=LIGUE_0800_GOLPE'
    );
    const harness = createHarness();
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.authError).toBe('Link inválido ou já utilizado. Solicite um novo link.');
    expect(result.current.authError).not.toContain('LIGUE_0800_GOLPE');
    expect(window.location.hash).toBe('');
  });

  it('handles email_change confirmation callback, shows notice and cleans URL search params', async () => {
    window.history.replaceState(null, '', '/?type=email_change&code=pkce-token');
    const harness = createHarness();
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.authNotice).toBe(
      'Confirmação de e-mail processada. Seus dados foram atualizados.'
    );
    expect(window.location.search).toBe('');
  });

  it('supports completing and cancelling password recovery while cleaning hash and signing out', async () => {
    window.history.replaceState(null, '', '/#type=recovery&access_token=fake');
    const harness = createHarness();
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.recoveryMode).toBe(true);
    expect(result.current.user).toBeNull();
    expect(harness.spies.getUser).not.toHaveBeenCalled();

    await act(async () => {
      const res = await result.current.completePasswordRecovery('NovaSenha123', 'NovaSenha123');
      expect(res.ok).toBe(true);
    });

    expect(result.current.recoveryMode).toBe(false);
    expect(result.current.user).toBeNull();
    expect(result.current.authNotice).toBe(
      'Senha redefinida com sucesso. Entre com sua nova senha.'
    );
    expect(window.location.hash).toBe('');
    expect(harness.spies.signOut).toHaveBeenCalledTimes(1);

    // Cancel path
    window.history.replaceState(null, '', '/#type=recovery&access_token=fake2');
    const { result: result2 } = renderHook(() => useAuth());
    await waitFor(() => expect(result2.current.loading).toBe(false));
    expect(result2.current.recoveryMode).toBe(true);

    await act(async () => {
      await result2.current.cancelPasswordRecovery();
    });

    expect(result2.current.recoveryMode).toBe(false);
    expect(result2.current.user).toBeNull();
    expect(window.location.hash).toBe('');
    expect(harness.spies.signOut).toHaveBeenCalledTimes(2);
  });

  it('persists reset and reauth cooldowns in sessionStorage across hook remounts', async () => {
    const harness = createHarness({
      signInImpl: async () => ({
        data: { user: null },
        error: { message: 'Invalid login credentials' },
      }),
    });
    mockGetSupabaseClient.mockReturnValue(harness.client);

    // 1. Reset rate limit (maxAttempts: 1, baseLockSeconds: 60) persists across remount
    const hook1 = renderHook(() => useAuth());
    await waitFor(() => expect(hook1.result.current.loading).toBe(false));

    await act(async () => {
      const r1 = await hook1.result.current.requestPasswordReset('a@anglo.com.br');
      expect(r1.ok).toBe(true);
      expect(r1.retryAfterSeconds).toBeGreaterThanOrEqual(60);
    });
    hook1.unmount();

    const hookAfterReload = renderHook(() => useAuth());
    await waitFor(() => expect(hookAfterReload.result.current.loading).toBe(false));

    await act(async () => {
      const blocked = await hookAfterReload.result.current.requestPasswordReset('d@anglo.com.br');
      expect(blocked.ok).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    });
    expect(harness.spies.resetPasswordForEmail).toHaveBeenCalledTimes(1);
    hookAfterReload.unmount();

    // 2. Reauth rate limit is shared between changePassword and changeEmail across remount
    let firstSignIn = true;
    harness.spies.signInWithPassword.mockImplementation(async () => {
      if (firstSignIn) {
        firstSignIn = false;
        return { data: { user: { id: '11111111-1111-4111-8111-111111111111' } }, error: null };
      }
      return { data: { user: null }, error: { message: 'Invalid login credentials' } };
    });

    const hookAuth = renderHook(() => useAuth());
    await waitFor(() => expect(hookAuth.result.current.loading).toBe(false));

    await act(async () => {
      await hookAuth.result.current.login('admin@anglopinda.com.br', 'SenhaCorreta1');
    });

    await act(async () => {
      await hookAuth.result.current.changePassword('Errada123', 'NovaSenha123', 'NovaSenha123');
      await hookAuth.result.current.changePassword('Errada123', 'NovaSenha123', 'NovaSenha123');
      const third = await hookAuth.result.current.changePassword(
        'Errada123',
        'NovaSenha123',
        'NovaSenha123'
      );
      expect(third.ok).toBe(false);
      expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(15);
    });

    // Attempting changeEmail immediately must hit shared reauth limiter without calling Supabase
    const signInCallsBeforeEmail = harness.spies.signInWithPassword.mock.calls.length;
    await act(async () => {
      const blockedEmail = await hookAuth.result.current.changeEmail(
        'Errada123',
        'outro@anglopinda.com.br'
      );
      expect(blockedEmail.ok).toBe(false);
      expect(blockedEmail.retryAfterSeconds).toBeGreaterThan(0);
    });
    expect(harness.spies.signInWithPassword).toHaveBeenCalledTimes(signInCallsBeforeEmail);
  });

  it('isolates recovery across reloads via pending flag and recovery JWT amr, and wipes local cache', async () => {
    localStorage.setItem('anglo_fallback_state', '{"equipments":[{"id":"CB-1"}]}');
    sessionStorage.setItem(PENDING_RECOVERY_STORAGE_KEY, '1');

    const harness = createHarness({
      getUserImpl: async () => ({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    });
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result, unmount } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.recoveryMode).toBe(true);
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
    expect(harness.spies.signOut).not.toHaveBeenCalled();
    unmount();

    // Without pending flag, recovery-only JWT in getSession still forces recoveryMode
    sessionStorage.clear();
    localStorage.setItem('anglo_fallback_state', '{"equipments":[{"id":"CB-2"}]}');
    const payload = btoa(JSON.stringify({ amr: [{ method: 'recovery' }] }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const recoveryJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
    const jwtHarness = createHarness({
      getSessionImpl: async () => ({
        data: { session: { access_token: recoveryJwt } },
        error: null,
      }),
    });
    mockGetSupabaseClient.mockReturnValue(jwtHarness.client);

    const { result: jwtResult } = renderHook(() => useAuth());
    await waitFor(() => expect(jwtResult.current.loading).toBe(false));

    expect(jwtResult.current.recoveryMode).toBe(true);
    expect(jwtResult.current.user).toBeNull();
    expect(hasPendingRecoveryFlag()).toBe(true);
    expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
  });

  it('rejects unsupported callback type, signs out and cleans URL', async () => {
    window.history.replaceState(null, '', '/?type=magiclink&code=abc');
    const harness = createHarness();
    mockGetSupabaseClient.mockReturnValue(harness.client);

    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.recoveryMode).toBe(false);
    expect(result.current.user).toBeNull();
    expect(result.current.authError).toBe(
      'Tipo de link de autenticação não suportado neste sistema.'
    );
    expect(harness.spies.signOut).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
  });

  it('uses canonical origin/ redirectTo when allowed and omits redirectTo for disallowed origin', async () => {
    window.history.replaceState(null, '', '/subpath/ignored');
    const harness = createHarness();
    mockGetSupabaseClient.mockReturnValue(harness.client);

    mockGetAppEnv.mockReturnValue({
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: null,
      allowedOrigins: [window.location.origin],
    });

    const { result, unmount } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.requestPasswordReset('a@anglo.com.br');
    });
    expect(harness.spies.resetPasswordForEmail).toHaveBeenLastCalledWith('a@anglo.com.br', {
      redirectTo: `${window.location.origin}/`,
    });
    unmount();

    sessionStorage.clear();
    mockGetAppEnv.mockReturnValue({
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: null,
      allowedOrigins: ['https://chromecontrol.anglopinda.com.br'],
    });

    const { result: result2 } = renderHook(() => useAuth());
    await waitFor(() => expect(result2.current.loading).toBe(false));

    await act(async () => {
      await result2.current.requestPasswordReset('b@anglo.com.br');
    });
    expect(harness.spies.resetPasswordForEmail).toHaveBeenLastCalledWith(
      'b@anglo.com.br',
      undefined
    );
  });
});
