# Changelog

Todas as mudanças relevantes deste projeto seguem o formato Keep a Changelog e versionamento semântico.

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
