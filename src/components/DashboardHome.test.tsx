import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import { DashboardHome } from './DashboardHome';

const baseKpis = {
  availableChromes: 10,
  fixedInUse: 5,
  reserveInUse: 2,
  maintenance: 1,
  totalChromes: 18,
  totalChargers: 10,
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
  it('renders clean action card labels without Botão 1/2/3 prefixes and hides overdue alert when none exist', () => {
    const { container } = render(
      <DashboardHome
        kpis={baseKpis}
        equipments={[]}
        assignments={[]}
        onNavigate={vi.fn()}
        onReturnReserveAndRestoreFixed={vi.fn()}
        onOpenEquipment={vi.fn()}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/Botão\s*[123]/i);
    expect(screen.getByRole('button', { name: /Entregar kit fixo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Emprestar reserva/i })).toBeInTheDocument();
    expect(screen.getByText('Disponíveis')).toBeInTheDocument();
    expect(screen.getByText('Manutenção')).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: /Empréstimos reserva em atraso/i })
    ).not.toBeInTheDocument();
  });

  it('lists yesterday active reserve as 1 dia(s) em atraso while excluding same-day reserve', async () => {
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
    const todayLocal = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      8,
      15,
      0
    );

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

    const onOpenEquipment = vi.fn();
    const onReturnReserveAndRestoreFixed = vi.fn().mockResolvedValue(undefined);

    render(
      <DashboardHome
        kpis={baseKpis}
        equipments={[overdueEquipment, todayEquipment]}
        assignments={[overdueAssignment, sameDayAssignment]}
        onNavigate={vi.fn()}
        onReturnReserveAndRestoreFixed={onReturnReserveAndRestoreFixed}
        onOpenEquipment={onOpenEquipment}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const overdueRegion = screen.getByRole('region', {
      name: /Empréstimos reserva em atraso/i,
    });
    expect(within(overdueRegion).getByText('Pedro Henrique')).toBeInTheDocument();
    expect(within(overdueRegion).getByText('NXH8YAL010')).toBeInTheDocument();
    expect(within(overdueRegion).getByText('1 dia(s) em atraso')).toBeInTheDocument();
    expect(within(overdueRegion).queryByText('Mariana Souza')).not.toBeInTheDocument();
    expect(within(overdueRegion).queryByText('5CD2410KLM')).not.toBeInTheDocument();

    await user.click(within(overdueRegion).getByRole('button', { name: /Abrir ficha/i }));
    expect(onOpenEquipment).toHaveBeenCalledWith(overdueEquipment);

    await user.click(
      within(overdueRegion).getByRole('button', { name: /Registrar devolução/i })
    );
    expect(onReturnReserveAndRestoreFixed).toHaveBeenCalledWith(
      'CB-NXH8YAL010',
      false
    );
  });
});
