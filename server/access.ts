import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';

// Liberação do aparelho na versão publicada: a escola não quer login, mas a API não pode
// ficar aberta a quem tiver a URL. Cada aparelho digita o código do balcão uma vez e recebe
// um cookie assinado (HttpOnly, Secure, SameSite=Strict) que vale por DEVICE_DAYS.
export const DEVICE_COOKIE = '__Host-chromecontrol_balcao';
const DEVICE_DAYS = 180;

const accessEnvSchema = z.object({
  KIOSK_ACCESS_CODE: z.string().min(10),
  KIOSK_COOKIE_SECRET: z.string().min(32),
});

export type DeviceAccess = {
  verify: (req: IncomingMessage) => boolean;
  checkCode: (code: string) => boolean;
  issueCookie: () => string;
};

function sign(secret: string, payload: string) {
  return createHmac('sha256', secret).update(`balcao:${payload}`).digest('base64url');
}

function sameDigest(a: string, b: string) {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

function readCookie(req: IncomingMessage, name: string) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

export function normalizeAccessCode(code: string) {
  return code.normalize('NFKC').trim().toUpperCase().replace(/[\s-]+/g, '');
}

export function createDeviceAccess(
  env: Record<string, string | undefined>,
  now: () => number = Date.now
): DeviceAccess | null {
  const config = accessEnvSchema.safeParse(env);
  if (!config.success) return null;
  const { KIOSK_ACCESS_CODE: code, KIOSK_COOKIE_SECRET: secret } = config.data;
  const expected = normalizeAccessCode(code);

  return {
    verify(req) {
      const value = readCookie(req, DEVICE_COOKIE);
      const [expires, signature] = value?.split('.') ?? [];
      if (!expires || !signature || !/^\d{10,13}$/.test(expires)) return false;
      if (Number(expires) <= now()) return false;
      return sameDigest(signature, sign(secret, expires));
    },
    checkCode(candidate) {
      return sameDigest(normalizeAccessCode(candidate), expected);
    },
    issueCookie() {
      const expires = String(now() + DEVICE_DAYS * 86_400_000);
      return `${DEVICE_COOKIE}=${expires}.${sign(secret, expires)}; Path=/; Max-Age=${DEVICE_DAYS * 86_400}; HttpOnly; Secure; SameSite=Strict`;
    },
  };
}
