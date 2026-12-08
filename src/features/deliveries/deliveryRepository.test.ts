import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteEquipmentRow } from '../inventory/inventoryRepository';
import {
  anonymizeRemoteReturnedAssignment,
  deliverRemoteEquipment,
  finishRemoteMaintenance,
  hydrateRemoteState,
  purgeExpiredRemoteCustodyMedia,
  returnRemoteEquipment,
  sendRemoteToMaintenance,
  softDeleteRemoteAssignment,
  softDeleteReturnedRemoteAssignments,
  updateRemoteAssignmentDetails,
  type RemoteAssignmentRow,
  type RemoteDetailedAuditLogRow,
} from './deliveryRepository';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const EQ_FIXED_UUID = '11111111-1111-4111-8111-111111111111';
const EQ_RESERVE_UUID = '22222222-2222-4222-8222-222222222222';
const CHARGER_UUID = '33333333-3333-4333-8333-333333333333';
const ASG_FIXED_UUID = '44444444-4444-4444-8444-444444444444';
const ASG_RESERVE_UUID = '55555555-5555-4555-8555-555555555555';
const OPERATOR_UUID = '66666666-6666-4666-8666-666666666666';

describe('deliveryRepository', () => {
  it('rolls back uploaded Storage media when deliver_equipment RPC fails', async () => {
    const uploadedPaths: string[] = [];
    const upload = vi.fn().mockImplementation((path: string) => {
      uploadedPaths.push(path);
      return Promise.resolve({ data: { path }, error: null });
    });
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ upload, remove });
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'CONFLICT: equipamento não está disponível.' },
    });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const res = await deliverRemoteEquipment(client, {
      mode: 'reserve',
      equipmentCode: '015',
      borrowerName: 'Lucas Andrade',
      photoDataUrl: TINY_PNG_DATA_URL,
      signatureDataUrl: TINY_PNG_DATA_URL,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.conflict).toBe(true);
    }
    expect(upload).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(uploadedPaths);
  });

  it('rolls back uploaded Storage media when update_assignment_details RPC fails', async () => {
    const uploadedPaths: string[] = [];
    const upload = vi.fn().mockImplementation((path: string) => {
      uploadedPaths.push(path);
      return Promise.resolve({ data: { path }, error: null });
    });
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ upload, remove });
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'CONFLICT: versão desatualizada.' },
    });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const res = await updateRemoteAssignmentDetails(client, {
      assignmentId: ASG_RESERVE_UUID,
      borrowerName: 'Lucas Andrade',
      photoDataUrl: TINY_PNG_DATA_URL,
      expectedVersion: 1,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.conflict).toBe(true);
    }
    expect(upload).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(uploadedPaths);
  });

  it('maps 40001 to conflict:true and 42501 to permission error', async () => {
    const rpcConflict = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'CONFLICT: alterado por outro operador.' },
    });
    const clientConflict = { rpc: rpcConflict } as unknown as SupabaseClient;

    const returnRes = await returnRemoteEquipment(clientConflict, EQ_RESERVE_UUID, true, 3);
    expect(returnRes.ok).toBe(false);
    if (!returnRes.ok) {
      expect(returnRes.conflict).toBe(true);
    }

    const maintRes = await sendRemoteToMaintenance(clientConflict, EQ_FIXED_UUID, 'Tela', 2);
    expect(maintRes.ok).toBe(false);
    if (!maintRes.ok) {
      expect(maintRes.conflict).toBe(true);
    }

    const finishRes = await finishRemoteMaintenance(clientConflict, EQ_FIXED_UUID, true, 2);
    expect(finishRes.ok).toBe(false);
    if (!finishRes.ok) {
      expect(finishRes.conflict).toBe(true);
    }

    const rpcDenied = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    const clientDenied = { rpc: rpcDenied } as unknown as SupabaseClient;

    const delRes = await softDeleteRemoteAssignment(clientDenied, ASG_FIXED_UUID);
    expect(delRes.ok).toBe(false);
    if (!delRes.ok) {
      expect(delRes.conflict).toBeUndefined();
      expect(delRes.error).toMatch(/permissão/i);
    }
  });

  it('hydrates remote equipments, assignments, fixedOwnerAssignmentId, linkedReserveEquipmentId, version and audit history', () => {
    const remoteEquipments: RemoteEquipmentRow[] = [
      {
        id: EQ_FIXED_UUID,
        type: 'chromebook',
        code: '005',
        tag: 'CB-005',
        status: 'maintenance',
        notes: 'Modelo: Lenovo 100e\nTela quebrada',
        version: 4,
        deleted_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-07T11:00:00.000Z',
      },
      {
        id: EQ_RESERVE_UUID,
        type: 'chromebook',
        code: '099',
        tag: 'CB-099',
        status: 'reserve_in_use',
        notes: '',
        version: 2,
        deleted_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-07T11:05:00.000Z',
      },
      {
        id: CHARGER_UUID,
        type: 'charger',
        code: '099',
        tag: 'CAR-099',
        status: 'reserve_in_use',
        notes: '',
        version: 2,
        deleted_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-07T11:05:00.000Z',
      },
    ];

    const remoteAssignments: RemoteAssignmentRow[] = [
      {
        id: ASG_RESERVE_UUID,
        equipment_id: EQ_RESERVE_UUID,
        charger_id: CHARGER_UUID,
        linked_fixed_equipment_id: EQ_FIXED_UUID,
        borrower_name: 'Maria Clara',
        ra: '2026123',
        class_or_sector: '9A',
        profile_type: 'student',
        mode: 'reserve',
        reason: 'fixed_broken',
        active: true,
        photo_path: `assignments/${ASG_RESERVE_UUID}/photo.jpg`,
        signature_path: `assignments/${ASG_RESERVE_UUID}/signature.png`,
        signature_timestamp: '2026-12-07T11:05:00.000Z',
        notes: 'Substituto temporário',
        delivered_by: OPERATOR_UUID,
        returned_at: null,
        retention_expires_at: '2027-06-05T11:05:00.000Z',
        client_mutation_id: null,
        version: 1,
        deleted_at: null,
        created_at: '2026-12-07T11:05:00.000Z',
        updated_at: '2026-12-07T11:05:00.000Z',
      },
      {
        id: ASG_FIXED_UUID,
        equipment_id: EQ_FIXED_UUID,
        charger_id: null,
        linked_fixed_equipment_id: null,
        borrower_name: 'Maria Clara',
        ra: '2026123',
        class_or_sector: '9A',
        profile_type: 'student',
        mode: 'fixed',
        reason: 'fixed_kit',
        active: true,
        photo_path: null,
        signature_path: null,
        signature_timestamp: null,
        notes: 'Kit anual',
        delivered_by: OPERATOR_UUID,
        returned_at: null,
        retention_expires_at: '2027-06-05T10:00:00.000Z',
        client_mutation_id: null,
        version: 2,
        deleted_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
        updated_at: '2026-12-01T10:00:00.000Z',
        return_box_returned: true,
      },
    ];

    const auditLogs: RemoteDetailedAuditLogRow[] = [
      {
        id: '77777777-7777-4777-8777-777777777777',
        actor_id: OPERATOR_UUID,
        actor_email: 'ti@anglo.edu.br',
        entity: 'assignments',
        entity_id: ASG_RESERVE_UUID,
        action: 'INSERT',
        before_data: null,
        after_data: {
          equipment_id: EQ_RESERVE_UUID,
          charger_id: CHARGER_UUID,
          borrower_name: 'Maria Clara',
          mode: 'reserve',
        },
        created_at: '2026-12-07T11:05:00.000Z',
      },
    ];

    const hydrated = hydrateRemoteState(remoteEquipments, remoteAssignments, auditLogs);

    const fixedEq = hydrated.equipments.find((e) => e.id === 'CB-005');
    expect(fixedEq).toBeDefined();
    expect(fixedEq?.status).toBe('maintenance');
    expect(fixedEq?.version).toBe(4);
    expect(fixedEq?.fixedOwnerAssignmentId).toBe(ASG_FIXED_UUID);
    expect(fixedEq?.linkedReserveEquipmentId).toBe('CB-099');
    expect(fixedEq?.currentAssignmentId).toBe(ASG_FIXED_UUID);

    const reserveEq = hydrated.equipments.find((e) => e.id === 'CB-099');
    expect(reserveEq?.currentAssignmentId).toBe(ASG_RESERVE_UUID);
    expect(reserveEq?.fixedOwnerAssignmentId).toBeNull();
    expect(reserveEq?.version).toBe(2);

    const chargerEq = hydrated.equipments.find((e) => e.id === 'CAR-099');
    expect(chargerEq?.currentAssignmentId).toBe(ASG_RESERVE_UUID);

    const reserveAsg = hydrated.remoteAssignmentById.get(ASG_RESERVE_UUID);
    expect(reserveAsg?.equipmentId).toBe('CB-099');
    expect(reserveAsg?.chargerId).toBe('CAR-099');
    expect(reserveAsg?.linkedFixedEquipmentId).toBe('CB-005');
    expect(reserveAsg?.deliveredBy).toBe('ti@anglo.edu.br');
    expect(reserveAsg?.photoPath).toBe(`assignments/${ASG_RESERVE_UUID}/photo.jpg`);

    const fixedAsg = hydrated.remoteAssignmentById.get(ASG_FIXED_UUID);
    expect(fixedAsg?.returnBoxReturned).toBe(true);

    expect(hydrated.history).toHaveLength(1);
    expect(hydrated.history[0]?.action).toBe('reserve_assigned');
    expect(hydrated.history[0]?.equipmentId).toBe('CB-099');
    expect(hydrated.history[0]?.chargerId).toBe('CAR-099');
  });

  it('calls LGPD purge and anonymization RPCs and removes returned media paths from Storage', async () => {
    const expiredPaths = [
      `assignments/${ASG_FIXED_UUID}/photo.jpg`,
      `assignments/${ASG_FIXED_UUID}/signature.png`,
    ];
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ remove });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: expiredPaths, error: null })
      .mockResolvedValueOnce({ data: [expiredPaths[0]], error: null });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const purgeRes = await purgeExpiredRemoteCustodyMedia(client);
    expect(purgeRes).toEqual({ ok: true, data: expiredPaths });
    expect(rpc).toHaveBeenCalledWith('purge_expired_custody_media');
    expect(remove).toHaveBeenCalledWith(expiredPaths);

    const anonRes = await anonymizeRemoteReturnedAssignment(client, ASG_RESERVE_UUID);
    expect(anonRes).toEqual({ ok: true, data: [expiredPaths[0]] });
    expect(rpc).toHaveBeenCalledWith('anonymize_returned_assignment', {
      p_assignment_id: ASG_RESERVE_UUID,
    });
    expect(remove).toHaveBeenCalledWith([expiredPaths[0]]);
  });

  it('skips duplicate Storage upload when deliverRemoteEquipment finds existing clientMutationId', async () => {
    const clientMutationId = '88888888-8888-4888-8888-888888888888';
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: ASG_FIXED_UUID }, error: null });
    const is = vi.fn().mockReturnValue({ maybeSingle });
    const eq = vi.fn().mockReturnValue({ is });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });

    const upload = vi.fn();
    const storageFrom = vi.fn().mockReturnValue({ upload });
    const rpc = vi.fn();

    const client = {
      from,
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const res = await deliverRemoteEquipment(client, {
      mode: 'fixed',
      equipmentCode: '005',
      borrowerName: 'Maria Clara',
      photoDataUrl: TINY_PNG_DATA_URL,
      signatureDataUrl: TINY_PNG_DATA_URL,
      clientMutationId,
      deliveryContractAccepted: true,
      deliveryContractVersion: 'v1.0',
    });

    expect(res).toEqual({ ok: true, data: ASG_FIXED_UUID });
    expect(from).toHaveBeenCalledWith('assignments');
    expect(eq).toHaveBeenCalledWith('client_mutation_id', clientMutationId);
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('updateRemoteAssignmentDetails removes replaced_paths from Storage on success', async () => {
    const oldPhotoPath = `assignments/${ASG_RESERVE_UUID}/photo.jpg`;
    const oldSigPath = `assignments/${ASG_RESERVE_UUID}/signature.png`;

    const upload = vi.fn().mockImplementation((path: string) =>
      Promise.resolve({ data: { path }, error: null })
    );
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ upload, remove });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ assignment_id: ASG_RESERVE_UUID, replaced_paths: [oldPhotoPath] }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: { assignment_id: ASG_RESERVE_UUID, replaced_paths: [oldSigPath] },
        error: null,
      });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const resArray = await updateRemoteAssignmentDetails(client, {
      assignmentId: ASG_RESERVE_UUID,
      borrowerName: 'Lucas Andrade',
      photoDataUrl: TINY_PNG_DATA_URL,
      expectedVersion: 1,
    });
    expect(resArray).toEqual({ ok: true, data: ASG_RESERVE_UUID });
    expect(remove).toHaveBeenCalledWith([oldPhotoPath]);

    const resObject = await updateRemoteAssignmentDetails(client, {
      assignmentId: ASG_RESERVE_UUID,
      borrowerName: 'Lucas Andrade',
      signatureDataUrl: TINY_PNG_DATA_URL,
      expectedVersion: 2,
    });
    expect(resObject).toEqual({ ok: true, data: ASG_RESERVE_UUID });
    expect(remove).toHaveBeenCalledWith([oldSigPath]);
  });

  it('returns ok:false when storage.remove fails in purgeExpiredRemoteCustodyMedia or anonymizeRemoteReturnedAssignment', async () => {
    const paths = [`assignments/${ASG_FIXED_UUID}/photo.jpg`];
    const remove = vi.fn().mockResolvedValue({ data: null, error: { message: 'storage denied' } });
    const storageFrom = vi.fn().mockReturnValue({ remove });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: paths, error: null })
      .mockResolvedValueOnce({ data: paths, error: null });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const purgeRes = await purgeExpiredRemoteCustodyMedia(client);
    expect(purgeRes.ok).toBe(false);
    if (!purgeRes.ok) {
      expect(purgeRes.error).toMatch(/remover|Storage/i);
    }

    const anonRes = await anonymizeRemoteReturnedAssignment(client, ASG_FIXED_UUID);
    expect(anonRes.ok).toBe(false);
    if (!anonRes.ok) {
      expect(anonRes.error).toMatch(/remover|Storage/i);
    }
  });

  it('uploads return_signature, calls 11-param return_equipment RPC, and rolls back on RPC failure', async () => {
    const uploadedPaths: string[] = [];
    const upload = vi.fn().mockImplementation((path: string) => {
      uploadedPaths.push(path);
      return Promise.resolve({ data: { path }, error: null });
    });
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ upload, remove });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: ASG_FIXED_UUID, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { code: '40001', message: 'CONFLICT: versão desatualizada.' },
      });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const okRes = await returnRemoteEquipment(client, EQ_FIXED_UUID, false, 2, {
      condition: 'missing_charger',
      chargerReturned: false,
      boxReturned: true,
      notes: 'Carregador ficou em casa',
      contractAccepted: true,
      contractVersion: 'v2.0',
      signatureDataUrl: TINY_PNG_DATA_URL,
      signatureTimestamp: '2026-12-08T15:00:00.000Z',
    });

    expect(okRes).toEqual({ ok: true, data: ASG_FIXED_UUID });
    expect(uploadedPaths[0]).toMatch(/return_signature\.png$/);
    expect(rpc).toHaveBeenCalledWith(
      'return_equipment',
      expect.objectContaining({
        p_equipment_id: EQ_FIXED_UUID,
        p_restore_fixed: false,
        p_expected_version: 2,
        p_return_condition: 'missing_charger',
        p_return_charger_returned: false,
        p_return_box_returned: true,
        p_return_notes: 'Carregador ficou em casa',
        p_return_contract_accepted: true,
        p_return_contract_version: 'v2.0',
        p_return_signature_path: uploadedPaths[0],
        p_return_signature_timestamp: '2026-12-08T15:00:00.000Z',
      })
    );

    const failRes = await returnRemoteEquipment(client, EQ_FIXED_UUID, false, 2, {
      condition: 'good',
      chargerReturned: true,
      notes: '',
      contractAccepted: true,
      contractVersion: 'v1.0',
      signatureDataUrl: TINY_PNG_DATA_URL,
    });

    expect(failRes.ok).toBe(false);
    expect(remove).toHaveBeenCalledWith([uploadedPaths[1]]);
  });

  it('rejects fixed delivery without contract acceptance and rejects malformed returnSignatureDataUrl', async () => {
    const upload = vi.fn();
    const storageFrom = vi.fn().mockReturnValue({ upload });
    const rpc = vi.fn();
    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const badDelivery = await deliverRemoteEquipment(client, {
      mode: 'fixed',
      equipmentCode: '005',
      borrowerName: 'Maria Clara',
      deliveryContractAccepted: false,
      deliveryContractVersion: 'v1.0',
    });
    expect(badDelivery.ok).toBe(false);

    const badReturnSig = await returnRemoteEquipment(
      client,
      EQ_FIXED_UUID,
      false,
      2,
      {
        condition: 'good',
        chargerReturned: true,
        notes: '',
        contractAccepted: true,
        contractVersion: 'v1.0',
        signatureDataUrl: 'https://evil.example/sig.png',
      },
      'fixed'
    );
    expect(badReturnSig.ok).toBe(false);

    const missingContractReturn = await returnRemoteEquipment(
      client,
      EQ_FIXED_UUID,
      false,
      2,
      {
        condition: 'good',
        chargerReturned: true,
        notes: '',
        contractAccepted: false,
        contractVersion: 'v1.0',
        signatureDataUrl: null,
      },
      'fixed'
    );
    expect(missingContractReturn.ok).toBe(false);

    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('softDeleteReturnedRemoteAssignments validates UUIDs, removes returned media_paths, and maps 42501/40001 errors', async () => {
    const mediaPaths = [
      `assignments/${ASG_FIXED_UUID}/photo.jpg`,
      `assignments/${ASG_FIXED_UUID}/signature.png`,
      `assignments/${ASG_FIXED_UUID}/return_signature.png`,
    ];
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ remove });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ deleted_count: 1, media_paths: mediaPaths }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: '42501', message: 'permission denied' },
      })
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: '40001',
          message: 'CONFLICT: apenas contratos já devolvidos podem ser excluídos.',
        },
      });

    const client = {
      storage: { from: storageFrom },
      rpc,
    } as unknown as SupabaseClient;

    const emptyRes = await softDeleteReturnedRemoteAssignments(client, []);
    expect(emptyRes.ok).toBe(false);
    const badUuidRes = await softDeleteReturnedRemoteAssignments(client, ['not-a-uuid']);
    expect(badUuidRes.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();

    const okRes = await softDeleteReturnedRemoteAssignments(client, [
      ASG_FIXED_UUID,
      ASG_FIXED_UUID,
    ]);
    expect(okRes).toEqual({
      ok: true,
      data: { deleted: 1, mediaPaths },
    });
    expect(rpc).toHaveBeenCalledWith('soft_delete_returned_assignments', {
      p_assignment_ids: [ASG_FIXED_UUID],
    });
    expect(remove).toHaveBeenCalledWith(mediaPaths);

    const deniedRes = await softDeleteReturnedRemoteAssignments(client, [ASG_RESERVE_UUID]);
    expect(deniedRes.ok).toBe(false);
    if (!deniedRes.ok) {
      expect(deniedRes.error).toMatch(/permissão/i);
    }

    const conflictRes = await softDeleteReturnedRemoteAssignments(client, [ASG_RESERVE_UUID]);
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.conflict).toBe(true);
    }

    const storageFailRemove = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'storage unavailable' },
    });
    const partialClient = {
      storage: { from: vi.fn().mockReturnValue({ remove: storageFailRemove }) },
      rpc: vi.fn().mockResolvedValue({
        data: [{ deleted_count: 1, media_paths: mediaPaths }],
        error: null,
      }),
    } as unknown as SupabaseClient;

    const partialRes = await softDeleteReturnedRemoteAssignments(partialClient, [
      ASG_FIXED_UUID,
    ]);
    expect(partialRes.ok).toBe(false);
    if (!partialRes.ok) {
      expect(partialRes.deleted).toBe(1);
    }
  });
});
