# AGENTS.md - Anglo ChromeControl

## Stack
- Front-end: React 18, Vite 6, TypeScript, Tailwind CSS 3, vite-plugin-pwa
- Servidor do balcão: Node 22.18+ (`server/`), só em 127.0.0.1
- Banco: Supabase (Postgres + RLS + RPCs + Storage privado), fonte única de dados (ADR 0003)
- Validação: zod no cliente, no servidor e constraints no Postgres
- Testes: Vitest, Playwright, PGlite (`supabase/tests/check-local.mjs`)

## Comandos
- `pnpm dev` · `pnpm build` · `pnpm start` · `pnpm preview`
- `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e` · `pnpm audit`

## Mapa de pastas
- `server/` API `/api/workspace`, sessão do operador e cabeçalhos HTTP
- `src/components/` telas e modais
- `src/features/` repositórios do Supabase por domínio (entregas, inventário, mídia)
- `src/store/useAppStore.ts` estado da tela, carregado pela API
- `src/shared/` API do cliente, schemas, tema, logger e componentes comuns
- `src/utils/` formatação, imagens, planilhas e PDF
- `supabase/migrations/` + `supabase/rollbacks/` esquema versionado com rollback
- `docs/SECURITY.md` controles e LGPD · `docs/adr/` decisões · `docs/AUDIT.md` auditoria do legado

## Regras
- Sem login no navegador e sem dados no navegador: tudo passa por `/api/workspace` e vai para o Supabase.
- Nova ação de API: schema zod estrito em `server/workspace.ts`, teste e RPC ou RLS no banco.
- Mudança de banco: nova migration numerada com rollback; nunca editar uma migration já aplicada.
- Nenhum segredo no código, no README ou em commit. Credenciais só no `.env`.
- Códigos de equipamento são alfanuméricos livres e normalizados (ADR 0002).
- Fotos e assinaturas de alunos (menores, LGPD) só no bucket privado, com retenção de 180 dias.
- Interface em preto e branco com Geist (DESIGN.md). Emprestar e Devolver são as primeiras ações.
- Commits em Conventional Commits; o lefthook roda gitleaks, lint e typecheck.
