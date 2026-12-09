import { createReadStream, realpathSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { createKioskDatabase } from './database';
import { createWorkspaceHandler, isLocalRequest } from './http';

const port = Number(process.env.KIOSK_PORT ?? '4173');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('KIOSK_PORT inválida.');

const dist = realpathSync('dist');
const workspace = createWorkspaceHandler(port, createKioskDatabase(process.env));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let file: string;
  try {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    file = realpathSync(resolve(dist, pathname === '/' ? 'index.html' : `.${pathname}`));
    if (!file.startsWith(dist + sep) || !statSync(file).isFile() || !Object.hasOwn(types, extname(file))) {
      res.writeHead(404).end();
      return;
    }
  } catch {
    res.writeHead(404).end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': types[extname(file)],
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.once('error', () => res.destroy());
  stream.pipe(res);
}

createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  if (!isLocalRequest(req, port)) {
    res.writeHead(403, { 'Cache-Control': 'no-store' }).end();
    return;
  }
  void workspace(req, res, () => serveStatic(req, res));
}).listen(port, '127.0.0.1', () => {
  console.info(JSON.stringify({ event: 'workspace_started', host: '127.0.0.1', port }));
});
