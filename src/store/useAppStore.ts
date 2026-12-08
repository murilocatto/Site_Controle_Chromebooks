import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  clearAllData,
  loadAppState,
  loadRemoteMetadataCache,
  PersistedAppState,
  resetToSeedData,
  saveAppState,
  saveRemoteMetadataCache,
} from '../db/storage';
import {
  anonymizeRemoteReturnedAssignment,
  deliverRemoteEquipment,
  finishRemoteMaintenance,
  hydrateRemoteState,
  listRecentRemoteAuditLogs,
  listRemoteAssignments,
  purgeExpiredRemoteCustodyMedia,
  returnRemoteEquipment,
  sendRemoteToMaintenance,
  softDeleteRemoteAssignment,
  softDeleteReturnedRemoteAssignments,
  updateRemoteAssignmentDetails,
  type HydratedAssignment,
} from '../features/deliveries/deliveryRepository';
import {
  enqueueSyncItem,
  flushSyncQueue,
  isLikelyNetworkError,
  listSyncQueue,
  removeSyncItem,
  updateSyncItem,
  type SyncQueueItem,
} from '../features/sync/syncQueue';
import { removeEquipmentsReleasingLinks } from '../features/inventory/inventoryDomain';
import {
  batchCreateRemoteEquipments,
  createRemoteEquipment,
  importRemoteEquipmentsBatch,
  listRemoteEquipments,
  mapRemoteRowToEquipment,
  softDeleteRemoteEquipments,
  updateRemoteEquipmentDetails,
} from '../features/inventory/inventoryRepository';
import { getSupabaseClient } from '../shared/lib/supabase';
import type { AuthenticatedStaffUser } from '../shared/schemas/auth';
import {
  deliverEquipmentInputSchema,
  maintenanceNoteSchema,
  updateAssignmentInputSchema,
  type DeliverEquipmentInput,
  type UpdateAssignmentInput,
} from '../shared/schemas/delivery';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  equipmentCodeSchema,
  equipmentStatusSchema,
  equipmentTypeSchema,
  isValidEquipmentCode,
  normalizeEquipmentCode,
  updateEquipmentDetailsInputSchema,
} from '../shared/schemas/inventory';
import { MAX_IMPORT_ROWS, type EquipmentImportRow } from '../utils/spreadsheetImport';

function parseManualEquipmentCode(raw: string): string {
  const norm = normalizeEquipmentCode(raw);
  return isValidEquipmentCode(norm) ? norm : '';
}

const safeDataImageUrlSchema = z
  .string()
  .max(2_000_000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
  .nullable();

const backupEquipmentSchema = z.object({
  id: z
    .string()
    .regex(/^(CB|CAR)-[A-Z0-9][A-Z0-9._/ -]{0,39}$/)
    .refine((v) => !v.includes('..')),
  code: equipmentCodeSchema,
  type: equipmentTypeSchema,
  status: equipmentStatusSchema,
  model: z.string().max(100),
  serialNumber: z.string().max(80),
  wmac: z
    .string()
    .max(40)
    .refine(
      (v) => v === '' || (!v.includes('..') && /^[A-Z0-9][A-Z0-9:._ -]{0,39}$/.test(v)),
      'WMAC inválido.'
    )
    .optional()
    .default(''),
  currentAssignmentId: z.string().max(100).nullable(),
  fixedOwnerAssignmentId: z.string().max(100).nullable(),
  linkedReserveEquipmentId: z.string().max(100).nullable(),
  notes: z.string().max(500),
  createdAt: z.string().max(50),
  updatedAt: z.string().max(50),
});

const backupAssignmentSchema = z.object({
  id: z.string().min(1).max(100),
  equipmentId: z.string().min(1).max(100),
  mode: z.enum(['fixed', 'reserve']),
  reason: z.enum(['fixed_kit', 'fixed_broken', 'forgot_home', 'class_single']),
  borrowerName: z.string().min(1).max(120),
  ra: z.string().max(40),
  classOrSector: z.string().max(80),
  profile: z.enum(['student', 'staff', '']),
  chargerId: z.string().max(100).nullable(),
  linkedFixedEquipmentId: z.string().max(100).nullable(),
  photoDataUrl: safeDataImageUrlSchema,
  signatureDataUrl: safeDataImageUrlSchema,
  signatureTimestamp: z.string().max(50).nullable(),
  notes: z.string().max(500),
  deliveredAt: z.string().max(50),
  returnedAt: z.string().max(50).nullable(),
  deliveredBy: z.string().max(120),
  active: z.boolean(),
  deliveryContractAccepted: z.boolean().optional(),
  deliveryContractVersion: z.string().max(20).optional(),
  returnCondition: z
    .enum(['', 'good', 'damaged', 'missing_charger', 'damaged_and_missing_charger'])
    .optional(),
  returnChargerReturned: z.boolean().nullable().optional(),
  returnBoxReturned: z.boolean().nullable().optional(),
  returnNotes: z.string().max(500).optional(),
  returnContractAccepted: z.boolean().optional(),
  returnContractVersion: z.string().max(20).optional(),
  returnSignatureDataUrl: safeDataImageUrlSchema.optional(),
  returnSignatureTimestamp: z.string().max(50).nullable().optional(),
});

const backupPayloadSchema = z.object({
  equipments: z.array(backupEquipmentSchema),
  assignments: z.array(backupAssignmentSchema),
});
import {
  Assignment,
  AssignmentMode,
  Equipment,
  EquipmentType,
  HistoryEntry,
  LoanReason,
  ProfileType,
  ReturnContractPayload,
  UndoSnapshot,
} from '../types';
import {
  createId,
  extractEquipmentCode,
  getEquipmentLabel,
  makeEquipmentId,
} from '../utils/formatters';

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
  autoCreateIfMissing?: boolean;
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

// Hardcoded client-side credentials removed during security containment.
// Real authentication is implemented in Slice 1 via Supabase Auth.

function cloneStateForUndo(
  state: PersistedAppState,
  description: string
): UndoSnapshot {
  return {
    id: createId('undo'),
    timestamp: new Date().toISOString(),
    description,
    equipments: structuredClone(state.equipments),
    assignments: structuredClone(state.assignments),
    history: structuredClone(state.history),
  };
}

export function useAppStore(user: AuthenticatedStaffUser) {
  const userId = user.id;
  const remoteIdByTagRef = useRef<Map<string, string>>(new Map());
  const remoteVersionByTagRef = useRef<Map<string, number>>(new Map());
  const remoteAssignmentVersionByIdRef = useRef<Map<string, number>>(new Map());
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadingRemote, setReloadingRemote] = useState(false);
  const syncingRef = useRef(false);
  const syncQueueRef = useRef<SyncQueueItem[]>([]);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const remoteAssignmentByIdRef = useRef<Map<string, HydratedAssignment>>(new Map());
  const [state, setState] = useState<PersistedAppState>({
    equipments: [],
    assignments: [],
    history: [],
    undoStack: [],
  });
  const loading = loadedUserId !== userId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    syncQueueRef.current = syncQueue;
  }, [syncQueue]);

  const refreshRemoteState = useCallback(
    async (client: SupabaseClient, shouldCommit?: () => boolean): Promise<boolean> => {
      const seq = ++refreshSeqRef.current;
      const isLatest = () =>
        mountedRef.current && seq === refreshSeqRef.current && (!shouldCommit || shouldCommit());
      try {
        const [eqRes, asgRes, logRes] = await Promise.all([
          listRemoteEquipments(client),
          listRemoteAssignments(client),
          listRecentRemoteAuditLogs(client, 150),
        ]);
        if (!eqRes.ok || !asgRes.ok) {
          if (isLatest()) {
            setLoadError(
              (!eqRes.ok ? eqRes.error : null) ??
                (!asgRes.ok ? asgRes.error : null) ??
                'Não foi possível carregar os dados do servidor. Verifique sua conexão e se as migrations SQL foram aplicadas.'
            );
          }
          return false;
        }
        if (!isLatest()) {
          return false;
        }

        const hydrated = hydrateRemoteState(
          eqRes.data,
          asgRes.data,
          logRes.ok ? logRes.data : []
        );
        remoteIdByTagRef.current = hydrated.remoteEquipmentIdByTag;
        remoteAssignmentByIdRef.current = hydrated.remoteAssignmentById;

        const eqVerMap = new Map<string, number>();
        for (const eq of hydrated.equipments) {
          eqVerMap.set(eq.id, eq.version);
        }
        remoteVersionByTagRef.current = eqVerMap;

        const asgVerMap = new Map<string, number>();
        for (const asg of hydrated.assignments) {
          asgVerMap.set(asg.id, asg.version);
        }
        remoteAssignmentVersionByIdRef.current = asgVerMap;

        const nextRemoteState = {
          equipments: hydrated.equipments,
          assignments: hydrated.assignments,
          history: hydrated.history,
        };
        if (!isLatest()) {
          return false;
        }
        await saveRemoteMetadataCache(nextRemoteState);
        if (!isLatest()) {
          return false;
        }

        setLoadError(null);
        setState({
          ...nextRemoteState,
          undoStack: [],
        });
        return true;
      } catch {
        if (isLatest()) {
          setLoadError('Falha ao conectar com o servidor. Tente recarregar os dados.');
        }
        return false;
      }
    },
    []
  );

  const resolveRemoteEquipmentId = useCallback(
    async (client: SupabaseClient, equipmentTag: string): Promise<string | null> => {
      const existing = remoteIdByTagRef.current.get(equipmentTag);
      if (existing) return existing;
      const fromState = state.equipments.find((eq) => eq.id === equipmentTag)?.remoteId;
      if (fromState) {
        remoteIdByTagRef.current.set(equipmentTag, fromState);
        return fromState;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return null;
      }
      await refreshRemoteState(client);
      return remoteIdByTagRef.current.get(equipmentTag) ?? null;
    },
    [refreshRemoteState, state.equipments]
  );

  const syncNow = useCallback(async (): Promise<{
    synced: number;
    conflicts: number;
    failed: number;
    remaining: number;
  }> => {
    const client = getSupabaseClient();
    if (!client || syncingRef.current || !mountedRef.current) {
      const current = await listSyncQueue();
      return { synced: 0, conflicts: 0, failed: 0, remaining: current.length };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const current = await listSyncQueue();
      return { synced: 0, conflicts: 0, failed: 0, remaining: current.length };
    }

    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await flushSyncQueue(client);
      if (!mountedRef.current) {
        return result;
      }
      const updatedQueue = await listSyncQueue();
      if (mountedRef.current) {
        setSyncQueue(updatedQueue);
      }
      if ((result.synced > 0 || result.conflicts > 0) && mountedRef.current) {
        await refreshRemoteState(client);
      }
      return result;
    } finally {
      syncingRef.current = false;
      if (mountedRef.current) {
        setSyncing(false);
      }
    }
  }, [refreshRemoteState]);

  const syncNowRef = useRef(syncNow);
  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  useEffect(() => {
    let active = true;
    const syncInitial = async () => {
      try {
        const initialQueue = await listSyncQueue();
        if (active) {
          setSyncQueue(initialQueue);
        }

        const client = getSupabaseClient();
        if (client) {
          // Server is source of truth: never seed fake demo data when connected to Supabase
          const ok = await refreshRemoteState(client, () => active);
          if (!ok && active) {
            const cached = await loadRemoteMetadataCache();
            if (cached && active) {
              const idMap = new Map<string, string>();
              const eqVerMap = new Map<string, number>();
              for (const eq of cached.equipments) {
                if (eq.remoteId) idMap.set(eq.id, eq.remoteId);
                if (typeof eq.version === 'number') eqVerMap.set(eq.id, eq.version);
              }
              remoteIdByTagRef.current = idMap;
              remoteVersionByTagRef.current = eqVerMap;

              const asgVerMap = new Map<string, number>();
              for (const asg of cached.assignments) {
                if (typeof asg.version === 'number') asgVerMap.set(asg.id, asg.version);
              }
              remoteAssignmentVersionByIdRef.current = asgVerMap;

              setState(cached);
            } else {
              setState({ equipments: [], assignments: [], history: [], undoStack: [] });
            }
          }
          if (active) {
            setLoadedUserId(userId);
            if (
              initialQueue.some((item) => item.status === 'pending') &&
              (typeof navigator === 'undefined' || navigator.onLine !== false)
            ) {
              void syncNow();
            }
          }
          return;
        }
        const loaded = await loadAppState();
        if (active) {
          setState(loaded);
          setLoadedUserId(userId);
        }
      } catch {
        if (active) {
          const cached = await loadRemoteMetadataCache();
          if (cached && active) {
            setState(cached);
          }
          setLoadedUserId(userId);
        }
      }
    };
    void syncInitial();
    return () => {
      active = false;
    };
  }, [userId, refreshRemoteState, syncNow]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (syncQueueRef.current.some((item) => item.status === 'pending')) {
        void syncNowRef.current();
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const retryLoadRemote = useCallback(async (): Promise<boolean> => {
    const client = getSupabaseClient();
    if (!client || !mountedRef.current) return false;
    setReloadingRemote(true);
    try {
      return await refreshRemoteState(client);
    } finally {
      if (mountedRef.current) {
        setReloadingRemote(false);
      }
    }
  }, [refreshRemoteState]);

  const discardSyncItem = useCallback(async (id: string): Promise<void> => {
    await removeSyncItem(id);
    const updatedQueue = await listSyncQueue();
    setSyncQueue(updatedQueue);
  }, []);

  const retrySyncItemWithLatestVersion = useCallback(
    async (id: string) => {
      const client = getSupabaseClient();
      if (!client || syncingRef.current || !mountedRef.current) return;

      const queue = await listSyncQueue();
      const target = queue.find((item) => item.id === id);
      if (!target) return;

      const refreshed = await refreshRemoteState(client);
      if (!refreshed || !mountedRef.current || syncingRef.current) return;

      let updatedItem: SyncQueueItem = {
        ...target,
        status: 'pending',
        errorMessage: undefined,
      };

      if (target.payload.type === 'update_assignment_details') {
        const latestVersion = remoteAssignmentVersionByIdRef.current.get(
          target.payload.data.assignmentId
        );
        if (latestVersion === undefined) {
          return;
        }
        const latestServerAsg = remoteAssignmentByIdRef.current.get(
          target.payload.data.assignmentId
        );
        // Reconcile media paths with latest server row unless user explicitly uploaded new data URL or cleared media
        const reconciledPhotoPath = target.payload.data.photoDataUrl
          ? null
          : target.payload.data.photoPath === null
            ? null
            : latestServerAsg?.photoPath ?? null;
        const reconciledSignaturePath = target.payload.data.signatureDataUrl
          ? null
          : target.payload.data.signaturePath === null
            ? null
            : latestServerAsg?.signaturePath ?? null;

        updatedItem = {
          ...updatedItem,
          payload: {
            type: 'update_assignment_details',
            data: {
              ...target.payload.data,
              photoPath: reconciledPhotoPath,
              signaturePath: reconciledSignaturePath,
              expectedVersion: latestVersion,
            },
          },
        };
      } else if (target.payload.type === 'deliver_equipment') {
        const eqTag = makeEquipmentId('chromebook', target.payload.data.equipmentCode);
        const latestEqVer = remoteVersionByTagRef.current.get(eqTag) ?? null;
        const chargerCode = target.payload.data.chargerCode?.trim() ?? '';
        const latestChargerVer = chargerCode
          ? (remoteVersionByTagRef.current.get(makeEquipmentId('charger', chargerCode)) ?? null)
          : null;
        updatedItem = {
          ...updatedItem,
          payload: {
            type: 'deliver_equipment',
            data: {
              ...target.payload.data,
              expectedEquipmentVersion: latestEqVer,
              expectedChargerVersion: latestChargerVer,
            },
          },
        };
      } else if (
        target.payload.type === 'return_equipment' ||
        target.payload.type === 'send_to_maintenance' ||
        target.payload.type === 'finish_maintenance'
      ) {
        const latestVersion = remoteVersionByTagRef.current.get(target.payload.data.equipmentTag);
        if (latestVersion === undefined) {
          return;
        }
        updatedItem = {
          ...updatedItem,
          payload: {
            type: target.payload.type,
            data: {
              ...target.payload.data,
              expectedVersion: latestVersion,
            },
          } as SyncQueueItem['payload'],
        };
      }

      await updateSyncItem(updatedItem);
      if (!mountedRef.current) return;
      setSyncQueue(await listSyncQueue());
      return await syncNow();
    },
    [refreshRemoteState, syncNow]
  );

  const persistNext = useCallback((next: PersistedAppState) => {
    setState(next);
    void saveAppState(next);
  }, []);

  const operatorEmail = user.email;

  const commitWithUndo = useCallback(
    (
      description: string,
      mutator: (draft: {
        equipments: Equipment[];
        assignments: Assignment[];
        history: HistoryEntry[];
      }) => void
    ) => {
      const snapshot = cloneStateForUndo(state, description);
      const draft = {
        equipments: structuredClone(state.equipments),
        assignments: structuredClone(state.assignments),
        history: structuredClone(state.history),
      };
      mutator(draft);
      const next: PersistedAppState = {
        ...draft,
        undoStack: [snapshot, ...state.undoStack].slice(0, 15),
      };
      persistNext(next);
    },
    [state, persistNext]
  );

  const undoLastAction = useCallback((): { ok: boolean; description?: string } => {
    if (getSupabaseClient() || state.undoStack.length === 0) {
      return { ok: false };
    }
    const [latest, ...rest] = state.undoStack;
    // History is append-only: keep existing audit trail and record compensating undo entry
    const compensatingEntry: HistoryEntry = {
      id: createId('hist'),
      timestamp: new Date().toISOString(),
      action: 'edited',
      equipmentId: latest.equipments[0]?.id ?? 'SYSTEM',
      details: `Ação desfeita pelo operador: ${latest.description}`,
      operator: operatorEmail,
    };
    const next: PersistedAppState = {
      equipments: latest.equipments,
      assignments: latest.assignments,
      history: [compensatingEntry, ...state.history],
      undoStack: rest,
    };
    persistNext(next);
    return { ok: true, description: latest.description };
  }, [state.undoStack, state.history, operatorEmail, persistNext]);

  const batchCreateEquipments = useCallback(
    async (
      type: EquipmentType,
      startNum: number,
      endNum: number,
      model: string
    ): Promise<{ created: number; skipped: number; error?: string }> => {
      const parsed = batchCreateEquipmentsInputSchema.safeParse({
        type,
        startNum,
        endNum,
        model,
      });
      if (!parsed.success) {
        return {
          created: 0,
          skipped: 0,
          error:
            parsed.error.issues[0]?.message ??
            'Informe um intervalo inteiro positivo válido (máximo de 500 itens por lote).',
        };
      }

      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await batchCreateRemoteEquipments(client, parsed.data);
        if (!remoteRes.ok) {
          return { created: 0, skipped: 0, error: remoteRes.error };
        }
        await refreshRemoteState(client);
        return { created: remoteRes.created, skipped: remoteRes.skipped };
      }

      const existingIds = new Set(state.equipments.map((e) => e.id));
      const now = new Date().toISOString();
      const newItems: Equipment[] = [];
      let skipped = 0;

      for (let n = parsed.data.startNum; n <= parsed.data.endNum; n++) {
        const code = String(n);
        const id = makeEquipmentId(parsed.data.type, code);
        if (existingIds.has(id)) {
          skipped++;
          continue;
        }
        newItems.push({
          id,
          code,
          type: parsed.data.type,
          status: 'available',
          model:
            parsed.data.model ||
            (parsed.data.type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
          serialNumber: code,
          currentAssignmentId: null,
          fixedOwnerAssignmentId: null,
          linkedReserveEquipmentId: null,
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }

      if (newItems.length === 0) {
        return { created: 0, skipped };
      }

      const label = type === 'chromebook' ? 'Chromebooks' : 'Carregadores';
      commitWithUndo(
        `Cadastro em lote de ${newItems.length} ${label} (${startNum} a ${endNum})`,
        (draft) => {
          draft.equipments.push(...newItems);
          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'batch_created',
            equipmentId: newItems[0].id,
            details: `Cadastro em lote: ${newItems.length} ${label} de ${startNum} até ${endNum}.`,
            operator: operatorEmail,
          });
        }
      );

      return { created: newItems.length, skipped };
    },
    [state.equipments, commitWithUndo, operatorEmail, refreshRemoteState]
  );

  const createSingleEquipment = useCallback(
    async (
      type: EquipmentType,
      rawCode: string,
      model: string,
      serialNumber: string,
      notes: string,
      wmac = ''
    ): Promise<{ ok: boolean; equipment?: Equipment; error?: string }> => {
      const normalizedCode = normalizeEquipmentCode(rawCode);
      const parsed = createEquipmentInputSchema.safeParse({
        type,
        code: normalizedCode,
        model,
        serialNumber,
        wmac,
        notes,
      });
      if (!parsed.success) {
        return {
          ok: false,
          error:
            parsed.error.issues[0]?.message ??
            'Informe um código válido (até 40 caracteres alfanuméricos seguros).',
        };
      }
      const code = parsed.data.code;
      const id = makeEquipmentId(parsed.data.type, code);
      if (state.equipments.some((e) => e.id === id)) {
        return { ok: false, error: `O equipamento ${code} já está cadastrado no inventário.` };
      }

      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await createRemoteEquipment(client, parsed.data);
        if (!remoteRes.ok) {
          return { ok: false, error: remoteRes.error };
        }
        remoteIdByTagRef.current.set(remoteRes.data.tag, remoteRes.data.id);
        remoteVersionByTagRef.current.set(remoteRes.data.tag, remoteRes.data.version);
        const mapped = mapRemoteRowToEquipment(remoteRes.data);
        await refreshRemoteState(client);
        return { ok: true, equipment: mapped };
      }

      const now = new Date().toISOString();
      const created: Equipment = {
        id,
        code,
        type,
        status: 'available',
        model:
          parsed.data.model ||
          (type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
        serialNumber: serialNumber.trim() || code,
        wmac: parsed.data.wmac,
        currentAssignmentId: null,
        fixedOwnerAssignmentId: null,
        linkedReserveEquipmentId: null,
        notes: parsed.data.notes,
        createdAt: now,
        updatedAt: now,
      };

      commitWithUndo(`Cadastro de ${getEquipmentLabel(created)}`, (draft) => {
        draft.equipments.push(created);
        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'created',
          equipmentId: created.id,
          details: `Equipamento ${getEquipmentLabel(created)} cadastrado no inventário.`,
          operator: operatorEmail,
        });
      });

      return { ok: true, equipment: created };
    },
    [state.equipments, commitWithUndo, operatorEmail, refreshRemoteState]
  );

  const updateEquipmentDetails = useCallback(
    async (
      equipmentId: string,
      payload: { model: string; wmac: string; notes: string }
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean }> => {
      const eq = state.equipments.find((e) => e.id === equipmentId);
      const parsed = updateEquipmentDetailsInputSchema
        .omit({ equipmentId: true, expectedVersion: true })
        .safeParse({
          model: payload.model,
          wmac: eq?.type === 'charger' ? '' : payload.wmac,
          notes: payload.notes,
        });

      if (!parsed.success) {
        return {
          ok: false,
          error:
            parsed.error.issues[0]?.message ??
            'Dados inválidos para atualização do equipamento.',
        };
      }

      const effectiveWmac = eq?.type === 'charger' ? '' : parsed.data.wmac;
      const client = getSupabaseClient();
      if (client) {
        const eqUuid = await resolveRemoteEquipmentId(client, equipmentId);
        if (!eqUuid) {
          return { ok: false, error: 'Equipamento não encontrado no servidor.' };
        }
        const expectedVersion = remoteVersionByTagRef.current.get(equipmentId) ?? null;
        const remoteRes = await updateRemoteEquipmentDetails(client, {
          equipmentId: eqUuid,
          model: parsed.data.model,
          wmac: effectiveWmac,
          notes: parsed.data.notes,
          expectedVersion,
        });
        if (!remoteRes.ok) {
          if (remoteRes.conflict) {
            await refreshRemoteState(client);
            return { ok: false, error: remoteRes.error, conflict: true };
          }
          return { ok: false, error: remoteRes.error };
        }
        await refreshRemoteState(client);
        return { ok: true };
      }

      if (!eq) {
        return { ok: false, error: 'Equipamento não encontrado.' };
      }

      const now = new Date().toISOString();
      const nextModel =
        parsed.data.model ||
        (eq.type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C');

      commitWithUndo(`Edição de ${getEquipmentLabel(eq)}`, (draft) => {
        const target = draft.equipments.find((e) => e.id === equipmentId);
        if (!target) return;
        target.model = nextModel;
        target.wmac = effectiveWmac;
        target.notes = parsed.data.notes;
        target.updatedAt = now;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: target.id,
          details: `Ficha de ${getEquipmentLabel(target)} atualizada.`,
          operator: operatorEmail,
        });
      });

      return { ok: true };
    },
    [
      state.equipments,
      commitWithUndo,
      operatorEmail,
      refreshRemoteState,
      resolveRemoteEquipmentId,
    ]
  );

  const importEquipmentsBatch = useCallback(
    async (
      items: EquipmentImportRow[]
    ): Promise<{ ok: boolean; created: number; skipped: number; error?: string }> => {
      if (!Array.isArray(items) || items.length === 0 || items.length > MAX_IMPORT_ROWS) {
        return {
          ok: false,
          created: 0,
          skipped: 0,
          error: `Envie entre 1 e ${MAX_IMPORT_ROWS} equipamentos por importação.`,
        };
      }

      const validatedItems: EquipmentImportRow[] = [];
      for (const item of items) {
        const parsed = createEquipmentInputSchema.safeParse({
          type: item.type,
          code: item.code,
          model: item.model,
          serialNumber: '',
          wmac: item.type === 'chromebook' ? item.wmac : '',
          notes: item.notes,
        });
        if (!parsed.success) {
          return {
            ok: false,
            created: 0,
            skipped: 0,
            error:
              parsed.error.issues[0]?.message ??
              'Planilha contém item inválido para importação.',
          };
        }
        validatedItems.push({
          type: parsed.data.type,
          code: parsed.data.code,
          model: parsed.data.model,
          wmac: parsed.data.type === 'chromebook' ? parsed.data.wmac : '',
          notes: parsed.data.notes,
        });
      }

      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await importRemoteEquipmentsBatch(client, validatedItems);
        if (!remoteRes.ok) {
          return { ok: false, created: 0, skipped: 0, error: remoteRes.error };
        }
        await refreshRemoteState(client);
        return { ok: true, created: remoteRes.created, skipped: remoteRes.skipped };
      }

      const existingIds = new Set(state.equipments.map((e) => e.id));
      const now = new Date().toISOString();
      const newItems: Equipment[] = [];
      let skipped = 0;

      for (const item of validatedItems) {
        const id = makeEquipmentId(item.type, item.code);
        if (existingIds.has(id)) {
          skipped += 1;
          continue;
        }
        existingIds.add(id);
        newItems.push({
          id,
          code: item.code,
          type: item.type,
          status: 'available',
          model:
            item.model ||
            (item.type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
          serialNumber: item.code,
          wmac: item.type === 'chromebook' ? item.wmac : '',
          currentAssignmentId: null,
          fixedOwnerAssignmentId: null,
          linkedReserveEquipmentId: null,
          notes: item.notes,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (newItems.length === 0) {
        return { ok: true, created: 0, skipped };
      }

      commitWithUndo(
        `Importação em lote de ${newItems.length} equipamento(s)`,
        (draft) => {
          draft.equipments.push(...newItems);
          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'batch_created',
            equipmentId: newItems[0].id,
            details: `Importação via planilha: ${newItems.length} equipamento(s) cadastrado(s) (${skipped} duplicado(s) ignorado(s)).`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true, created: newItems.length, skipped };
    },
    [state.equipments, commitWithUndo, operatorEmail, refreshRemoteState]
  );

  const deliverEquipment = useCallback(
    async (
      payload: DeliveryPayload
    ): Promise<{
      ok: boolean;
      error?: string;
      assignmentId?: string;
      conflict?: boolean;
      queued?: boolean;
    }> => {
      const code = parseManualEquipmentCode(payload.equipmentCode);
      if (!code) {
        return { ok: false, error: 'Informe um código de Chromebook válido.' };
      }
      if (!payload.borrowerName.trim()) {
        return { ok: false, error: 'Informe o nome da pessoa que está retirando o equipamento.' };
      }

      const eqId = makeEquipmentId('chromebook', code);
      const client = getSupabaseClient();

      if (client) {
        let chCode: string | null = null;
        let expectedChargerVersion: number | null = null;
        if (payload.chargerCode && payload.chargerCode.trim()) {
          chCode = parseManualEquipmentCode(payload.chargerCode);
          if (!chCode) {
            return { ok: false, error: 'Código do carregador inválido.' };
          }
          const chTag = makeEquipmentId('charger', chCode);
          expectedChargerVersion = remoteVersionByTagRef.current.get(chTag) ?? null;
        }

        let linkedFixedCode: string | null = null;
        if (payload.mode === 'reserve' && payload.reason === 'fixed_broken') {
          if (!payload.linkedFixedCode || !payload.linkedFixedCode.trim()) {
            return {
              ok: false,
              error:
                'Para o motivo "Fixo quebrou / Manutenção", informe o código do Chromebook Fixo que entrará em manutenção.',
            };
          }
          const fixedCode = parseManualEquipmentCode(payload.linkedFixedCode);
          if (!fixedCode) {
            return {
              ok: false,
              error: 'Código do Chromebook Fixo inválido.',
            };
          }
          linkedFixedCode = fixedCode;
        }

        const mutationId = crypto.randomUUID();
        const expectedEquipmentVersion = remoteVersionByTagRef.current.get(eqId) ?? null;
        const remoteInput: DeliverEquipmentInput = {
          mode: payload.mode,
          equipmentCode: code,
          chargerCode: chCode,
          borrowerName: payload.borrowerName.trim(),
          ra: (payload.ra ?? '').trim(),
          classOrSector: (payload.classOrSector ?? '').trim(),
          profileType: payload.profile ?? '',
          reason: payload.mode === 'fixed' ? 'fixed_kit' : payload.reason ?? 'class_single',
          linkedFixedCode,
          notes: (payload.notes ?? '').trim(),
          photoDataUrl: payload.photoDataUrl ?? null,
          signatureDataUrl: payload.signatureDataUrl ?? null,
          signatureTimestamp: payload.signatureDataUrl ? new Date().toISOString() : null,
          clientMutationId: mutationId,
          expectedEquipmentVersion,
          expectedChargerVersion,
          deliveryContractAccepted:
            payload.mode === 'fixed' ? Boolean(payload.deliveryContractAccepted) : false,
          deliveryContractVersion:
            payload.mode === 'fixed' ? (payload.deliveryContractVersion ?? '').trim() : '',
        };

        const validatedInput = deliverEquipmentInputSchema.safeParse(remoteInput);
        if (!validatedInput.success) {
          return {
            ok: false,
            error: validatedInput.error.issues[0]?.message ?? 'Dados inválidos para entrega.',
          };
        }

        const enqueueOfflineDelivery = async () => {
          if (!mountedRef.current) {
            return { ok: false, error: 'Sessão encerrada.' };
          }
          const queuedItem = await enqueueSyncItem({
            id: mutationId,
            summary: `Entrega ${payload.mode === 'fixed' ? 'Kit Fixo' : 'Reserva'} Chromebook ${code} para ${payload.borrowerName.trim()}`,
            payload: { type: 'deliver_equipment', data: remoteInput },
          });
          if (mountedRef.current) {
            setSyncQueue(await listSyncQueue());
          }
          return { ok: true, assignmentId: queuedItem.id, queued: true };
        };

        if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return enqueueOfflineDelivery();
        }

        try {
          const remoteRes = await deliverRemoteEquipment(client, remoteInput);

          if (!remoteRes.ok) {
            if (remoteRes.conflict) {
              await refreshRemoteState(client);
              return { ok: false, error: remoteRes.error, conflict: true };
            }
            if (isLikelyNetworkError(remoteRes.error)) {
              return enqueueOfflineDelivery();
            }
            return { ok: false, error: remoteRes.error };
          }

          await refreshRemoteState(client);
          return { ok: true, assignmentId: remoteRes.data };
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            return enqueueOfflineDelivery();
          }
          return { ok: false, error: 'Erro inesperado ao registrar entrega no servidor.' };
        }
      }

      const existingEq = state.equipments.find((e) => e.id === eqId);

      if (!existingEq && payload.autoCreateIfMissing === false) {
        return {
          ok: false,
          error: `Chromebook ${code} não está cadastrado no inventário.`,
        };
      }

      if (existingEq && existingEq.status !== 'available') {
        const holder = state.assignments.find((a) => a.id === existingEq.currentAssignmentId);
        const holderInfo = holder ? ` (${holder.borrowerName})` : '';
        return {
          ok: false,
          error: `Bloqueado: ${getEquipmentLabel(existingEq)} não está disponível (${existingEq.status === 'maintenance' ? 'Em Manutenção' : 'já emprestado'}${holderInfo}).`,
        };
      }

      let chargerId: string | null = null;
      if (payload.chargerCode && payload.chargerCode.trim()) {
        const chCode = parseManualEquipmentCode(payload.chargerCode);
        if (!chCode) {
          return { ok: false, error: 'Código do carregador inválido.' };
        }
        chargerId = makeEquipmentId('charger', chCode);
        const existingCharger = state.equipments.find((e) => e.id === chargerId);
        if (!existingCharger && payload.autoCreateIfMissing === false) {
          return {
            ok: false,
            error: `Carregador ${chCode} não está cadastrado no inventário.`,
          };
        }
        if (existingCharger && existingCharger.status !== 'available') {
          const chHolder = state.assignments.find(
            (a) => a.id === existingCharger.currentAssignmentId
          );
          return {
            ok: false,
            error: `Bloqueado: Carregador ${chCode} já está vinculado ou em manutenção${chHolder ? ` (${chHolder.borrowerName})` : ''}.`,
          };
        }
      }

      let linkedFixedEqId: string | null = null;
      if (payload.mode === 'reserve' && payload.reason === 'fixed_broken') {
        if (!payload.linkedFixedCode || !payload.linkedFixedCode.trim()) {
          return {
            ok: false,
            error:
              'Para o motivo "Fixo quebrou / Manutenção", informe o código do Chromebook Fixo que entrará em manutenção.',
          };
        }
        const fixedCode = parseManualEquipmentCode(payload.linkedFixedCode);
        if (!fixedCode) {
          return {
            ok: false,
            error: 'Código do Chromebook Fixo inválido.',
          };
        }
        const candidateFixedId = makeEquipmentId('chromebook', fixedCode);
        const fixedEq = state.equipments.find((e) => e.id === candidateFixedId);
        if (!fixedEq) {
          return {
            ok: false,
            error: `Chromebook Fixo ${fixedCode} não foi encontrado no inventário.`,
          };
        }
        if (fixedEq.id === eqId) {
          return {
            ok: false,
            error: 'O Chromebook Reserva não pode ter o mesmo código do Chromebook Fixo.',
          };
        }
        if (fixedEq.status !== 'fixed_in_use') {
          return {
            ok: false,
            error: `O Chrome ${fixedCode} não está marcado como "Fixo em Uso" no momento.`,
          };
        }
        linkedFixedEqId = fixedEq.id;
      }

      const now = new Date().toISOString();
      const assignmentId = createId('asg');
      const targetStatus = payload.mode === 'fixed' ? 'fixed_in_use' : 'reserve_in_use';
      const reason: LoanReason =
        payload.mode === 'fixed'
          ? 'fixed_kit'
          : payload.reason ?? 'class_single';

      commitWithUndo(
        `Entrega de Chromebook ${code} (${payload.mode === 'fixed' ? 'Fixo' : 'Reserva'}) para ${payload.borrowerName.trim()}`,
        (draft) => {
          let eq = draft.equipments.find((e) => e.id === eqId);
          if (!eq) {
            eq = {
              id: eqId,
              code,
              type: 'chromebook',
              status: targetStatus,
              model: 'Chromebook Escolar',
              serialNumber: code,
              currentAssignmentId: assignmentId,
              fixedOwnerAssignmentId: payload.mode === 'fixed' ? assignmentId : null,
              linkedReserveEquipmentId: null,
              notes: '',
              createdAt: now,
              updatedAt: now,
            };
            draft.equipments.push(eq);
          } else {
            eq.status = targetStatus;
            eq.currentAssignmentId = assignmentId;
            if (payload.mode === 'fixed') {
              eq.fixedOwnerAssignmentId = assignmentId;
            }
            eq.updatedAt = now;
          }

          if (chargerId) {
            const chCode = parseManualEquipmentCode(payload.chargerCode ?? '');
            let ch = draft.equipments.find((e) => e.id === chargerId);
            if (!ch) {
              ch = {
                id: chargerId,
                code: chCode,
                type: 'charger',
                status: targetStatus,
                model: 'Carregador USB-C',
                serialNumber: chCode,
                currentAssignmentId: assignmentId,
                fixedOwnerAssignmentId: payload.mode === 'fixed' ? assignmentId : null,
                linkedReserveEquipmentId: null,
                notes: '',
                createdAt: now,
                updatedAt: now,
              };
              draft.equipments.push(ch);
            } else {
              ch.status = targetStatus;
              ch.currentAssignmentId = assignmentId;
              if (payload.mode === 'fixed') {
                ch.fixedOwnerAssignmentId = assignmentId;
              }
              ch.updatedAt = now;
            }
          }

          if (linkedFixedEqId) {
            const fixedEq = draft.equipments.find((e) => e.id === linkedFixedEqId);
            if (fixedEq) {
              fixedEq.status = 'maintenance';
              fixedEq.linkedReserveEquipmentId = eqId;
              fixedEq.fixedOwnerAssignmentId =
                fixedEq.fixedOwnerAssignmentId ?? fixedEq.currentAssignmentId;
              fixedEq.updatedAt = now;

              draft.history.unshift({
                id: createId('hist'),
                timestamp: now,
                action: 'sent_maintenance',
                equipmentId: fixedEq.id,
                borrowerName: payload.borrowerName.trim(),
                details: `Chrome Fixo ${fixedEq.code} movido automaticamente para Manutenção (vínculo com Reserva ${code}).`,
                operator: operatorEmail,
              });
            }
          }

          const newAssignment: Assignment = {
            id: assignmentId,
            mode: payload.mode,
            equipmentId: eqId,
            chargerId,
            borrowerName: payload.borrowerName.trim(),
            ra: (payload.ra ?? '').trim(),
            classOrSector: (payload.classOrSector ?? '').trim(),
            profile: payload.profile ?? '',
            photoDataUrl: payload.photoDataUrl ?? null,
            signatureDataUrl: payload.signatureDataUrl ?? null,
            signatureTimestamp: payload.signatureDataUrl ? now : null,
            notes: (payload.notes ?? '').trim(),
            reason,
            linkedFixedEquipmentId: linkedFixedEqId,
            deliveredAt: now,
            returnedAt: null,
            active: true,
            deliveredBy: operatorEmail,
            deliveryContractAccepted:
              payload.mode === 'fixed' ? Boolean(payload.deliveryContractAccepted) : false,
            deliveryContractVersion:
              payload.mode === 'fixed' ? (payload.deliveryContractVersion ?? '').trim() : '',
          };

          draft.assignments.unshift(newAssignment);

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: payload.mode === 'fixed' ? 'fixed_assigned' : 'reserve_assigned',
            equipmentId: eqId,
            chargerId,
            borrowerName: newAssignment.borrowerName,
            details: `${payload.mode === 'fixed' ? 'Entrega de Kit Fixo' : 'Empréstimo Reserva'}: Chromebook ${code}${chargerId ? ` + Carregador ${extractEquipmentCode(chargerId)}` : ''} para ${newAssignment.borrowerName}${linkedFixedEqId ? ` (substituindo Fixo ${extractEquipmentCode(linkedFixedEqId)})` : ''}.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true, assignmentId };
    },
    [state.equipments, state.assignments, commitWithUndo, operatorEmail, refreshRemoteState, isOnline]
  );

  /**
   * Devolve um equipamento (Fixo com termo ou Reserva) e, se vinculado a um Fixo em manutenção, restaura o Fixo para o dono original.
   */
  const returnReserveAndRestoreFixed = useCallback(
    async (
      reserveEquipmentId: string,
      alsoRestoreFixed = true,
      returnContract?: ReturnContractPayload
    ): Promise<{
      ok: boolean;
      error?: string;
      conflict?: boolean;
      queued?: boolean;
      returnedAssignment?: Assignment;
    }> => {
      const activeAsgBeforeReturn =
        state.assignments.find(
          (a) => a.active && a.equipmentId === reserveEquipmentId
        ) ?? null;
      const client = getSupabaseClient();
      if (client) {
        const eqUuid = await resolveRemoteEquipmentId(client, reserveEquipmentId);
        if (!eqUuid) {
          return { ok: false, error: 'Equipamento não encontrado no servidor.' };
        }
        const expectedVersion = remoteVersionByTagRef.current.get(reserveEquipmentId) ?? null;

        const buildOptimisticReturned = (returnedAtIso: string): Assignment | undefined => {
          if (!activeAsgBeforeReturn) return undefined;
          return {
            ...activeAsgBeforeReturn,
            active: false,
            returnedAt: returnedAtIso,
            returnCondition: returnContract?.condition ?? '',
            returnChargerReturned: returnContract?.chargerReturned ?? null,
            returnBoxReturned: returnContract?.boxReturned ?? null,
            returnNotes: returnContract?.notes.trim() ?? '',
            returnContractAccepted: returnContract?.contractAccepted ?? false,
            returnContractVersion: returnContract?.contractVersion ?? '',
            returnSignatureDataUrl: returnContract?.signatureDataUrl ?? null,
            returnSignatureTimestamp: returnContract?.signatureDataUrl
              ? returnContract.signatureTimestamp ?? returnedAtIso
              : null,
            returnedBy: operatorEmail,
          };
        };

        const enqueueOfflineReturn = async () => {
          if (!mountedRef.current) {
            return { ok: false, error: 'Sessão encerrada.' };
          }
          await enqueueSyncItem({
            summary: `Devolução de ${extractEquipmentCode(reserveEquipmentId)}`,
            payload: {
              type: 'return_equipment',
              data: {
                equipmentTag: reserveEquipmentId,
                equipmentUuid: eqUuid,
                restoreFixed: alsoRestoreFixed,
                expectedVersion,
                ...(returnContract ? { returnContract } : {}),
                ...(activeAsgBeforeReturn?.mode ? { mode: activeAsgBeforeReturn.mode } : {}),
              },
            },
          });
          if (mountedRef.current) {
            setSyncQueue(await listSyncQueue());
          }
          return {
            ok: true,
            queued: true,
            returnedAssignment: buildOptimisticReturned(new Date().toISOString()),
          };
        };

        if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return enqueueOfflineReturn();
        }

        try {
          const remoteRes = await returnRemoteEquipment(
            client,
            eqUuid,
            alsoRestoreFixed,
            expectedVersion,
            returnContract,
            activeAsgBeforeReturn?.mode
          );
          if (!remoteRes.ok) {
            if (remoteRes.conflict) {
              await refreshRemoteState(client);
              return { ok: false, error: remoteRes.error, conflict: true };
            }
            if (isLikelyNetworkError(remoteRes.error)) {
              return enqueueOfflineReturn();
            }
            return { ok: false, error: remoteRes.error };
          }
          await refreshRemoteState(client);
          const serverAsg = remoteAssignmentByIdRef.current.get(remoteRes.data);
          const returnedAssignment: Assignment | undefined = serverAsg
            ? {
                ...serverAsg,
                returnSignatureDataUrl:
                  returnContract?.signatureDataUrl ?? serverAsg.returnSignatureDataUrl ?? null,
              }
            : buildOptimisticReturned(new Date().toISOString());
          return { ok: true, returnedAssignment };
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            return enqueueOfflineReturn();
          }
          return { ok: false, error: 'Erro inesperado ao registrar devolução no servidor.' };
        }
      }

      const reserveEq = state.equipments.find((e) => e.id === reserveEquipmentId);
      if (!reserveEq || !reserveEq.currentAssignmentId) {
        return { ok: false, error: 'Equipamento ou vínculo ativo não encontrado.' };
      }

      const activeAsg = state.assignments.find((a) => a.id === reserveEq.currentAssignmentId);
      if (!activeAsg) {
        return { ok: false, error: 'Registro de entrega não localizado.' };
      }

      const now = new Date().toISOString();
      const linkedFixedId = activeAsg.linkedFixedEquipmentId;
      const returnSignatureTimestamp = returnContract?.signatureDataUrl
        ? returnContract.signatureTimestamp ?? now
        : null;
      const returnedAssignmentSnapshot: Assignment = {
        ...activeAsg,
        active: false,
        returnedAt: now,
        ...(returnContract
          ? {
              returnCondition: returnContract.condition,
              returnChargerReturned: returnContract.chargerReturned,
              returnBoxReturned: returnContract.boxReturned ?? null,
              returnNotes: returnContract.notes.trim(),
              returnContractAccepted: returnContract.contractAccepted,
              returnContractVersion: returnContract.contractVersion,
              returnSignatureDataUrl: returnContract.signatureDataUrl,
              returnSignatureTimestamp,
              returnedBy: operatorEmail,
            }
          : {}),
      };

      commitWithUndo(
        alsoRestoreFixed && linkedFixedId
          ? `Devolução do Reserva ${reserveEq.code} e retorno do Fixo ${extractEquipmentCode(linkedFixedId)}`
          : `Devolução de ${getEquipmentLabel(reserveEq)} (${activeAsg.borrowerName})`,
        (draft) => {
          const rEq = draft.equipments.find((e) => e.id === reserveEq.id);
          if (rEq) {
            rEq.status = 'available';
            rEq.currentAssignmentId = null;
            if (rEq.fixedOwnerAssignmentId === activeAsg.id) {
              rEq.fixedOwnerAssignmentId = null;
            }
            rEq.updatedAt = now;
          }

          if (activeAsg.chargerId) {
            const ch = draft.equipments.find((e) => e.id === activeAsg.chargerId);
            if (ch && ch.currentAssignmentId === activeAsg.id) {
              if (returnContract?.chargerReturned === false) {
                const missingChargerNote =
                  'Carregador não devolvido no encerramento do vínculo.';
                ch.status = 'maintenance';
                ch.notes = ch.notes.trim()
                  ? ch.notes.includes(missingChargerNote)
                    ? ch.notes
                    : `${ch.notes}\n${missingChargerNote}`
                  : missingChargerNote;
              } else {
                ch.status = 'available';
              }
              ch.currentAssignmentId = null;
              if (ch.fixedOwnerAssignmentId === activeAsg.id) {
                ch.fixedOwnerAssignmentId = null;
              }
              ch.updatedAt = now;
            }
          }

          const asg = draft.assignments.find((a) => a.id === activeAsg.id);
          if (asg) {
            asg.active = false;
            asg.returnedAt = now;
            if (returnContract) {
              asg.returnCondition = returnContract.condition;
              asg.returnChargerReturned = returnContract.chargerReturned;
              asg.returnBoxReturned = returnContract.boxReturned ?? null;
              asg.returnNotes = returnContract.notes.trim();
              asg.returnContractAccepted = returnContract.contractAccepted;
              asg.returnContractVersion = returnContract.contractVersion;
              asg.returnSignatureDataUrl = returnContract.signatureDataUrl;
              asg.returnSignatureTimestamp = returnSignatureTimestamp;
              asg.returnedBy = operatorEmail;
            }
          }

          if (linkedFixedId) {
            const fixedEq = draft.equipments.find((e) => e.id === linkedFixedId);
            if (fixedEq) {
              fixedEq.linkedReserveEquipmentId = null;
              if (
                alsoRestoreFixed &&
                fixedEq.status === 'maintenance' &&
                Boolean(fixedEq.fixedOwnerAssignmentId)
              ) {
                fixedEq.status = 'fixed_in_use';
                fixedEq.currentAssignmentId = fixedEq.fixedOwnerAssignmentId;
                fixedEq.updatedAt = now;

                draft.history.unshift({
                  id: createId('hist'),
                  timestamp: now,
                  action: 'reserve_returned_fixed_restored',
                  equipmentId: fixedEq.id,
                  borrowerName: activeAsg.borrowerName,
                  details: `Reserva ${reserveEq.code} devolvido e Kit Fixo ${fixedEq.code} retornado da manutenção para ${activeAsg.borrowerName}.`,
                  operator: operatorEmail,
                });
              }
            }
          }

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'returned',
            equipmentId: reserveEq.id,
            chargerId: activeAsg.chargerId,
            borrowerName: activeAsg.borrowerName,
            details: `Devolução de ${getEquipmentLabel(reserveEq)}${activeAsg.chargerId ? ` + Carregador ${extractEquipmentCode(activeAsg.chargerId)}` : ''} por ${activeAsg.borrowerName}.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true, returnedAssignment: returnedAssignmentSnapshot };
    },
    [
      state.equipments,
      state.assignments,
      commitWithUndo,
      operatorEmail,
      refreshRemoteState,
      resolveRemoteEquipmentId,
      isOnline,
    ]
  );

  const sendToMaintenance = useCallback(
    async (
      equipmentId: string,
      reasonNote: string
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean; queued?: boolean }> => {
      const client = getSupabaseClient();
      if (client) {
        const parsedNote = maintenanceNoteSchema.safeParse(reasonNote);
        if (!parsedNote.success) {
          return {
            ok: false,
            error: parsedNote.error.issues[0]?.message ?? 'Observação de manutenção inválida.',
          };
        }

        const eqUuid = await resolveRemoteEquipmentId(client, equipmentId);
        if (!eqUuid) {
          return { ok: false, error: 'Equipamento não encontrado no servidor.' };
        }
        const expectedVersion = remoteVersionByTagRef.current.get(equipmentId) ?? null;

        const enqueueOfflineMaintenance = async () => {
          if (!mountedRef.current) {
            return { ok: false, error: 'Sessão encerrada.' };
          }
          await enqueueSyncItem({
            summary: `Envio de ${extractEquipmentCode(equipmentId)} para manutenção`,
            payload: {
              type: 'send_to_maintenance',
              data: {
                equipmentTag: equipmentId,
                equipmentUuid: eqUuid,
                reasonNote: parsedNote.data,
                expectedVersion,
              },
            },
          });
          if (mountedRef.current) {
            setSyncQueue(await listSyncQueue());
          }
          return { ok: true, queued: true };
        };

        if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return enqueueOfflineMaintenance();
        }

        try {
          const remoteRes = await sendRemoteToMaintenance(
            client,
            eqUuid,
            parsedNote.data,
            expectedVersion
          );
          if (!remoteRes.ok) {
            if (remoteRes.conflict) {
              await refreshRemoteState(client);
              return { ok: false, error: remoteRes.error, conflict: true };
            }
            if (isLikelyNetworkError(remoteRes.error)) {
              return enqueueOfflineMaintenance();
            }
            return { ok: false, error: remoteRes.error };
          }
          await refreshRemoteState(client);
          return { ok: true };
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            return enqueueOfflineMaintenance();
          }
          return { ok: false, error: 'Erro inesperado ao enviar equipamento para manutenção.' };
        }
      }

      const eq = state.equipments.find((e) => e.id === equipmentId);
      if (!eq) return { ok: false, error: 'Equipamento não encontrado.' };
      if (eq.status === 'maintenance') {
        return { ok: false, error: 'Este equipamento já está em manutenção.' };
      }

      const now = new Date().toISOString();
      commitWithUndo(`Envio de ${getEquipmentLabel(eq)} para manutenção`, (draft) => {
        const target = draft.equipments.find((e) => e.id === equipmentId);
        if (!target) return;
        // Se for carregador, apenas desassocia de qualquer assignment ativo;
        // Se era um reserva avulso em uso, encerra o empréstimo ao entrar em manutenção;
        // Se era kit fixo, preserva o dono original em fixedOwnerAssignmentId!
        if (target.type === 'charger') {
          for (const asg of draft.assignments) {
            if (asg.active && asg.chargerId === target.id) {
              asg.chargerId = null;
            }
          }
          target.currentAssignmentId = null;
          target.fixedOwnerAssignmentId = null;
        } else if (target.status === 'reserve_in_use' && target.currentAssignmentId) {
          const asg = draft.assignments.find((a) => a.id === target.currentAssignmentId);
          if (asg) {
            asg.active = false;
            asg.returnedAt = now;
            if (asg.chargerId) {
              const ch = draft.equipments.find((e) => e.id === asg.chargerId);
              if (ch && ch.currentAssignmentId === asg.id) {
                ch.status = 'available';
                ch.currentAssignmentId = null;
                ch.fixedOwnerAssignmentId = null;
                ch.updatedAt = now;
              }
            }
            if (asg.linkedFixedEquipmentId) {
              const fixedEq = draft.equipments.find(
                (e) => e.id === asg.linkedFixedEquipmentId
              );
              if (fixedEq) {
                fixedEq.linkedReserveEquipmentId = null;
                fixedEq.updatedAt = now;
              }
            }
          }
          target.currentAssignmentId = null;
        } else if (target.status === 'fixed_in_use' && target.currentAssignmentId) {
          target.fixedOwnerAssignmentId =
            target.fixedOwnerAssignmentId ?? target.currentAssignmentId;
        }
        target.status = 'maintenance';
        if (reasonNote.trim()) {
          target.notes = reasonNote.trim();
        }
        target.updatedAt = now;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'sent_maintenance',
          equipmentId: target.id,
          details: `Enviado para manutenção${reasonNote.trim() ? `: ${reasonNote.trim()}` : '.'}`,
          operator: operatorEmail,
        });
      });

      return { ok: true };
    },
    [
      state.equipments,
      commitWithUndo,
      operatorEmail,
      refreshRemoteState,
      resolveRemoteEquipmentId,
      isOnline,
    ]
  );

  const finishMaintenance = useCallback(
    async (
      equipmentId: string,
      returnToFixedOwner = true
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean; queued?: boolean }> => {
      const client = getSupabaseClient();
      if (client) {
        const eqUuid = await resolveRemoteEquipmentId(client, equipmentId);
        if (!eqUuid) {
          return { ok: false, error: 'Equipamento não encontrado no servidor.' };
        }
        const expectedVersion = remoteVersionByTagRef.current.get(equipmentId) ?? null;

        const enqueueOfflineFinish = async () => {
          if (!mountedRef.current) {
            return { ok: false, error: 'Sessão encerrada.' };
          }
          await enqueueSyncItem({
            summary: `Conclusão de manutenção de ${extractEquipmentCode(equipmentId)}`,
            payload: {
              type: 'finish_maintenance',
              data: {
                equipmentTag: equipmentId,
                equipmentUuid: eqUuid,
                returnToFixedOwner,
                expectedVersion,
              },
            },
          });
          if (mountedRef.current) {
            setSyncQueue(await listSyncQueue());
          }
          return { ok: true, queued: true };
        };

        if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return enqueueOfflineFinish();
        }

        try {
          const remoteRes = await finishRemoteMaintenance(
            client,
            eqUuid,
            returnToFixedOwner,
            expectedVersion
          );
          if (!remoteRes.ok) {
            if (remoteRes.conflict) {
              await refreshRemoteState(client);
              return { ok: false, error: remoteRes.error, conflict: true };
            }
            if (isLikelyNetworkError(remoteRes.error)) {
              return enqueueOfflineFinish();
            }
            return { ok: false, error: remoteRes.error };
          }
          await refreshRemoteState(client);
          return { ok: true };
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            return enqueueOfflineFinish();
          }
          return { ok: false, error: 'Erro inesperado ao finalizar manutenção.' };
        }
      }

      const eq = state.equipments.find((e) => e.id === equipmentId);
      if (!eq) return { ok: false, error: 'Equipamento não encontrado.' };
      if (eq.status !== 'maintenance') {
        return { ok: false, error: 'Este equipamento não está em manutenção.' };
      }

      const now = new Date().toISOString();
      const hasFixedOwner =
        returnToFixedOwner &&
        eq.fixedOwnerAssignmentId &&
        state.assignments.some((a) => a.id === eq.fixedOwnerAssignmentId && a.active);

      commitWithUndo(
        `Retorno de manutenção de ${getEquipmentLabel(eq)}`,
        (draft) => {
          const target = draft.equipments.find((e) => e.id === equipmentId);
          if (!target) return;
          if (hasFixedOwner) {
            target.status = 'fixed_in_use';
            target.currentAssignmentId = target.fixedOwnerAssignmentId;
          } else {
            target.status = 'available';
            target.currentAssignmentId = null;
            target.fixedOwnerAssignmentId = null;
          }
          target.updatedAt = now;

          const owner = hasFixedOwner
            ? draft.assignments.find((a) => a.id === target.fixedOwnerAssignmentId)
            : null;

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'maintenance_finished',
            equipmentId: target.id,
            borrowerName: owner?.borrowerName,
            details: hasFixedOwner
              ? `Manutenção concluída; Chrome Fixo ${target.code} retornado para ${owner?.borrowerName}.`
              : `Manutenção concluída; ${getEquipmentLabel(target)} disponível no estoque.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [
      state.equipments,
      state.assignments,
      commitWithUndo,
      operatorEmail,
      refreshRemoteState,
      resolveRemoteEquipmentId,
      isOnline,
    ]
  );

  const updateAssignmentDetails = useCallback(
    async (
      payload: EditAssignmentPayload
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean; queued?: boolean }> => {
      const targetAsg = state.assignments.find((a) => a.id === payload.assignmentId);
      const client = getSupabaseClient();

      if (client) {
        if (!payload.borrowerName.trim()) {
          return { ok: false, error: 'O nome da pessoa não pode ficar em branco.' };
        }

        let chargerCode: string | null = null;
        if (payload.chargerCode.trim()) {
          const chCode = parseManualEquipmentCode(payload.chargerCode);
          if (!chCode) {
            return { ok: false, error: 'Código de carregador inválido.' };
          }
          chargerCode = chCode;
        }

        const hasNewPhoto =
          typeof payload.photoDataUrl === 'string' &&
          payload.photoDataUrl.startsWith('data:image/');
        const hasNewSignature =
          typeof payload.signatureDataUrl === 'string' &&
          payload.signatureDataUrl.startsWith('data:image/');

        const photoDataUrl = hasNewPhoto ? payload.photoDataUrl : null;
        const photoPath = hasNewPhoto
          ? null
          : payload.photoPath !== undefined
            ? payload.photoPath
            : payload.photoDataUrl
              ? targetAsg?.photoPath ?? null
              : null;

        const signatureDataUrl = hasNewSignature ? payload.signatureDataUrl : null;
        const signaturePath = hasNewSignature
          ? null
          : payload.signaturePath !== undefined
            ? payload.signaturePath
            : payload.signatureDataUrl
              ? targetAsg?.signaturePath ?? null
              : null;

        const signatureTimestamp = hasNewSignature
          ? payload.signatureTimestamp ?? new Date().toISOString()
          : signaturePath
            ? payload.signatureTimestamp ?? targetAsg?.signatureTimestamp ?? null
            : null;

        const expectedVersion =
          payload.expectedVersion ??
          remoteAssignmentVersionByIdRef.current.get(payload.assignmentId) ??
          null;

        const updateInput: UpdateAssignmentInput = {
          assignmentId: payload.assignmentId,
          borrowerName: payload.borrowerName.trim(),
          ra: payload.ra.trim(),
          classOrSector: payload.classOrSector.trim(),
          profileType: payload.profile,
          chargerCode,
          notes: payload.notes.trim(),
          photoDataUrl,
          photoPath,
          signatureDataUrl,
          signaturePath,
          signatureTimestamp,
          expectedVersion,
        };

        const validatedInput = updateAssignmentInputSchema.safeParse(updateInput);
        if (!validatedInput.success) {
          return {
            ok: false,
            error:
              validatedInput.error.issues[0]?.message ??
              'Dados inválidos para edição do vínculo.',
          };
        }

        const enqueueOfflineUpdate = async () => {
          if (!mountedRef.current) {
            return { ok: false, error: 'Sessão encerrada.' };
          }
          await enqueueSyncItem({
            summary: `Edição de cadastro de ${payload.borrowerName.trim()}`,
            payload: { type: 'update_assignment_details', data: updateInput },
          });
          if (mountedRef.current) {
            setSyncQueue(await listSyncQueue());
          }
          return { ok: true, queued: true };
        };

        if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          return enqueueOfflineUpdate();
        }

        try {
          const remoteRes = await updateRemoteAssignmentDetails(client, updateInput);

          if (!remoteRes.ok) {
            if (remoteRes.conflict) {
              await refreshRemoteState(client);
              return { ok: false, error: remoteRes.error, conflict: true };
            }
            if (isLikelyNetworkError(remoteRes.error)) {
              return enqueueOfflineUpdate();
            }
            return { ok: false, error: remoteRes.error };
          }

          await refreshRemoteState(client);
          return { ok: true };
        } catch (err) {
          if (isLikelyNetworkError(err)) {
            return enqueueOfflineUpdate();
          }
          return { ok: false, error: 'Erro inesperado ao atualizar registro no servidor.' };
        }
      }

      if (!targetAsg) return { ok: false, error: 'Registro de entrega não encontrado.' };
      if (!payload.borrowerName.trim()) {
        return { ok: false, error: 'O nome da pessoa não pode ficar em branco.' };
      }

      let nextChargerId: string | null = null;
      if (payload.chargerCode.trim()) {
        const chCode = parseManualEquipmentCode(payload.chargerCode);
        if (!chCode) {
          return { ok: false, error: 'Código de carregador inválido.' };
        }
        nextChargerId = makeEquipmentId('charger', chCode);
        const existingCh = state.equipments.find((e) => e.id === nextChargerId);
        if (
          existingCh &&
          existingCh.status !== 'available' &&
          existingCh.currentAssignmentId !== targetAsg.id
        ) {
          return {
            ok: false,
            error: `Carregador ${chCode} já está em uso por outro cadastro.`,
          };
        }
      }

      const now = new Date().toISOString();
      commitWithUndo(`Edição de cadastro de ${payload.borrowerName.trim()}`, (draft) => {
        const asg = draft.assignments.find((a) => a.id === payload.assignmentId);
        if (!asg) return;

        // Libera carregador anterior caso tenha mudado
        if (asg.chargerId && asg.chargerId !== nextChargerId) {
          const oldCh = draft.equipments.find((e) => e.id === asg.chargerId);
          if (oldCh && oldCh.currentAssignmentId === asg.id) {
            oldCh.status = 'available';
            oldCh.currentAssignmentId = null;
            oldCh.fixedOwnerAssignmentId = null;
            oldCh.updatedAt = now;
          }
        }

        // Vincula novo carregador se informado
        if (nextChargerId) {
          const chCode = parseManualEquipmentCode(payload.chargerCode);
          const chStatus = asg.mode === 'fixed' ? 'fixed_in_use' : 'reserve_in_use';
          let newCh = draft.equipments.find((e) => e.id === nextChargerId);
          if (!newCh) {
            newCh = {
              id: nextChargerId,
              code: chCode,
              type: 'charger',
              status: chStatus,
              model: 'Carregador USB-C',
              serialNumber: chCode,
              currentAssignmentId: asg.id,
              fixedOwnerAssignmentId: asg.mode === 'fixed' ? asg.id : null,
              linkedReserveEquipmentId: null,
              notes: '',
              createdAt: now,
              updatedAt: now,
            };
            draft.equipments.push(newCh);
          } else {
            newCh.status = chStatus;
            newCh.currentAssignmentId = asg.id;
            if (asg.mode === 'fixed') newCh.fixedOwnerAssignmentId = asg.id;
            newCh.updatedAt = now;
          }
        }

        asg.borrowerName = payload.borrowerName.trim();
        asg.ra = payload.ra.trim();
        asg.classOrSector = payload.classOrSector.trim();
        asg.profile = payload.profile;
        asg.chargerId = nextChargerId;
        asg.notes = payload.notes.trim();
        asg.photoDataUrl = payload.photoDataUrl;
        asg.signatureDataUrl = payload.signatureDataUrl;
        asg.signatureTimestamp = payload.signatureDataUrl
          ? payload.signatureTimestamp ?? now
          : null;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: asg.equipmentId,
          chargerId: nextChargerId,
          borrowerName: asg.borrowerName,
          details: `Cadastro atualizado para ${asg.borrowerName} (${extractEquipmentCode(asg.equipmentId)}).`,
          operator: operatorEmail,
        });
      });

      return { ok: true };
    },
    [
      state.assignments,
      state.equipments,
      commitWithUndo,
      operatorEmail,
      refreshRemoteState,
      isOnline,
    ]
  );

  const deleteAssignment = useCallback(
    async (
      assignmentId: string
    ): Promise<{ ok: boolean; error?: string; conflict?: boolean }> => {
      if (user.role !== 'admin') {
        return { ok: false, error: 'Apenas administradores podem excluir registros.' };
      }

      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await softDeleteRemoteAssignment(client, assignmentId);
        if (!remoteRes.ok) {
          if (remoteRes.conflict) {
            await refreshRemoteState(client);
            return { ok: false, error: remoteRes.error, conflict: true };
          }
          return { ok: false, error: remoteRes.error };
        }
        await refreshRemoteState(client);
        return { ok: true };
      }

      const target = state.assignments.find((a) => a.id === assignmentId);
      if (!target) {
        return { ok: false, error: 'Registro de entrega não encontrado.' };
      }

      const now = new Date().toISOString();
      commitWithUndo(
        `Exclusão do registro de ${target.borrowerName} (${extractEquipmentCode(target.equipmentId)})`,
        (draft) => {
          // Soft-close assignment instead of erasing custody history
          draft.assignments = draft.assignments.map((a) =>
            a.id === assignmentId
              ? { ...a, active: false, returnedAt: a.returnedAt ?? now }
              : a
          );

          const eq = draft.equipments.find((e) => e.id === target.equipmentId);
          if (eq && (eq.currentAssignmentId === assignmentId || eq.fixedOwnerAssignmentId === assignmentId)) {
            eq.status = 'available';
            eq.currentAssignmentId = null;
            eq.fixedOwnerAssignmentId = null;
            eq.linkedReserveEquipmentId = null;
            eq.updatedAt = now;
          }

          if (target.chargerId) {
            const ch = draft.equipments.find((e) => e.id === target.chargerId);
            if (ch && (ch.currentAssignmentId === assignmentId || ch.fixedOwnerAssignmentId === assignmentId)) {
              ch.status = 'available';
              ch.currentAssignmentId = null;
              ch.fixedOwnerAssignmentId = null;
              ch.updatedAt = now;
            }
          }

          if (target.linkedFixedEquipmentId) {
            const fixedEq = draft.equipments.find((e) => e.id === target.linkedFixedEquipmentId);
            if (fixedEq) {
              fixedEq.linkedReserveEquipmentId = null;
              if (fixedEq.status === 'maintenance' && fixedEq.fixedOwnerAssignmentId) {
                fixedEq.status = 'fixed_in_use';
                fixedEq.currentAssignmentId = fixedEq.fixedOwnerAssignmentId;
              }
              fixedEq.updatedAt = now;
            }
          }

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'edited',
            equipmentId: target.equipmentId,
            borrowerName: target.borrowerName,
            details: `Registro de entrega de ${target.borrowerName} excluído; equipamento liberado.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [state.assignments, commitWithUndo, operatorEmail, user.role, refreshRemoteState]
  );

  const purgeExpiredCustodyMedia = useCallback(async (): Promise<{
    ok: boolean;
    purgedCount?: number;
    error?: string;
  }> => {
    if (user.role !== 'admin') {
      return {
        ok: false,
        error: 'Apenas administradores podem expurgar mídias expiradas.',
      };
    }
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        error: 'Expurgo remoto disponível apenas quando conectado ao Supabase.',
      };
    }
    const remoteRes = await purgeExpiredRemoteCustodyMedia(client);
    if (!remoteRes.ok) {
      return { ok: false, error: remoteRes.error };
    }
    await refreshRemoteState(client);
    return { ok: true, purgedCount: remoteRes.data.length };
  }, [user.role, refreshRemoteState]);

  const anonymizeReturnedAssignment = useCallback(
    async (assignmentId: string): Promise<{ ok: boolean; error?: string }> => {
      if (user.role !== 'admin') {
        return {
          ok: false,
          error: 'Apenas administradores podem anonimizar registros.',
        };
      }
      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await anonymizeRemoteReturnedAssignment(client, assignmentId);
        if (!remoteRes.ok) {
          if (remoteRes.conflict) {
            await refreshRemoteState(client);
          }
          return { ok: false, error: remoteRes.error };
        }
        await refreshRemoteState(client);
        return { ok: true };
      }

      const target = state.assignments.find((a) => a.id === assignmentId);
      if (!target) {
        return { ok: false, error: 'Registro de entrega não encontrado.' };
      }
      if (target.active) {
        return {
          ok: false,
          error:
            'Não é possível anonimizar um vínculo ainda ativo. Registre a devolução primeiro.',
        };
      }

      const now = new Date().toISOString();
      commitWithUndo(
        `Anonimização LGPD de registro encerrado (${extractEquipmentCode(target.equipmentId)})`,
        (draft) => {
          const asg = draft.assignments.find((a) => a.id === assignmentId);
          if (asg) {
            asg.borrowerName = 'TITULAR ANONIMIZADO';
            asg.ra = '';
            asg.classOrSector = '';
            asg.notes = '';
            asg.returnNotes = '';
            asg.photoDataUrl = null;
            asg.signatureDataUrl = null;
            asg.signatureTimestamp = null;
            asg.photoPath = null;
            asg.signaturePath = null;
            asg.returnSignatureDataUrl = null;
            asg.returnSignaturePath = null;
            asg.returnSignatureTimestamp = null;
          }
          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'edited',
            equipmentId: target.equipmentId,
            details: `Dados pessoais de registro encerrado (${extractEquipmentCode(target.equipmentId)}) anonimizados conforme LGPD.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [user.role, state.assignments, commitWithUndo, operatorEmail, refreshRemoteState]
  );

  const deleteEquipments = useCallback(
    async (equipmentIds: string[]): Promise<{ deleted: number; error?: string }> => {
      if (user.role !== 'admin') {
        return { deleted: 0, error: 'Apenas administradores podem excluir equipamentos.' };
      }

      const idSet = new Set(equipmentIds);
      const targets = state.equipments.filter((e) => idSet.has(e.id));
      if (targets.length === 0) {
        return { deleted: 0, error: 'Nenhum equipamento encontrado para exclusão.' };
      }

      const now = new Date().toISOString();
      const client = getSupabaseClient();
      if (client) {
        let missing = equipmentIds.some((tag) => !remoteIdByTagRef.current.has(tag));
        if (missing) {
          const refreshed = await listRemoteEquipments(client);
          if (refreshed.ok) {
            const idMap = new Map<string, string>();
            refreshed.data.forEach((row) => idMap.set(row.tag, row.id));
            remoteIdByTagRef.current = idMap;
            missing = equipmentIds.some((tag) => !remoteIdByTagRef.current.has(tag));
          }
        }
        const remoteIds = equipmentIds
          .map((tag) => remoteIdByTagRef.current.get(tag))
          .filter((id): id is string => Boolean(id));

        if (missing || remoteIds.length === 0) {
          return {
            deleted: 0,
            error: 'Não foi possível localizar todos os equipamentos no servidor para exclusão.',
          };
        }

        const remoteRes = await softDeleteRemoteEquipments(client, remoteIds);
        if (!remoteRes.ok) {
          return { deleted: 0, error: remoteRes.error };
        }
        equipmentIds.forEach((tag) => {
          remoteIdByTagRef.current.delete(tag);
          remoteVersionByTagRef.current.delete(tag);
        });
        await refreshRemoteState(client);
        return { deleted: remoteRes.deleted };
      }

      const summary =
        targets.length === 1
          ? `Exclusão de ${getEquipmentLabel(targets[0])}`
          : `Exclusão em lote de ${targets.length} equipamento(s)`;

      commitWithUndo(summary, (draft) => {
        const result = removeEquipmentsReleasingLinks(
          draft.equipments,
          draft.assignments,
          equipmentIds,
          now
        );
        draft.equipments = result.equipments;
        draft.assignments = result.assignments;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: targets[0].id,
          details:
            targets.length === 1
              ? `${getEquipmentLabel(targets[0])} excluído do inventário.`
              : `${targets.length} equipamentos excluídos do inventário (${targets
                  .slice(0, 5)
                  .map((t) => t.code)
                  .join(', ')}${targets.length > 5 ? '...' : ''}).`,
          operator: operatorEmail,
        });
      });

      return { deleted: targets.length };
    },
    [state.equipments, commitWithUndo, operatorEmail, user.role, refreshRemoteState]
  );

  const deleteReturnedAssignments = useCallback(
    async (
      assignmentIds: string[]
    ): Promise<{ ok: boolean; deleted: number; error?: string }> => {
      if (user.role !== 'admin') {
        return {
          ok: false,
          deleted: 0,
          error: 'Apenas administradores podem excluir contratos devolvidos.',
        };
      }

      if (!Array.isArray(assignmentIds) || assignmentIds.length === 0) {
        return {
          ok: false,
          deleted: 0,
          error: 'Nenhum contrato devolvido selecionado para exclusão.',
        };
      }

      if (assignmentIds.length > 500) {
        return {
          ok: false,
          deleted: 0,
          error: 'Limite máximo de 500 contratos por limpeza.',
        };
      }

      const client = getSupabaseClient();
      if (client) {
        const remoteRes = await softDeleteReturnedRemoteAssignments(client, assignmentIds);
        if (!remoteRes.ok) {
          if (remoteRes.conflict || (remoteRes.deleted ?? 0) > 0) {
            await refreshRemoteState(client);
          }
          return {
            ok: false,
            deleted: remoteRes.deleted ?? 0,
            error: remoteRes.error,
          };
        }
        await refreshRemoteState(client);
        return { ok: true, deleted: remoteRes.data.deleted };
      }

      const targetIdSet = new Set(assignmentIds);
      const targets = state.assignments.filter((a) => targetIdSet.has(a.id));
      if (targets.length === 0) {
        return {
          ok: false,
          deleted: 0,
          error: 'Nenhum contrato devolvido encontrado para exclusão.',
        };
      }

      if (targets.some((a) => a.active || !a.returnedAt)) {
        return {
          ok: false,
          deleted: 0,
          error:
            'Apenas contratos já devolvidos podem ser excluídos. Contratos ativos permanecem protegidos.',
        };
      }

      const now = new Date().toISOString();
      commitWithUndo(
        `Limpeza de ${targets.length} contrato(s) devolvido(s)`,
        (draft) => {
          draft.assignments = draft.assignments.filter((a) => !targetIdSet.has(a.id));
          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'edited',
            equipmentId: targets[0].equipmentId,
            details: `Limpeza administrativa: ${targets.length} contrato(s) devolvido(s) excluído(s) sem alterar o status dos equipamentos.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true, deleted: targets.length };
    },
    [user.role, state.assignments, commitWithUndo, operatorEmail, refreshRemoteState]
  );

  const importBackupJson = useCallback(
    (jsonText: string): { ok: boolean; error?: string } => {
      if (getSupabaseClient()) {
        return {
          ok: false,
          error: 'Restauração local bloqueada quando conectado ao Supabase.',
        };
      }
      if (user.role !== 'admin') {
        return { ok: false, error: 'Apenas administradores podem restaurar backups.' };
      }
      try {
        const raw: unknown = JSON.parse(jsonText);
        const validated = backupPayloadSchema.safeParse(raw);
        if (!validated.success) {
          return {
            ok: false,
            error: 'Arquivo de backup inválido ou corrompido (falha na validação de schema).',
          };
        }
        const now = new Date().toISOString();
        const importAudit: HistoryEntry = {
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: 'SYSTEM',
          details: `Backup JSON restaurado (${validated.data.equipments.length} equipamentos).`,
          operator: operatorEmail,
        };
        persistNext({
          equipments: validated.data.equipments,
          assignments: validated.data.assignments,
          history: [importAudit, ...state.history],
          undoStack: [],
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Não foi possível ler o arquivo JSON.' };
      }
    },
    [persistNext, user.role, operatorEmail, state.history]
  );

  const resetDemo = useCallback(async () => {
    if (getSupabaseClient() || user.role !== 'admin') return;
    const next = await resetToSeedData();
    setState(next);
  }, [user.role]);

  const clearDatabase = useCallback(async () => {
    if (getSupabaseClient() || user.role !== 'admin') return;
    const next = await clearAllData();
    setState(next);
  }, [user.role]);

  const kpis = useMemo(() => {
    const chromebooks = state.equipments.filter((e) => e.type === 'chromebook');
    return {
      availableChromes: chromebooks.filter((e) => e.status === 'available').length,
      fixedInUse: chromebooks.filter((e) => e.status === 'fixed_in_use').length,
      reserveInUse: chromebooks.filter((e) => e.status === 'reserve_in_use').length,
      maintenance: chromebooks.filter((e) => e.status === 'maintenance').length,
      totalChromes: chromebooks.length,
      totalChargers: state.equipments.filter((e) => e.type === 'charger').length,
    };
  }, [state.equipments]);

  const equipmentById = useMemo(() => {
    const map = new Map<string, Equipment>();
    for (const eq of state.equipments) {
      map.set(eq.id, eq);
    }
    return map;
  }, [state.equipments]);

  const isRemote = Boolean(getSupabaseClient());

  return useMemo(
    () => ({
      loading,
      isRemote,
      isOnline,
      loadError,
      reloadingRemote,
      retryLoadRemote,
      syncQueue,
      syncing,
      syncNow,
      discardSyncItem,
      retrySyncItemWithLatestVersion,
      equipments: state.equipments,
      equipmentById,
      assignments: state.assignments,
      history: state.history,
      undoStack: state.undoStack,
      kpis,
      undoLastAction,
      batchCreateEquipments,
      createSingleEquipment,
      updateEquipmentDetails,
      importEquipmentsBatch,
      deliverEquipment,
      returnReserveAndRestoreFixed,
      sendToMaintenance,
      finishMaintenance,
      updateAssignmentDetails,
      deleteAssignment,
      deleteReturnedAssignments,
      deleteEquipments,
      purgeExpiredCustodyMedia,
      anonymizeReturnedAssignment,
      importBackupJson,
      resetDemo,
      clearDatabase,
    }),
    [
      loading,
      isRemote,
      isOnline,
      loadError,
      reloadingRemote,
      retryLoadRemote,
      syncQueue,
      syncing,
      syncNow,
      discardSyncItem,
      retrySyncItemWithLatestVersion,
      state.equipments,
      equipmentById,
      state.assignments,
      state.history,
      state.undoStack,
      kpis,
      undoLastAction,
      batchCreateEquipments,
      createSingleEquipment,
      updateEquipmentDetails,
      importEquipmentsBatch,
      deliverEquipment,
      returnReserveAndRestoreFixed,
      sendToMaintenance,
      finishMaintenance,
      updateAssignmentDetails,
      deleteAssignment,
      deleteReturnedAssignments,
      deleteEquipments,
      purgeExpiredCustodyMedia,
      anonymizeReturnedAssignment,
      importBackupJson,
      resetDemo,
      clearDatabase,
    ]
  );
}
