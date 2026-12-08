# HANDOFF — Anglo ChromeControl (v2.1 — Bancada Anglo + Mapa Vivo do Carrinho)

**Repositório fork:** `D:\Anglo AI - Local\Projetos\Site_Controle_Chromebooks` (`origin` = `vhonorato02/Site_Controle_Chromebooks`, `upstream` = `murilocatto/Site_Controle_Chromebooks`)
**Pull Request oficial:** `https://github.com/murilocatto/Site_Controle_Chromebooks/pull/8` (branch `vhonorato02:refactor/v2-direct-ux-darkmode` → `main`)
**Data:** 08/12/2026

## Decisões explícitas do usuário cumpridas
1. **Sem login:** entrada operacional direta no painel `Resumo` (sem barreira de login; modo local IndexedDB; módulos de auth/MFA preservados e testados para modo remoto opcional).
2. **Direção visual aprovada (opção A1 — "Bancada Anglo + Mapa Vivo do Carrinho", via Impeccable + Taste UI):**
   - **Paleta:** Pedra Arquitetônica (`#F5F3EE`) no claro, Carvão Quente (`#0E1116`) no escuro, barra lateral comprometida em Azul-Marinho Anglo (`#0B1F3A` claro / `#090C11` escuro), zero `slate-900 + blue-600`, zero ghost cards (elevação declarada uma única vez).
   - **Tipografia self-hosted:** `IBM Plex Sans` + `JetBrains Mono` (`.woff2` variáveis em `public/fonts/`, 100% CSP `font-src 'self'` e precache Workbox PWA).
   - **Mapa Vivo do Carrinho (`src/components/DashboardHome.tsx`):** grade interativa de baias numeradas (`001`–`020`+) coloridas por status ao vivo + Balcão Rápido/QR integrado + barra de ações inline (Action Dock) em 1 clique ao clicar em qualquer baia ou digitar código/aluno/série/WMAC.
   - **Dark Mode sem flash (`Claro` / `Sistema` / `Escuro`), Command Palette `Ctrl+K`, Inventário ordenável com ações inline e Relatórios completos** — todas as telas, tabelas e modais alinhados ao sistema A1 ([PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md)).
3. **Preview ativo:** `vite preview` rodando em `http://127.0.0.1:4173/`.
4. **Fork `vhonorato02/Site_Controle_Chromebooks`:** mantida viva enquanto o PR #8 estiver aberto (apagar a fork no GitHub fecha o PR automaticamente; `vhonorato02` tem `push: false` no repo oficial e `gh` não tem escopo `delete_repo`).

## Verificações executadas (após último ajuste)
- `impeccable detect --json --changed`: `[]` (0 apontamentos)
- `pnpm typecheck` (`tsc -b --noEmit`): 0 erros
- `pnpm lint` (`eslint .`): 0 erros / 0 warnings
- `pnpm test` (`vitest run`): 31/31 arquivos, 193/193 testes passaram
- `pnpm build` (`tsc -b && vite build`): build limpo + PWA SW precacheando 21 entradas (incl. 4 `.woff2` em `dist/fonts/`)
- `pnpm test:e2e` (`playwright test`): desktop `1280x720` + mobile `390x844` (Light + Dark + clique na baia `010` + Action Dock), 0 erros de console, 0 erros de página, 0 overflow horizontal
- Inspeção visual real dos prints Light e Dark no desktop e mobile (`test-results/qa-screenshots/`).

## Próximo passo
- Aguardar revisão/merge de `murilocatto/Site_Controle_Chromebooks#8`; somente depois do merge apagar a fork `vhonorato02/Site_Controle_Chromebooks` no GitHub (ou conceder escopo `delete_repo` no `gh`).
