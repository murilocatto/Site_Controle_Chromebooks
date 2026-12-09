# Segurança e LGPD

Controles da versão `3.0.0` (servidor do balcão + Supabase).

## Modelo de acesso

- O app não tem tela de login: quem usa é a estação do balcão. Por isso o servidor escuta **somente em `127.0.0.1`** (`server/start.ts`) e não pode ser exposto na rede.
- O servidor entra no Supabase com uma **conta de operador dedicada**. As credenciais ficam no `.env` da estação, que é ignorado pelo git. A sessão é recusada se `profiles.role` não for `operator` ou se `profiles.active` for falso (`server/database.ts`).
- Administradores continuam existindo no banco e precisam de **MFA (aal2)** para ler dados de custódia ou chamar RPCs administrativas (`0010_require_admin_mfa.sql`).
- O front-end não recebe chave, token nem sessão do Supabase.

## API local (`/api/workspace`)

`server/http.ts` recusa a requisição antes de tocar no banco quando:

| Condição | Resposta |
| --- | --- |
| `Origin` diferente de `http://127.0.0.1:<porta>` | 403 |
| Sem o cabeçalho `X-ChromeControl: workspace` (proteção CSRF) | 403 |
| Método diferente de `POST` | 405 |
| Corpo que não é `application/json` | 415 |
| Corpo acima de 15 MB | 413 |
| JSON inválido ou ação fora do schema zod (`server/workspace.ts`, objetos estritos) | 400 |
| Mais de 180 requisições/min ou 6 simultâneas | 429 |
| Banco não configurado ou conta recusada | 503 |

Todas as respostas usam `Cache-Control: no-store` e `nosniff`. Erros do banco viram mensagens neutras, sem detalhes internos. O log é JSON estruturado e não registra dados pessoais (`src/shared/security/securityLogger.ts` faz a redação no cliente).

## Cabeçalhos HTTP

O servidor envia CSP estrita (`default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin` e `Permissions-Policy` (câmera só na própria origem, para o leitor de QR). Os assets com hash usam cache imutável. HTML, service worker e API usam `no-store`. HSTS não se aplica, porque o tráfego não sai do loopback. O trecho até o Supabase usa HTTPS.

## Banco de dados e RLS

- RLS com `FORCE` em `profiles`, `equipments`, `assignments` e `audit_logs` (negar por padrão).
- `INSERT` e `UPDATE` diretos em `assignments` e `equipments` estão revogados. Entrega, devolução, manutenção e edição passam por RPCs `SECURITY DEFINER` com `search_path` fixo, `FOR UPDATE`, conflito de versão (`40001`) e idempotência por `client_mutation_id`.
- Repetições paralelas da mesma entrega são serializadas por `client_mutation_id` e resultam num único vínculo (`0011_serialize_delivery_retries.sql`).
- Códigos de equipamento são normalizados e validados no zod e no Postgres (1 a 40 caracteres, sem caracteres de controle nem início de fórmula). Os lotes têm no máximo 500 itens.
- `audit_logs` só aceita leitura pela equipe, sem `DELETE` nem `TRUNCATE`. Não há exclusão em massa pela interface.
- Cada migration tem rollback em `supabase/rollbacks/`. `supabase/tests/check-local.mjs` executa as migrations, as políticas e as RPCs num Postgres local (PGlite).

## Storage privado e LGPD

- O bucket `custody-media` é privado: até 5 MB por arquivo, só JPEG, PNG ou WebP, com caminho validado por regex no zod, na policy do Storage e em `CHECK`.
- Fotos e assinaturas são baixadas pelo servidor e entregues à tela como blob. Não existe URL pública ou assinada no navegador.
- A retenção é de 180 dias após a devolução (`retention_expires_at`). O expurgo e a anonimização são exclusivos de `admin`.
- CPF e endereço do responsável não são coletados. Quando o termo impresso precisa deles, vão à mão em linhas em branco.
- Nada de dado ou mídia fica guardado no navegador. O `localStorage` guarda só o tema.

## Planilhas e PDF

- O `.xlsx` é exportado sem worker (compatível com a CSP) e com as células protegidas contra injeção de fórmula.
- A importação de `.xlsx`/`.csv` aceita até 5 MB, 10 MB de XML descompactado (proteção contra ZIP bomb) e 500 linhas.
- `pnpm audit` sem vulnerabilidades conhecidas em 09/12/2026.

## Histórico Git

O tag `v0.1.0-legacy` contém a senha fixa do protótipo original. Mantenha o repositório privado ou reescreva o histórico antes de abrir o código.
