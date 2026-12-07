import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountSettingsModal } from './AccountSettingsModal';
import type { AuthenticatedStaffUser } from '../shared/schemas/auth';

const TEST_USER: AuthenticatedStaffUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ti.operador@anglopinda.com.br',
  name: 'Carlos Técnico',
  role: 'operator',
};

describe('AccountSettingsModal', () => {
  it('renders user identity, accessible dialog attributes, tabs and closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={onClose}
        onChangePassword={vi.fn()}
        onChangeEmail={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'account-settings-title');
    expect(screen.getByText('Carlos Técnico')).toBeInTheDocument();
    expect(screen.getByText('Operador')).toBeInTheDocument();
    expect(screen.getByText('ti.operador@anglopinda.com.br')).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: /fechar configurações da conta/i });
    expect(closeBtn.className).toContain('min-h-[44px]');
    expect(closeBtn.className).toContain('min-w-[44px]');

    const pwTab = screen.getByRole('tab', { name: /alterar senha/i });
    const emailTab = screen.getByRole('tab', { name: /alterar e-mail/i });
    expect(pwTab).toHaveAttribute('aria-selected', 'true');
    expect(pwTab.className).toContain('min-h-[44px]');
    expect(emailTab.className).toContain('min-h-[44px]');

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('submits password change, handles errors and clears password fields on success', async () => {
    const user = userEvent.setup();
    const onChangePassword = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: 'Senha atual incorreta.',
      })
      .mockResolvedValueOnce({
        ok: true,
        message: 'Senha alterada com sucesso.',
      });

    render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={onChangePassword}
        onChangeEmail={vi.fn()}
      />
    );

    const currentPw = screen.getByLabelText(/^senha atual$/i);
    const newPw = screen.getByLabelText(/^nova senha$/i);
    const confirmPw = screen.getByLabelText(/^confirmar nova senha$/i);

    await user.type(currentPw, 'SenhaErrada1');
    await user.type(newPw, 'NovaSenha123');
    await user.type(confirmPw, 'NovaSenha123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(onChangePassword).toHaveBeenCalledWith('SenhaErrada1', 'NovaSenha123', 'NovaSenha123');
    expect(await screen.findByRole('alert')).toHaveTextContent('Senha atual incorreta.');

    await user.clear(currentPw);
    await user.type(currentPw, 'SenhaCorreta1');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Senha alterada com sucesso.');
    expect(currentPw).toHaveValue('');
    expect(newPw).toHaveValue('');
    expect(confirmPw).toHaveValue('');
  });

  it('switches to email tab, submits email change and clears password field on success', async () => {
    const user = userEvent.setup();
    const onChangeEmail = vi.fn().mockResolvedValue({
      ok: true,
      message:
        'Confirmação enviada. Abra o link enviado para o novo e-mail (e para o e-mail atual, se solicitado) para concluir a troca.',
    });

    render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={vi.fn()}
        onChangeEmail={onChangeEmail}
      />
    );

    await user.click(screen.getByRole('tab', { name: /alterar e-mail/i }));

    const newEmailInput = screen.getByLabelText(/^novo e-mail$/i);
    const currentPwInput = screen.getByLabelText(/^senha atual$/i);

    await user.type(newEmailInput, 'carlos.novo@anglopinda.com.br');
    await user.type(currentPwInput, 'SenhaAtual123');
    await user.click(screen.getByRole('button', { name: /solicitar troca de e-mail/i }));

    expect(onChangeEmail).toHaveBeenCalledWith(
      'SenhaAtual123',
      'carlos.novo@anglopinda.com.br'
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/confirmação enviada/i);
    expect(currentPwInput).toHaveValue('');
  });

  it('resets form fields, active tab, and feedback banners when closed and reopened', async () => {
    const user = userEvent.setup();
    const onChangeEmail = vi.fn().mockResolvedValue({
      ok: false,
      error: 'Senha atual incorreta.',
    });

    const { rerender } = render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={vi.fn()}
        onChangeEmail={onChangeEmail}
      />
    );

    await user.click(screen.getByRole('tab', { name: /alterar e-mail/i }));
    await user.type(screen.getByLabelText(/^novo e-mail$/i), 'novo@anglopinda.com.br');
    await user.type(screen.getByLabelText(/^senha atual$/i), 'SenhaErrada1');
    await user.click(screen.getByRole('button', { name: /solicitar troca de e-mail/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Senha atual incorreta.');

    // Close and reopen modal
    rerender(
      <AccountSettingsModal
        open={false}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={vi.fn()}
        onChangeEmail={onChangeEmail}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={vi.fn()}
        onChangeEmail={onChangeEmail}
      />
    );

    expect(screen.getByRole('tab', { name: /alterar senha/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^senha atual$/i)).toHaveValue('');

    await user.click(screen.getByRole('tab', { name: /alterar e-mail/i }));
    expect(screen.getByLabelText(/^novo e-mail$/i)).toHaveValue('');
    expect(screen.getByLabelText(/^senha atual$/i)).toHaveValue('');
  });

  it('clears feedback banner on tab switch, prevents double-submit, and enforces cooldown lock', async () => {
    const user = userEvent.setup();
    let resolvePending!: (value: { ok: boolean; error?: string; retryAfterSeconds?: number }) => void;
    const onChangePassword = vi.fn(
      () =>
        new Promise<{ ok: boolean; error?: string; retryAfterSeconds?: number }>((resolve) => {
          resolvePending = resolve;
        })
    );

    render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={vi.fn()}
        onChangePassword={onChangePassword}
        onChangeEmail={vi.fn()}
      />
    );

    await user.type(screen.getByLabelText(/^senha atual$/i), 'SenhaErrada1');
    await user.type(screen.getByLabelText(/^nova senha$/i), 'NovaSenha123');
    await user.type(screen.getByLabelText(/^confirmar nova senha$/i), 'NovaSenha123');

    const submitBtn = screen.getByRole('button', { name: /salvar nova senha/i });
    await user.dblClick(submitBtn);

    expect(onChangePassword).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();

    resolvePending({
      ok: false,
      error: 'Muitas tentativas consecutivas.',
      retryAfterSeconds: 15,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas consecutivas.');
    const cooldownBtn = screen.getByRole('button', { name: /aguarde 15s/i });
    expect(cooldownBtn).toBeDisabled();

    // Switching tabs clears alert banner cleanly while cooldown persists
    await user.click(screen.getByRole('tab', { name: /alterar e-mail/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /aguarde 15s/i })).toBeDisabled();
  });

  it('does not steal focus when parent rerenders with a new onClose reference and restores focus on close', async () => {
    const user = userEvent.setup();
    const trigger = document.createElement('button');
    trigger.textContent = 'Abrir Conta';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { rerender } = render(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={() => {}}
        onChangePassword={vi.fn()}
        onChangeEmail={vi.fn()}
      />
    );

    const closeBtn = screen.getByRole('button', { name: /fechar configurações da conta/i });
    expect(document.activeElement).toBe(closeBtn);

    const currentPwInput = screen.getByLabelText(/^senha atual$/i);
    await user.click(currentPwInput);
    expect(document.activeElement).toBe(currentPwInput);

    // Rerender with a brand new inline onClose callback reference
    rerender(
      <AccountSettingsModal
        open={true}
        user={TEST_USER}
        onClose={() => {}}
        onChangePassword={vi.fn()}
        onChangeEmail={vi.fn()}
      />
    );

    expect(document.activeElement).toBe(currentPwInput);

    // Closing restores focus to the trigger button
    rerender(
      <AccountSettingsModal
        open={false}
        user={TEST_USER}
        onClose={() => {}}
        onChangePassword={vi.fn()}
        onChangeEmail={vi.fn()}
      />
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
