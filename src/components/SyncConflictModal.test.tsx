import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SyncQueueItem } from '../features/sync/syncQueue';
import { SyncConflictModal } from './SyncConflictModal';

const conflictItem: SyncQueueItem = {
  id: '11111111-1111-4111-8111-111111111111',
  summary: 'Edição de cadastro de Lucas Andrade',
  createdAt: '2026-12-07T12:30:00.000Z',
  status: 'conflict',
  errorMessage: 'Conflito de versão: outro operador alterou este registro.',
  retryCount: 1,
  payload: {
    type: 'update_assignment_details',
    data: {
      assignmentId: '22222222-2222-4222-8222-222222222222',
      borrowerName: 'Lucas Andrade',
      expectedVersion: 1,
    },
  },
};

const pendingItem: SyncQueueItem = {
  id: '33333333-3333-4333-8333-333333333333',
  summary: 'Devolução CB-015',
  createdAt: '2026-12-07T12:35:00.000Z',
  status: 'pending',
  retryCount: 0,
  payload: {
    type: 'return_equipment',
    data: {
      equipmentTag: 'CB-015',
      equipmentUuid: '44444444-4444-4444-8444-444444444444',
      restoreFixed: true,
      expectedVersion: 2,
    },
  },
};

describe('SyncConflictModal', () => {
  it('renders conflict details with server error message and triggers onDiscard and onRetryWithLatest', async () => {
    const user = userEvent.setup();
    const onDiscard = vi.fn();
    const onRetryWithLatest = vi.fn();
    const onSyncNow = vi.fn();
    const onClose = vi.fn();

    render(
      <SyncConflictModal
        open={true}
        items={[conflictItem, pendingItem]}
        isOnline={true}
        syncing={false}
        onClose={onClose}
        onDiscard={onDiscard}
        onRetryWithLatest={onRetryWithLatest}
        onSyncNow={onSyncNow}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Edição de cadastro de Lucas Andrade')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Motivo do servidor: Conflito de versão: outro operador alterou este registro.'
      )
    ).toBeInTheDocument();

    const discardButtons = screen.getAllByRole('button', {
      name: /descartar minha alteração \(manter servidor\)/i,
    });
    await user.click(discardButtons[0]);
    expect(onDiscard).toHaveBeenCalledWith(conflictItem.id);

    const retryButton = screen.getByRole('button', {
      name: /reenviar com versão atual do servidor/i,
    });
    await user.click(retryButton);
    expect(onRetryWithLatest).toHaveBeenCalledWith(conflictItem.id);

    const syncButton = screen.getByRole('button', {
      name: /sincronizar pendentes agora/i,
    });
    expect(syncButton).toBeEnabled();
    await user.click(syncButton);
    expect(onSyncNow).toHaveBeenCalledTimes(1);
  });

  it('disables sync and retry actions when offline', () => {
    render(
      <SyncConflictModal
        open={true}
        items={[conflictItem, pendingItem]}
        isOnline={false}
        syncing={false}
        onClose={vi.fn()}
        onDiscard={vi.fn()}
        onRetryWithLatest={vi.fn()}
        onSyncNow={vi.fn()}
      />
    );

    expect(
      screen.getByText(/modo offline ativo/i)
    ).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: /sincronizar pendentes agora/i })
    ).toBeDisabled();

    expect(
      screen.getByRole('button', { name: /reenviar com versão atual do servidor/i })
    ).toBeDisabled();
  });
});
