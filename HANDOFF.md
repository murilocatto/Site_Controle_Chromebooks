## Estado
Repo `Site_Controle_Chromebooks` tornado privado, clonado em `Dev\projetos`, tag `v0.1.0-legacy` criada e branch `refactor/v1` ativa.
Contencao imediata aplicada (senhas removidas de README/LoginView/useAppStore, `vite --host 127.0.0.1`, `tsconfig.tsbuildinfo` removido) e template da Fase 7 aplicado.
Aguardando auditoria paralela (`reviewer` + `security-auditor`) e aprovacao do ADR 0001 + plano de fatias verticais.

## Feito nesta sessao
- Contencao de credenciais expostas e privacao do repositorio.
- Aplicacao do template padrao (`AGENTS.md`, `SECURITY.md`, `CHANGELOG.md`, `lefthook.yml`, CI, Dependabot).

## Proximo passo
Finalizar `docs/AUDIT.md`, gravar ADR 0001 e apresentar plano em fatias verticais para aprovacao antes da Fatia 1.

## Decisoes pendentes
- Aprovacao do plano de fatias verticais e criacao do projeto Supabase (Fatia 1).

## Riscos e dividas conhecidas
- Autenticacao local desativada ate a Fatia 1 (Supabase Auth + RLS).
- Dependencias legadas `xlsx` 0.18.5 e `jspdf` 2.5.2 com CVEs conhecidos (substituicao planejada na Fatia 4).
- Fotos e assinaturas de menores exigem Storage privado + URLs assinadas + politica de retencao LGPD.

## Como rodar
`pnpm install --frozen-lockfile && pnpm dev` (somente `127.0.0.1`)
