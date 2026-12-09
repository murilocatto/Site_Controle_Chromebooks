# Changelog

Todas as mudanças relevantes deste projeto seguem o formato Keep a Changelog e versionamento semântico.

## [3.0.0] - 2026-12-09

### Alterado
- Os dados passam a viver só no Supabase. Um servidor local do balcão (`server/`, 127.0.0.1) expõe `POST /api/workspace`, valida cada ação com zod e entra no banco com uma conta de operador (ADR 0003).
- O Balcão abre com Emprestar e Devolver, a busca de vínculos ativos e as últimas movimentações.
- A interface usa preto, branco e cinzas com a fonte Geist, nos temas claro, sistema e escuro.
- Fotos e assinaturas são baixadas pelo servidor; o navegador não recebe URL assinada.
- Os cabeçalhos de segurança saem do servidor do balcão.

### Adicionado
- Migration 0010: MFA obrigatório para administradores. Migration 0011: repetições paralelas da mesma entrega viram um único vínculo. As duas têm rollback.
- Testes do handler HTTP (origem, CSRF, método, tipo, schema, banco indisponível e rate limit) e e2e de empréstimo e devolução vistos de outro navegador.

### Removido
- Tela de login, recuperação de senha e "Minha conta" no navegador.
- IndexedDB, inventário de exemplo, fila de sincronização, modal de conflito e backup local.
- Exclusão em massa de equipamentos e vínculos pela interface.
- Arquivos de cabeçalho de hospedagem estática (`public/_headers` e o JSON da hospedagem) e as fontes IBM Plex e JetBrains Mono.

## [2.1.0] - 2026-12-08

> Substituída pela 3.0.0: a paleta, as fontes e o Mapa do Carrinho abaixo não existem mais.

### Alterado — Sistema Visual "Bancada Anglo + Mapa Vivo do Carrinho" (Impeccable + Taste UI)
- **Direção visual arquitetural (A1):** fundo quente **Pedra Arquitetônica** (`#F5F3EE`) no modo claro, **Carvão Quente** (`#0E1116`) no modo escuro e barra lateral fixa em **Azul-Marinho Anglo** (`#0B1F3A` / `#090C11`), eliminando completamente o cinza genérico e o `slate-900 + blue-600` padrão do Tailwind.
- **Mapa Vivo do Carrinho no `Resumo`:** substituiu o strip genérico de 4 KPIs por uma bancada interativa com baias numeradas (`001`–`020`+) coloridas por status em tempo real (`teal` livre, azul Anglo fixo, âmbar reserva, `rose` manutenção), filtros de status com contagem e barra de ações inline (Action Dock) em 1 clique ao clicar em qualquer baia ou digitar no Balcão Rápido.
- **Tipografia self-hosted 100% compatível com CSP (`font-src 'self'`) e offline PWA:** fontes variáveis **`IBM Plex Sans`** + **`JetBrains Mono`** em `public/fonts/*.woff2` (zero fontes genéricas de sistema e zero apontamentos no detector `impeccable detect`).
- **Zero ghost cards:** superfícies em repouso usam borda `1px` limpa (`#E4DFD6` / `#242B37`) sem empilhar borda+sombra; sombras reservadas apenas a superfícies flutuantes (Modal, Command Palette `Ctrl+K`, Toast).
- Documentação de sistema registrada em [PRODUCT.md](PRODUCT.md) e [DESIGN.md](DESIGN.md).

## [2.0.0] - 2026-12-08

### Adicionado
- **Dark Mode completo (`Claro` / `Sistema` / `Escuro`)** em toda a aplicação, tabelas, formulários e modais (`useTheme.ts`, inicialização sem flash compatível com CSP `script-src 'self'`, `SignaturePad` com área de assinatura preservada em papel claro para exportação PDF).
- **Paleta de Comandos global (`Ctrl+K` / `⌘K`)** (`CommandPalette.tsx`): busca instantânea de equipamentos por código/série/WMAC, pessoas por nome/RA/turma e atalhos operacionais com navegação completa por teclado.
- **Balcão rápido de código/QR no `Resumo`**: consulta instantânea com ações em 1 clique (entregar fixo ou reserva já pré-preenchido, devolver agora, termo de devolução, finalizar manutenção ou abrir ficha).
- **Saúde da frota e atividade recente no `Resumo`**: barra proporcional visual da frota, percentual em uso, saldo de carregadores livres, linha do tempo das últimas movimentações, ranking de turmas ativas e botão `Completar` direto nos cadastros pendentes.
- **Inventário ordenável com ações rápidas na linha**: ordenação por Código, Status e Responsável + ações inline (`Emprestar`, `Devolver`, `Liberar`) sem abrir modal.
- Migration [0009_hardening_indexes_and_rpcs.sql](supabase/migrations/0009_hardening_indexes_and_rpcs.sql) e rollback [0009_hardening_indexes_and_rpcs.down.sql](supabase/rollbacks/0009_hardening_indexes_and_rpcs.down.sql): RPC `create_equipment`, índices parciais de desempenho (`idx_assignments_active_mode_delivered`, `idx_equipments_active_type_status`, `idx_audit_logs_created_at_desc`, `idx_assignments_return_condition`) e hardening adicional de `deliver_equipment`/`update_assignment_details`.
- Primitivas compartilhadas de UI e acessibilidade: `Modal` (com focus trap síncrono, Escape e `inert`), `ConfirmDialog` (substituindo todos os `window.confirm`), `Toast`, `WorkspaceSkeleton`, `PrivacyNoticeModal` e `PasswordInput`.
- Serviço de MFA TOTP (`mfaService.ts`), logger estruturado com redação automática de PII (`securityLogger.ts`) e pipeline de CI/CD + hooks (`.github/workflows/ci.yml`, `lefthook.yml`).
- Suíte E2E completa de acesso direto com captura de 22 screenshots desktop (`1280x720`) e mobile (`390x844`) e validação de overflow, console limpo e alvos de toque >= 44px ([tests/e2e/workspace-smoke.spec.ts](tests/e2e/workspace-smoke.spec.ts)).

### Alterado
- **Acesso direto sem login:** removida a barreira de login da entrada principal; a aplicação abre diretamente no painel `Resumo` (modo local IndexedDB ou Supabase).
- **Redesenho completo de UI, UX e microcopy:** substituída a interface anterior baseada em cards aninhados e cabeçalho pesado por layout operacional limpo com barra lateral fixa no desktop (`240px`), barra inferior estilo nativo no mobile, faixa contínua de métricas (`divide-x`), tabela densa de inventário, listas com divisores `1px`, textos objetivos em português direto e modais com cabeçalho claro.
- `vite.config.ts`: `pool: 'threads'` no Vitest (estabilidade no Windows/Node 26), separação de ícones PWA `any` e `maskable`, e assinatura institucional atualizada.
- `createRemoteEquipment` migrado para RPC atômica `create_equipment`; `zipBuilder` padronizado para `MAX_ZIP_ENTRIES = 0xfffe`; `syncQueue` preservando `{ cause: err }` em `QuotaExceededError`.

### Corrigido
- Corrigidos 97 erros de console por chaves React duplicadas (`key="none"`) em modais irmãos no `App.tsx`.
- Corrigidos imports duplicados em `useAuth.ts`, hook `set-state-in-effect` em `AccountSettingsModal.tsx`, `sanitizePathSegment` em `reports.ts` e contraste do badge de código no cabeçalho claro de `EquipmentDetailModal.tsx`.

## [1.0.0] - 2026-12-07

### Adicionado
- Autenticação real com Supabase Auth (`getUser()`, `LoginRateLimiter` com backoff exponencial e limpeza de cache local no logout).
- Schema PostgreSQL com RLS deny-by-default, trilha de auditoria imutável (`audit_logs`) e bucket privado `custody-media` ([0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql)).
- RPCs atômicas de inventário (`batch_create_equipments` e `soft_delete_equipments`) com faixa estrita `001` a `500` ([0002_inventory_rpcs.sql](supabase/migrations/0002_inventory_rpcs.sql)).
- RPCs atômicas de entregas, devoluções, manutenção, edição e LGPD (`deliver_equipment`, `return_equipment`, `send_to_maintenance`, `finish_maintenance`, `update_assignment_details`, `soft_delete_assignment`, `purge_expired_custody_media`, `anonymize_returned_assignment`) com lock otimista (`40001`), idempotência (`client_mutation_id`), retenção de 180 dias após devolução e mascaramento de PII em `audit_logs` ([0003_delivery_rpcs.sql](supabase/migrations/0003_delivery_rpcs.sql)).
- Serviço de mídia privada (`custodyMediaService.ts`) com URLs assinadas de 60s e rollback de upload em falha.
- Fila offline em IndexedDB (`sync_queue`), cache de metadados sem mídias e modal explícito de resolução de conflitos (`SyncConflictModal`).
- Cabeçalhos de segurança em [public/_headers](public/_headers), `ErrorBoundary`, validação Zod ponta a ponta, suíte Vitest e testes Playwright E2E em `1280x720` e `390x844`.
- Documentação consolidada em [README.md](README.md), [docs/SECURITY.md](docs/SECURITY.md) e [docs/adr/0001-target-architecture.md](docs/adr/0001-target-architecture.md).

### Alterado
- Substituído `xlsx@0.18.5` por `write-excel-file@4.1.8` (`write-excel-file/browser` com `{ worker: false }`) e atualizados `jspdf@4.2.1` + `jspdf-autotable@5.0.9` com code-splitting dinâmico (0 CVEs High/Critical em `pnpm audit --audit-level=high`).
- Redesenho da tela de login (`LoginView`) com foco em contraste AA, alvos de toque de 44px e CTA visível acima da dobra em `390x844`.

### Corrigido
- Removidas credenciais hardcoded e bypass de sessão via `localStorage`.
- Corrigido parsing de QR Code (sem fallback `\D`), vazamento de `MediaStream` em `PhotoCapture`, limpeza indevida do canvas durante traços rápidos e taint cross-origin em `SignaturePad`, `<select>` não controlado em `DeliveryFormView` e proporção/formato de imagens e datas locais nos relatórios PDF/Excel.
- Corrigido agrupamento por turma para evitar colisão de homônimos sem RA e quebra com `::`.
- Bloqueada CSV/Excel Formula Injection em todas as células exportadas.

## [0.1.0-legacy] - 2026-12-04
- Snapshot inicial legado preservado apenas como tag de referência histórica antes da refatoração `v1.0.0`.
