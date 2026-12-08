# AGENTS.md - Anglo ChromeControl

## Stack
- Frontend: React 18 + Vite 6 + TypeScript + Tailwind CSS 3 + vite-plugin-pwa
- Backend alvo (ADR 0001): Supabase (Postgres + Auth + RLS + Storage privado)
- Validacao: Zod (cliente e servidor)
- Testes alvo: Vitest (unitario/integracao) e Playwright Test (E2E)

## Comandos
- Dev (localhost): `pnpm dev`
- Typecheck: `pnpm typecheck`
- Build: `pnpm build`
- Lint / Testes (a partir da Fatia 1): `pnpm lint`, `pnpm test`, `pnpm test:e2e`

## Mapa de pastas
- `src/components/` telas e modais da UI
- `src/store/` estado da aplicacao (em refatoracao por dominio)
- `src/db/` persistencia local IndexedDB/cache offline
- `src/utils/` formatadores, imagens e relatorios
- `docs/AUDIT.md` auditoria do codigo legado (`v0.1.0-legacy`)
- `docs/SECURITY.md` modelo de ameaca e requisitos LGPD (menores)
- `docs/adr/` decisoes de arquitetura

## Decisoes ativas
- Ler `HANDOFF.md` antes de iniciar qualquer fatia.
- Seguir a skill `security-baseline` em toda mudanca.
- Nenhuma credencial fixa no codigo, README ou commit; segredos apenas em `.env`.
- Codigos de equipamentos sao alfanumericos livres normalizados (1 a 40 caracteres seguros, ADR 0002), sem prefixo forcado na UI.
- Fotos e assinaturas de alunos (LGPD, menores) nunca em bucket publico nem sem retencao definida.
- Antes de merge: `reviewer` + `security-auditor` (+ `design-critic` quando mudar UI).
