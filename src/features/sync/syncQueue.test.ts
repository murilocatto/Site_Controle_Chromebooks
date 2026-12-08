import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearSyncQueue,
  enqueueSyncItem,
  flushSyncQueue,
  isLikelyNetworkError,
  listSyncQueue,
  type SyncExecutors,
} from './syncQueue';

const mockClient = {} as SupabaseClient;

const EQ_UUID_1 = '11111111-1111-4111-8111-111111111111';
const EQ_UUID_2 = '22222222-2222-4222-8222-222222222222';
const ASG_UUID_1 = '33333333-3333-4333-8333-333333333333';

describe('syncQueue', () => {
  beforeEach(async () => {
    await clearSyncQueue();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(async () => {
    await clearSyncQueue();
    vi.restoreAllMocks();
  });

  it('enqueues items and flushes them in FIFO order removing synced entries', async () => {
    const callOrder: string[] = [];

    const first = await enqueueSyncItem({
      summary: 'Entrega Kit Fixo Chrome 010',
      payload: {
        type: 'deliver_equipment',
        data: {
          mode: 'fixed',
          equipmentCode: '010',
          borrowerName: 'Ana Souza',
          deliveryContractAccepted: true,
          deliveryContractVersion: 'v1.0',
        },
      },
    });

    const second = await enqueueSyncItem({
      summary: 'Devolução CB-012',
      payload: {
        type: 'return_equipment',
        data: {
          equipmentTag: 'CB-012',
          equipmentUuid: EQ_UUID_1,
          restoreFixed: true,
          expectedVersion: 3,
        },
      },
    });

    const third = await enqueueSyncItem({
      summary: 'Edição de vínculo',
      payload: {
        type: 'update_assignment_details',
        data: {
          assignmentId: ASG_UUID_1,
          borrowerName: 'Ana Souza Atualizada',
          expectedVersion: 2,
        },
      },
    });

    expect(first.payload.type).toBe('deliver_equipment');
    if (first.payload.type === 'deliver_equipment') {
      expect(first.payload.data.clientMutationId).toBe(first.id);
    }

    const executors: Partial<SyncExecutors> = {
      deliverEquipment: vi.fn(async (_client, input) => {
        callOrder.push(`deliver:${input.clientMutationId}`);
        return { ok: true as const, data: ASG_UUID_1 };
      }),
      returnEquipment: vi.fn(async (_client, uuid) => {
        callOrder.push(`return:${uuid}`);
        return { ok: true as const, data: uuid };
      }),
      updateAssignmentDetails: vi.fn(async (_client, input) => {
        callOrder.push(`update:${input.assignmentId}`);
        return { ok: true as const, data: input.assignmentId };
      }),
    };

    const result = await flushSyncQueue(mockClient, executors);

    expect(result).toEqual({
      synced: 3,
      conflicts: 0,
      failed: 0,
      remaining: 0,
    });
    expect(callOrder).toEqual([
      `deliver:${first.id}`,
      `return:${EQ_UUID_1}`,
      `update:${ASG_UUID_1}`,
    ]);
    expect(second.status).toBe('pending');
    expect(third.status).toBe('pending');
    expect(await listSyncQueue()).toEqual([]);
  });

  it('marks 40001 version conflicts as status conflict without silent overwrite', async () => {
    const conflictItem = await enqueueSyncItem({
      summary: 'Enviar CB-005 para manutenção',
      payload: {
        type: 'send_to_maintenance',
        data: {
          equipmentTag: 'CB-005',
          equipmentUuid: EQ_UUID_1,
          reasonNote: 'Teclado falhando',
          expectedVersion: 1,
        },
      },
    });

    const nextItem = await enqueueSyncItem({
      summary: 'Finalizar manutenção CB-008',
      payload: {
        type: 'finish_maintenance',
        data: {
          equipmentTag: 'CB-008',
          equipmentUuid: EQ_UUID_2,
          returnToFixedOwner: true,
          expectedVersion: 4,
        },
      },
    });

    const executors: Partial<SyncExecutors> = {
      sendToMaintenance: vi.fn().mockResolvedValue({
        ok: false,
        conflict: true,
        error: '40001: Conflito de versão: outro operador alterou este registro.',
      }),
      finishMaintenance: vi.fn().mockResolvedValue({
        ok: true,
        data: EQ_UUID_2,
      }),
    };

    const result = await flushSyncQueue(mockClient, executors);
    expect(result).toEqual({
      synced: 1,
      conflicts: 1,
      failed: 0,
      remaining: 1,
    });

    const remaining = await listSyncQueue();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(conflictItem.id);
    expect(remaining[0].status).toBe('conflict');
    expect(remaining[0].retryCount).toBe(1);
    expect(remaining[0].errorMessage).toContain('40001');
    expect(remaining.some((item) => item.id === nextItem.id)).toBe(false);
  });

  it('preserves pending status and stops flush on network error', async () => {
    const first = await enqueueSyncItem({
      summary: 'Devolver CB-001',
      payload: {
        type: 'return_equipment',
        data: {
          equipmentTag: 'CB-001',
          equipmentUuid: EQ_UUID_1,
          restoreFixed: false,
          expectedVersion: 2,
        },
      },
    });

    const second = await enqueueSyncItem({
      summary: 'Enviar CB-002 para manutenção',
      payload: {
        type: 'send_to_maintenance',
        data: {
          equipmentTag: 'CB-002',
          equipmentUuid: EQ_UUID_2,
          reasonNote: 'Bateria',
          expectedVersion: 1,
        },
      },
    });

    const sendToMaintenanceSpy = vi.fn().mockResolvedValue({ ok: true, data: EQ_UUID_2 });

    const result = await flushSyncQueue(mockClient, {
      returnEquipment: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
      sendToMaintenance: sendToMaintenanceSpy,
    });

    expect(result).toEqual({
      synced: 0,
      conflicts: 0,
      failed: 0,
      remaining: 2,
    });
    expect(sendToMaintenanceSpy).not.toHaveBeenCalled();

    const queue = await listSyncQueue();
    expect(queue).toHaveLength(2);
    expect(queue.find((item) => item.id === first.id)?.status).toBe('pending');
    expect(queue.find((item) => item.id === second.id)?.status).toBe('pending');
  });

  it('marks permanent validation or permission errors as failed', async () => {
    const item = await enqueueSyncItem({
      summary: 'Editar vínculo inválido',
      payload: {
        type: 'update_assignment_details',
        data: {
          assignmentId: ASG_UUID_1,
          borrowerName: 'Teste',
          expectedVersion: 1,
        },
      },
    });

    const result = await flushSyncQueue(mockClient, {
      updateAssignmentDetails: vi.fn().mockResolvedValue({
        ok: false,
        error: 'Permissão insuficiente para executar esta operação.',
      }),
    });

    expect(result).toEqual({
      synced: 0,
      conflicts: 0,
      failed: 1,
      remaining: 1,
    });

    const queue = await listSyncQueue();
    expect(queue[0].id).toBe(item.id);
    expect(queue[0].status).toBe('failed');
    expect(queue[0].errorMessage).toBe('Permissão insuficiente para executar esta operação.');
    expect(queue[0].retryCount).toBe(1);
  });

  it('clears all queued items with clearSyncQueue()', async () => {
    await enqueueSyncItem({
      summary: 'Item 1',
      payload: {
        type: 'return_equipment',
        data: {
          equipmentTag: 'CB-001',
          equipmentUuid: EQ_UUID_1,
          restoreFixed: true,
          expectedVersion: 1,
        },
      },
    });
    await enqueueSyncItem({
      summary: 'Item 2',
      payload: {
        type: 'finish_maintenance',
        data: {
          equipmentTag: 'CB-002',
          equipmentUuid: EQ_UUID_2,
          returnToFixedOwner: false,
          expectedVersion: 2,
        },
      },
    });

    expect(await listSyncQueue()).toHaveLength(2);
    await clearSyncQueue();
    expect(await listSyncQueue()).toEqual([]);
  });

  it('detects network errors via isLikelyNetworkError', () => {
    expect(isLikelyNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isLikelyNetworkError('NetworkError when attempting to fetch resource.')).toBe(true);
    expect(isLikelyNetworkError({ message: 'Network request failed' })).toBe(true);
    expect(isLikelyNetworkError('Load failed')).toBe(true);
    expect(isLikelyNetworkError('Cliente offline')).toBe(true);
    expect(isLikelyNetworkError('Permissão insuficiente')).toBe(false);

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    expect(isLikelyNetworkError('Qualquer erro')).toBe(true);
  });

  it('serializes concurrent flushSyncQueue calls via mutex so each pending item executes once', async () => {
    await enqueueSyncItem({
      summary: 'Devolver CB-001',
      payload: {
        type: 'return_equipment',
        data: {
          equipmentTag: 'CB-001',
          equipmentUuid: EQ_UUID_1,
          restoreFixed: false,
          expectedVersion: 1,
        },
      },
    });

    let resolveRpc!: (res: { ok: true; data: string }) => void;
    const returnSpy = vi.fn(
      () =>
        new Promise<{ ok: true; data: string }>((resolve) => {
          resolveRpc = resolve;
        })
    );

    const p1 = flushSyncQueue(mockClient, { returnEquipment: returnSpy });
    const p2 = flushSyncQueue(mockClient, { returnEquipment: returnSpy });

    await vi.waitFor(() => {
      expect(returnSpy).toHaveBeenCalledTimes(1);
    });
    resolveRpc({ ok: true, data: ASG_UUID_1 });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(returnSpy).toHaveBeenCalledTimes(1);
    expect(r1).toEqual(r2);
    expect(await listSyncQueue()).toEqual([]);
  });

  it('does not resurrect cleared queue items when clearSyncQueue runs during an in-flight RPC', async () => {
    await enqueueSyncItem({
      summary: 'Devolver CB-002',
      payload: {
        type: 'return_equipment',
        data: {
          equipmentTag: 'CB-002',
          equipmentUuid: EQ_UUID_2,
          restoreFixed: false,
          expectedVersion: 1,
        },
      },
    });

    let resolveConflict!: (res: { ok: false; conflict: true; error: string }) => void;
    const returnSpy = vi.fn(
      () =>
        new Promise<{ ok: false; conflict: true; error: string }>((resolve) => {
          resolveConflict = resolve;
        })
    );

    const flushPromise = flushSyncQueue(mockClient, { returnEquipment: returnSpy });
    await vi.waitFor(() => {
      expect(returnSpy).toHaveBeenCalledTimes(1);
    });

    // Simulate logout clearing sync_queue while RPC is still in flight
    await clearSyncQueue();
    resolveConflict({ ok: false, conflict: true, error: 'CONFLICT: 40001' });

    await flushPromise;
    expect(await listSyncQueue()).toEqual([]);
  });
});
