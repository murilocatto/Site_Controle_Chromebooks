import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import { ReturnContractModal } from './ReturnContractModal';

const sampleEquipments: Equipment[] = [
  {
    id: 'CB-1024',
    code: '1024',
    type: 'chromebook',
    status: 'fixed_in_use',
    model: 'Lenovo 100e',
    serialNumber: '1024',
    currentAssignmentId: 'asg-fixed-1',
    fixedOwnerAssignmentId: 'asg-fixed-1',
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'CAR-CH10',
    code: 'CH10',
    type: 'charger',
    status: 'fixed_in_use',
    model: 'USB-C 45W',
    serialNumber: 'CH10',
    currentAssignmentId: 'asg-fixed-1',
    fixedOwnerAssignmentId: 'asg-fixed-1',
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
];

const sampleAssignment: Assignment = {
  id: 'asg-fixed-1',
  mode: 'fixed',
  equipmentId: 'CB-1024',
  chargerId: 'CAR-CH10',
  borrowerName: 'Ana Clara Silva',
  ra: '20260142',
  classOrSector: '9º Ano A',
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
  deliveryContractAccepted: true,
  deliveryContractVersion: 'v1.0',
};

describe('ReturnContractModal', () => {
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

  it('exposes accessible dialog attributes, closes on Escape, and restores focus on unmount', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const trigger = document.createElement('button');
    trigger.textContent = 'Abrir termo';
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender } = render(
      <ReturnContractModal
        assignment={sampleAssignment}
        equipments={sampleEquipments}
        onClose={onClose}
        onConfirmReturn={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'return-contract-modal-title');
    expect(
      screen.getByRole('button', { name: /fechar termo de devolução/i })
    ).toBe(document.activeElement);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ReturnContractModal
        assignment={null}
        equipments={sampleEquipments}
        onClose={onClose}
        onConfirmReturn={vi.fn()}
      />
    );

    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('requires contract acceptance checkbox and syncs charger checkbox with condition', async () => {
    const user = userEvent.setup();
    const onConfirmReturn = vi.fn().mockResolvedValue({ ok: true });

    render(
      <ReturnContractModal
        assignment={sampleAssignment}
        equipments={sampleEquipments}
        onClose={vi.fn()}
        onConfirmReturn={onConfirmReturn}
      />
    );

    const conditionSelect = screen.getByLabelText(
      /estado físico do equipamento na devolução/i
    ) as HTMLSelectElement;
    const chargerCheckbox = screen.getByLabelText(
      /carregador ch10 devolvido junto com o chromebook/i
    ) as HTMLInputElement;

    expect(conditionSelect.value).toBe('good');
    expect(chargerCheckbox.checked).toBe(true);

    await user.selectOptions(conditionSelect, 'missing_charger');
    expect(chargerCheckbox.checked).toBe(false);

    await user.selectOptions(conditionSelect, 'damaged');
    expect(chargerCheckbox.checked).toBe(true);

    await user.selectOptions(conditionSelect, 'damaged_and_missing_charger');
    expect(chargerCheckbox.checked).toBe(false);

    await user.click(
      screen.getByRole('button', { name: /confirmar devolução e salvar termo/i })
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      /confirme o termo de devolução/i
    );
    expect(onConfirmReturn).not.toHaveBeenCalled();
  });

  it('submits ReturnContractPayload and transitions to success state with PDF download button', async () => {
    const user = userEvent.setup();
    const returnedAssignment: Assignment = {
      ...sampleAssignment,
      active: false,
      returnedAt: '2026-12-08T14:00:00.000Z',
      returnCondition: 'missing_charger',
      returnChargerReturned: false,
      returnNotes: 'Carregador ficou em casa',
      returnContractAccepted: true,
      returnContractVersion: 'v2.0',
      returnBoxReturned: true,
    };
    const onConfirmReturn = vi.fn().mockResolvedValue({
      ok: true,
      returnedAssignment,
    });
    const onDownloadReturnPdf = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ReturnContractModal
        assignment={sampleAssignment}
        equipments={sampleEquipments}
        onClose={onClose}
        onConfirmReturn={onConfirmReturn}
        onDownloadReturnPdf={onDownloadReturnPdf}
      />
    );

    expect(screen.getAllByText(/15\s*(?:\(quinze\)\s*)?dias úteis/i).length).toBeGreaterThanOrEqual(
      1
    );

    await user.selectOptions(
      screen.getByLabelText(/estado físico do equipamento na devolução/i),
      'missing_charger'
    );
    await user.click(
      screen.getByLabelText(/embalagem original \(caixa de papelão\) devolvida/i)
    );
    await user.type(
      screen.getByLabelText(/observações da devolução \/ avarias/i),
      'Carregador ficou em casa'
    );
    await user.click(
      screen.getByLabelText(/confirmo o termo de devolução e a conferência/i)
    );
    await user.click(
      screen.getByRole('button', { name: /confirmar devolução e salvar termo/i })
    );

    await waitFor(() => {
      expect(onConfirmReturn).toHaveBeenCalledWith(
        'CB-1024',
        expect.objectContaining({
          condition: 'missing_charger',
          chargerReturned: false,
          boxReturned: true,
          notes: 'Carregador ficou em casa',
          contractAccepted: true,
          contractVersion: 'v2.0',
          signatureDataUrl: null,
        })
      );
    });

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/devolução e termo registrados com sucesso/i);

    const pdfBtn = screen.getByRole('button', {
      name: /baixar pdf do termo de devolução/i,
    });
    await user.click(pdfBtn);
    expect(onDownloadReturnPdf).toHaveBeenCalledWith(returnedAssignment);

    await user.click(screen.getByRole('button', { name: /concluir e fechar/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('confirms a saved return without offering a PDF when the updated record is unavailable', async () => {
    const user = userEvent.setup();
    render(
      <ReturnContractModal
        assignment={sampleAssignment}
        equipments={sampleEquipments}
        onClose={vi.fn()}
        onConfirmReturn={vi.fn().mockResolvedValue({ ok: true })}
        onDownloadReturnPdf={vi.fn()}
      />
    );

    await user.click(screen.getByLabelText(/confirmo o termo de devolução e a conferência/i));
    await user.click(screen.getByRole('button', { name: /confirmar devolução e salvar termo/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/abra a ficha do equipamento/i);
    expect(screen.queryByRole('button', { name: /baixar pdf do termo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirmar devolução/i })).not.toBeInTheDocument();
  });

  it('displays error cleanly without closing when onConfirmReturn returns ok:false', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirmReturn = vi.fn().mockResolvedValue({
      ok: false,
      error: 'CONFLICT: equipamento alterado por outro operador.',
    });

    render(
      <ReturnContractModal
        assignment={sampleAssignment}
        equipments={sampleEquipments}
        onClose={onClose}
        onConfirmReturn={onConfirmReturn}
      />
    );

    await user.click(
      screen.getByLabelText(/confirmo o termo de devolução e a conferência/i)
    );
    await user.click(
      screen.getByRole('button', { name: /confirmar devolução e salvar termo/i })
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'CONFLICT: equipamento alterado por outro operador.'
      );
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
