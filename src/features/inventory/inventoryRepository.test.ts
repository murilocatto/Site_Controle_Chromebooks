import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  batchCreateRemoteEquipments,
  createRemoteEquipment,
  listEquipmentAuditLogs,
  mapRemoteRowToEquipment,
  softDeleteRemoteEquipments,
} from './inventoryRepository';

describe('inventoryRepository', () => {
  it('rejects out-of-range codes via Zod before contacting Supabase', async () => {
    const from = vi.fn();
    const rpc = vi.fn();
    const client = { from, rpc } as unknown as SupabaseClient;

    const badSingle = await createRemoteEquipment(client, {
      type: 'chromebook',
      code: '501',
      model: '',
      serialNumber: '',
      notes: '',
    });
    expect(badSingle.ok).toBe(false);
    expect(from).not.toHaveBeenCalled();

    const badBatch = await batchCreateRemoteEquipments(client, {
      type: 'charger',
      startNum: 1,
      endNum: 501,
      model: '',
    });
    expect(badBatch.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('calls batch_create_equipments RPC and returns created/skipped counts', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ created_count: 10, skipped_count: 2 }],
      error: null,
    });
    const client = { rpc } as unknown as SupabaseClient;

    const res = await batchCreateRemoteEquipments(client, {
      type: 'chromebook',
      startNum: 1,
      endNum: 12,
      model: 'Lenovo 100e',
    });
    expect(res).toEqual({ ok: true, created: 10, skipped: 2 });
    expect(rpc).toHaveBeenCalledWith('batch_create_equipments', {
      p_type: 'chromebook',
      p_start_num: 1,
      p_end_num: 12,
      p_notes: 'Modelo: Lenovo 100e',
    });
  });

  it('maps 42501 permission error cleanly when operator attempts softDeleteRemoteEquipments', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    const client = { rpc } as unknown as SupabaseClient;

    const res = await softDeleteRemoteEquipments(client, ['11111111-1111-4111-8111-111111111111']);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/administradores/i);
    }
  });

  it('rejects non-UUID inputs in softDeleteRemoteEquipments and listEquipmentAuditLogs before calling Supabase', async () => {
    const rpc = vi.fn();
    const from = vi.fn();
    const client = { rpc, from } as unknown as SupabaseClient;

    const badDelete = await softDeleteRemoteEquipments(client, ['CB-001']);
    expect(badDelete.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();

    const badAudit = await listEquipmentAuditLogs(client, 'not-a-uuid');
    expect(badAudit.ok).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it('persists model into remote notes and recovers it via mapRemoteRowToEquipment', async () => {
    const insertedRow = {
      id: '22222222-2222-4222-8222-222222222222',
      tag: 'CB-042',
      code: '042',
      type: 'chromebook' as const,
      status: 'available' as const,
      notes: 'Modelo: Lenovo 100e\nTela ok',
      version: 1,
      created_at: '2026-12-07T00:00:00.000Z',
      updated_at: '2026-12-07T00:00:00.000Z',
      deleted_at: null,
    };
    const single = vi.fn().mockResolvedValue({ data: insertedRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    const from = vi.fn().mockReturnValue({ insert });
    const client = { from } as unknown as SupabaseClient;

    const res = await createRemoteEquipment(client, {
      type: 'chromebook',
      code: '042',
      model: 'Lenovo 100e',
      serialNumber: 'SN-042',
      notes: 'Tela ok',
    });

    expect(res.ok).toBe(true);
    expect(insert).toHaveBeenCalledWith({
      type: 'chromebook',
      code: '042',
      status: 'available',
      notes: 'Modelo: Lenovo 100e\nTela ok',
    });
    if (res.ok) {
      const mapped = mapRemoteRowToEquipment(res.data);
      expect(mapped.model).toBe('Lenovo 100e');
      expect(mapped.id).toBe('CB-042');
    }
  });
});
