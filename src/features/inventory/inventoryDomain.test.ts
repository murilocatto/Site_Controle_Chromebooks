import { describe, expect, it } from 'vitest';
import type { Assignment, Equipment } from '../../types';
import { buildInventoryViewData, removeEquipmentsReleasingLinks } from './inventoryDomain';

const baseNow = '2026-12-07T10:00:00.000Z';

function makeEq(overrides: Partial<Equipment> & { id: string; code: string; type: 'chromebook' | 'charger' }): Equipment {
  return {
    status: 'available',
    model: 'Padrao',
    serialNumber: `ANGLO-${overrides.id}`,
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: baseNow,
    updatedAt: baseNow,
    ...overrides,
  };
}

function makeAsg(overrides: Partial<Assignment> & { id: string; equipmentId: string }): Assignment {
  return {
    mode: 'fixed',
    reason: 'fixed_kit',
    borrowerName: 'Aluno Teste',
    ra: '',
    classOrSector: '',
    profile: 'student',
    chargerId: null,
    linkedFixedEquipmentId: null,
    photoDataUrl: null,
    signatureDataUrl: null,
    signatureTimestamp: null,
    notes: '',
    deliveredAt: baseNow,
    returnedAt: null,
    deliveredBy: 'admin@anglopinda.com.br',
    active: true,
    ...overrides,
  };
}

describe('inventoryDomain', () => {
  it('computes accurate tab counts before applying typeFilter and avoids duplicating incomplete paired chargers', () => {
    const cb1 = makeEq({ id: 'CB-001', code: '001', type: 'chromebook', status: 'fixed_in_use', currentAssignmentId: 'asg_1' });
    const car1 = makeEq({ id: 'CAR-001', code: '001', type: 'charger', status: 'fixed_in_use', currentAssignmentId: 'asg_1' });
    const car2 = makeEq({ id: 'CAR-002', code: '002', type: 'charger', status: 'available' });
    const asg1 = makeAsg({ id: 'asg_1', equipmentId: 'CB-001', chargerId: 'CAR-001' });

    const onlyChromes = buildInventoryViewData({
      equipments: [cb1, car1, car2],
      assignments: [asg1],
      typeFilter: 'chromebook',
      statusFilter: 'all',
      search: '',
    });
    expect(onlyChromes.filteredList.map((e) => e.id)).toEqual(['CB-001']);
    expect(onlyChromes.counts).toEqual({ all: 3, chromebook: 1, charger: 2 });

    const incomplete = buildInventoryViewData({
      equipments: [cb1, car1, car2],
      assignments: [asg1],
      typeFilter: 'all',
      statusFilter: 'incomplete',
      search: '',
    });
    expect(incomplete.filteredList.map((e) => e.id)).toEqual(['CB-001']);
    expect(incomplete.counts).toEqual({ all: 1, chromebook: 1, charger: 0 });
  });

  it('releases paired charger to available and preserves historical inactive assignments on equipment delete', () => {
    const cb1 = makeEq({
      id: 'CB-001',
      code: '001',
      type: 'chromebook',
      status: 'fixed_in_use',
      currentAssignmentId: 'asg_active',
      fixedOwnerAssignmentId: 'asg_active',
    });
    const car1 = makeEq({
      id: 'CAR-001',
      code: '001',
      type: 'charger',
      status: 'fixed_in_use',
      currentAssignmentId: 'asg_active',
      fixedOwnerAssignmentId: 'asg_active',
    });
    const activeAsg = makeAsg({
      id: 'asg_active',
      equipmentId: 'CB-001',
      chargerId: 'CAR-001',
      active: true,
    });
    const oldHistoryAsg = makeAsg({
      id: 'asg_old',
      equipmentId: 'CB-001',
      active: false,
      returnedAt: '2026-06-01T10:00:00.000Z',
    });

    const result = removeEquipmentsReleasingLinks(
      [cb1, car1],
      [activeAsg, oldHistoryAsg],
      ['CB-001'],
      '2026-12-07T12:00:00.000Z'
    );

    expect(result.deletedCount).toBe(1);
    expect(result.equipments).toHaveLength(1);
    expect(result.equipments[0]).toMatchObject({
      id: 'CAR-001',
      status: 'available',
      currentAssignmentId: null,
      fixedOwnerAssignmentId: null,
    });

    const closed = result.assignments.find((a) => a.id === 'asg_active');
    const preserved = result.assignments.find((a) => a.id === 'asg_old');
    expect(closed?.active).toBe(false);
    expect(closed?.returnedAt).toBe('2026-12-07T12:00:00.000Z');
    expect(preserved).toEqual(oldHistoryAsg);
  });

  it('sorts alphanumeric codes naturally and filters case-insensitively', () => {
    const eq1024 = makeEq({ id: 'CB-1024', code: '1024', type: 'chromebook' });
    const eq2 = makeEq({ id: 'CB-2', code: '2', type: 'chromebook' });
    const eq10 = makeEq({ id: 'CB-10', code: '10', type: 'chromebook' });
    const eqAlpha = makeEq({ id: 'CB-NXH8YAL001', code: 'NXH8YAL001', type: 'chromebook' });

    const all = buildInventoryViewData({
      equipments: [eq1024, eqAlpha, eq10, eq2],
      assignments: [],
      typeFilter: 'all',
      statusFilter: 'all',
      search: '',
    });
    expect(all.filteredList.map((e) => e.code)).toEqual(['2', '10', '1024', 'NXH8YAL001']);

    const searched = buildInventoryViewData({
      equipments: [eq1024, eqAlpha, eq10, eq2],
      assignments: [],
      typeFilter: 'all',
      statusFilter: 'all',
      search: 'nxh8',
    });
    expect(searched.filteredList.map((e) => e.code)).toEqual(['NXH8YAL001']);
  });
});
