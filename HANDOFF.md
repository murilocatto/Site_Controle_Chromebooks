## Estado
Fatia 2 (Inventario `001..500` e QR Code) implementada e validada nos 6 gates na branch `refactor/v1`, aguardando ok do usuario para commit (Regra 6: limite de 2 rodadas de revisao; `security-auditor` retornou PASS na Rodada 2 e os 4 ajustes finais do `reviewer` foram aplicados e verificados).

## Feito nesta sessao
- Criada migration `supabase/migrations/0002_inventory_rpcs.sql` corrigindo `is_active_admin()` com `coalesce(..., false)` e adicionando RPCs `soft_delete_equipments` (admin-only, libera carregadores vinculados e fecha atribuicoes ativas preservando historico) e `batch_create_equipments` (`001..500` com `ON CONFLICT` no indice parcial).
- Expandido `supabase/tests/rls_smoke.sql` cobrindo `anon`, inativo, sem perfil, `operator` e `admin` nas tabelas e RPCs.
- Criados `src/shared/schemas/inventory.ts`, `src/features/inventory/inventoryDomain.ts` e `src/features/inventory/inventoryRepository.ts` com validacao estrita `001..500`, parsing ancorado de QR Code (sem fallback `\D`) e persistencia de modelo.
- Corrigidos `QrScannerModal.tsx` (callbacks em refs, stop ao desmontar durante `start()`, bloqueio de etiqueta manual invalida), `InventoryView.tsx` (contagem por aba antes do filtro de tipo, remocao de acoes destrutivas para `operator`), `App.tsx` e `useAppStore.ts` (mutacoes remotas aguardadas com `await`, bloqueio de seed/undo/backup local quando Supabase ativo, historico imutavel).

## Proximo passo
Com ok do usuario: commitar Fatia 2 na `refactor/v1`, validar login real apos o usuario concluir `.env` + migrations no Supabase e iniciar Fatia 3 (Entregas, devolucoes, manutencao e Storage privado LGPD).

## Decisoes pendentes
- Confirmar commit da Fatia 2 na branch `refactor/v1`.
- Confirmar conclusao da configuracao do Supabase (`.env`, `0001_initial_schema.sql`, `0002_inventory_rpcs.sql`, signup desativado e usuario admin criado).

## Riscos e dividas conhecidas
- `jspdf@2.5.2` e `xlsx@0.18.5` seguem agendados para substituicao na Fatia 4 (`A-02`).

## Como rodar
`pnpm install --frozen-lockfile && pnpm dev` (somente `127.0.0.1:5173`)
