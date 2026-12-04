# Modelo de Ameaca e Seguranca - Anglo ChromeControl

## Ativos protegidos
- Contas e sessoes da equipe de TI (`admin` e `operator`)
- Inventario de Chromebooks e carregadores (etiquetas `001` a `500`) e historico de custodias
- Fotos de entrega e assinaturas digitais de alunos e responsaveis (dados pessoais de menores - LGPD)
- Logs de auditoria de criacao, edicao, entrega, devolucao e exclusao logica

## Atores
- Administrador de TI (`admin`): gerencia usuarios, inventario, entregas, devolucoes, relatorios e politicas de retencao
- Operador de TI (`operator`): registra entregas, devolucoes e consultas de inventario
- Usuario nao autenticado / externo: nenhum acesso a leitura ou escrita (deny-by-default)

## Superficies de ataque
- Autenticacao e gerenciamento de sessao (substituicao do login local forjavel por Supabase Auth)
- Politicas de autorizacao no banco (RLS deny-by-default por papel no Postgres)
- Storage de fotos e assinaturas (bucket privado, URLs assinadas com expiracao curta, bloqueio de acesso direto)
- Fila offline e sincronizacao PWA (validacao server-side via schema Zod, controle de concorrencia por `version`/`updated_at`, operacoes idempotentes)
- Exportacao de relatorios (`xlsx` 0.18.5 e `jspdf` 2.5.2 com CVEs -> substituir por alternativas mantidas)
- Exposicao de rede e cabecalhos HTTP (dev server apenas em `127.0.0.1`, CORS com allowlist por ambiente, CSP, HSTS, rate limit no login)

## Requisitos LGPD (menores)
- Minimizar dados coletados ao estritamente necessario para controle patrimonial
- Base legal documentada pela instituicao (cumprimento de obrigacao / execucao de contrato escolar / controle patrimonial)
- Armazenamento exclusivo em bucket privado com URL assinada de curta duracao (ex.: 60s)
- Retencao definida e rotina de expurgo/anonimizacao apos encerramento do ano letivo ou devolucao definitiva
- Suporte a exportacao e exclusao mediante solicitacao do titular/responsavel
- Logs de sistema e erros nunca devem gravar fotos, assinaturas ou dados pessoais
