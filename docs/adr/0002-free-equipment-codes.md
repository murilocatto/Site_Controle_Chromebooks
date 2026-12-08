# ADR 0002: Codigos Alfanumericos Livres para Equipamentos

- **Data:** 2026-12-07
- **Status:** Aceito

## Contexto
A versao inicial restringia os codigos de Chromebooks e carregadores ao intervalo numerico `001` a `500` (`^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$`) e exibia prefixos artificiais `CB-` e `CAR-` na interface. Na operacao escolar real, os equipamentos possuem etiquetas patrimoniais alfanumericas variadas (como numeros de serie ou codigos acima de 500) e a equipe de TI precisa registrar esses codigos exatamente como estao impressos nas maquinas e fontes, sem reetiquetar todo o parque nem forcar preenchimento com zeros a esquerda.

## Decisao
Substituir a restricao estrita `001..500` por codigos alfanumericos livres normalizados no banco (`supabase/migrations/0005_free_equipment_codes.sql`) e nos schemas compartilhados (`src/shared/schemas/inventory.ts` e `src/shared/schemas/delivery.ts`):

1. **Normalizacao canonica:** remover espacos nas bordas, colapsar multiplos espacos internos em um unico espaco e converter para maiusculas (`normalize_equipment_code` / `normalizeEquipmentCode`).
2. **Validacao segura:** exigir de 1 a 40 caracteres no padrao `^[A-Z0-9][A-Z0-9._/ -]{0,39}$`. O primeiro caractere obrigatoriamente alfanumerico bloqueia prefixos de formula em planilhas (`=`, `+`, `-`, `@`), caracteres de controle e tags HTML (`<`, `>`).
3. **Exibicao exata na interface:** exibir `eq.code` diretamente nas telas, modais, QR Codes e relatorios, sem forcar prefixos `CB-` ou `CAR-` na UI nem zero-padding (`004`).
4. **Identificador composto interno:** manter a unicidade por `(type, code)` com `deleted_at is null` no PostgreSQL e preservar `CB-<code>` / `CAR-<code>` apenas como chave composta interna (`tag` / `id`) para evitar colisoes entre Chromebook e carregador de mesmo codigo.
5. **Cadastro em lote sem teto de 500 no valor:** aceitar qualquer intervalo inteiro positivo (`start >= 1`), mantendo limite maximo de 500 itens gerados por operacao para evitar abuso ou travamento.

## Alternativas consideradas
- **Opcao A (Expandir faixa numerica para 001..9999):** simples no curto prazo, mas ainda impede numeros de serie ou codigos de patrimonio com letras (ex.: `NXH8YAL001`, `5CD2410KLM`).
- **Opcao B (Codigo livre sem normalizacao ou sem regex ancorada):** aceitaria duplicatas por diferenca de caixa/espacos (`ab 1` vs `AB  1`) e abriria vetor para caracteres de controle ou Excel Formula Injection. Rejeitada por seguranca e integridade.

## Consequencias
- **Positivas:** leitura direta de codigos de barras/QR de fabrica e etiquetas patrimoniais existentes, menor atrito no balcao e suporte a parques maiores sem limite artificial de 500 unidades.
- **Negativas / Trade-offs:** codigos legados ja gravados com zeros a esquerda (ex.: `001`) permanecem validos como `'001'`, coexistindo com novos codigos numericos sem zero-padding (ex.: `'1024'`) ou alfanumericos; ordenacao na interface usa comparacao natural (`localeCompare` com `numeric: true`).
