import type { Assignment, Equipment, EquipmentStatus, EquipmentType } from '../../types';
import { compareEquipmentCodes, getIncompleteTags } from '../../utils/formatters';

export interface InventoryFilterParams {
  equipments: Equipment[];
  assignments: Assignment[];
  typeFilter: 'all' | EquipmentType;
  statusFilter: string;
  search: string;
}

export interface InventoryViewData {
  assignmentById: Map<string, Assignment>;
  filteredList: Equipment[];
  counts: {
    all: number;
    chromebook: number;
    charger: number;
  };
}

/**
 * Computes tab counts BEFORE applying typeFilter (fixing broken zeroed counters)
 * and uses an O(1) Map index for assignments.
 */
export function buildInventoryViewData(params: InventoryFilterParams): InventoryViewData {
  const { equipments, assignments, typeFilter, statusFilter, search } = params;

  const assignmentById = new Map<string, Assignment>();
  for (const asg of assignments) {
    assignmentById.set(asg.id, asg);
  }

  const query = search.trim().toLowerCase();

  const matchingStatusAndSearch = [...equipments]
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'chromebook' ? -1 : 1;
      return compareEquipmentCodes(a.code, b.code);
    })
    .filter((eq) => {
      const asgId = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
      const asg = asgId ? assignmentById.get(asgId) : undefined;

      if (statusFilter === 'incomplete') {
        // Count incomplete records once on the primary chromebook (avoid duplicating paired chargers)
        if (eq.type === 'charger' && asg && asg.equipmentId !== eq.id) return false;
        if (!asg || getIncompleteTags(asg).length === 0) return false;
      } else if (statusFilter !== 'all' && eq.status !== (statusFilter as EquipmentStatus)) {
        return false;
      }

      if (!query) return true;
      return (
        eq.code.toLowerCase().includes(query) ||
        eq.id.toLowerCase().includes(query) ||
        eq.model.toLowerCase().includes(query) ||
        (asg?.borrowerName.toLowerCase().includes(query) ?? false) ||
        (asg?.ra.toLowerCase().includes(query) ?? false) ||
        (asg?.classOrSector.toLowerCase().includes(query) ?? false)
      );
    });

  let chromebookCount = 0;
  let chargerCount = 0;
  for (const eq of matchingStatusAndSearch) {
    if (eq.type === 'chromebook') chromebookCount += 1;
    else chargerCount += 1;
  }

  const filteredList =
    typeFilter === 'all'
      ? matchingStatusAndSearch
      : matchingStatusAndSearch.filter((eq) => eq.type === typeFilter);

  return {
    assignmentById,
    filteredList,
    counts: {
      all: matchingStatusAndSearch.length,
      chromebook: chromebookCount,
      charger: chargerCount,
    },
  };
}

/**
 * Pure domain transition for deleting equipments:
 * - Releases paired chargers of deleted chromebooks back to 'available'
 * - Closes active assignments of deleted chromebooks while preserving historical inactive records
 * - Clears dangling links on remaining equipments and assignments
 */
export function removeEquipmentsReleasingLinks(
  equipments: Equipment[],
  assignments: Assignment[],
  equipmentIds: string[],
  nowIso: string
): { equipments: Equipment[]; assignments: Assignment[]; deletedCount: number } {
  const idSet = new Set(equipmentIds);
  const targets = equipments.filter((e) => idSet.has(e.id));
  if (targets.length === 0) {
    return { equipments, assignments, deletedCount: 0 };
  }

  // Collect chargers paired with active assignments of deleted equipments
  const releasedChargerIds = new Set<string>();
  for (const asg of assignments) {
    if (asg.active && idSet.has(asg.equipmentId) && asg.chargerId && !idSet.has(asg.chargerId)) {
      releasedChargerIds.add(asg.chargerId);
    }
  }

  const nextEquipments = equipments
    .filter((e) => !idSet.has(e.id))
    .map((eq) => {
      let updated = eq;
      if (releasedChargerIds.has(eq.id)) {
        updated = {
          ...updated,
          status: 'available',
          currentAssignmentId: null,
          fixedOwnerAssignmentId: null,
          updatedAt: nowIso,
        };
      }
      if (updated.linkedReserveEquipmentId && idSet.has(updated.linkedReserveEquipmentId)) {
        updated = {
          ...updated,
          linkedReserveEquipmentId: null,
          updatedAt: nowIso,
        };
      }
      return updated;
    });

  // Close active assignments of deleted chromebooks while preserving historical inactive ones
  const nextAssignments = assignments.map((asg) => {
    if (idSet.has(asg.equipmentId)) {
      if (!asg.active) {
        return asg;
      }
      return {
        ...asg,
        active: false,
        returnedAt: asg.returnedAt ?? nowIso,
      };
    }

    let next = asg;
    if (next.chargerId && idSet.has(next.chargerId)) {
      next = { ...next, chargerId: null };
    }
    if (next.linkedFixedEquipmentId && idSet.has(next.linkedFixedEquipmentId)) {
      next = { ...next, linkedFixedEquipmentId: null };
    }
    return next;
  });

  return {
    equipments: nextEquipments,
    assignments: nextAssignments,
    deletedCount: targets.length,
  };
}
