import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  enrollTotpMfa,
  getMfaStatus,
  unenrollTotpMfa,
  verifyTotpMfa,
} from './mfaService';

describe('mfaService', () => {
  it('returns safe default summary when Supabase client is null', async () => {
    const res = await getMfaStatus(null);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.requiresChallenge).toBe(false);
      expect(res.data.verifiedTotpFactors).toEqual([]);
    }
  });

  it('detects when AAL2 challenge is required for verified TOTP factors', async () => {
    const client = {
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
            data: { currentLevel: 'aal1', nextLevel: 'aal2' },
            error: null,
          }),
          listFactors: vi.fn().mockResolvedValue({
            data: {
              totp: [
                { id: 'factor-1', friendly_name: 'Anglo Authenticator', status: 'verified' },
                { id: 'factor-2', friendly_name: 'Pendente', status: 'unverified' },
              ],
            },
            error: null,
          }),
        },
      },
    } as unknown as SupabaseClient;

    const res = await getMfaStatus(client);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.requiresChallenge).toBe(true);
      expect(res.data.verifiedTotpFactors).toHaveLength(1);
      expect(res.data.verifiedTotpFactors[0].id).toBe('factor-1');
    }
  });

  it('rejects malformed TOTP codes locally before contacting Supabase', async () => {
    const challenge = vi.fn();
    const client = { auth: { mfa: { challenge } } } as unknown as SupabaseClient;

    const res = await verifyTotpMfa(client, 'factor-1', '12ab');
    expect(res.ok).toBe(false);
    expect(challenge).not.toHaveBeenCalled();
  });

  it('enrolls, verifies, and unenrolls TOTP factors cleanly', async () => {
    const enroll = vi.fn().mockResolvedValue({
      data: {
        id: 'factor-new',
        totp: {
          qr_code: 'data:image/svg+xml;utf8,<svg></svg>',
          secret: 'JBSWY3DPEHPK3PXP',
          uri: 'otpauth://totp/Anglo',
        },
      },
      error: null,
    });
    const challenge = vi.fn().mockResolvedValue({
      data: { id: 'challenge-1' },
      error: null,
    });
    const verify = vi.fn().mockResolvedValue({ data: {}, error: null });
    const unenroll = vi.fn().mockResolvedValue({ data: {}, error: null });

    const client = {
      auth: { mfa: { enroll, challenge, verify, unenroll } },
    } as unknown as SupabaseClient;

    const enrollRes = await enrollTotpMfa(client);
    expect(enrollRes.ok).toBe(true);
    if (enrollRes.ok) {
      expect(enrollRes.data.factorId).toBe('factor-new');
      expect(enrollRes.data.secret).toBe('JBSWY3DPEHPK3PXP');
    }

    const verifyRes = await verifyTotpMfa(client, 'factor-new', '123456');
    expect(verifyRes.ok).toBe(true);
    expect(verify).toHaveBeenCalledWith({
      factorId: 'factor-new',
      challengeId: 'challenge-1',
      code: '123456',
    });

    const unenrollRes = await unenrollTotpMfa(client, 'factor-new');
    expect(unenrollRes.ok).toBe(true);
    expect(unenroll).toHaveBeenCalledWith({ factorId: 'factor-new' });
  });
});
