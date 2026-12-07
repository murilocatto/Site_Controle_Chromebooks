## Estado
Fatia 3 (Entregas, devolucoes, manutencao e Storage privado LGPD) aprovada por `reviewer` (PASS) e `security-auditor` (PASS) na Rodada 2, com todos os 6 gates verdes (lint, typecheck, 69/69 Vitest, 2/2 Playwright E2E, build e gitleaks) e pronta para commit na branch `refactor/v1`.

## Feito nesta sessao
- Criada migration `supabase/migrations/0003_delivery_rpcs.sql` com lock-down de escritas diretas (`revoke insert, update on assignments` e `revoke update on equipments`), CHECK constraints de path de midia, Storage privado (`custody_media_staff_insert` + `custody_media_staff_delete_unreferenced` via `is_custody_media_referenced`), 8 RPCs atomicas com lock otimista (`40001`) e idempotencia (`client_mutation_id`), retencao LGPD de 180 dias a partir da devolucao/encerramento, mascaramento de PII em `audit_logs` na anonimizacao e atualizacao de `soft_delete_equipments`.
- Criados `src/shared/schemas/delivery.ts`, `src/features/deliveries/custodyMediaService.ts` (bucket privado, TTL 60s, sem `getPublicUrl`, limpeza no logout automatico e manual) e `src/features/deliveries/deliveryRepository.ts` (rollback de Storage, remocao de `replaced_paths`, tratamento de erro em expurgo/anonimizacao).
- Corrigidos `imageUtils.ts` (`maxHeight` + validacao MIME/5MB), `PhotoCapture.tsx` (vazamento de `MediaStream` ao desmontar), `SignaturePad.tsx` (tracos rapidos sem wipe, `crossOrigin = 'anonymous'`, `disabled`), `DeliveryFormView.tsx` (`<select>` controlado, `canDelete`), `EditAssignmentModal.tsx` (`expectedVersion` do snapshot, URLs assinadas 60s), `EquipmentDetailModal.tsx` (devolucao restrita a chromebook, anonimizacao LGPD admin-only, PDF com midia assinada) e `App.tsx` (conflito `40001`, expurgo LGPD admin-only, bloqueio de backup JSON para `operator`).

## Proximo passo
Aplicar `0003_delivery_rpcs.sql` no SQL Editor do Supabase (passo manual do usuario), iniciar e concluir a Fatia 4 (Relatorios seguros sem CVEs High/Critical: substituir `xlsx@0.18.5` e atualizar `jspdf`/`dompurify`), seguida pela Fatia 5 (PWA offline sync queue + resolucao de conflitos + QA final).

## Decisoes pendentes
- Usuario precisa rodar `supabase/migrations/0003_delivery_rpcs.sql` no SQL Editor do Supabase para ativar as RPCs de entrega/devolucao/LGPD em producao.

## Riscos e dividas conhecidas
- `jspdf@2.5.2` e `xlsx@0.18.5` serao substituidos/atualizados agora na Fatia 4 (`A-02`).

## Como rodar
`pnpm install --frozen-lockfile && pnpm dev` (somente `127.0.0.1:5173`)
