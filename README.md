# Anglo ChromeControl

Sistema web PWA para controle de Chromebooks e carregadores do Colégio Anglo Emílio Ribas (Anglo Pindamonhangaba), com códigos livres alfanuméricos de equipamentos, uso exclusivo pela equipe de TI (`admin` e `operator`), fila offline com resolução explícita de conflitos e relatórios em Excel (`.xlsx`) e PDF.

## Setup em 3 passos

### 1. Instalar dependências

```powershell
pnpm install --frozen-lockfile
```

### 2. Configurar ambiente e banco Supabase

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
3. Em **Authentication > Sign In / Providers**, desative **Allow new users to sign up**.
4. Em **Authentication > Users**, crie o primeiro usuário de TI e cadastre seu perfil `admin` em `public.profiles`.

### 3. Executar localmente

```powershell
pnpm dev
```

O servidor local sobe apenas em `http://127.0.0.1:5173`.

## Scripts

| Comando | Ação |
| --- | --- |
| `pnpm dev` | Inicia o servidor Vite em `127.0.0.1:5173` |
| `pnpm lint` | Executa ESLint em todo o projeto |
| `pnpm typecheck` | Valida tipos TypeScript (`tsc -b --noEmit`) |
| `pnpm test` | Executa a suíte unitária e de integração (Vitest) |
| `pnpm test:e2e` | Executa testes E2E no Chrome (`1280x720` e `390x844`) |
| `pnpm build` | Compila produção e gera Service Worker PWA |
| `pnpm preview` | Pré-visualiza o build de produção em `127.0.0.1` |

## Deploy na Vercel

1. Conecte este repositório privado na Vercel (preset `Vite`, configuração em [vercel.json](vercel.json)).
2. Defina as variáveis de ambiente em **Project Settings > Environment Variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (somente a Publishable key)
   - `VITE_ALLOWED_ORIGINS` (URL de produção, ex.: `https://seu-projeto.vercel.app`)
3. No Supabase em **Authentication > URL Configuration**, defina **Site URL** com a URL da Vercel e adicione `https://seu-projeto.vercel.app/` em **Redirect URLs**.

## Arquitetura e segurança

- Arquitetura alvo: [docs/adr/0001-target-architecture.md](docs/adr/0001-target-architecture.md)
- Códigos livres de equipamentos: [docs/adr/0002-free-equipment-codes.md](docs/adr/0002-free-equipment-codes.md)
- Controles de segurança e LGPD: [docs/SECURITY.md](docs/SECURITY.md)
- Histórico de mudanças: [CHANGELOG.md](CHANGELOG.md)
