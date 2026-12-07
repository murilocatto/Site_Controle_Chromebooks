import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getVerifiedSessionUser,
  LoginRateLimiter,
  signInStaff,
  signOutStaff,
  TransientAuthError,
} from './authService';

function createMockSupabase(options: {
  authUserId?: string | null;
  authUserError?: { message: string; name?: string; status?: number } | null;
  signInUserId?: string | null;
  signInError?: string | null;
  signOutError?: Error | null;
  profileRow?: Record<string, unknown> | null;
  profileError?: { message: string } | null;
}) {
  const signOut = options.signOutError
    ? vi.fn().mockRejectedValue(options.signOutError)
    : vi.fn().mockResolvedValue({ error: null });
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
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options.profileRow ?? null,
    error: options.profileError ?? null,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });

  return {
    client: {
      auth: { getUser, signInWithPassword, signOut },
      from,
    } as unknown as SupabaseClient,
    spies: { signOut, getUser, signInWithPassword, from },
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

  it('returns verified staff profile on valid credentials', async () => {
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
    expect(res.user).toEqual({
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

  it('always clears local cache on signOut even when remote signOut rejects', async () => {
    localStorage.setItem('anglo_fallback_state', '{"equipments":[]}');
    const { client } = createMockSupabase({ signOutError: new Error('network down') });

    await expect(signOutStaff(client)).rejects.toThrow('network down');
    expect(localStorage.getItem('anglo_fallback_state')).toBeNull();
  });
});
