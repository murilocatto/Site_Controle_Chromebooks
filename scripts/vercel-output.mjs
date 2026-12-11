// Monta .vercel/output (Build Output API v3) a partir de dist/ e da função já empacotada.
// Rodado por `pnpm build:vercel`, que é o buildCommand do vercel.json.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const out = '.vercel/output';
const func = `${out}/functions/api/workspace.func`;
if (!existsSync('dist/index.html')) throw new Error('Rode o build do front antes (dist/ ausente).');
if (!existsSync(`${func}/index.mjs`)) throw new Error('Função da API não empacotada.');

rmSync(`${out}/static`, { recursive: true, force: true });
mkdirSync(`${out}/static`, { recursive: true });
cpSync('dist', `${out}/static`, { recursive: true });

writeFileSync(`${func}/package.json`, JSON.stringify({ type: 'module' }));
writeFileSync(`${func}/.vc-config.json`, JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  maxDuration: 30,
  regions: ['gru1'],
}, null, 2));

const csp = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self'", "font-src 'self'",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');
const security = {
  'Content-Security-Policy': csp,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
};
const noStore = { 'Cache-Control': 'no-cache, no-store, must-revalidate' };

writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', headers: security, continue: true },
    { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/(|index\\.html|sw\\.js|workbox-.*\\.js|manifest\\.webmanifest)', headers: noStore, continue: true },
    { src: '/api/(workspace|balcao)', dest: '/api/workspace' },
    { src: '/api/(.*)', status: 404 },
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/index.html', headers: noStore },
  ],
}, null, 2));

console.info('Build Output da Vercel pronto em .vercel/output');
