import { Assignment, Equipment, HistoryEntry } from '../types';

/**
 * Gera uma assinatura demonstrativa limpa em SVG dataURL para os registros iniciais.
 */
function demoSignatureDataUrl(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="100" viewBox="0 0 320 100">
    <rect width="320" height="100" fill="#ffffff"/>
    <path d="M24 68 C 42 22, 66 82, 88 45 C 102 22, 118 76, 144 52 C 168 30, 194 74, 226 48 C 248 34, 268 62, 294 50" fill="none" stroke="#0F294A" stroke-width="3.2" stroke-linecap="round"/>
    <text x="24" y="90" font-family="sans-serif" font-size="11" fill="#64748b">${label}</text>
  </svg>`;
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

export function createSeedData(): {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
} {
  const now = new Date();
  const h = (hoursAgo: number) =>
    new Date(now.getTime() - hoursAgo * 3600 * 1000).toISOString();

  const equipments: Equipment[] = [];
  for (let i = 1; i <= 20; i++) {
    const code = String(i).padStart(3, '0');
    equipments.push({
      id: `CB-${code}`,
      code,
      type: 'chromebook',
      status: 'available',
      model: i <= 10 ? 'Samsung Chromebook 4' : 'Lenovo 100e Chromebook',
      serialNumber: `ANGLO-CB-${code}`,
      currentAssignmentId: null,
      fixedOwnerAssignmentId: null,
      linkedReserveEquipmentId: null,
      notes: '',
      createdAt: h(720),
      updatedAt: h(720),
    });

    equipments.push({
      id: `CAR-${code}`,
      code,
      type: 'charger',
      status: 'available',
      model: 'Carregador USB-C 45W',
      serialNumber: `ANGLO-CAR-${code}`,
      currentAssignmentId: null,
      fixedOwnerAssignmentId: null,
      linkedReserveEquipmentId: null,
      notes: '',
      createdAt: h(720),
      updatedAt: h(720),
    });
  }

  const assignments: Assignment[] = [
    {
      id: 'asg_seed_1',
      mode: 'fixed',
      equipmentId: 'CB-001',
      chargerId: 'CAR-001',
      borrowerName: 'Lucas Henrique Santos',
      ra: '20260142',
      classOrSector: '3º EM A',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: demoSignatureDataUrl('Lucas H. Santos'),
      signatureTimestamp: h(240),
      notes: 'Kit anual entregue no início do semestre.',
      reason: 'fixed_kit',
      linkedFixedEquipmentId: null,
      deliveredAt: h(240),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
    {
      id: 'asg_seed_2',
      mode: 'fixed',
      equipmentId: 'CB-002',
      chargerId: 'CAR-002',
      borrowerName: 'Prof. Marcelo Oliveira',
      ra: '',
      classOrSector: 'Docente — Matemática',
      profile: 'staff',
      photoDataUrl: null,
      signatureDataUrl: demoSignatureDataUrl('Marcelo Oliveira'),
      signatureTimestamp: h(200),
      notes: 'Equipamento de uso docente.',
      reason: 'fixed_kit',
      linkedFixedEquipmentId: null,
      deliveredAt: h(200),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
    {
      id: 'asg_seed_3',
      mode: 'fixed',
      equipmentId: 'CB-003',
      chargerId: 'CAR-003',
      borrowerName: 'Mariana Costa Ferreira',
      ra: '',
      classOrSector: '',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: null,
      notes: 'Entrega rápida no intervalo — completar RA, turma e assinatura.',
      reason: 'fixed_kit',
      linkedFixedEquipmentId: null,
      deliveredAt: h(48),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
    {
      id: 'asg_seed_4',
      mode: 'fixed',
      equipmentId: 'CB-004',
      chargerId: 'CAR-004',
      borrowerName: 'Beatriz Almeida Souza',
      ra: '20260389',
      classOrSector: '9º Ano B',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: demoSignatureDataUrl('Beatriz Almeida'),
      signatureTimestamp: h(180),
      notes: 'Teclado apresentou falha na tecla espaço; em manutenção.',
      reason: 'fixed_kit',
      linkedFixedEquipmentId: null,
      deliveredAt: h(180),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
    {
      id: 'asg_seed_5',
      mode: 'reserve',
      equipmentId: 'CB-015',
      chargerId: null,
      borrowerName: 'Beatriz Almeida Souza',
      ra: '20260389',
      classOrSector: '9º Ano B',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: demoSignatureDataUrl('Beatriz Almeida'),
      signatureTimestamp: h(4),
      notes: 'Reserva provisória enquanto CB-004 passa por reparo no teclado.',
      reason: 'fixed_broken',
      linkedFixedEquipmentId: 'CB-004',
      deliveredAt: h(4),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
    {
      id: 'asg_seed_6',
      mode: 'reserve',
      equipmentId: 'CB-016',
      chargerId: 'CAR-016',
      borrowerName: 'Gabriel Nogueira Lima',
      ra: '20260211',
      classOrSector: '1º EM B',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: null,
      notes: 'Esqueceu o Chrome fixo em casa para prova de redação.',
      reason: 'forgot_home',
      linkedFixedEquipmentId: null,
      deliveredAt: h(2),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglopinda.com.br',
    },
  ];

  const updateEq = (id: string, patch: Partial<Equipment>) => {
    const idx = equipments.findIndex((e) => e.id === id);
    if (idx >= 0) {
      equipments[idx] = { ...equipments[idx], ...patch };
    }
  };

  updateEq('CB-001', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_1',
    fixedOwnerAssignmentId: 'asg_seed_1',
    updatedAt: h(240),
  });
  updateEq('CAR-001', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_1',
    fixedOwnerAssignmentId: 'asg_seed_1',
    updatedAt: h(240),
  });

  updateEq('CB-002', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_2',
    fixedOwnerAssignmentId: 'asg_seed_2',
    updatedAt: h(200),
  });
  updateEq('CAR-002', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_2',
    fixedOwnerAssignmentId: 'asg_seed_2',
    updatedAt: h(200),
  });

  updateEq('CB-003', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_3',
    fixedOwnerAssignmentId: 'asg_seed_3',
    updatedAt: h(48),
  });
  updateEq('CAR-003', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_3',
    fixedOwnerAssignmentId: 'asg_seed_3',
    updatedAt: h(48),
  });

  updateEq('CB-004', {
    status: 'maintenance',
    currentAssignmentId: 'asg_seed_4',
    fixedOwnerAssignmentId: 'asg_seed_4',
    linkedReserveEquipmentId: 'CB-015',
    notes: 'Em manutenção (teclado). Reserva CB-015 em uso pela aluna.',
    updatedAt: h(4),
  });
  updateEq('CAR-004', {
    status: 'fixed_in_use',
    currentAssignmentId: 'asg_seed_4',
    fixedOwnerAssignmentId: 'asg_seed_4',
    updatedAt: h(180),
  });

  updateEq('CB-015', {
    status: 'reserve_in_use',
    currentAssignmentId: 'asg_seed_5',
    updatedAt: h(4),
  });

  updateEq('CB-016', {
    status: 'reserve_in_use',
    currentAssignmentId: 'asg_seed_6',
    updatedAt: h(2),
  });
  updateEq('CAR-016', {
    status: 'reserve_in_use',
    currentAssignmentId: 'asg_seed_6',
    updatedAt: h(2),
  });

  const history: HistoryEntry[] = [
    {
      id: 'hist_seed_1',
      timestamp: h(240),
      action: 'fixed_assigned',
      equipmentId: 'CB-001',
      chargerId: 'CAR-001',
      borrowerName: 'Lucas Henrique Santos',
      details: 'Entrega de Kit Fixo (CB-001 + Carregador 001) para 3º EM A.',
      operator: 'ti@anglopinda.com.br',
    },
    {
      id: 'hist_seed_2',
      timestamp: h(200),
      action: 'fixed_assigned',
      equipmentId: 'CB-002',
      chargerId: 'CAR-002',
      borrowerName: 'Prof. Marcelo Oliveira',
      details: 'Entrega de Kit Fixo (CB-002 + Carregador 002) para Docente.',
      operator: 'ti@anglopinda.com.br',
    },
    {
      id: 'hist_seed_3',
      timestamp: h(48),
      action: 'fixed_assigned',
      equipmentId: 'CB-003',
      chargerId: 'CAR-003',
      borrowerName: 'Mariana Costa Ferreira',
      details: 'Entrega rápida de Kit Fixo (pendente completar cadastro).',
      operator: 'ti@anglopinda.com.br',
    },
    {
      id: 'hist_seed_4',
      timestamp: h(4),
      action: 'reserve_assigned',
      equipmentId: 'CB-015',
      borrowerName: 'Beatriz Almeida Souza',
      details: 'Reserva CB-015 entregue (Fixo CB-004 movido automaticamente para Manutenção).',
      operator: 'ti@anglopinda.com.br',
    },
    {
      id: 'hist_seed_4b',
      timestamp: h(180),
      action: 'fixed_assigned',
      equipmentId: 'CB-004',
      chargerId: 'CAR-004',
      borrowerName: 'Beatriz Almeida Souza',
      details: 'Entrega de Kit Fixo (CB-004 + Carregador 004) para 9º Ano B.',
      operator: 'ti@anglopinda.com.br',
    },
    {
      id: 'hist_seed_5',
      timestamp: h(2),
      action: 'reserve_assigned',
      equipmentId: 'CB-016',
      chargerId: 'CAR-016',
      borrowerName: 'Gabriel Nogueira Lima',
      details: 'Empréstimo diário CB-016 + Carregador 016 (Esqueceu em casa).',
      operator: 'ti@anglopinda.com.br',
    },
  ];

  return { equipments, assignments, history };
}
