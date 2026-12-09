import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from './Modal';

describe('Modal', () => {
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

});
