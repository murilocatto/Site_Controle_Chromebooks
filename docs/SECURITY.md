# Segurança e LGPD

Documentação dos controles aplicados na versão `1.0.0` do Anglo ChromeControl.

## Autenticação e autorização

- Autenticação via Supabase Auth com verificação no servidor (`getUser()`), cadastro público desativado e `LoginRateLimiter` com backoff exponencial após 3 falhas.
- Perfis autorizados em `public.profiles` (`admin` e `operator`, campo `active = true`). Usuários inativos ou sem perfil são desconectados automaticamente.
- Ações destrutivas (`soft_delete_equipments`, `soft_delete_assignment`), exportação completa em JSON, expurgo de mídias expiradas e anonimização LGPD são restritas a `admin` no frontend e no PostgreSQL.

## Banco de dados e RLS

- `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY` ativos em `profiles`, `equipments`, `assignments` e `audit_logs` (deny-by-default).
- Escritas diretas em `public.assignments` (`INSERT`/`UPDATE`) e `public.equipments` (`UPDATE`) revogadas para `authenticated`.
- Todas as operações de entrega, devolução, manutenção, edição e exclusão rodam em RPCs `SECURITY DEFINER` com `set search_path = public, pg_temp`, `revoke all ... from public, anon`, lock pessimista (`FOR UPDATE`), controle de concorrência otimista (`40001`) e idempotência via `client_mutation_id`.
- Trilha de auditoria (`public.audit_logs`) somente leitura para equipe ativa, sem `DELETE`/`TRUNCATE`, e eventos de `profiles` visíveis apenas para `admin`.

## Storage privado e LGPD

- Bucket `custody-media` configurado como privado (`public = false`), limite de `5 MB` e MIME restrito a `image/jpeg`, `image/png` e `image/webp`.
- Nomes de objeto validados por regex estrita (`assignments/<uuid>/(photo|signature).(jpg|png|webp)`) no frontend, na policy de `storage.objects` e em `CHECK` constraints de `public.assignments`.
- Visualização de fotos e assinaturas usa exclusivamente `createSignedUrl(..., 60)` (TTL de 60 segundos), sem chamadas a `getPublicUrl()`.
- Retenção de 180 dias contada a partir da devolução ou encerramento do vínculo (`retention_expires_at`).
- Expurgo (`purge_expired_custody_media`) e anonimização de vínculos devolvidos (`anonymize_returned_assignment`, incluindo mascaramento de PII em `audit_logs`) exigem perfil `admin`.

## Frontend, relatórios e modo offline

- Cabeçalhos de segurança em [public/_headers](../public/_headers): `Content-Security-Policy` estrita (`script-src 'self'`), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Permissions-Policy`.
- Exportação `.xlsx` via `write-excel-file/browser` com `{ worker: false }` (compatível com a CSP) e sanitização contra CSV/Excel Formula Injection em todas as células.
- Exportação PDF via `jspdf@4.2.1` + `jspdf-autotable@5.0.9`; `pnpm audit --audit-level=high` encerra com 0 vulnerabilidades High/Critical.
- Zero gravação de dados ou mídias em `localStorage`. Cache de metadados e fila offline (`sync_queue`) em IndexedDB, além do cache de URLs assinadas em memória, são zerados no logout manual e automático.

## Higiene de histórico Git

O tag `v0.1.0-legacy` no histórico Git anterior à contenção contém a antiga senha hardcoded da versão protótipo. Mantenha o repositório privado ou reescreva o histórico antes de qualquer compartilhamento externo.
