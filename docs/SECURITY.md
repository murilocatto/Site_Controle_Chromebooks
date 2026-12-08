# Segurança e LGPD

Documentação dos controles aplicados na versão `2.0.0` do Anglo ChromeControl.

## Modo de acesso e autenticação

- **Acesso operacional direto (padrão local):** por decisão operacional, o painel abre diretamente em modo local (IndexedDB no navegador) sem barreira de login para uso interno da equipe de TI, com `ConfirmDialog` acessível em todas as ações destrutivas, aviso de privacidade LGPD e anonimização de vínculos encerrados.
- **Módulo de autenticação remota e MFA (Supabase):** mantido íntegro e testado (`authService.ts`, `mfaService.ts`, `LoginRateLimiter` com backoff exponencial após 3 falhas, verificação no servidor via `getUser()`, suporte TOTP e reautenticação para alterações sensíveis) caso o ambiente seja publicado com controle de sessão multiusuário.
- Logger de segurança estruturado (`securityLogger.ts`) com redação automática de campos sensíveis/PII (senhas, tokens, e-mails, RA, nomes e data URLs).
- Recuperação de senha com resposta neutra anti-enumeração (`ok: true` mesmo em `429` / `over_email_send_rate_limit`), cooldown local de 60s na primeira solicitação (`anglo_reset_rate_limit`, `maxAttempts: 1`, `baseLockSeconds: 60`) e `redirectTo` canônico (`${origin}/`) validado por `isOriginAllowed()`.
- Isolamento do fluxo `PASSWORD_RECOVERY` entre recarregamentos e abas: a flag `anglo_pending_recovery` em `sessionStorage` e a verificação do claim `amr` do JWT (`recovery` sem `password`) em `getVerifiedSessionUser` impedem a montagem de `AuthenticatedWorkspace` sem invalidar o token temporário antes de `updateUser()`, limpando o cache local (`clearAuthLocalCache()`) imediatamente; ao concluir, a sessão é encerrada para exigir novo login com validação de `profiles.active` no servidor.
- Troca de senha e troca de e-mail em "Minha Conta" exigem reautenticação prévia via `signInWithPassword` com senha atual e rate limiter dedicado (`anglo_reauth_rate_limit`).
- Leitura de parâmetros de callback de autenticação na URL usa mapeamento estrito por allowlist (`otp_expired`, `access_denied`), sem ecoar `error_description` não confiável; links com `type` não suportado (`isUnsupportedType`) ou `type=recovery` combinado com erro são rejeitados com encerramento da sessão e limpeza imediata via `history.replaceState`.
- Encerramento de sessão (`signOutStaff`) executa fallback garantido para `signOut({ scope: 'local' })` quando o logout global retorna erro ou falha na rede, limpando sempre `anglo_pending_recovery` e o cache local.
- Sincronização automática de e-mail confirmado via trigger `trg_auth_users_sync_profile_email` (`supabase/migrations/0004_sync_profile_email.sql`), preservando o bloqueio de atualização direta em `public.profiles` por operadores e registrando a alteração em `public.audit_logs`.
- Perfis autorizados em `public.profiles` (`admin` e `operator`, campo `active = true`). Usuários inativos ou sem perfil são desconectados automaticamente.
- Ações destrutivas (`soft_delete_equipments`, `soft_delete_assignment`, `soft_delete_returned_assignments`), exportação completa em JSON, expurgo de mídias expiradas e anonimização LGPD são restritas a `admin` no frontend e no PostgreSQL.

## Banco de dados e RLS

- `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY` ativos em `profiles`, `equipments`, `assignments` e `audit_logs` (deny-by-default).
- Escritas diretas em `public.assignments` (`INSERT`/`UPDATE`) e `public.equipments` (`UPDATE`) revogadas para `authenticated`.
- Todas as operações de entrega, devolução, manutenção, edição e exclusão rodam em RPCs `SECURITY DEFINER` com `set search_path = public, pg_temp`, `revoke all ... from public, anon`, lock pessimista (`FOR UPDATE`), controle de concorrência otimista (`40001`) e idempotência via `client_mutation_id`.
- Edição de equipamentos (`update_equipment_details`) e importação em lote via planilha (`import_equipments_batch`) exigem membro ativo da TI (`is_active_staff()`), validam códigos e WMAC no Zod e no PostgreSQL e limitam a importação a 500 equipamentos por lote; a limpeza administrativa de contratos devolvidos (`soft_delete_returned_assignments` em `supabase/migrations/0008_ops_cleanup_and_equipment_edit.sql`) exige perfil `admin`, bloqueia contratos ativos com erro `40001`, preserva o status de `public.equipments` e retorna os caminhos de mídia para remoção no Storage privado.
- Códigos de equipamentos normalizados e validados no cliente (Zod) e no PostgreSQL (`supabase/migrations/0005_free_equipment_codes.sql` via `normalize_equipment_code`, `is_valid_equipment_code` e `equipments_free_code_check`), aceitando de 1 a 40 caracteres no padrão `^[A-Z0-9][A-Z0-9._/ -]{0,39}$` para impedir caracteres de controle, XSS e Excel Formula Injection (`=`, `+`, `-`, `@` no início), além de limitar o cadastro em lote a 500 itens por operação contra abuso.
- Trilha de auditoria (`public.audit_logs`) somente leitura para equipe ativa, sem `DELETE`/`TRUNCATE`, e eventos de `profiles` visíveis apenas para `admin`.

## Storage privado e LGPD

- Bucket `custody-media` configurado como privado (`public = false`), limite de `5 MB` e MIME restrito a `image/jpeg`, `image/png` e `image/webp`.
- Nomes de objeto validados por regex estrita (`assignments/<uuid>/(photo|signature|return_signature).(jpg|png|webp)`) no frontend, na policy de `storage.objects` e em `CHECK` constraints de `public.assignments` (`supabase/migrations/0006_fixed_contracts.sql`).
- Visualização de fotos, assinaturas de entrega e assinaturas de devolução (`return_signature`) usa exclusivamente `createSignedUrl(..., 60)` (TTL de 60 segundos), sem chamadas a `getPublicUrl()`.
- Contratos de entrega e devolução nos Chromebooks Fixos (`supabase/migrations/0006_fixed_contracts.sql` e `supabase/migrations/0007_wmac_and_return_box.sql`) registram ciência e versão do termo (`v2.0`: `delivery_contract_accepted`, `delivery_contract_version`, `return_contract_accepted`, `return_contract_version`), estado físico na devolução (`return_condition`, `return_charger_returned`, `return_box_returned`, `return_notes`) e operador responsável (`returned_by`), além do endereço MAC (`wmac`) em `public.equipments`.
- Minimização de dados (LGPD): CPF e endereço residencial do responsável não são armazenados no banco de dados nem coletados na interface; quando necessários em vias impressas, permanecem como linhas em branco no PDF para preenchimento manuscrito.
- Retenção de 180 dias contada a partir da devolução ou encerramento do vínculo (`retention_expires_at`), cobrindo `photo_path`, `signature_path` e `return_signature_path`.
- Expurgo (`purge_expired_custody_media`) e anonimização de vínculos devolvidos (`anonymize_returned_assignment`, incluindo remoção de `return_signature_path`, limpeza de `return_notes` e mascaramento de PII em `audit_logs`) exigem perfil `admin`.

## Frontend, relatórios e modo offline

- Cabeçalhos de segurança em [vercel.json](../vercel.json) (Vercel) e [public/_headers](../public/_headers) (Cloudflare Pages): `Content-Security-Policy` estrita (`script-src 'self'`, `media-src 'self' blob:`), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Permissions-Policy`; em [vercel.json](../vercel.json), `Cache-Control: no-cache, no-store, must-revalidate` para `/`, rotas SPA, `index.html`, `sw.js` e manifesto PWA.
- Exportação `.xlsx` via `write-excel-file/browser` com `{ worker: false }` (compatível com a CSP) e sanitização contra CSV/Excel Formula Injection em todas as células; importação `.xlsx`/`.csv` sem dependências extras com limite de 5 MB por arquivo, 10 MB de XML descomprimido via streaming (`DecompressionStream`) contra ZIP-bombs e teto de 500 linhas por lote.
- Exportação PDF via `jspdf@4.2.1` + `jspdf-autotable@5.0.9`; `pnpm audit --audit-level=high` encerra com 0 vulnerabilidades High/Critical.
- Zero gravação de dados ou mídias em `localStorage`. Cache de metadados e fila offline (`sync_queue`) em IndexedDB, além do cache de URLs assinadas em memória, são zerados no logout manual e automático.

## Higiene de histórico Git

O tag `v0.1.0-legacy` no histórico Git anterior à contenção contém a antiga senha hardcoded da versão protótipo. Mantenha o repositório privado ou reescreva o histórico antes de qualquer compartilhamento externo.
