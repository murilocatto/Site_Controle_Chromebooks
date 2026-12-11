# Anglo ChromeControl

Controle de empréstimo e devolução de Chromebooks e carregadores do **Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue**.

O balcão abre direto em **Emprestar** e **Devolver**. Inventário, kits fixos, reservas, manutenção e relatórios (Excel, PDF e ZIP) ficam no mesmo app. Todos os dados vivem no PostgreSQL do Supabase: não há banco no navegador, fila offline nem backup local.

## Arquitetura

```
Navegador da estação ──► servidor do balcão (127.0.0.1:4173) ──► Supabase
  React + Vite (PWA)       server/start.ts                         Postgres + RLS + RPCs
                           POST /api/workspace                     Storage privado
                           conta de operador (env)                 Auth
```

- **Front-end** (`src/`): React 18, TypeScript, Tailwind 3. Fala só com `/api/workspace` (`src/shared/lib/workspaceApi.ts`). Só a preferência de tema fica no `localStorage`.
- **Servidor do balcão** (`server/`): serve o build e a API só em loopback. Valida cada ação com zod (`server/workspace.ts`) e entra no Supabase com a conta de operador definida no `.env` (`server/database.ts`). Contas inativas ou sem o papel `operator` são recusadas.
- **Banco** (`supabase/`): esquema, RLS e RPCs versionados em `migrations/`. Cada migration tem o seu rollback em `rollbacks/`. Entrega, devolução e manutenção são RPCs transacionais e idempotentes (`client_mutation_id`), e todas as alterações ficam registradas em `audit_logs`.
- **Fotos e assinaturas**: bucket privado. O servidor baixa o arquivo e devolve para a tela. O navegador nunca recebe URL pública ou assinada.

No dev (`pnpm dev`) e no preview, o Vite monta a mesma API pelo plugin `kioskApi` (`vite.config.ts`).

## Setup

Requisitos: Node 22.18 ou superior e pnpm 12.

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env   # preencha os valores
```

| Variável | Conteúdo |
| --- | --- |
| `SUPABASE_URL` | URL do projeto (`https://<ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável `sb_publishable_...`. Nunca use a secret key. |
| `KIOSK_OPERATOR_EMAIL` / `KIOSK_OPERATOR_PASSWORD` | Conta dedicada ao balcão |
| `KIOSK_PORT` | Porta local (padrão `4173`) |
| `KIOSK_ACCESS_CODE` / `KIOSK_COOKIE_SECRET` | Só na versão publicada (Vercel): código do balcão (mín. 10 caracteres) e segredo do cookie (mín. 32). Veja o adendo da ADR 0003. |

### Banco

1. Aplique `supabase/migrations/0001` a `0011`, em ordem, pelo `supabase db push` ou pelo SQL Editor.
2. Crie em Auth um usuário só para o balcão e marque o perfil dele como operador:
   ```sql
   update public.profiles set role = 'operator', active = true where email = '<email do balcão>';
   ```
3. Administradores precisam de MFA (TOTP) para acessar dados de custódia (migration 0010).

Para desfazer uma migration, rode o arquivo de mesmo número em `supabase/rollbacks/`.

## Uso

| Comando | Ação |
| --- | --- |
| `pnpm dev` | Desenvolvimento em `http://127.0.0.1:5173` |
| `pnpm build` | Typecheck, build do app (PWA) e do servidor (`dist-server/`) |
| `pnpm start` | Servidor do balcão em `http://127.0.0.1:4173`, lendo o `.env` |
| `pnpm preview` | Build servido pelo Vite, com a mesma API |

Sem `.env`, o app abre e a API responde `503` com o aviso de banco indisponível.

## Qualidade

| Comando | Cobertura |
| --- | --- |
| `pnpm lint` | ESLint (inclui regras de hooks do React) |
| `pnpm typecheck` | `tsc -b --noEmit` |
| `pnpm test` | Vitest: telas, store, repositórios, schemas e o handler HTTP do servidor |
| `pnpm test:e2e` | Playwright em 1280×720 e 390×844, com screenshots em `test-results/qa-screenshots/` |
| `node supabase/tests/check-local.mjs <pasta-pglite>` | Migrations, RLS e RPCs num Postgres local (PGlite) |
| `pnpm audit` | Dependências |

O lefthook roda gitleaks, lint e typecheck no pre-commit e exige Conventional Commits.

## Segurança

Resumo em [docs/SECURITY.md](docs/SECURITY.md). Decisões em [docs/adr/](docs/adr/). Histórico em [CHANGELOG.md](CHANGELOG.md).
