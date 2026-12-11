import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enrollDevice, requestWorkspace, type WorkspaceState } from '../shared/lib/workspaceApi';
import {
  deliverEquipmentInputSchema,
  type ReturnEquipmentInput,
} from '../shared/schemas/delivery';
import { normalizeEquipmentCode } from '../shared/schemas/inventory';
import type { AssignmentMode, Equipment, EquipmentType, LoanReason, ProfileType, ReturnContractPayload } from '../types';
import { makeEquipmentId } from '../utils/formatters';
import type { EquipmentImportRow } from '../utils/spreadsheetImport';

export interface DeliveryPayload {
  mode: AssignmentMode;
  equipmentCode: string;
  chargerCode?: string;
  borrowerName: string;
  ra?: string;
  classOrSector?: string;
  profile?: ProfileType;
  photoDataUrl?: string | null;
  signatureDataUrl?: string | null;
  notes?: string;
  reason?: LoanReason;
  linkedFixedCode?: string;
  deliveryContractAccepted?: boolean;
  deliveryContractVersion?: string;
}

export interface EditAssignmentPayload {
  assignmentId: string;
  borrowerName: string;
  ra: string;
  classOrSector: string;
  profile: ProfileType;
  chargerCode: string;
  notes: string;
  photoDataUrl: string | null;
  signatureDataUrl: string | null;
  signatureTimestamp: string | null;
  photoPath?: string | null;
  signaturePath?: string | null;
  expectedVersion?: number;
}

const EMPTY_STATE: WorkspaceState = { equipments: [], assignments: [], history: [] };

export function useAppStore() {
  const [state, setState] = useState(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadingRemote, setReloadingRemote] = useState(false);
  const [needsEnroll, setNeedsEnroll] = useState(false);
  const read = useRef<AbortController | null>(null);

  const applyLoad = useCallback(
    (result: Awaited<ReturnType<typeof requestWorkspace<WorkspaceState>>>, controller: AbortController) => {
      if (controller.signal.aborted) return null;
      setLoading(false);
      setReloadingRemote(false);
      if (!result.ok) {
        setLoadError(result.error);
        setNeedsEnroll(result.enroll === true);
        return null;
      }
      setState(result.data);
      setHasLoaded(true);
      setLoadError(null);
      setNeedsEnroll(false);
      return result.data;
    },
    []
  );

  const startLoad = useCallback(() => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    return requestWorkspace<WorkspaceState>('load', undefined, controller.signal).then((result) =>
      applyLoad(result, controller)
    );
  }, [applyLoad]);

  const refresh = useCallback(() => startLoad(), [startLoad]);

  useEffect(() => {
    // Initial load: state updates happen asynchronously once the API answers.
    void startLoad();
    return () => read.current?.abort();
  }, [startLoad]);

  const retryLoadRemote = useCallback(async () => {
    setReloadingRemote(true);
    return Boolean(await refresh());
  }, [refresh]);

  const enroll = useCallback(async (code: string) => {
    const result = await enrollDevice(code);
    if (result.ok) await refresh();
    return result;
  }, [refresh]);

  async function mutate<T>(action: string, input: unknown) {
    const result = await requestWorkspace<T>(action, input);
    // Refresh even on failure: a concurrent write or a lost response can leave this view stale.
    const snapshot = await refresh();
    return { result, snapshot };
  }

  const equipmentById = useMemo(
    () => new Map(state.equipments.map((equipment) => [equipment.id, equipment])),
    [state.equipments]
  );

  function equipmentVersion(tag: string) {
    const equipment = equipmentById.get(tag);
    if (!equipment?.remoteId || !equipment.version) return null;
    return { equipmentId: equipment.remoteId, expectedVersion: equipment.version };
  }

  async function deliverEquipment(payload: DeliveryPayload) {
    const equipmentCode = normalizeEquipmentCode(payload.equipmentCode);
    const chargerCode = normalizeEquipmentCode(payload.chargerCode ?? '');
    const { profile, ...rest } = payload;
    const parsed = deliverEquipmentInputSchema.safeParse({
      ...rest,
      equipmentCode,
      chargerCode,
      profileType: profile,
      reason: payload.mode === 'fixed' ? 'fixed_kit' : payload.reason,
      linkedFixedCode: payload.reason === 'fixed_broken' ? payload.linkedFixedCode : null,
      clientMutationId: crypto.randomUUID(),
      expectedEquipmentVersion: equipmentById.get(makeEquipmentId('chromebook', equipmentCode))?.version,
      expectedChargerVersion: chargerCode
        ? equipmentById.get(makeEquipmentId('charger', chargerCode))?.version
        : undefined,
    });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Confira os dados do empréstimo.' };
    }

    const { result } = await mutate<{ assignmentId: string }>('deliver', parsed.data);
    return result.ok ? { ok: true, assignmentId: result.data.assignmentId } : result;
  }

  async function returnReserveAndRestoreFixed(
    equipmentId: string,
    restoreFixed = true,
    contract?: ReturnContractPayload
  ) {
    const equipment = equipmentVersion(equipmentId);
    const assignment = state.assignments.find((item) => item.active && item.equipmentId === equipmentId);
    if (!equipment || !assignment) return { ok: false, error: 'Empréstimo ativo não encontrado.' };

    const input: ReturnEquipmentInput = {
      ...equipment,
      restoreFixed,
      mode: assignment.mode,
      returnCondition: contract?.condition,
      returnChargerReturned: contract?.chargerReturned,
      returnBoxReturned: contract?.boxReturned,
      returnNotes: contract?.notes,
      returnContractAccepted: contract?.contractAccepted,
      returnContractVersion: contract?.contractVersion,
      returnSignatureDataUrl: contract?.signatureDataUrl,
    };
    const { result, snapshot } = await mutate<{ assignmentId: string }>('return', input);
    if (!result.ok) return result;
    const returnedAssignment = snapshot?.assignments.find(
      (item) => item.id === result.data.assignmentId && !item.active
    );
    return { ok: true, returnedAssignment };
  }

  async function updateAssignmentDetails(payload: EditAssignmentPayload) {
    const { profile, ...rest } = payload;
    const assignment = state.assignments.find((item) => item.id === payload.assignmentId);
    const { result } = await mutate('updateAssignment', {
      ...rest,
      profileType: profile,
      expectedVersion: payload.expectedVersion ?? assignment?.version,
    });
    return result;
  }

  async function createSingleEquipment(
    type: EquipmentType, code: string, model: string, serialNumber: string, notes: string, wmac = ''
  ) {
    const { result } = await mutate<Equipment>('createEquipment', { type, code, model, serialNumber, notes, wmac });
    return result.ok ? { ok: true, equipment: result.data } : result;
  }

  async function batchCreateEquipments(type: EquipmentType, startNum: number, endNum: number, model: string) {
    const { result } = await mutate<{ created: number; skipped: number }>('batchCreate', {
      type, startNum, endNum, model,
    });
    return result.ok ? result.data : { created: 0, skipped: 0, error: result.error };
  }

  async function importEquipmentsBatch(items: EquipmentImportRow[]) {
    const { result } = await mutate<{ created: number; skipped: number }>('importEquipment', items);
    return result.ok
      ? { ok: true, ...result.data }
      : { ok: false, created: 0, skipped: 0, error: result.error };
  }

  async function updateEquipmentDetails(tag: string, payload: { model: string; wmac: string; notes: string }) {
    const equipment = equipmentVersion(tag);
    if (!equipment) return { ok: false, error: 'Equipamento não encontrado.' };
    const { result } = await mutate('updateEquipment', { ...equipment, ...payload });
    return result;
  }

  async function sendToMaintenance(tag: string, reasonNote: string) {
    const equipment = equipmentVersion(tag);
    if (!equipment) return { ok: false, error: 'Equipamento não encontrado.' };
    const { result } = await mutate('sendMaintenance', { ...equipment, reasonNote });
    return result;
  }

  async function finishMaintenance(tag: string, returnToFixedOwner = true) {
    const equipment = equipmentVersion(tag);
    if (!equipment) return { ok: false, error: 'Equipamento não encontrado.' };
    const { result } = await mutate('finishMaintenance', { ...equipment, returnToFixedOwner });
    return result;
  }

  const kpis = useMemo(() => {
    const chromebooks = state.equipments.filter((equipment) => equipment.type === 'chromebook');
    return {
      availableChromes: chromebooks.filter((equipment) => equipment.status === 'available').length,
      fixedInUse: chromebooks.filter((equipment) => equipment.status === 'fixed_in_use').length,
      reserveInUse: chromebooks.filter((equipment) => equipment.status === 'reserve_in_use').length,
    };
  }, [state.equipments]);

  return {
    ...state, loading, hasLoaded, loadError, needsEnroll, enroll, reloadingRemote, retryLoadRemote, equipmentById, kpis,
    batchCreateEquipments, createSingleEquipment, importEquipmentsBatch, updateEquipmentDetails,
    deliverEquipment, returnReserveAndRestoreFixed, updateAssignmentDetails, sendToMaintenance, finishMaintenance,
  };
}
