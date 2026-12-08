import type { ReturnCondition } from '../../types';

export const FIXED_CONTRACT_VERSION = 'v1.0';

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

export const FIXED_DELIVERY_CONTRACT = {
  title: 'TERMO DE RESPONSABILIDADE E RECEBIMENTO DE CHROMEBOOK FIXO',
  subtitle: 'Colégio Anglo Emílio Ribas (Anglo Pindamonhangaba) - Setor de TI',
  clauses: [
    'O titular declara receber o Chromebook identificado neste termo e, quando aplicável, o respectivo carregador, para uso exclusivamente educacional e institucional nas atividades escolares.',
    'O equipamento permanece sob guarda pessoal e intransferível do titular, sendo vedado o empréstimo ou repasse a terceiros sem autorização prévia do Setor de TI.',
    'Qualquer defeito técnico, dano físico, perda, furto ou extravio do Chromebook ou carregador deve ser comunicado imediatamente ao Setor de TI para registro e encaminhamento.',
    'Ao término do período letivo, desligamento ou solicitação da escola, o titular compromete-se a devolver o equipamento e os acessórios vinculados mediante assinatura do Termo de Devolução.',
  ],
};

export const FIXED_RETURN_CONTRACT = {
  title: 'TERMO DE DEVOLUÇÃO DE CHROMEBOOK FIXO',
  subtitle: 'Colégio Anglo Emílio Ribas (Anglo Pindamonhangaba) - Setor de TI',
  clauses: [
    'Fica confirmada a entrega física do Chromebook identificado neste termo e a conferência do carregador vinculado, conforme situação registrada no ato do recebimento pela equipe de TI.',
    'O estado físico verificado na inspeção inicial e eventuais avarias, faltas de acessórios ou pendências constatadas ficam formalmente registrados neste documento.',
    'A guarda do equipamento pelo titular encerra-se a partir da data e hora registradas nesta devolução, permanecendo o titular ciente de eventual análise técnica complementar caso haja avaria ou pendência apontada.',
  ],
};
