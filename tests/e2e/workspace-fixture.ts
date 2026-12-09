import type { BrowserContext } from '@playwright/test';
import {
  deliverEquipmentInputSchema,
  returnEquipmentInputSchema,
} from '../../src/shared/schemas/delivery';
import { createEquipmentInputSchema } from '../../src/shared/schemas/inventory';
import type { Assignment, Equipment, EquipmentType, HistoryEntry } from '../../src/types';

function uuid(sequence: number): string {
  return `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}

export function createWorkspaceFixture() {
  const equipments: Equipment[] = [];
  const assignments: Assignment[] = [];
  const history: HistoryEntry[] = [];
  const unhandled: string[] = [];
  const operator = 'balcao@example.test';
  let sequence = 0;

  function addEquipment(type: EquipmentType, code: string, model: string, wmac = '') {
    const now = new Date().toISOString();
    const equipment: Equipment = {
      id: `${type === 'chromebook' ? 'CB' : 'CAR'}-${code}`,
      remoteId: uuid(++sequence),
      version: 1,
      type,
      code,
      model,
      serialNumber: '',
      wmac,
      notes: '',
      status: 'available',
      currentAssignmentId: null,
      fixedOwnerAssignmentId: null,
      linkedReserveEquipmentId: null,
      createdAt: now,
      updatedAt: now,
    };
    equipments.push(equipment);
    return equipment;
  }

  function addMovement(assignment: Assignment, action: HistoryEntry['action']) {
    history.unshift({
      id: uuid(++sequence),
      timestamp: new Date().toISOString(),
      action,
      equipmentId: assignment.equipmentId,
      chargerId: assignment.chargerId,
      borrowerName: assignment.borrowerName,
      details: assignment.equipmentId,
      operator,
    });
  }

  function deliver(input: unknown) {
    const entry = deliverEquipmentInputSchema.parse(input);
    const equipment = equipments.find((item) => item.type === 'chromebook' && item.code === entry.equipmentCode);
    const charger = equipments.find((item) => item.type === 'charger' && item.code === entry.chargerCode);
    if (!equipment || equipment.status !== 'available' || (entry.chargerCode && charger?.status !== 'available')) {
      throw new Error('Equipamento indisponível.');
    }
    const assignment: Assignment = {
      id: uuid(++sequence),
      version: 1,
      mode: entry.mode,
      reason: entry.reason,
      equipmentId: equipment.id,
      chargerId: charger?.id ?? null,
      borrowerName: entry.borrowerName,
      ra: entry.ra,
      classOrSector: entry.classOrSector,
      profile: entry.profileType === 'teacher' ? 'staff' : entry.profileType,
      notes: entry.notes,
      linkedFixedEquipmentId: null,
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: null,
      deliveredAt: new Date().toISOString(),
      deliveredBy: operator,
      returnedAt: null,
      active: true,
      deliveryContractAccepted: entry.deliveryContractAccepted,
      deliveryContractVersion: entry.deliveryContractVersion,
    };
    assignments.unshift(assignment);
    for (const item of charger ? [equipment, charger] : [equipment]) {
      item.currentAssignmentId = assignment.id;
      item.fixedOwnerAssignmentId = entry.mode === 'fixed' ? assignment.id : null;
      item.status = entry.mode === 'fixed' ? 'fixed_in_use' : 'reserve_in_use';
      item.version = (item.version ?? 1) + 1;
    }
    addMovement(assignment, entry.mode === 'fixed' ? 'fixed_assigned' : 'reserve_assigned');
    return { assignmentId: assignment.id };
  }

  function closeLoan(input: unknown) {
    const entry = returnEquipmentInputSchema.parse(input);
    const equipment = equipments.find((item) => item.remoteId === entry.equipmentId);
    const assignment = assignments.find((item) => item.active && item.id === equipment?.currentAssignmentId);
    if (!equipment || !assignment) throw new Error('Empréstimo ativo não encontrado.');

    assignment.returnedAt = new Date().toISOString();
    assignment.returnedBy = operator;
    assignment.active = false;
    assignment.version = (assignment.version ?? 1) + 1;
    assignment.returnCondition = entry.returnCondition;
    assignment.returnChargerReturned = entry.returnChargerReturned;
    assignment.returnBoxReturned = entry.returnBoxReturned;
    assignment.returnNotes = entry.returnNotes;
    assignment.returnContractAccepted = entry.returnContractAccepted;
    assignment.returnContractVersion = entry.returnContractVersion;
    for (const item of equipments.filter((item) => item.currentAssignmentId === assignment.id)) {
      item.status = 'available';
      item.currentAssignmentId = null;
      item.fixedOwnerAssignmentId = null;
      item.version = (item.version ?? 1) + 1;
    }
    addMovement(assignment, 'returned');
    return { assignmentId: assignment.id };
  }

  for (let index = 1; index <= 12; index++) {
    const code = String(index).padStart(3, '0');
    addEquipment('chromebook', code, 'Chromebook de teste');
    addEquipment('charger', code, 'Carregador USB-C 45W');
  }
  deliver({
    mode: 'fixed',
    reason: 'fixed_kit',
    equipmentCode: '001',
    chargerCode: '001',
    borrowerName: 'Estudante de Teste',
    profileType: 'student',
    classOrSector: '9º Ano A',
    deliveryContractAccepted: true,
    deliveryContractVersion: 'teste',
  });

  const actions: Record<string, (input: unknown) => unknown> = {
    load: () => ({ equipments, assignments, history }),
    deliver,
    return: closeLoan,
    createEquipment: (input) => {
      const entry = createEquipmentInputSchema.parse(input);
      return addEquipment(entry.type, entry.code, entry.model, entry.wmac);
    },
  };

  return {
    unhandled,
    async install(context: BrowserContext) {
      await context.route('**/api/workspace', async (route) => {
        const request = route.request();
        const body = request.postDataJSON() as { action?: string; input?: unknown } | null;
        const action = body?.action;
        if (
          request.method() !== 'POST' ||
          request.headers()['x-chromecontrol'] !== 'workspace' ||
          !action ||
          !Object.hasOwn(actions, action)
        ) {
          unhandled.push(`${request.method()} ${action ?? '(sem ação)'}`);
          await route.fulfill({ status: 400, json: { ok: false, error: 'Ação inesperada no teste.' } });
          return;
        }
        try {
          const data = actions[action](body?.input);
          await route.fulfill({ json: { ok: true, data } });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Entrada inválida.';
          await route.fulfill({ status: 400, json: { ok: false, error: message } });
        }
      });
    },
  };
}
