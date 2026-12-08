# Design System — Anglo ChromeControl

<!-- impeccable:design-schema 1 -->
<!-- seed:7a22b411743b9d8e · mode: operate · world: bancada-anglo-mapa-carrinho -->

## Direção visual (Bancada Anglo + Mapa Vivo do Carrinho)

Inspirada na bancada técnica de TI escolar e no carrinho físico numerado de recarga de Chromebooks do Colégio Anglo Emílio Ribas (Anglo Pinda). Foge do padrão genérico cinza+azul do Tailwind combinando **pedra arquitetônica quente** no modo claro, **barra lateral institucional em marinho Anglo profundo**, **carvão fosco quente** no modo escuro, tipografia dedicada self-hosted e o **Mapa Vivo do Carrinho** como peça central interativa do `Resumo`.

## Paleta de cores

### Modo Claro (Pedra Quente + Marinho Anglo)
- Fundo da página (`--surface-page`): `#F5F3EE`
- Superfície de trabalho (`--surface-card`): `#FFFFFF`
- Superfície rebaixada / inputs (`--surface-recessed`): `#EDEAE3`
- Barra lateral institucional (`--surface-rail`): `#0B1F3A` (texto `#F7F5F0`, item ativo `#16345C`)
- Borda hairline (`--border-subtle`): `#E4DFD6`
- Texto primário (`--ink-primary`): `#161513`
- Texto secundário (`--ink-secondary`): `#57534E`
- Ação primária: `#0B1F3A` (hover `#163A6B`) · foco `#005490`

### Modo Escuro (Carvão de Estúdio + Marinho Noturno)
- Fundo da página (`--surface-page`): `#0E1116`
- Superfície de trabalho (`--surface-card`): `#151921`
- Superfície rebaixada / inputs (`--surface-recessed`): `#0C0F14`
- Barra lateral (`--surface-rail`): `#090C11` (borda `#1E242E`, item ativo `#1A2230`)
- Borda hairline (`--border-subtle`): `#242B37`
- Texto primário (`--ink-primary`): `#F3F1EC`
- Texto secundário (`--ink-secondary`): `#9CA3AF`
- Ação primária: `#2B7CD3` (hover `#3B8CE3`)

### Semântica de estado (Claro / Escuro)
- **Disponível:** `#0F766E` / `#2DD4BF` (teal-esmeralda)
- **Fixo em uso:** `#005490` / `#38BDF8` (azul Anglo)
- **Reserva em uso:** `#B45309` / `#F59E0B` (âmbar ocre)
- **Em manutenção:** `#BE123C` / `#FB7185` (vermelho sinalização)

## Tipografia (self-hosted em `public/fonts/`)
- **Interface e títulos:** `IBM Plex Sans` (variável 400–800, tracking `-0.025em` em headings).
- **Códigos, WMAC, RA, horários e contadores:** `JetBrains Mono` (variável 400–700) + `tabular-nums`.

## Regras de superfície e movimento
- **Elevação declarada uma única vez:** superfícies usam borda `1px` nítida (nunca borda + sombra difusa). Sombras suaves com offset ficam apenas em camadas flutuantes (Modais, Paleta `Ctrl+K`, Toast).
- **Assinatura de produto:** `Mapa Vivo do Carrinho` — grade tátil com os slots numerados (`001`–`020`+) clicáveis direto no `Resumo`, com dock de ação rápida em 1 clique.
- **Troca de tema instantânea:** classe transitória `theme-switching` evita flash de botões durante a troca Claro/Escuro.
- **Área de assinatura digital:** sempre papel claro (`.signature-paper`) para exportação fiel em PDF.
