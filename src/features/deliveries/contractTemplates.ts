import type { ReturnCondition } from '../../types';

export const FIXED_CONTRACT_VERSION = 'v2.0';

export const ANGLO_INSTITUTION = {
  legalName: 'ORGANIZAÇÃO GAMA ATIVIDADES EDUCACIONAIS LTDA. - COLÉGIO ANGLO',
  shortName: 'Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue',
  unitName: 'Anglo Pindamonhangaba',
  address: 'Av. Antônio Pinheiro Júnior, nº 1500, CEP 12412-010, Pindamonhangaba/SP',
  cnpj: '06.219.875/0001-65',
  city: 'Pindamonhangaba/SP',
  indemnityAmount: 'R$ 1.500,00 (um mil e quinhentos reais)',
  deliveryCheckBusinessDays: 5,
  returnReviewBusinessDays: 15,
} as const;

export interface ContractSection {
  heading: string;
  items: string[];
}

export interface ReturnConditionOption {
  value: Exclude<ReturnCondition, ''>;
  label: string;
  description: string;
}

export const RETURN_CONDITION_OPTIONS: ReturnConditionOption[] = [
  {
    value: 'good',
    label: 'Em perfeito estado',
    description: 'Equipamento e carregador íntegros, sem avarias aparentes.',
  },
  {
    value: 'damaged',
    label: 'Com avaria no Chromebook',
    description: 'Apresenta dano físico, falha de tela, teclado, carcaça ou bateria.',
  },
  {
    value: 'missing_charger',
    label: 'Sem carregador devolvido',
    description: 'Chromebook devolvido em condições de uso, mas carregador pendente.',
  },
  {
    value: 'damaged_and_missing_charger',
    label: 'Com avaria e sem carregador',
    description: 'Chromebook apresenta avaria registrada e o carregador não foi devolvido.',
  },
];

export function getReturnConditionLabel(
  condition: ReturnCondition | string | null | undefined
): string {
  switch (condition) {
    case 'good':
      return 'Em perfeito estado';
    case 'damaged':
      return 'Com avaria no Chromebook';
    case 'missing_charger':
      return 'Sem carregador devolvido';
    case 'damaged_and_missing_charger':
      return 'Com avaria e sem carregador';
    default:
      return 'Não informado';
  }
}

export function buildComodatoEquipmentRecital(
  model: string,
  code: string,
  wmac?: string
): string {
  const cleanModel = model.trim() || 'Chromebook Educacional';
  const cleanCode = code.trim() || 'Não informado';
  const cleanWmac = (wmac ?? '').trim();
  const wmacSegment = cleanWmac ? `, WMAC ${cleanWmac}` : '';
  return `Equipamento objeto deste comodato: ${cleanModel}, código/série ${cleanCode}${wmacSegment}, customizado com conteúdo pedagógico para uso educacional.`;
}

export const FIXED_DELIVERY_CONTRACT: {
  title: string;
  subtitle: string;
  preamble: string[];
  sections: ContractSection[];
  clauses: string[];
} = {
  title: 'TERMO DE COMODATO',
  subtitle:
    'Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue (Organização Gama Atividades Educacionais Ltda.) - CNPJ 06.219.875/0001-65',
  preamble: [
    'CONSIDERANDO que o Chromebook disponibilizado possui finalidade estritamente educacional e é customizado com conteúdo pedagógico para apoio às atividades escolares do aluno;',
    'CONSIDERANDO que o equipamento integra regime de comodato celebrado entre a COMODANTE e a SOMOS SISTEMAS DE ENSINO S/A, sendo cedido a título gratuito ao COMODATÁRIO durante o vínculo regular do aluno;',
    'CONSIDERANDO a identificação do equipamento pelo seu modelo, código/número de série e endereço MAC (WMAC), conferidos no ato da entrega e registrados no sistema institucional.',
  ],
  sections: [
    {
      heading: '1. OBJETO',
      items: [
        '1.1. Constitui objeto do presente Termo de Comodato o empréstimo, a título gratuito, pela COMODANTE ao COMODATÁRIO, do Chromebook identificado abaixo pelo seu modelo, código/número de série e endereço MAC (WMAC), cuja conferência é formalizada no ato da entrega.',
        '1.2. Eventuais questões referentes a atualizações, erros, defeitos ou quaisquer problemas técnicos no Chromebook deverão ser reportados à COMODANTE, responsável pelo encaminhamento ao suporte técnico dos equipamentos.',
      ],
    },
    {
      heading: '2. DESTINAÇÃO ESPECÍFICA',
      items: [
        '2.1. O uso do Chromebook pelo COMODATÁRIO será vinculado exclusivamente às atividades educacionais do aluno, conforme orientação da COMODANTE.',
        '2.2. Em hipótese alguma poderá o COMODATÁRIO por si, seus prepostos ou por terceiros, modificar, adaptar ou fazer quaisquer alterações no Chromebook, desmontá-lo ou nele executar conserto ou reparo, nem consentir que se apaguem ou retirem quaisquer inscrições, desenhos, chapas ou números de identificação nele aposto. Em caso de avarias ou mau funcionamento do Chromebook, deverá o COMODATÁRIO notificar, imediatamente, à COMODANTE.',
      ],
    },
    {
      heading: '3. VIGÊNCIA',
      items: [
        '3.1. O presente Termo terá início na data de sua assinatura e vigorará pelo período em que o aluno estiver regularmente matriculado na COMODANTE. As PARTES acordam desde já que, caso o CONTRATO DE PRESTAÇÃO DE SERVIÇOS EDUCACIONAIS que COMODANTE e COMODATÁRIO têm entre si já firmado seja, por qualquer motivo, rescindido, fica também rescindido o presente Termo de Comodato sem qualquer ônus às PARTES.',
        '3.2. As PARTES desde já acordam que, com o fim da vigência do presente Termo, o Chromebook aqui tratado deverá ser devolvido à COMODANTE em bom estado de conservação e dentro de sua embalagem original contendo a máquina e o carregador.',
      ],
    },
    {
      heading: '4. ENTREGA',
      items: [
        '4.1. A COMODANTE entregará o Chromebook ao COMODATÁRIO após a assinatura do presente Termo. No ato da entrega o COMODATÁRIO deverá conferir a identificação da máquina que receberá e assinar o Recibo/Termo de Entrega.',
        '4.2. A partir da data de entrega do Chromebook, o COMODATÁRIO terá o prazo de 5 (cinco) dias úteis para conferi-lo e apontar para a COMODANTE, detalhadamente e por escrito, qualquer divergência apresentada pelo equipamento. Caso o COMODATÁRIO não entregue tempestivamente tal apontamento por escrito, o equipamento entregue pela COMODANTE será considerado adequado para todos os fins deste Termo.',
      ],
    },
    {
      heading: '5. OBRIGAÇÕES DO COMODATÁRIO',
      items: [
        '5.1. Conservar o Chromebook emprestado, como se seu fosse. Não customizar o aparelho com desenhos e escritas e não colocar adesivos e outros tipos de adereços.',
        '5.2. Utilizar o Chromebook adequadamente, de acordo com a sua destinação, finalidade e natureza, sob pena de indenização.',
        '5.3. Avisar imediatamente à COMODANTE, por escrito, sempre que, por algum motivo, houver ameaça de penhora, arresto, embargo ou qualquer outra constrição do Chromebook objeto deste termo, obrigando-se, ainda, a declará-lo como sendo de posse exclusiva da COMODANTE, sempre que qualquer litígio administrativo ou judicial possa afetá-lo de qualquer forma.',
        '5.4. Restituir o Chromebook à COMODANTE, após o término ou rescisão do Contrato de Prestação de Serviços Educacionais, deste Termo e/ou do contrato firmado entre COMODANTE e SOMOS SISTEMAS DE ENSINO S/A em boas condições de uso e de acordo com o previsto no item 3.2.',
      ],
    },
    {
      heading: '6. RESPONSABILIDADE PELOS PREJUÍZOS',
      items: [
        '6.1. Em caso de perda, roubo ou danos irreparáveis causados por uso inadequado do Chromebook ora entregue, compromete-se o COMODATÁRIO a indenizar a COMODANTE em R$ 1.500,00 (um mil e quinhentos reais), cujo pagamento deverá ocorrer no prazo de 10 (dez) dias da constatação da respectiva ocorrência.',
        '6.2. Em caso de extravio ou perda do carregador, o mesmo deverá ser substituído por um igual e original; o responsável poderá entrar em contato com o colégio, que encaminhará as especificações para a compra e substituição do mesmo.',
      ],
    },
    {
      heading: '7. FORO E FORMALIZAÇÃO',
      items: [
        '7.1. As partes elegem o foro da comarca de Pindamonhangaba/SP como o único competente para dirimir as questões decorrentes deste Termo, com renúncia expressa a qualquer outro, por mais privilegiado que seja.',
        '7.2. E, por estarem assim justas e contratadas, formalizam as PARTES este Termo (por aceite e assinatura digital no sistema ou em 2 vias impressas de igual teor e forma), na presença das testemunhas abaixo, para que produza seus jurídicos e regulares efeitos, obrigando as PARTES e seus cessionários e sucessores a qualquer título.',
      ],
    },
  ],
  clauses: [
    'Objeto e uso educacional: empréstimo gratuito do Chromebook identificado (modelo, código/série e WMAC) exclusivamente para atividades escolares, vedadas alterações, consertos por terceiros ou retirada de identificações.',
    'Prazo de conferência na entrega: o COMODATÁRIO dispõe de 5 (cinco) dias úteis a contar do recebimento para apontar por escrito eventuais divergências no equipamento.',
    'Conservação e proibição de adesivos: zelar pelo equipamento sem customizações, desenhos, escritas, adesivos ou adereços, comunicando imediatamente qualquer defeito ou avaria ao colégio.',
    'Indenização, carregador e devolução: em perda, roubo ou dano irreparável por mau uso aplica-se indenização de R$ 1.500,00 em até 10 dias; extravio do carregador exige reposição por modelo igual e original; ao término da vigência, devolver máquina e carregador dentro da embalagem original.',
  ],
};

export const FIXED_RETURN_CONTRACT = {
  title: 'TERMO DE DEVOLUÇÃO DE CHROMEBOOK',
  subtitle: 'TERMO DE ENCERRAMENTO DA CESSÃO DE USO DO EQUIPAMENTO',
  declaration:
    'A ORGANIZAÇÃO GAMA ATIVIDADES EDUCACIONAIS LTDA. - COLÉGIO ANGLO, pessoa jurídica de direito privado, inscrita no CNPJ/MF sob o nº 06.219.875/0001-65, com sede na Avenida Antônio Pinheiro Júnior, nº 1500, CEP 12412-010, Pindamonhangaba/SP, doravante denominada COMODANTE, declara, para os devidos fins, que recebeu, nesta data, do(a) aluno(a) acima identificado(a), ou de seu representante legal, o equipamento eletrônico disponibilizado anteriormente por meio de Termo de Comodato.',
  formalizationParagraphs: [
    'O presente instrumento tem por finalidade formalizar a restituição física do equipamento à COMODANTE e registrar o cumprimento da obrigação de devolução, nos limites dos itens efetivamente recebidos e das condições verificadas no ato da entrega.',
    'O recebimento registrado neste ato possui caráter provisório quanto à integridade técnica interna. A COMODANTE, por meio do seu setor de TI, disporá do prazo de 15 (quinze) dias úteis, contados a partir da data da devolução, para realizar revisão técnica completa (hardware, tela, teclado, bateria, sistema operacional e carregador) e comunicar formalmente por escrito eventuais avarias ocultas, defeitos por mau uso ou pendências constatadas.',
    'O presente termo passa a integrar o respectivo Termo de Comodato e o Contrato de Prestação de Serviços Educacionais firmados entre as partes, para todos os efeitos pertinentes.',
  ],
  clauses: [
    'Conferência de itens devolvidos: registro formal da restituição física do Chromebook, do carregador vinculado e da embalagem original (caixa de papelão), conforme estado verificado no recebimento.',
    'Revisão técnica em 15 dias úteis: o recebimento possui caráter provisório quanto à integridade técnica interna, dispondo o Setor de TI de até 15 (quinze) dias úteis para inspeção completa e comunicação por escrito de eventuais avarias ocultas ou pendências.',
    'Integração contratual: este termo integra o respectivo Termo de Comodato e o Contrato de Prestação de Serviços Educacionais firmados entre as partes para todos os efeitos legais.',
  ],
};
