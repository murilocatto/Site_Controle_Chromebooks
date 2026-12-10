# Produto

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Equipe de TI do Anglo Pinda, responsável pelos empréstimos e devoluções de Chromebooks e carregadores na escola.

## Product Purpose

Registrar quem está com cada equipamento e em que condições ele saiu ou voltou. A equipe consulta o inventário, acompanha a manutenção e emite os termos de entrega e devolução.

## Operating Context

- O Resumo abre direto no balcão, com Emprestar e Devolver em primeiro lugar.
- O balcão usa uma estação autorizada, com acesso direto em loopback. A aplicação precisa alcançar o servidor e o Supabase para consultar e gravar movimentações.
- A busca aceita código patrimonial, WMAC e, conforme a tela, nome, RA ou turma. A leitura de QR depende da disponibilidade da câmera.
- Os temas Claro, Sistema e Escuro seguem a preferência da estação. A área de assinatura mantém o fundo branco para o PDF.

## Capabilities and Constraints

- **Kits fixos** registra entregas e devoluções e emite os termos com os dados do kit.
- **Reservas** cobre empréstimos diários e substituições durante manutenção.
- **Inventário** reúne cadastros individuais, em lote e por planilha CSV ou XLSX, além da consulta e atualização de equipamentos.
- **Relatórios** gera termos, fichas e inventários para o trabalho da equipe.
- O PostgreSQL do Supabase guarda equipamentos, vínculos e movimentações. Fotos e assinaturas ficam em armazenamento privado e são acessadas pela API da aplicação.

## Brand Commitments

Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue. A interface usa preto, branco e cinzas como base. Os rótulos usam português brasileiro, com os nomes das tarefas da escola.

## Product Principles

1. Emprestar e devolver são as primeiras ações da tela inicial.
2. A ficha do equipamento reúne situação, vínculo e histórico.
3. A interface só confirma um registro depois da gravação. Se a atualização falhar, o operador pode tentar de novo na mesma tela.

## Accessibility & Inclusion

Dê prioridade à leitura em claro e escuro, alvos de toque amplos e navegação por teclado. Use texto junto aos ícones de estado e mantenha o foco visível nos controles.
