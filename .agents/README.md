# Customizacoes do projeto (.agents)

Esta pasta guarda regras, skills, subagentes e MCPs especificos deste repositorio.

- `rules/*.md`: regras adicionais carregadas automaticamente para este projeto.
- `skills/<nome>/SKILL.md`: procedimentos repetiveis proprios deste repositorio.
- `agents/<nome>.md`: subagentes especificos do projeto, se necessarios.
- `mcp_config.json`: servidores MCP restritos ao projeto (ex.: Supabase em modo somente leitura).

Regras e skills globais vivem em `C:\Users\Interno\Documents\Dev\_env\config` e nao devem ser duplicadas aqui.
