# ADR 0001: Arquitetura Alvo do Anglo ChromeControl v1

- **Data:** 2026-12-04
- **Status:** Aceito em 2026-12-04. Os itens de login no navegador, cache IndexedDB e fila offline foram substituidos pela ADR 0003.

## Contexto
A versao legada (`v0.1.0-legacy`) do Anglo ChromeControl e um SPA/PWA React 18 + Vite 6 + Tailwind 3 sem backend: todo o estado fica num unico registro `main` no IndexedDB do aparelho, a autenticacao compara senhas fixas no cliente com sessao forjavel em `localStorage`, fotos e assinaturas de alunos menores ficam sem controle de acesso ou retencao (LGPD), e `xlsx` 0.18.5 / `jspdf` 2.5.2 possuem vulnerabilidades conhecidas.
O sistema sera usado inicialmente apenas pelo setor de TI (2 a 5 aparelhos sincronizados, sem dados legados para migrar), sem dominio proprio definido ainda, precisando funcionar com seguranca real, auditoria no servidor e tolerancia a quedas de rede (PWA).

## Decisao
Adotar **Supabase** como backend padrao + **Cloudflare Pages** (ou **Vercel**) para hospedagem estatica HTTPS do frontend PWA:

1. **Autenticacao real:** Supabase Auth (e-mail/senha gerenciados no servidor, tokens renovaveis, bloqueio de cadastro publico/invite-only pelo `admin`). Nenhuma credencial no codigo ou README.
2. **Autorizacao deny-by-default no servidor e banco:** tabela `profiles` (`user_id`, `role` em `admin` | `operator`, `active`) e Row Level Security (RLS) habilitada em 100% das tabelas e buckets, negando tudo por padrao e checando papel e status ativo no banco.
3. **Modelo relacional e auditoria no servidor:** substituir o blob unico `main` por tabelas normalizadas (`equipments`, `assignments`, `audit_logs`, `profiles`), com soft delete (`deleted_at`), `version` (integer) e `updated_at` obrigatorios. Toda mutacao gera registro imutavel em `audit_logs` (ator, timestamp, entidade, antes/depois) no servidor via trigger/RPC, substituindo o `history` local.
4. **Storage privado e LGPD (menores):** fotos e assinaturas vao para bucket privado (`custody-media`) sem URL publica. Leitura apenas via URL assinada de curta duracao (60s) emitida apos checagem RLS. Politica de retencao definida (expurgo/anonimizacao programada apos devolucao definitiva/fim do ano letivo) e suporte a exportacao/exclusao por titular.
5. **PWA offline com fila de sincronizacao e conflito explicito:** leitura em cache no IndexedDB e fila local (`sync_queue`) com `client_mutation_id` (idempotencia) e `expected_version`. Ao reconectar, o servidor rejeita escritas com versao defasada (`409 Conflict`), exibindo resolucao explicita ao operador em vez de sobrescrever silenciosamente.
6. **Validacao compartilhada (Zod):** schemas Zod em `src/shared/schemas/` validando tanto formularios no cliente quanto payloads em Edge Functions/RPCs (incluindo etiquetas estritas `001` a `500` e tamanho/tipo de midia).
7. **CORS, Headers, CSP e Rate Limit:**
   - Allowlist explicita de origens por ambiente (dev local `http://127.0.0.1:5173`, Tailscale HTTPS para teste mobile, dominio de producao).
   - Headers no hosting (`_headers` no Cloudflare Pages ou `vercel.json`): `Content-Security-Policy` restritiva, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `frame-ancestors 'none'`.
   - Rate limit nativo no Supabase Auth + limite em Edge Functions/Cloudflare para login e escrita.
8. **Relatorios sem CVEs:** substituir `xlsx` 0.18.5 (sem manutencao no npm) e `jspdf` 2.5.2 por bibliotecas mantidas e auditadas (ex.: `exceljs` ou exportacao CSV/XLSX segura + `pdf-lib` ou `jspdf` atualizado sem vulnerabilidades, validado por `pnpm audit`).
9. **Modularizacao e UI:** quebrar `useAppStore.ts` (1013 linhas), `DeliveryFormView.tsx` e `InventoryView.tsx` em modulos por dominio (`auth`, `inventory`, `deliveries`, `reports`, `sync`) e redesenhar a tela de login removendo gradiente e vidro fosco conforme regras de design e `impeccable`.

## Alternativas consideradas e custos mensais

| Opcao | Pros | Contras | Custo mensal estimado |
| --- | --- | --- | --- |
| **Supabase + Cloudflare Pages (Escolhida)** | Postgres + Auth + RLS + Storage privado + Edge Functions num so painel; zero Docker local obrigatorio; SDK TypeScript maduro; backups automaticos no Pro. | Free tier pausa projeto apos 7 dias de inatividade; acoplamento ao ecossistema Supabase (mitigado por Postgres padrao). | **US\$ 0/mes** no inicio (Free: 500 MB DB, 1 GB Storage, 50k MAU) -> **US\$ 25/mes** (Supabase Pro) ao entrar em uso escolar continuo sem pausa + **US\$ 0/mes** Cloudflare Pages. |
| **Cloudflare Workers + Neon Postgres + Cloudflare R2 + Clerk/Auth** | Zero pausa por inatividade; Neon Postgres com branching; R2 barato para midia. | 3 a 4 servicos separados para configurar, integrar e monitorar; exige construir camada de API/autorizacao/URLs assinadas do zero (maior tempo e superficie de erro). | **US\$ 0/mes** no free tier de cada servico -> **US\$ 19+/mes** (Neon Postgres Launch) + custos de Auth/Workers conforme escala. |
| **Backend proprio (Node/Fastify + Postgres VPS)** | Controle total sobre runtime e rede. | Exige manter servidor, patches de SO, backups, TLS, monitoramento e storage S3 por conta propria. | **US\$ 10 a 25/mes** de VPS/DB + alto custo operacional de manutencao. |

## Consequencias
- **Positivas:** elimina autenticacao forjavel, protege dados de menores sob LGPD, sincroniza multiplos aparelhos da TI com auditoria real no servidor e reduz complexidade operacional.
- **Negativas / Trade-offs:** para producao escolar continua sem risco de pausa por inatividade, recomenda-se prever o plano Supabase Pro (US\$ 25/mes) ou rotina de monitoramento; a equipe precisa configurar variaveis de ambiente no painel de deploy antes de publicar.
