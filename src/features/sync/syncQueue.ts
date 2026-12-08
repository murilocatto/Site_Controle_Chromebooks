import type { SupabaseClient } from '@supabase/supabase-js';
import { getAppDB, STORE_SYNC_QUEUE } from '../../db/storage';
import type {
  DeliverEquipmentInput,
  UpdateAssignmentInput,
} from '../../shared/schemas/delivery';
import type { AssignmentMode, ReturnContractPayload } from '../../types';
import {
  deliverRemoteEquipment,
  finishRemoteMaintenance,
  returnRemoteEquipment,
  sendRemoteToMaintenance,
  updateRemoteAssignmentDetails,
  type DeliveryMutationResult,
} from '../deliveries/deliveryRepository';

export type SyncQueueStatus = 'pending' | 'conflict' | 'failed';

export type SyncQueuePayload =
  | { type: 'deliver_equipment'; data: DeliverEquipmentInput }
  | {
      type: 'return_equipment';
      data: {
        equipmentTag: string;
        equipmentUuid: string;
        restoreFixed: boolean;
        expectedVersion: number | null;
        returnContract?: ReturnContractPayload;
        mode?: AssignmentMode;
      };
    }
  | {
      type: 'send_to_maintenance';
      data: {
        equipmentTag: string;
        equipmentUuid: string;
        reasonNote: string;
        expectedVersion: number | null;
      };
    }
  | {
      type: 'finish_maintenance';
      data: {
        equipmentTag: string;
        equipmentUuid: string;
        returnToFixedOwner: boolean;
        expectedVersion: number | null;
      };
    }
  | { type: 'update_assignment_details'; data: UpdateAssignmentInput };

export interface SyncQueueItem {
  id: string;
  summary: string;
  createdAt: string;
  status: SyncQueueStatus;
  errorMessage?: string;
  retryCount: number;
  payload: SyncQueuePayload;
}

export interface SyncExecutors {
  deliverEquipment: (
    client: SupabaseClient,
    input: DeliverEquipmentInput
  ) => Promise<DeliveryMutationResult<string>>;
  returnEquipment: (
    client: SupabaseClient,
    equipmentUuid: string,
    restoreFixed: boolean,
    expectedVersion: number | null,
    returnContract?: ReturnContractPayload,
    mode?: AssignmentMode
  ) => Promise<DeliveryMutationResult<string>>;
  sendToMaintenance: (
    client: SupabaseClient,
    equipmentUuid: string,
    reasonNote: string,
    expectedVersion: number | null
  ) => Promise<DeliveryMutationResult<string>>;
  finishMaintenance: (
    client: SupabaseClient,
    equipmentUuid: string,
    returnToFixedOwner: boolean,
    expectedVersion: number | null
  ) => Promise<DeliveryMutationResult<string>>;
  updateAssignmentDetails: (
    client: SupabaseClient,
    input: UpdateAssignmentInput
  ) => Promise<DeliveryMutationResult<string>>;
}

const defaultExecutors: SyncExecutors = {
  deliverEquipment: deliverRemoteEquipment,
  returnEquipment: returnRemoteEquipment,
  sendToMaintenance: sendRemoteToMaintenance,
  finishMaintenance: finishRemoteMaintenance,
  updateAssignmentDetails: updateRemoteAssignmentDetails,
};

// Isolated in-memory fallback used only in environments without IndexedDB (e.g. jsdom tests)
const memoryFallbackQueue = new Map<string, SyncQueueItem>();

// Module-level flush mutex and generation epoch to prevent concurrent RPC duplicates or logout resurrection
let activeFlushPromise: Promise<{
  synced: number;
  conflicts: number;
  failed: number;
  remaining: number;
}> | null = null;
let queueEpoch = 0;
const removedIdsInCurrentEpoch = new Set<string>();

export function isLikelyNetworkError(errOrMessage: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }

  let message = '';
  if (typeof errOrMessage === 'string') {
    message = errOrMessage;
  } else if (errOrMessage instanceof Error) {
    message = errOrMessage.message;
  } else if (
    errOrMessage &&
    typeof errOrMessage === 'object' &&
    'message' in errOrMessage &&
    typeof (errOrMessage as { message?: unknown }).message === 'string'
  ) {
    message = (errOrMessage as { message: string }).message;
  }

  const normalized = message.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  return (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network request failed') ||
    normalized.includes('load failed') ||
    normalized.includes('offline')
  );
}

export async function listSyncQueue(): Promise<SyncQueueItem[]> {
  let items: SyncQueueItem[];
  try {
    const db = await getAppDB();
    items = (await db.getAll(STORE_SYNC_QUEUE)) as SyncQueueItem[];
  } catch {
    items = Array.from(memoryFallbackQueue.values()).map((item) => structuredClone(item));
  }

  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function enqueueSyncItem(
  item: Omit<SyncQueueItem, 'id' | 'createdAt' | 'status' | 'retryCount'> & { id?: string }
): Promise<SyncQueueItem> {
  const id = item.id ?? crypto.randomUUID();
  const payload: SyncQueuePayload =
    item.payload.type === 'deliver_equipment'
      ? {
          type: 'deliver_equipment',
          data: {
            ...item.payload.data,
            clientMutationId: item.payload.data.clientMutationId ?? id,
          },
        }
      : item.payload;

  const record: SyncQueueItem = {
    id,
    summary: item.summary,
    createdAt: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    ...(item.errorMessage ? { errorMessage: item.errorMessage } : {}),
    payload,
  };

  try {
    const db = await getAppDB();
    await db.put(STORE_SYNC_QUEUE, record);
  } catch (err) {
    if (typeof indexedDB === 'undefined') {
      memoryFallbackQueue.set(record.id, structuredClone(record));
    } else if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new Error(
        'Armazenamento offline cheio no navegador. Libere espaço ou sincronize os itens pendentes.',
        { cause: err }
      );
    } else {
      memoryFallbackQueue.set(record.id, structuredClone(record));
    }
  }

  return record;
}

export async function updateSyncItem(item: SyncQueueItem): Promise<void> {
  try {
    const db = await getAppDB();
    await db.put(STORE_SYNC_QUEUE, item);
  } catch {
    memoryFallbackQueue.set(item.id, structuredClone(item));
  }
}

export async function removeSyncItem(id: string): Promise<void> {
  if (activeFlushPromise) {
    removedIdsInCurrentEpoch.add(id);
  }
  try {
    const db = await getAppDB();
    await db.delete(STORE_SYNC_QUEUE, id);
  } catch {
    memoryFallbackQueue.delete(id);
  }
}

export async function clearSyncQueue(): Promise<void> {
  queueEpoch += 1;
  removedIdsInCurrentEpoch.clear();
  memoryFallbackQueue.clear();
  try {
    const db = await getAppDB();
    if (db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
      await db.clear(STORE_SYNC_QUEUE);
    }
  } catch {
    // Ignore IndexedDB cleanup errors when unavailable
  }
}

async function executeQueueItem(
  client: SupabaseClient,
  item: SyncQueueItem,
  exec: SyncExecutors
): Promise<DeliveryMutationResult<string>> {
  switch (item.payload.type) {
    case 'deliver_equipment':
      return exec.deliverEquipment(client, {
        ...item.payload.data,
        clientMutationId: item.payload.data.clientMutationId ?? item.id,
      });
    case 'return_equipment':
      return exec.returnEquipment(
        client,
        item.payload.data.equipmentUuid,
        item.payload.data.restoreFixed,
        item.payload.data.expectedVersion,
        item.payload.data.returnContract,
        item.payload.data.mode
      );
    case 'send_to_maintenance':
      return exec.sendToMaintenance(
        client,
        item.payload.data.equipmentUuid,
        item.payload.data.reasonNote,
        item.payload.data.expectedVersion
      );
    case 'finish_maintenance':
      return exec.finishMaintenance(
        client,
        item.payload.data.equipmentUuid,
        item.payload.data.returnToFixedOwner,
        item.payload.data.expectedVersion
      );
    case 'update_assignment_details':
      return exec.updateAssignmentDetails(client, item.payload.data);
  }
}

/**
 * Flushes pending sync queue items in FIFO order.
 * Stops immediately on network errors while preserving `pending` status.
 * Marks version/availability conflicts as `conflict` without overwriting server state.
 */
export async function flushSyncQueue(
  client: SupabaseClient,
  executors?: Partial<SyncExecutors>
): Promise<{ synced: number; conflicts: number; failed: number; remaining: number }> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  const runFlush = async (): Promise<{
    synced: number;
    conflicts: number;
    failed: number;
    remaining: number;
  }> => {
    const myEpoch = queueEpoch;
    const exec: SyncExecutors = { ...defaultExecutors, ...executors };
    const items = await listSyncQueue();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { synced: 0, conflicts: 0, failed: 0, remaining: items.length };
    }

    const pendingItems = items.filter((item) => item.status === 'pending');
    let synced = 0;
    let conflicts = 0;
    let failed = 0;

    for (const item of pendingItems) {
      if (queueEpoch !== myEpoch) {
        break;
      }
      if (removedIdsInCurrentEpoch.has(item.id)) {
        continue;
      }

      try {
        const res = await executeQueueItem(client, item, exec);
        // Never write back to IndexedDB if queue was cleared (logout) or item was discarded in flight
        if (queueEpoch !== myEpoch) {
          break;
        }
        if (removedIdsInCurrentEpoch.has(item.id)) {
          continue;
        }

        if (res.ok) {
          await removeSyncItem(item.id);
          synced += 1;
          continue;
        }

        if (res.conflict) {
          await updateSyncItem({
            ...item,
            status: 'conflict',
            errorMessage: res.error,
            retryCount: item.retryCount + 1,
          });
          conflicts += 1;
          continue;
        }

        if (isLikelyNetworkError(res.error)) {
          // Keep status as 'pending' and stop flushing until connection returns
          break;
        }

        await updateSyncItem({
          ...item,
          status: 'failed',
          errorMessage: res.error,
          retryCount: item.retryCount + 1,
        });
        failed += 1;
      } catch (err) {
        if (queueEpoch !== myEpoch) {
          break;
        }
        if (removedIdsInCurrentEpoch.has(item.id)) {
          continue;
        }
        if (isLikelyNetworkError(err)) {
          break;
        }
        const message =
          err instanceof Error ? err.message : 'Erro inesperado ao sincronizar operação.';
        await updateSyncItem({
          ...item,
          status: 'failed',
          errorMessage: message,
          retryCount: item.retryCount + 1,
        });
        failed += 1;
      }
    }

    const remaining = (await listSyncQueue()).length;
    return { synced, conflicts, failed, remaining };
  };

  activeFlushPromise = runFlush().finally(() => {
    activeFlushPromise = null;
    removedIdsInCurrentEpoch.clear();
  });

  return activeFlushPromise;
}
