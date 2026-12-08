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
    serialNumber: '005',
    currentAssignmentId: 'asg-fixed-1',
    fixedOwnerAssignmentId: 'asg-fixed-1',
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'CB-NXH8YAL001',
    code: 'NXH8YAL001',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: 'NXH8YAL001',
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
    serialNumber: '021',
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

  it('starts collapsed in fixed mode, opens on toggle click with focus, and auto-closes after successful delivery', async () => {
    const user = userEvent.setup();
    const onDeliver = vi.fn().mockResolvedValue({ ok: true, assignmentId: 'new-fixed-1' });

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

    const toggleBtn = screen.getByRole('button', { name: /nova entrega: kit fixo/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('heading', { name: 'Nova Entrega: Kit Fixo (Aluno / Funcionário)' })
    ).not.toBeInTheDocument();

    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    const heading = screen.getByRole('heading', {
      name: 'Nova Entrega: Kit Fixo (Aluno / Funcionário)',
    });
    expect(heading).toBeInTheDocument();
    expect(document.activeElement).toBe(heading);

    await user.type(screen.getByLabelText(/código do chromebook/i), 'NXH8YAL001');
    await user.type(screen.getByLabelText(/nome da pessoa/i), 'Ana Beatriz');
    expect(screen.getByText(/^TERMO DE COMODATO$/)).toBeInTheDocument();

    const fullClausesToggle = screen.getByRole('button', {
      name: /ver texto completo das cláusulas \(1 a 7\)/i,
    });
    expect(fullClausesToggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(fullClausesToggle);
    expect(fullClausesToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('1. OBJETO')).toBeInTheDocument();
    expect(screen.getByText('7. FORO E FORMALIZAÇÃO')).toBeInTheDocument();

    // Blocks submit until contract acceptance checkbox is checked
    await user.click(screen.getByRole('button', { name: /registrar entrega de kit fixo/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Confirme a ciência do Termo de Entrega para registrar o Kit Fixo.'
    );
    expect(onDeliver).not.toHaveBeenCalled();

    await user.click(
      screen.getByLabelText(
        /li e concordo com o termo de comodato do chromebook fixo \(cláusulas 1 a 7\)/i
      )
    );
    await user.click(screen.getByRole('button', { name: /registrar entrega de kit fixo/i }));

    await waitFor(() => {
      expect(onDeliver).toHaveBeenCalledTimes(1);
    });
    expect(onDeliver).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'fixed',
        deliveryContractAccepted: true,
        deliveryContractVersion: 'v2.0',
      })
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Nova Entrega: Kit Fixo (Aluno / Funcionário)' })
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Kit Fixo NXH8YAL001 entregue para Ana Beatriz!'
    );
  });

  it('starts collapsed in reserve mode, handles fixed_broken selection, and auto-closes after successful delivery', async () => {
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

    const toggleBtn = screen.getByRole('button', {
      name: /novo empréstimo: diário \/ reserva/i,
    });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('heading', { name: 'Novo Empréstimo Diário / Reserva' })
    ).not.toBeInTheDocument();

    await user.click(toggleBtn);
    expect(
      screen.getByRole('heading', { name: 'Novo Empréstimo Diário / Reserva' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /fixo quebrou \/ manutenção/i }));

    const fixedOwnerSelect = screen.getByLabelText(
      /selecionar titular com kit fixo/i
    ) as HTMLSelectElement;
    await user.selectOptions(fixedOwnerSelect, 'asg-fixed-1');
    expect(fixedOwnerSelect.value).toBe('asg-fixed-1');

    const chromeCodeInput = screen.getByLabelText(/^código do chromebook \*$/i) as HTMLInputElement;
    await user.type(chromeCodeInput, 'NXH8YAL001');

    await user.click(screen.getByRole('button', { name: /registrar empréstimo reserva/i }));

    await waitFor(() => {
      expect(onDeliver).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Novo Empréstimo Diário / Reserva' })
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      /Reserva NXH8YAL001 entregue para Maria Clara/i
    );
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

  it('displays error and keeps form open with inputs intact when async onDeliver returns ok:false', async () => {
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

    await user.click(screen.getByRole('button', { name: /nova entrega: kit fixo/i }));

    const chromeCodeInput = screen.getByLabelText(/^código do chromebook \*$/i) as HTMLInputElement;
    const borrowerInput = screen.getByLabelText(/nome da pessoa/i) as HTMLInputElement;

    await user.type(chromeCodeInput, 'NXH8YAL001');
    await user.type(borrowerInput, 'Ana Beatriz');
    await user.click(
      screen.getByLabelText(
        /li e concordo com o termo de comodato do chromebook fixo \(cláusulas 1 a 7\)/i
      )
    );

    await user.click(screen.getByRole('button', { name: /registrar entrega de kit fixo/i }));

    await waitFor(() => {
      expect(
        screen.getByText('Conflito: equipamento alterado por outro operador.')
      ).toBeInTheDocument();
    });

    expect(chromeCodeInput.value).toBe('NXH8YAL001');
    expect(borrowerInput.value).toBe('Ana Beatriz');
  });

  it('triggers onRequestFixedReturn when clicking Devolver on an active Fixed Kit', async () => {
    const user = userEvent.setup();
    const onRequestFixedReturn = vi.fn();
    const onReturnEquipment = vi.fn();

    render(
      <DeliveryFormView
        mode="fixed"
        equipments={sampleEquipments}
        assignments={sampleAssignments}
        onDeliver={vi.fn()}
        onReturnEquipment={onReturnEquipment}
        onOpenEquipment={vi.fn()}
        onEditAssignment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
        onRequestFixedReturn={onRequestFixedReturn}
      />
    );

    await user.click(screen.getByRole('button', { name: /^devolver$/i }));
    expect(onRequestFixedReturn).toHaveBeenCalledTimes(1);
    expect(onRequestFixedReturn).toHaveBeenCalledWith(sampleAssignments[0]);
    expect(onReturnEquipment).not.toHaveBeenCalled();
  });
});
