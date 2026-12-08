# Anglo ChromeControl

Sistema web PWA para controle de Chromebooks e carregadores — **Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue** — com códigos livres alfanuméricos, acesso direto ao painel operacional (modo local IndexedDB sem tela de login ou modo remoto Supabase), tema Claro/Sistema/Escuro, busca global (`Ctrl+K`), fila offline com resolução explícita de conflitos e relatórios em Excel (`.xlsx`), PDF e ZIP.

## Principais recursos (v2.0)

- **Acesso direto sem barreira de login:** abre direto em **Resumo** no modo local (IndexedDB), mantendo o módulo Supabase Auth + MFA TOTP pronto para uso remoto opcional.
- **Dark Mode completo (`Claro` / `Sistema` / `Escuro`):** alternador persistido sem flash inicial (compatível com CSP `script-src 'self'`), preservando a área de assinatura digital clara para exportação PDF.
- **Paleta de Comandos (`Ctrl+K` / `⌘K`):** busca instantânea por código, série, WMAC, nome, RA, turma e ações rápidas pelo teclado.
- **Balcão rápido por código ou QR no Resumo:** consulta ao vivo com entrega pré-preenchida, devolução em 1 clique, termo de devolução ou liberação de manutenção.
- **Saúde da frota e inventário ordenável:** barra proporcional de uso da frota, linha do tempo de movimentações, turmas clicáveis, ordenação de colunas e ações inline na tabela.

## Setup em 3 passos

### 1. Instalar dependências

```powershell
pnpm install --frozen-lockfile
```

### 2. Executar localmente (acesso direto)

Sem variáveis `VITE_SUPABASE_*`, a aplicação abre diretamente no painel operacional usando IndexedDB local com inventário inicial de exemplo:

```powershell
pnpm dev
```

O servidor local sobe em `http://127.0.0.1:5173`.

### 3. (Opcional) Configurar banco Supabase para modo multiusuário/nuvem

1. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (use apenas a **Publishable key** `sb_publishable_...`, nunca a Secret key).
2. No **SQL Editor** do Supabase, execute as migrations em ordem:
   - [0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql)
   - [0002_inventory_rpcs.sql](supabase/migrations/0002_inventory_rpcs.sql)
   - [0003_delivery_rpcs.sql](supabase/migrations/0003_delivery_rpcs.sql)
   - [0004_sync_profile_email.sql](supabase/migrations/0004_sync_profile_email.sql)
   - [0005_free_equipment_codes.sql](supabase/migrations/0005_free_equipment_codes.sql)
   - [0006_fixed_contracts.sql](supabase/migrations/0006_fixed_contracts.sql)
   - [0007_wmac_and_return_box.sql](supabase/migrations/0007_wmac_and_return_box.sql)
   - [0008_ops_cleanup_and_equipment_edit.sql](supabase/migrations/0008_ops_cleanup_and_equipment_edit.sql)
   - [0009_hardening_indexes_and_rpcs.sql](supabase/migrations/0009_hardening_indexes_and_rpcs.sql) (rollback em [0009_hardening_indexes_and_rpcs.down.sql](supabase/rollbacks/0009_hardening_indexes_and_rpcs.down.sql))

## Scripts

| Comando | Ação |
| --- | --- |
| `pnpm dev` | Inicia o servidor Vite em `127.0.0.1:5173` |
| `pnpm lint` | Executa ESLint em todo o projeto |
| `pnpm typecheck` | Valida tipos TypeScript (`tsc -b --noEmit`) |
| `pnpm test` | Executa a suíte unitária e de integração (Vitest) |
| `pnpm test:e2e` | Executa testes E2E + QA visual com screenshots no Chrome (`1280x720` e `390x844`) |
| `pnpm build` | Compila produção e gera Service Worker PWA |
| `pnpm preview` | Pré-visualiza o build de produção em `127.0.0.1:4173` |

## Arquitetura e segurança

- Arquitetura alvo: [docs/adr/0001-target-architecture.md](docs/adr/0001-target-architecture.md)
- Códigos livres de equipamentos: [docs/adr/0002-free-equipment-codes.md](docs/adr/0002-free-equipment-codes.md)
- Controles de segurança e LGPD: [docs/SECURITY.md](docs/SECURITY.md)
- Histórico de mudanças: [CHANGELOG.md](CHANGELOG.md)
- Handoff técnico da refatoração: [HANDOFF.md](HANDOFF.md)
