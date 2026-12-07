import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import * as reportsModule from '../utils/reports';
import { ReportsView } from './ReportsView';

const sampleEquipment: Equipment = {
  id: 'CB-001',
  code: '001',
  type: 'chromebook',
  status: 'fixed_in_use',
  model: 'Lenovo 100e',
  serialNumber: 'SN-001',
  currentAssignmentId: 'asg-1',
  fixedOwnerAssignmentId: 'asg-1',
  linkedReserveEquipmentId: null,
  notes: '',
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z',
};

const sampleAssignment: Assignment = {
  id: 'asg-1',
  mode: 'fixed',
  equipmentId: 'CB-001',
  chargerId: 'CAR-001',
  borrowerName: 'Ana Clara',
  ra: '12345',
  classOrSector: '9º Ano A',
  profile: 'student',
  photoDataUrl: null,
  signatureDataUrl: null,
  signatureTimestamp: null,
  notes: '',
  reason: 'fixed_kit',
  linkedFixedEquipmentId: null,
  deliveredAt: '2026-12-07T10:00:00.000Z',
  returnedAt: null,
  active: true,
  deliveredBy: 'TI Anglo',
};

describe('ReportsView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('hides delete button when canDelete is false and shows it when canDelete is true', () => {
    const { rerender } = render(
      <ReportsView
        equipments={[sampleEquipment]}
        assignments={[sampleAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('button', { name: /excluir cadastro selecionado/i })
    ).not.toBeInTheDocument();

    rerender(
      <ReportsView
        equipments={[sampleEquipment]}
        assignments={[sampleAssignment]}
        history={[]}
        canDelete={true}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: /excluir cadastro selecionado/i })
    ).toBeInTheDocument();
  });

  it('displays role="alert" when an export fails and shows loading state while Excel is generating', async () => {
    const user = userEvent.setup();
    let rejectExcel!: (err: Error) => void;
    const pendingExcel = new Promise<void>((_, reject) => {
      rejectExcel = reject;
    });
    vi.spyOn(reportsModule, 'exportGeneralExcel').mockReturnValue(pendingExcel);

    render(
      <ReportsView
        equipments={[sampleEquipment]}
        assignments={[sampleAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const exportBtn = screen.getByRole('button', { name: 'Exportar Excel (.xlsx)' });
    await user.click(exportBtn);

    expect(screen.getByRole('button', { name: 'Gerando Excel...' })).toBeDisabled();

    rejectExcel(new Error('Falha de escrita'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível gerar o relatório: Falha de escrita');
    expect(screen.getByRole('button', { name: 'Exportar Excel (.xlsx)' })).toBeEnabled();
  });
});
