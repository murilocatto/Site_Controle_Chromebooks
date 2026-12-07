import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Equipment } from '../types';
import { InventoryView } from './InventoryView';

const sampleEquipments: Equipment[] = [
  {
    id: 'CB-001',
    code: '001',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: 'ANGLO-CB-001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
  {
    id: 'CAR-001',
    code: '001',
    type: 'charger',
    status: 'available',
    model: 'USB-C 45W',
    serialNumber: 'ANGLO-CAR-001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
  {
    id: 'CAR-002',
    code: '002',
    type: 'charger',
    status: 'available',
    model: 'USB-C 45W',
    serialNumber: 'ANGLO-CAR-002',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
];

describe('InventoryView', () => {
  it('keeps tab counts accurate when filtering by type and hides delete controls for operators', async () => {
    const user = userEvent.setup();
    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={false}
        onOpenEquipment={vi.fn()}
        onBatchCreate={vi.fn(() => ({ created: 0, skipped: 0 }))}
        onCreateSingle={vi.fn(() => ({ ok: true }))}
        onDeleteEquipments={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /excluir vários/i })).not.toBeInTheDocument();

    const chromebooksTab = screen.getByRole('button', { name: 'Chromebooks (1)' });
    await user.click(chromebooksTab);

    // Other tab counts must NOT collapse to 0
    expect(screen.getByRole('button', { name: 'Todos (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chromebooks (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Carregadores (2)' })).toBeInTheDocument();
  });

  it('rejects negative or out-of-range batch numbers before calling onBatchCreate', async () => {
    const user = userEvent.setup();
    const onBatchCreate = vi.fn(() => ({ created: 0, skipped: 0 }));

    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={true}
        onOpenEquipment={vi.fn()}
        onBatchCreate={onBatchCreate}
        onCreateSingle={vi.fn(() => ({ ok: true }))}
        onDeleteEquipments={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /excluir vários/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cadastrar em lote/i }));
    const startInput = screen.getByDisplayValue('001');
    await user.clear(startInput);
    await user.type(startInput, '-5');
    await user.click(screen.getByRole('button', { name: /gerar lote/i }));

    expect(onBatchCreate).not.toHaveBeenCalled();
    expect(screen.getByText(/estritamente entre 001 e 500/i)).toBeInTheDocument();
  });
});
