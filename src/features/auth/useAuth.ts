import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabaseClient } from '../../shared/lib/supabase';
import { isSupabaseConfigured } from '../../shared/config/env';
import type { AuthenticatedStaffUser } from '../../shared/schemas/auth';
import { clearLocalCacheOnLogout } from '../../db/storage';
import {
  getVerifiedSessionUser,
  LoginRateLimiter,
  LoginResult,
  signInStaff,
  signOutStaff,
  TransientAuthError,
} from './authService';

export function useAuth() {
  const [user, setUser] = useState<AuthenticatedStaffUser | null>(null);
  const [loading, setLoading] = useState(true);
  const limiterRef = useRef(new LoginRateLimiter());
  const syncSeqRef = useRef(0);
  const logoutSeqRef = useRef(0);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    let active = true;
    const client = getSupabaseClient();

    const syncSession = async () => {
      const seq = ++syncSeqRef.current;
      const logoutEpoch = logoutSeqRef.current;
      try {
        const verified = await getVerifiedSessionUser(client);
        if (active && seq === syncSeqRef.current && logoutEpoch === logoutSeqRef.current) {
          setUser(verified);
        }
      } catch (err) {
        // Keep current authenticated state on transient network errors (e.g., temporary offline)
        if (
          !(err instanceof TransientAuthError) &&
          active &&
          seq === syncSeqRef.current &&
          logoutEpoch === logoutSeqRef.current
        ) {
          setUser(null);
        }
      } finally {
        if (active && seq === syncSeqRef.current) {
          setLoading(false);
        }
      }
    };

    void syncSession();

    if (!client) {
      return () => {
        active = false;
      };
    }

    const { data: subscription } = client.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        syncSeqRef.current += 1;
        logoutSeqRef.current += 1;
        void clearLocalCacheOnLogout();
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }
      void syncSession();
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const logoutEpoch = logoutSeqRef.current;
    const client = getSupabaseClient();
    const res = await signInStaff(client, email, password, limiterRef.current);
    if (res.ok && res.user && logoutEpoch === logoutSeqRef.current) {
      // Advance syncSeq so any redundant SIGNED_IN sync does not race this verified login
      syncSeqRef.current += 1;
      setUser(res.user);
    }
    return res;
  }, []);

  const logout = useCallback(async () => {
    syncSeqRef.current += 1;
    logoutSeqRef.current += 1;
    const client = getSupabaseClient();
    setUser(null);
    await signOutStaff(client);
  }, []);

  return {
    user,
    loading,
    isConfigured: configured,
    login,
    logout,
  };
}
