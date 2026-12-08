import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabaseClient } from '../../shared/lib/supabase';
import { getAppEnv, isSupabaseConfigured } from '../../shared/config/env';
import { isOriginAllowed } from '../../shared/security/cors';
import type { AuthenticatedStaffUser } from '../../shared/schemas/auth';
import { logSecurityEvent } from '../../shared/security/securityLogger';
import {
  getMfaStatus,
  verifyTotpMfa,
  type MfaStatusSummary,
} from './mfaService';
import {
  AuthActionResult,
  changeOwnEmail,
  changeOwnPassword,
  cleanAuthUrl,
  clearAuthLocalCache,
  clearPendingRecoveryFlag,
  completePasswordRecovery as completePasswordRecoveryService,
  getVerifiedSessionUser,
  hasActiveRecoverySession,
  hasPendingRecoveryFlag,
  LoginRateLimiter,
  LoginResult,
  parseAuthCallbackUrl,
  requestPasswordReset as requestPasswordResetService,
  setPendingRecoveryFlag,
  signInStaff,
  signOutStaff,
  TransientAuthError,
} from './authService';

const EMAIL_CHANGE_CONFIRMED_NOTICE =
  'Confirmação de e-mail processada. Seus dados foram atualizados.';
const RECOVERY_SUCCESS_NOTICE = 'Senha redefinida com sucesso. Entre com sua nova senha.';
const IDLE_LOGOUT_NOTICE = 'Sessão encerrada por inatividade. Entre novamente para continuar.';
const IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000; // 4 hours (<= 12h admin cap per seguranca-dev.md #9)

function getAuthRedirectUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const origin = window.location.origin;
  const env = getAppEnv();
  if (env.allowedOrigins.length > 0 && !isOriginAllowed(origin, env.allowedOrigins)) {
    return undefined;
  }
  return `${origin}/`;
}

export function useAuth() {
  const [initialCallback] = useState(() =>
    typeof window !== 'undefined'
      ? parseAuthCallbackUrl(window.location)
      : {
          isRecovery: false,
          isEmailChange: false,
          isUnsupportedType: false,
          errorMessage: null,
          hasAuthParams: false,
        }
  );
  const [initialRecovery] = useState(() => initialCallback.isRecovery || hasPendingRecoveryFlag());

  const [user, setUser] = useState<AuthenticatedStaffUser | null>(null);
  const [mfaStatus, setMfaStatus] = useState<MfaStatusSummary>({
    currentLevel: null,
    nextLevel: null,
    verifiedTotpFactors: [],
    requiresChallenge: false,
  });
  const [loading, setLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState(initialRecovery);
  const [authNotice, setAuthNotice] = useState<string | null>(
    initialCallback.isEmailChange && !initialCallback.errorMessage
      ? EMAIL_CHANGE_CONFIRMED_NOTICE
      : null
  );
  const [authError, setAuthError] = useState<string | null>(initialCallback.errorMessage);

  const limiterRef = useRef(new LoginRateLimiter());
  const resetLimiterRef = useRef(
    new LoginRateLimiter({
      storageKey: 'anglo_reset_rate_limit',
      maxAttempts: 1,
      baseLockSeconds: 60,
    })
  );
  const reauthLimiterRef = useRef(
    new LoginRateLimiter({
      storageKey: 'anglo_reauth_rate_limit',
      maxAttempts: 3,
      baseLockSeconds: 15,
    })
  );

  const recoveryModeRef = useRef(initialRecovery);
  const syncSeqRef = useRef(0);
  const logoutSeqRef = useRef(0);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    let active = true;
    const client = getSupabaseClient();

    if (initialCallback.errorMessage) {
      cleanAuthUrl();
    }

    if (initialRecovery) {
      setPendingRecoveryFlag();
      recoveryModeRef.current = true;
      void clearAuthLocalCache();
    }

    const syncSession = async () => {
      if (recoveryModeRef.current || (await hasActiveRecoverySession(client))) {
        setPendingRecoveryFlag();
        recoveryModeRef.current = true;
        await clearAuthLocalCache();
        if (active) {
          setRecoveryMode(true);
          setUser(null);
          setLoading(false);
        }
        return;
      }

      const seq = ++syncSeqRef.current;
      const logoutEpoch = logoutSeqRef.current;
      try {
        const verified = await getVerifiedSessionUser(client);
        const mfaRes = verified ? await getMfaStatus(client) : null;
        if (
          active &&
          !recoveryModeRef.current &&
          seq === syncSeqRef.current &&
          logoutEpoch === logoutSeqRef.current
        ) {
          setUser(verified);
          if (mfaRes?.ok) {
            setMfaStatus(mfaRes.data);
          } else if (!verified) {
            setMfaStatus({
              currentLevel: null,
              nextLevel: null,
              verifiedTotpFactors: [],
              requiresChallenge: false,
            });
          }
        }
      } catch (err) {
        // Keep current authenticated state on transient network errors (e.g., temporary offline)
        if (
          !(err instanceof TransientAuthError) &&
          active &&
          !recoveryModeRef.current &&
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

    if (initialCallback.isUnsupportedType) {
      syncSeqRef.current += 1;
      logoutSeqRef.current += 1;
      cleanAuthUrl();
      void signOutStaff(client)
        .catch(() => {})
        .finally(() => {
          if (active) {
            setAuthError(initialCallback.errorMessage);
            setUser(null);
            setLoading(false);
          }
        });
    } else {
      void syncSession().finally(() => {
        if (initialCallback.hasAuthParams && !initialCallback.isRecovery) {
          cleanAuthUrl();
        }
      });
    }

    if (!client) {
      return () => {
        active = false;
      };
    }

    const { data: subscription } = client.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        syncSeqRef.current += 1;
        setPendingRecoveryFlag();
        recoveryModeRef.current = true;
        cleanAuthUrl();
        if (active) {
          setRecoveryMode(true);
          setUser(null);
          setLoading(false);
        }
        await clearAuthLocalCache();
        return;
      }

      if (recoveryModeRef.current) {
        if (active) {
          setLoading(false);
        }
        return;
      }

      if (!session?.user) {
        syncSeqRef.current += 1;
        logoutSeqRef.current += 1;
        await clearAuthLocalCache();
        if (active) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      // Defer auth API calls out of Supabase's onAuthStateChange callback to avoid GoTrue navigator.locks deadlock
      window.setTimeout(() => {
        if (active) {
          void syncSession();
        }
      }, 0);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [initialCallback, initialRecovery]);

  const clearAuthMessages = useCallback(() => {
    setAuthNotice(null);
    setAuthError(null);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const logoutEpoch = logoutSeqRef.current;
    const client = getSupabaseClient();
    const res = await signInStaff(client, email, password, limiterRef.current);
    if (res.ok && res.user && !recoveryModeRef.current && logoutEpoch === logoutSeqRef.current) {
      // Advance syncSeq so any redundant SIGNED_IN sync does not race this verified login
      syncSeqRef.current += 1;
      const mfaRes = await getMfaStatus(client);
      if (mfaRes.ok) {
        setMfaStatus(mfaRes.data);
      }
      setUser(res.user);
      setAuthNotice(null);
      setAuthError(null);
    }
    return res;
  }, []);

  const logout = useCallback(async () => {
    syncSeqRef.current += 1;
    logoutSeqRef.current += 1;
    const client = getSupabaseClient();
    setUser(null);
    setMfaStatus({
      currentLevel: null,
      nextLevel: null,
      verifiedTotpFactors: [],
      requiresChallenge: false,
    });
    await signOutStaff(client).catch(() => {});
  }, []);

  const refreshMfaStatus = useCallback(async () => {
    const client = getSupabaseClient();
    const res = await getMfaStatus(client);
    if (res.ok) {
      setMfaStatus(res.data);
    }
    return res;
  }, []);

  const verifyMfaChallenge = useCallback(
    async (code: string): Promise<AuthActionResult> => {
      const factor = mfaStatus.verifiedTotpFactors[0];
      if (!factor) {
        return { ok: false, error: 'Nenhum autenticador 2FA configurado para esta conta.' };
      }
      const client = getSupabaseClient();
      const res = await verifyTotpMfa(client, factor.id, code);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      const nextStatus = await getMfaStatus(client);
      if (nextStatus.ok) {
        setMfaStatus(nextStatus.data);
      }
      return { ok: true, message: 'Verificação em 2 etapas concluída.' };
    },
    [mfaStatus.verifiedTotpFactors]
  );

  // Idle session expiration (4h <= 12h admin policy per seguranca-dev.md #9)
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    let timerId = window.setTimeout(() => {}, IDLE_TIMEOUT_MS);

    const triggerIdleLogout = () => {
      logSecurityEvent('auth.logout.idle', 'info');
      setAuthNotice(IDLE_LOGOUT_NOTICE);
      void logout();
    };

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(triggerIdleLogout, IDLE_TIMEOUT_MS);
    };

    resetTimer();
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
      'touchstart',
    ];
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }
    return () => {
      window.clearTimeout(timerId);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [user, logout]);

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthActionResult> => {
    const client = getSupabaseClient();
    return requestPasswordResetService(
      client,
      email,
      resetLimiterRef.current,
      getAuthRedirectUrl()
    );
  }, []);

  const completePasswordRecovery = useCallback(
    async (newPassword: string, confirmPassword: string): Promise<AuthActionResult> => {
      const client = getSupabaseClient();
      const res = await completePasswordRecoveryService(client, newPassword, confirmPassword);
      if (res.ok) {
        clearPendingRecoveryFlag();
        syncSeqRef.current += 1;
        logoutSeqRef.current += 1;
        recoveryModeRef.current = false;
        setRecoveryMode(false);
        setUser(null);
        setAuthNotice(res.message ?? RECOVERY_SUCCESS_NOTICE);
        setAuthError(null);
        cleanAuthUrl();
      }
      return res;
    },
    []
  );

  const cancelPasswordRecovery = useCallback(async () => {
    syncSeqRef.current += 1;
    logoutSeqRef.current += 1;
    const client = getSupabaseClient();
    await signOutStaff(client).catch(() => {});
    clearPendingRecoveryFlag();
    recoveryModeRef.current = false;
    setRecoveryMode(false);
    setUser(null);
    setAuthError(null);
    cleanAuthUrl();
  }, []);

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
      confirmPassword: string
    ): Promise<AuthActionResult> => {
      if (!user?.email) {
        return { ok: false, error: 'Sessão expirada. Entre novamente.' };
      }
      const client = getSupabaseClient();
      return changeOwnPassword(
        client,
        user.email,
        currentPassword,
        newPassword,
        confirmPassword,
        reauthLimiterRef.current
      );
    },
    [user]
  );

  const changeEmail = useCallback(
    async (currentPassword: string, newEmail: string): Promise<AuthActionResult> => {
      if (!user?.email) {
        return { ok: false, error: 'Sessão expirada. Entre novamente.' };
      }
      const client = getSupabaseClient();
      return changeOwnEmail(
        client,
        user.email,
        currentPassword,
        newEmail,
        reauthLimiterRef.current,
        getAuthRedirectUrl()
      );
    },
    [user]
  );

  return {
    user,
    loading,
    isConfigured: configured,
    recoveryMode,
    mfaStatus,
    mfaChallengeRequired: Boolean(user && mfaStatus.requiresChallenge),
    authNotice,
    authError,
    clearAuthMessages,
    login,
    logout,
    verifyMfaChallenge,
    refreshMfaStatus,
    requestPasswordReset,
    completePasswordRecovery,
    cancelPasswordRecovery,
    changePassword,
    changeEmail,
  };
}
