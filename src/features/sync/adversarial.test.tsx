import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeliveryFormView } from '../../components/DeliveryFormView';
import { SyncConflictModal } from '../../components/SyncConflictModal';
import { clearAuthLocalCache } from '../auth/authService';
import {
  clearSignedUrlCache,
  getSignedCustodyMediaUrl,
} from '../deliveries/custodyMediaService';
import { deliverEquipmentInputSchema } from '../../shared/schemas/delivery';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  parseScannedEquipmentTag,
} from '../../shared/schemas/inventory';
import { isOriginAllowed } from '../../shared/security/cors';
import type { Equipment } from '../../types';
import {
  clearSyncQueue,
  enqueueSyncItem,
  flushSyncQueue,
  listSyncQueue,
} from './syncQueue';

function makeEquipment(overrides: Partial<Equipment> = {}): Equipment {
  return {
    id: 'CB-012',
    code: '012',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: 'ANGLO-CB-012',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T08:00:00.000Z',
    updatedAt: '2026-12-07T08:00:00.000Z',
    ...overrides,
  };
}

describe('Adversarial QA suite', () => {
  beforeEach(async () => {
    await clearSyncQueue();
    clearSignedUrlCache();
  });

  it('prevents double-submit when operator double-clicks delivery button during slow async RPC', async () => {
    const user = userEvent.setup();
    let resolveDelivery!: (val: { ok: boolean }) => void;
    const onDeliver = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveDelivery = resolve;
        })
    );

    render(
      <DeliveryFormView
        mode="fixed"
        equipments={[makeEquipment()]}
        assignments={[]}
        onDeliver={onDeliver}
        onReturnEquipment={vi.fn()}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Nova Entrega: Kit Fixo/i }));
    await user.type(screen.getByLabelText(/Código do Chromebook/i), '012');
    await user.type(
      screen.getByPlaceholderText(/Nome completo do aluno/i),
      'Marina Oliveira'
    );
    await user.click(
      screen.getByRole('checkbox', {
        name: /Li e concordo com o Termo de Responsabilidade/i,
      })
    );

    const submitBtn = screen.getByRole('button', {
      name: /Registrar Entrega de Kit Fixo/i,
    });
    await user.dblClick(submitBtn);

    expect(onDeliver).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();

    resolveDelivery({ ok: true });
    await waitFor(() => {
      expect(screen.getByText(/Kit Fixo 012 entregue/i)).toBeInTheDocument();
    });
  });

  it('queues offline delivery, surfaces 40001 conflict explicitly without silent overwrite, and wipes queue + signed URLs on logout', async () => {
    const user = userEvent.setup();
    const item = await enqueueSyncItem({
      summary: 'Entrega Fixo CB-012 para Carlos Eduardo',
      payload: {
        type: 'deliver_equipment',
        data: {
          mode: 'fixed',
          equipmentCode: '012',
          borrowerName: 'Carlos Eduardo',
          ra: '202699',
          classOrSector: '9º Ano A',
          profileType: 'student',
          reason: 'fixed_kit',
          notes: '',
          expectedEquipmentVersion: 1,
          deliveryContractAccepted: true,
          deliveryContractVersion: 'v1.0',
        },
      },
    });

    const mockClient = {
      storage: {
        from: vi.fn().mockReturnValue({
          createSignedUrl: vi.fn().mockResolvedValue({
            data: { signedUrl: 'https://x.supabase.co/storage/v1/object/sign/custody-media/a?token=1' },
            error: null,
          }),
        }),
      },
    } as unknown as SupabaseClient;

    // Populate in-memory signed URL cache
    const validPath = 'assignments/11111111-1111-4111-8111-111111111111/photo.jpg';
    const signedRes = await getSignedCustodyMediaUrl(mockClient, validPath);
    expect(signedRes.ok).toBe(true);

    // Reconnect flush hits 40001 version conflict
    const flushRes = await flushSyncQueue(mockClient, {
      deliverEquipment: vi.fn().mockResolvedValue({
        ok: false,
        conflict: true,
        error: 'CONFLICT: equipamento alterado por outro operador.',
      }),
    });
    expect(flushRes.conflicts).toBe(1);
    expect(flushRes.synced).toBe(0);

    const queueAfterConflict = await listSyncQueue();
    expect(queueAfterConflict).toHaveLength(1);
    expect(queueAfterConflict[0].status).toBe('conflict');

    // Explicit conflict modal presents server reason and discard control
    const onDiscard = vi.fn();
    render(
      <SyncConflictModal
        open
        items={queueAfterConflict}
        isOnline
        syncing={false}
        onClose={vi.fn()}
        onSyncNow={vi.fn()}
        onDiscard={onDiscard}
        onRetryWithLatest={vi.fn()}
      />
    );
    expect(screen.getByText(/CONFLICT: equipamento alterado por outro operador/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Descartar minha alteração/i }));
    expect(onDiscard).toHaveBeenCalledWith(item.id);

    // Logout must completely scrub sync_queue and signed URL cache
    await clearAuthLocalCache();
    expect(await listSyncQueue()).toEqual([]);

    // Next signed URL lookup must miss cache and call createSignedUrl again
    await getSignedCustodyMediaUrl(mockClient, validPath);
    expect(mockClient.storage.from).toHaveBeenCalledTimes(2);
  });

  it('rejects dangerous/invalid codes, oversized batches, and media path traversal across schemas and QR parser', () => {
    for (const badCode of ['', '-1', '=SUM(1)', '+1', '@CMD', 'A'.repeat(41), 'BAD<TAG>']) {
      expect(
        createEquipmentInputSchema.safeParse({
          type: 'chromebook',
          code: badCode,
          model: 'Lenovo',
          serialNumber: 'SN-1',
          notes: '',
        }).success
      ).toBe(false);
    }

    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 0,
        endNum: 501,
        model: 'Lenovo',
      }).success
    ).toBe(false);

    expect(
      batchCreateEquipmentsInputSchema.safeParse({
        type: 'chromebook',
        startNum: 100,
        endNum: 600,
        model: 'Lenovo',
      }).success
    ).toBe(false);

    for (const badTag of ['-5', '=CMD', '+1', '@SUM(1)', 'javascript:alert(1)', '<svg>', 'A'.repeat(41)]) {
      expect(parseScannedEquipmentTag(badTag).valid).toBe(false);
    }

    expect(parseScannedEquipmentTag('NXH8YAL001').valid).toBe(true);
    expect(parseScannedEquipmentTag('A1-B2/3').valid).toBe(true);
    expect(parseScannedEquipmentTag('1024').valid).toBe(true);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: '012',
        borrowerName: 'Ana Clara',
        photoPath: '../secrets/admin.png',
        deliveryContractAccepted: true,
        deliveryContractVersion: 'v1.0',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: '012',
        borrowerName: 'Ana Clara',
        signaturePath: 'https://evil.example/sig.png',
        deliveryContractAccepted: true,
        deliveryContractVersion: 'v1.0',
      }).success
    ).toBe(false);
  });

  it('enforces strict CORS origin allowlist and blocks prefix-spoofed domains', () => {
    const allowed = ['http://127.0.0.1:5173', 'https://anglo.pages.dev'];
    expect(isOriginAllowed('http://127.0.0.1:5173', allowed)).toBe(true);
    expect(isOriginAllowed('https://anglo.pages.dev', allowed)).toBe(true);
    expect(isOriginAllowed('https://evil.example', allowed)).toBe(false);
    expect(isOriginAllowed('http://127.0.0.1:5173.evil.example', allowed)).toBe(false);
    expect(isOriginAllowed('https://anglo.pages.dev.attacker.com', allowed)).toBe(false);
    expect(isOriginAllowed('', allowed)).toBe(false);
  });
});
