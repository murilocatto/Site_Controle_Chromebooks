# ADR 0003: Servidor local do balcão e banco como fonte única

- **Data:** 2026-12-09
- **Status:** Aceito. Substitui os itens de login, cache IndexedDB e fila offline da ADR 0001.

## Contexto
A escola pediu que o app abra sem login. A versão 2 resolvia isso com dados no IndexedDB do navegador, seed de exemplo, fila de sincronização e backup local, o que deixava duas fontes de verdade e nenhuma garantia de que outra estação visse a mesma movimentação. O pedido seguinte foi usar o banco "igual gente".

## Decisão
- O Supabase (Postgres, RLS, RPCs e Storage privado) é a única fonte de dados. O navegador não guarda dados nem mídia.
- Um servidor Node (`server/start.ts`) roda na estação do balcão, escuta só em `127.0.0.1`, serve o build e expõe `POST /api/workspace`.
- O servidor autentica no Supabase com uma conta de operador dedicada, lida do `.env`. O front-end nunca recebe chave ou sessão.
- Cada ação é validada por um schema zod estrito e vira uma chamada de repositório (RPC ou leitura sob RLS).
- A API exige a origem local e o cabeçalho `X-ChromeControl`, aceita só JSON e tem limite de tamanho, taxa e concorrência.
- O Vite monta a mesma API no dev e no preview (`kioskApi`), de modo que o fluxo testado é o de produção.

## Alternativas consideradas
- **Login por pessoa no navegador:** dá rastreabilidade individual, mas foi recusado pela escola.
- **Chave publicável com políticas para `anon`:** dispensa servidor, mas abriria os dados de menores a qualquer pessoa que tenha a URL do projeto.
- **Manter IndexedDB com sincronização:** funciona offline, mas exige resolver conflitos e mantém duas fontes de verdade.

## Consequências
- Positivas: uma única fonte de dados, nenhum segredo no navegador, nenhuma tela de login e o mesmo estado em todas as estações.
- Negativas: o balcão depende de rede até o Supabase. Toda estação precisa de Node e do `.env`. A auditoria registra a conta do balcão, não a pessoa que operou.
- A conta do balcão deve ter papel `operator`, nunca `admin`. Rotação de senha segue o procedimento do Supabase Auth.
