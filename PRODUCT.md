# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Equipe de TI do Colégio Anglo Emílio Ribas (Anglo Pinda, Pindamonhangaba-SP) — um único operador/técnico que atende alunos, professores e coordenação no balcão da escola ao longo do dia letivo, usando notebook/desktop na bancada e celular/tablet circulando pelas salas.

## Product Purpose

Controlar o parque escolar de Chromebooks e carregadores com velocidade de balcão: entregar kits fixos anuais com Termo de Comodato, emprestar reservas diários ou substitutos durante manutenção, registrar devoluções com estado físico e assinatura digital, consultar rapidamente qualquer máquina por código/QR/WMAC e gerar relatórios oficiais (PDF, ZIP e Excel) para coordenação e secretaria.

## Positioning

Diferente de sistemas genéricos de patrimônio que travam o atendimento com formulários longos e login burocrático, o Anglo ChromeControl opera em ritmo de balcão escolar: abre direto na operação, permite entregar com cadastro parcial sinalizado (sem travar a fila), vincula automaticamente kit fixo em manutenção ao reserva substituto e emite os termos oficiais da escola (Entrega e Devolução v2.0) com foto e assinatura digital.

## Operating Context

- Bancada de TI da escola (luz ambiente variada — exige tema claro e tema escuro confortáveis).
- Atendimento rápido presencial com leitor de QR Code/código de barras ou digitação curta de códigos alfanuméricos livres (1 a 40 caracteres) e WMAC.
- Uso frequente em celular (390px) para tirar foto do aparelho, colher assinatura com o dedo e ler QR na sala.
- Operação local imediata via IndexedDB (sem barreira de login, por decisão explícita do operador) com backup/restauração JSON e compatibilidade opcional com Supabase + fila offline.

## Capabilities and Constraints

- **Acesso direto sem login:** sem tela de entrada nem menus de conta na operação local.
- **Módulos obrigatórios:** Resumo operacional (balcão rápido por código/QR, saúde da frota, reservas em atraso, trocas fixo↔reserva em andamento, cadastros pendentes, movimentações recentes), Kits fixos (com Termo de Comodato v2.0 e Termo de Devolução v2.0), Reservas (substituição de fixo quebrado, esqueceu em casa, uso em aula), Inventário (cadastro unitário, em lote, importação `.xlsx`/`.csv`, edição de WMAC, busca e ações rápidas) e Relatórios (Central de Contratos, Ficha Individual, Inventário Geral e Por Turma em PDF/ZIP/XLSX).
- **Tema Claro / Sistema / Escuro** funcional e instantâneo, mantendo a área de desenho da assinatura digital clara para impressão limpa em PDF.
- **Segurança e LGPD:** CSP `script-src 'self'` (zero inline script), minimização de dados de menores (sem CPF/endereço no banco), anonimização de vínculos encerrados, zero `window.confirm` (modais acessíveis com foco gerenciado).

## Brand Commitments

- **Instituição:** Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue.
- **Paleta institucional oficial (referência de marca):** Anglo Pinda azul `#005490` / marinho `#0F294A`; Emílio Ribas (Infantil/Fund.) azul `#3280C1` e verde `#7BAA4D`; Ensino Médio/Curso preto, branco e amarelo.
- **Voz:** português brasileiro direto, operacional e humano — zero jargão corporativo/robótico, zero caixa alta decorativa.

## Evidence on Hand

- Base React + TypeScript + Vite + Tailwind + IndexedDB/Supabase totalmente funcional (31 suítes Vitest / 193 testes + Playwright E2E).
- Logos oficiais da escola existem em `D:/IMAGENS/Logos` (não recriar logos por SVG improvisado).
- Inventário de demonstração local com 20 Chromebooks, 20 carregadores, 4 kits fixos, 1 troca em manutenção e 2 reservas ativos.

## Product Principles

1. **Velocidade de balcão acima de burocracia:** encontrar uma máquina, entregar ou devolver deve levar segundos, nunca múltiplos cliques em modais escondidos.
2. **Hierarquia real, zero decoração de template:** nenhum grid genérico de 4 caixinhas KPI nem "tela cinza com botão azul" padrão Tailwind.
3. **Legibilidade impecável em claro e escuro:** tipografia com personalidade real (fonte dedicada, nunca system-ui genérico), números tabulares e superfícies com contraste e profundidade reais.
4. **Confiabilidade operacional:** toda ação crítica tem feedback claro, confirmação acessível e trilha de histórico.

## Accessibility & Inclusion

- Operador com TEA + TDAH: interface precisa ser calma, cristalina, sem poluição visual, sem ruído repetitivo e com foco imediato no que importa agora.
- Alvos de toque ≥ 44px, contraste WCAG AA em claro e escuro, navegação completa por teclado (`Ctrl+K`, `Tab`, `Esc`) e respeito a `prefers-reduced-motion`.
