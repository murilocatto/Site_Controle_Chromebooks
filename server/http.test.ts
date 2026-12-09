// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceHandler } from './http';

let server: Server | undefined;

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

async function start(connect: () => Promise<null>) {
  const holder: { handler?: ReturnType<typeof createWorkspaceHandler> } = {};
  server = createServer((req, res) => {
    void holder.handler!(req, res, () => res.writeHead(404).end());
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const port = (server!.address() as AddressInfo).port;
  holder.handler = createWorkspaceHandler(port, connect);
  return port;
}

function call(port: number, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return fetch(`http://127.0.0.1:${port}/api/workspace`, {
    method: init.method ?? 'POST',
    headers: {
      Origin: `http://127.0.0.1:${port}`,
      'Content-Type': 'application/json',
      'X-ChromeControl': 'workspace',
      ...init.headers,
    },
    body: init.method === 'GET' ? undefined : init.body ?? JSON.stringify({ action: 'load' }),
  });
}

describe('workspace API handler', () => {
  it('rejects requests from another origin', async () => {
    const port = await start(vi.fn(async () => null));
    const response = await call(port, { headers: { Origin: 'https://evil.example' } });
    expect(response.status).toBe(403);
  });

  it('rejects requests without the custom header (CSRF guard)', async () => {
    const port = await start(vi.fn(async () => null));
    const response = await call(port, { headers: { 'X-ChromeControl': '' } });
    expect(response.status).toBe(403);
  });

  it('accepts only POST with JSON', async () => {
    const port = await start(vi.fn(async () => null));
    expect((await call(port, { method: 'GET' })).status).toBe(405);
    expect((await call(port, { headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
  });

  it('validates the action against the schema before touching the database', async () => {
    const connect = vi.fn(async () => null);
    const port = await start(connect);
    const response = await call(port, { body: JSON.stringify({ action: 'dropTables' }) });
    expect(response.status).toBe(400);
    expect((await call(port, { body: '{not json' })).status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });

  it('answers 503 without leaking details when the database is not configured', async () => {
    const port = await start(vi.fn(async () => null));
    const response = await call(port);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await response.json();
    expect(body).toEqual({ ok: false, error: expect.stringMatching(/banco de dados indisponível/i) });
  });

  it('rate limits bursts', async () => {
    const port = await start(vi.fn(async () => null));
    const statuses: number[] = [];
    for (let i = 0; i < 185; i++) statuses.push((await call(port)).status);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  });
});
