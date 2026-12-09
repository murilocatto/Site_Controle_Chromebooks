# HANDOFF — Anglo ChromeControl 3.0

- **Fork:** `vhonorato02/Site_Controle_Chromebooks` · **upstream:** `murilocatto/Site_Controle_Chromebooks`
- **PR:** https://github.com/murilocatto/Site_Controle_Chromebooks/pull/8 (`refactor/v2-direct-ux-darkmode` → `main`)
- **Atualizado:** 09/12/2026

## Decisões do dono do projeto
1. Sem tela de login.
2. Interface em preto e branco, Geist, temas claro/sistema/escuro.
3. A tarefa principal é emprestar ou devolver um Chromebook: os dois botões abrem o Balcão.
4. Banco de dados de verdade: nada de IndexedDB, seed, fila offline ou backup local (ADR 0003).

## Estado
- Servidor do balcão (`server/`) com API `/api/workspace` validada por zod e conta de operador no Supabase.
- Migrations 0001–0011 com rollback; 0010 exige MFA de admin e 0011 serializa repetições de entrega.
- Verificado em 09/12: `pnpm typecheck`, `pnpm lint`, `pnpm test` (129 testes), `pnpm build`, `pnpm audit` e `pnpm test:e2e` (4/4, desktop e mobile, com empréstimo e devolução vistos de outro navegador).

## Não verificado
- Conexão com um projeto Supabase real (os testes usam fixture da API).
- Migrations 0009–0011 aplicadas no Supabase remoto.

## Próximos passos (dependem do dono)
1. Aplicar as migrations 0009–0011 no Supabase e criar a conta `operator` do balcão.
2. Preencher o `.env` na estação e rodar `pnpm build && pnpm start`.
3. Merge do PR #8; depois, apagar a fork.
