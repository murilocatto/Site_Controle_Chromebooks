import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import { DeliveryFormView } from './DeliveryFormView';

const sampleEquipments: Equipment[] = [
  {
    id: 'CB-005',
    code: '005',
    type: 'chromebook',
    status: 'fixed_in_use',
    model: 'Lenovo 100e',
    serialNumber: 'ANGLO-CB-005',
    currentAssignmentId: 'asg-fixed-1',
    fixedOwnerAssignmentId: 'asg-fixed-1',
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'CB-020',
    code: '020',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: 'ANGLO-CB-020',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'CB-021',
    code: '021',
    type: 'chromebook',
    status: 'reserve_in_use',
    model: 'Lenovo 100e',
    serialNumber: 'ANGLO-CB-021',
    currentAssignmentId: 'asg-reserve-1',
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
];

const sampleAssignments: Assignment[] = [
  {
    id: 'asg-fixed-1',
    mode: 'fixed',
    equipmentId: 'CB-005',
    chargerId: null,
    borrowerName: 'Maria Clara',
    ra: '2026123',
    classOrSector: '9A',
    profile: 'student',
    photoDataUrl: null,
    signatureDataUrl: null,
    signatureTimestamp: null,
    notes: '',
    reason: 'fixed_kit',
    linkedFixedEquipmentId: null,
    deliveredAt: '2026-12-01T10:00:00.000Z',
    returnedAt: null,
    active: true,
    deliveredBy: 'ti@anglo.edu.br',
  },
  {
    id: 'asg-reserve-1',
    mode: 'reserve',
    equipmentId: 'CB-021',
    chargerId: null,
    borrowerName: 'Pedro Henrique',
    ra: '2026999',
    classOrSector: '1EM B',
    profile: 'student',
    photoDataUrl: null,
    signatureDataUrl: null,
    signatureTimestamp: null,
    notes: '',
    reason: 'forgot_home',
    linkedFixedEquipmentId: null,
    deliveredAt: '2026-12-07T08:00:00.000Z',
    returnedAt: null,
    active: true,
    deliveredBy: 'ti@anglo.edu.br',
  },
];

describe('DeliveryFormView', () => {
  beforeEach(() => {
    const mockContext = {
      setTransform: vi.fn(),
      fillStyle: '',
      fillRect: vi.fn(),
      lineWidth: 0,
      lineCap: 'round',
      lineJoin: 'round',
      strokeStyle: '',
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resets controlled fixed owner select and form fields after successful submission', async () => {
    const user = userEvent.setup();
    const onDeliver = vi.fn().mockResolvedValue({ ok: true, assignmentId: 'new-asg-1' });

    render(
      <DeliveryFormView
        mode="reserve"
        equipments={sampleEquipments}
        assignments={sampleAssignments}
        onDeliver={onDeliver}
        onReturnEquipment={vi.fn()}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /fixo quebrou \/ manutenção/i }));

    const fixedOwnerSelect = screen.getByLabelText(/selecionar titular com kit fixo/i) as HTMLSelectElement;
    await user.selectOptions(fixedOwnerSelect, 'asg-fixed-1');
    expect(fixedOwnerSelect.value).toBe('asg-fixed-1');

    const chromeCodeInput = screen.getAllByPlaceholderText('Ex: 012')[0] as HTMLInputElement;
    await user.type(chromeCodeInput, '020');

    await user.click(screen.getByRole('button', { name: /registrar empréstimo reserva/i }));

    await waitFor(() => {
      expect(onDeliver).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(fixedOwnerSelect.value).toBe('');
      expect(chromeCodeInput.value).toBe('');
    });
  });

  it('hides delete button for operators (canDelete=false) and shows it for admins (canDelete=true)', () => {
    const { rerender } = render(
      <DeliveryFormView
        mode="reserve"
        equipments={sampleEquipments}
        assignments={sampleAssignments}
        canDelete={false}
        onDeliver={vi.fn()}
        onReturnEquipment={vi.fn()}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /^excluir$/i })).not.toBeInTheDocument();

    rerender(
      <DeliveryFormView
        mode="reserve"
        equipments={sampleEquipments}
        assignments={sampleAssignments}
        canDelete={true}
        onDeliver={vi.fn()}
        onReturnEquipment={vi.fn()}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /^excluir$/i })).toBeInTheDocument();
  });

  it('displays error and keeps form inputs intact when async onDeliver returns ok:false', async () => {
    const user = userEvent.setup();
    const onDeliver = vi.fn().mockResolvedValue({
      ok: false,
      error: 'Conflito: equipamento alterado por outro operador.',
    });

    render(
      <DeliveryFormView
        mode="fixed"
        equipments={sampleEquipments}
        assignments={sampleAssignments}
        onDeliver={onDeliver}
        onReturnEquipment={vi.fn()}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const chromeCodeInput = screen.getAllByPlaceholderText('Ex: 012')[0] as HTMLInputElement;
    const borrowerInput = screen.getByPlaceholderText(
      /nome completo do aluno ou servidor/i
    ) as HTMLInputElement;

    await user.type(chromeCodeInput, '020');
    await user.type(borrowerInput, 'Ana Beatriz');

    await user.click(screen.getByRole('button', { name: /registrar entrega de kit fixo/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Conflito: equipamento alterado por outro operador.')
      ).toBeInTheDocument();
    });

    expect(chromeCodeInput.value).toBe('020');
    expect(borrowerInput.value).toBe('Ana Beatriz');
  });
});
