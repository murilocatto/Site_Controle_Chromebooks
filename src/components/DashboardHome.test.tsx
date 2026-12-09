import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import { DashboardHome } from './DashboardHome';

const props = {
  available: 10,
  equipments: [],
  assignments: [],
  history: [],
  onBorrow: vi.fn(),
  onReports: vi.fn(),
  onOpenEquipment: vi.fn(),
  onFixedReturn: vi.fn(),
  onReturn: vi.fn().mockResolvedValue(true),
};

const overdueEquipment: Equipment = {
  id: 'CB-NXH8YAL010',
  code: 'NXH8YAL010',
  type: 'chromebook',
  status: 'reserve_in_use',
  model: 'Acer C733',
  serialNumber: 'NXH8YAL010',
  currentAssignmentId: 'asg-overdue',
  fixedOwnerAssignmentId: null,
  linkedReserveEquipmentId: null,
  notes: '',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const todayEquipment: Equipment = {
  id: 'CB-5CD2410KLM',
  code: '5CD2410KLM',
  type: 'chromebook',
  status: 'reserve_in_use',
  model: 'HP G8',
  serialNumber: '5CD2410KLM',
  currentAssignmentId: 'asg-today',
  fixedOwnerAssignmentId: null,
  linkedReserveEquipmentId: null,
  notes: '',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('DashboardHome', () => {
  it('opens a loan directly and explains an empty returns list', async () => {
    const user = userEvent.setup();
    render(<DashboardHome {...props} />);
    await user.click(screen.getByRole('button', { name: 'Emprestar' }));
    expect(props.onBorrow).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Devolver' }));
    expect(screen.getByText('Nenhum Chromebook para devolver.')).toBeInTheDocument();
  });

  it('flags overnight daily loans and confirms the selected student return', async () => {
    const user = userEvent.setup();
    const now = new Date();
    const yesterdayLocal = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 1,
      10,
      30,
      0
    );
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 15, 0);

    const overdueAssignment: Assignment = {
      id: 'asg-overdue',
      mode: 'reserve',
      equipmentId: 'CB-NXH8YAL010',
      chargerId: null,
      borrowerName: 'Pedro Henrique',
      ra: '554433',
      classOrSector: '7º Ano B',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: null,
      notes: '',
      reason: 'forgot_home',
      linkedFixedEquipmentId: null,
      deliveredAt: yesterdayLocal.toISOString(),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglo.com',
    };

    const sameDayAssignment: Assignment = {
      id: 'asg-today',
      mode: 'reserve',
      equipmentId: 'CB-5CD2410KLM',
      chargerId: null,
      borrowerName: 'Mariana Souza',
      ra: '998877',
      classOrSector: '1º Ano EM',
      profile: 'student',
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: null,
      notes: '',
      reason: 'class_single',
      linkedFixedEquipmentId: null,
      deliveredAt: todayLocal.toISOString(),
      returnedAt: null,
      active: true,
      deliveredBy: 'ti@anglo.com',
    };

    render(
      <DashboardHome
        {...props}
        equipments={[overdueEquipment, todayEquipment]}
        assignments={[overdueAssignment, sameDayAssignment]}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Devolver' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: /Pedro Henrique/ })).toHaveTextContent('Em atraso');
    expect(dialog.getByRole('button', { name: /Mariana Souza/ })).not.toHaveTextContent(
      'Em atraso'
    );
    await user.type(dialog.getByRole('textbox'), '554433');
    expect(dialog.queryByRole('button', { name: /Mariana Souza/ })).not.toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: /Pedro Henrique/ }));
    expect(props.onReturn).not.toHaveBeenCalled();
    await user.click(dialog.getByRole('button', { name: 'Confirmar devolução' }));
    expect(props.onReturn).toHaveBeenCalledWith(overdueEquipment.id, false);
  });
});
