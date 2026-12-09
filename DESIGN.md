# Interface do controle de Chromebooks

## Balcão

A primeira decisão é emprestar ou receber um Chromebook. Os dois botões ficam visíveis na entrada, inclusive no celular. O saldo disponível acompanha Emprestar. A quantidade em uso e as reservas diárias em atraso acompanham Devolver.

Abaixo das ações aparecem as quatro movimentações mais recentes, com equipamento, responsável quando conhecido e horário. Inventário concentra consulta da frota, estado físico e manutenção. Kits fixos e Reservas guardam os cadastros e seus termos.

## Aparência

- Em tema claro, o fundo é branco, a ação principal usa preto e a ação secundária usa cinza claro. No escuro, texto e ação principal passam a claros. Os valores dos dois temas ficam em `src/index.css`.
- Texto e ícone identificam o estado. O vermelho sinaliza erros, manutenção e ações destrutivas.
- Geist compõe rótulos, títulos e nomes. Geist Mono identifica códigos de patrimônio. As fontes e a licença ficam em `public/fonts/`.
- As listas compartilham alinhamento e divisórias discretas. As sombras ficam nas janelas sobrepostas. A superfície da assinatura permanece branca para impressão.

## Interação

O empréstimo abre o formulário de reserva. A devolução permite localizar o empréstimo por pessoa, código, RA ou turma, conferir o equipamento e registrar o retorno. Kits fixos seguem para o termo de devolução. Em trocas, o operador escolhe se o fixo já pode retornar ao titular.

Durante uma gravação, a interface indica que a solicitação está em andamento. Se os dados estiverem indisponíveis na primeira abertura, a tela oferece nova tentativa. Depois da primeira leitura, o aviso de conexão mantém a tela e os campos preenchidos disponíveis.
