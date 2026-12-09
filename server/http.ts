import type { IncomingMessage, ServerResponse } from 'node:http';
import { createKioskDatabase } from './database';
import { parseWorkspaceAction, runWorkspaceAction } from './workspace';

type ConnectDatabase = ReturnType<typeof createKioskDatabase>;
const MAX_BODY_BYTES = 15_000_000;
const MAX_IN_FLIGHT = 6;
const REQUESTS_PER_MINUTE = 180;

function respond(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function reject(req: IncomingMessage, res: ServerResponse, status: number, error: string) {
  req.resume();
  respond(res, status, { ok: false, error });
}

export function isLocalRequest(req: IncomingMessage, port: number) {
  return req.socket.remoteAddress === '127.0.0.1' && req.headers.host === `127.0.0.1:${port}`;
}

export function createWorkspaceHandler(port: number, connect: ConnectDatabase) {
  let nextWindow = 0;
  let requestCount = 0;
  let inFlight = 0;

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== '/api/workspace') {
      next();
      return;
    }

    if (!isLocalRequest(req, port) || req.headers.origin !== `http://127.0.0.1:${port}` ||
        req.headers['x-chromecontrol'] !== 'workspace') {
      reject(req, res, 403, 'Acesso restrito ao navegador deste balcão.');
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      reject(req, res, 405, 'Método inválido.');
      return;
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      reject(req, res, 415, 'Envie JSON.');
      return;
    }
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      reject(req, res, 413, 'O arquivo enviado excede o limite permitido.');
      return;
    }
    if (Date.now() >= nextWindow) {
      nextWindow = Date.now() + 60_000;
      requestCount = 0;
    }
    if (requestCount >= REQUESTS_PER_MINUTE || inFlight >= MAX_IN_FLIGHT) {
      res.setHeader('Retry-After', requestCount >= REQUESTS_PER_MINUTE
        ? String(Math.max(1, Math.ceil((nextWindow - Date.now()) / 1000))) : '2');
      reject(req, res, 429, 'Muitas solicitações. Aguarde e tente novamente.');
      return;
    }

    requestCount++;
    inFlight++;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(req, res, 413, 'O arquivo enviado excede o limite permitido.');
          return;
        }
        chunks.push(chunk);
      }

      let raw: unknown;
      try {
        raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        respond(res, 400, { ok: false, error: 'O corpo da solicitação precisa ser JSON válido.' });
        return;
      }
      const action = parseWorkspaceAction(raw);
      if (!action.success) {
        respond(res, 400, { ok: false, error: action.error.issues[0]?.message ?? 'Solicitação inválida.' });
        return;
      }
      const client = await connect();
      if (!client) {
        respond(res, 503, { ok: false, error: 'Banco de dados indisponível. Peça à TI para conferir a configuração deste balcão.' });
        return;
      }
      const result = await runWorkspaceAction(client, action.data);
      respond(res, result.ok ? 200 : 'conflict' in result && result.conflict ? 409 : 422, result);
    } catch {
      if (!res.destroyed) {
        respond(res, 503, { ok: false, error: 'Não foi possível confirmar a operação. Confira os dados antes de repeti-la.' });
      }
    } finally {
      inFlight--;
    }
  };
}
