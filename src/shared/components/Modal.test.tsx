import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';

describe('Modal & ConfirmDialog', () => {
  it('traps Tab focus inside Modal, closes on Escape, and restores previous focus', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const trigger = document.createElement('button');
    trigger.textContent = 'Abrir';
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(
      <Modal open onClose={onClose} title="Título Teste" titleId="modal-test-title">
        <button type="button">Ação Interna</button>
      </Modal>
    );

    const closeBtn = screen.getByRole('button', { name: 'Fechar janela' });
    const innerBtn = screen.getByRole('button', { name: 'Ação Interna' });
    expect(document.activeElement).toBe(closeBtn);

    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(innerBtn);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('executes ConfirmDialog async onConfirm and closes cleanly', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        dialog={{
          title: 'Confirmar ação',
          description: 'Deseja prosseguir?',
          consequence: 'Ação irreversível.',
          confirmLabel: 'Confirmar agora',
          tone: 'danger',
          onConfirm,
        }}
        onClose={onClose}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Confirmar agora' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
