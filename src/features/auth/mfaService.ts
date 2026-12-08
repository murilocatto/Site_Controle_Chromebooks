import type { SupabaseClient } from '@supabase/supabase-js';
import { logSecurityEvent } from '../../shared/security/securityLogger';

export interface MfaFactorSummary {
  id: string;
  friendlyName: string;
  status: 'verified' | 'unverified';
  createdAt: string;
}

export interface MfaEnrollmentData {
  factorId: string;
  qrCodeSvg: string;
  secret: string;
  uri: string;
}

export interface MfaStatusSummary {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  verifiedTotpFactors: MfaFactorSummary[];
  requiresChallenge: boolean;
}

const TOTP_CODE_REGEX = /^\d{6}$/;

export async function getMfaStatus(
  client: SupabaseClient | null
): Promise<{ ok: true; data: MfaStatusSummary } | { ok: false; error: string }> {
  if (!client || !client.auth?.mfa) {
    return {
      ok: true,
      data: {
        currentLevel: null,
        nextLevel: null,
        verifiedTotpFactors: [],
        requiresChallenge: false,
      },
    };
  }

  try {
    const [aalRes, factorsRes] = await Promise.all([
      client.auth.mfa.getAuthenticatorAssuranceLevel(),
      client.auth.mfa.listFactors(),
    ]);

    if (aalRes.error || factorsRes.error) {
      return { ok: false, error: 'Não foi possível verificar o status da autenticação em 2 etapas.' };
    }

    const totpFactors: MfaFactorSummary[] = (factorsRes.data?.totp ?? [])
      .filter((f) => f.status === 'verified')
      .map((f) => ({
        id: f.id,
        friendlyName: f.friendly_name ?? 'Aplicativo Autenticador',
        status: 'verified',
        createdAt: f.created_at,
      }));

    const currentLevel = (aalRes.data?.currentLevel ?? null) as 'aal1' | 'aal2' | null;
    const nextLevel = (aalRes.data?.nextLevel ?? null) as 'aal1' | 'aal2' | null;

    return {
      ok: true,
      data: {
        currentLevel,
        nextLevel,
        verifiedTotpFactors: totpFactors,
        requiresChallenge: nextLevel === 'aal2' && currentLevel !== 'aal2' && totpFactors.length > 0,
      },
    };
  } catch {
    return { ok: false, error: 'Falha ao consultar a autenticação em 2 etapas.' };
  }
}

export async function enrollTotpMfa(
  client: SupabaseClient | null,
  friendlyName = 'Anglo ChromeControl TI'
): Promise<{ ok: true; data: MfaEnrollmentData } | { ok: false; error: string }> {
  if (!client || !client.auth?.mfa) {
    return { ok: false, error: 'Autenticação indisponível neste ambiente.' };
  }

  try {
    const { data, error } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: friendlyName.trim() || 'Anglo ChromeControl TI',
    });

    if (error || !data?.totp) {
      return {
        ok: false,
        error: 'Não foi possível iniciar o cadastro do autenticador TOTP. Tente novamente.',
      };
    }

    logSecurityEvent('auth.mfa.enrolled', 'info');
    return {
      ok: true,
      data: {
        factorId: data.id,
        qrCodeSvg: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      },
    };
  } catch {
    return { ok: false, error: 'Falha de comunicação ao iniciar cadastro de 2FA.' };
  }
}

export async function verifyTotpMfa(
  client: SupabaseClient | null,
  factorId: string,
  rawCode: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = rawCode.trim().replace(/\s+/g, '');
  if (!TOTP_CODE_REGEX.test(code)) {
    return { ok: false, error: 'Informe o código numérico de 6 dígitos do aplicativo autenticador.' };
  }

  if (!client || !client.auth?.mfa) {
    return { ok: false, error: 'Autenticação indisponível neste ambiente.' };
  }

  try {
    const challengeRes = await client.auth.mfa.challenge({ factorId });
    if (challengeRes.error || !challengeRes.data?.id) {
      logSecurityEvent('auth.mfa.challenge_failed', 'warn');
      return { ok: false, error: 'Não foi possível iniciar a verificação 2FA. Tente novamente.' };
    }

    const verifyRes = await client.auth.mfa.verify({
      factorId,
      challengeId: challengeRes.data.id,
      code,
    });

    if (verifyRes.error) {
      logSecurityEvent('auth.mfa.challenge_failed', 'warn');
      return { ok: false, error: 'Código 2FA inválido ou expirado. Confira o relógio do aparelho e tente novamente.' };
    }

    logSecurityEvent('auth.mfa.verified', 'info');
    return { ok: true };
  } catch {
    logSecurityEvent('auth.mfa.challenge_failed', 'error');
    return { ok: false, error: 'Falha de comunicação ao validar o código 2FA.' };
  }
}

export async function unenrollTotpMfa(
  client: SupabaseClient | null,
  factorId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!client || !client.auth?.mfa) {
    return { ok: false, error: 'Autenticação indisponível neste ambiente.' };
  }

  try {
    const { error } = await client.auth.mfa.unenroll({ factorId });
    if (error) {
      return {
        ok: false,
        error: 'Não foi possível remover o fator 2FA. Verifique se a sessão atual está em nível AAL2.',
      };
    }

    logSecurityEvent('auth.mfa.unenrolled', 'warn');
    return { ok: true };
  } catch {
    return { ok: false, error: 'Falha de comunicação ao remover o fator 2FA.' };
  }
}
