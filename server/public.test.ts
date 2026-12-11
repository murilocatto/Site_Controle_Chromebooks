// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeviceAccess, DEVICE_COOKIE } from './access';
import { createApiHandler, publicGuard } from './http';

const ENV = { KIOSK_ACCESS_CODE: 'ANGLO-BALCAO-2026', KIOSK_COOKIE_SECRET: 'x'.repeat(40) };
const HOST = 'chromebooks.example';
let server: Server | undefined;

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

async function start(env: Record<string, string | undefined> = ENV) {
  const access = createDeviceAccess(env);
  const connect = vi.fn(async () => null);
  const handler = createApiHandler(publicGuard(access), connect, access);
  server = createServer((req, res) => void handler(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return { port: (server!.address() as AddressInfo).port, connect };
}

function post(port: number, path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: {
      'X-Forwarded-Host': HOST,
      Origin: `https://${HOST}`,
      'Content-Type': 'application/json',
      'X-ChromeControl': 'workspace',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe('API publicada (Vercel)', () => {
  it('pede a liberação do aparelho antes de tocar no banco', async () => {
    const { port, connect } = await start();
    const response = await post(port, '/api/workspace', { action: 'load' });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ ok: false, enroll: true });
    expect(connect).not.toHaveBeenCalled();
  });

  it('recusa outra origem mesmo com cookie válido', async () => {
    const { port } = await start();
    const enrolled = await post(port, '/api/balcao', { code: ENV.KIOSK_ACCESS_CODE });
    const cookie = enrolled.headers.get('set-cookie')!.split(';')[0];
    const response = await post(port, '/api/workspace', { action: 'load' }, {
      Origin: 'https://evil.example', Cookie: cookie,
    });
    expect(response.status).toBe(403);
  });

  it('libera com o código certo e emite cookie seguro', async () => {
    const { port, connect } = await start();
    const enrolled = await post(port, '/api/balcao', { code: 'anglo balcao 2026' });
    expect(enrolled.status).toBe(200);
    const setCookie = enrolled.headers.get('set-cookie')!;
    expect(setCookie).toContain(`${DEVICE_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);

    const response = await post(port, '/api/workspace', { action: 'load' }, { Cookie: setCookie.split(';')[0] });
    expect(response.status).toBe(503); // passou do portão; o banco do teste não existe
    expect(connect).toHaveBeenCalledOnce();
  });

  it('recusa cookie adulterado', async () => {
    const { port } = await start();
    const forged = `${DEVICE_COOKIE}=${Date.now() + 1e9}.assinatura-falsa`;
    const response = await post(port, '/api/workspace', { action: 'load' }, { Cookie: forged });
    expect(response.status).toBe(401);
  });

  it('bloqueia tentativas repetidas de código', async () => {
    const { port } = await start();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await post(port, '/api/balcao', { code: `errado-${i}` })).status);
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    expect((await post(port, '/api/balcao', { code: ENV.KIOSK_ACCESS_CODE })).status).toBe(429);
  }, 15_000);

  it('responde 503 claro quando a liberação não está configurada', async () => {
    const { port } = await start({});
    const response = await post(port, '/api/workspace', { action: 'load' });
    expect(response.status).toBe(503);
    expect((await post(port, '/api/balcao', { code: 'x' })).status).toBe(404);
  });
});
