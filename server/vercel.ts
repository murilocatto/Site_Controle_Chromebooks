import type { IncomingMessage, ServerResponse } from 'node:http';
import { createDeviceAccess } from './access';
import { createKioskDatabase } from './database';
import { createApiHandler, publicGuard } from './http';

// Função da Vercel (Build Output API): reaproveita o mesmo handler do balcão local, trocando
// a checagem de 127.0.0.1 pela mesma origem + aparelho liberado com o código do balcão.
const access = createDeviceAccess(process.env);
const handler = createApiHandler(publicGuard(access), createKioskDatabase(process.env), access);

export default function workspace(req: IncomingMessage, res: ServerResponse) {
  return handler(req, res, () => {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: false, error: 'Não encontrado.' }));
  });
}
