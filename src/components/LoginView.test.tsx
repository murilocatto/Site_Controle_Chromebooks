import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginView } from './LoginView';

describe('LoginView', () => {
  it('never renders hardcoded credentials, demo auto-fill, self-signup buttons, or 001..500 limit copy', () => {
    const { container } = render(<LoginView isConfigured={true} onLogin={vi.fn()} />);

    const renderedText = container.textContent ?? '';
    expect(renderedText).not.toMatch(/001[–-]500|001 a 500|CB-001|CAR-001|004|099/);

    expect(screen.queryByText(/preencher acesso/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/acesso inicial/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/criar conta/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/cadastre-se/i)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /anglo chromecontrol/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /entrar no painel de ti/i })).toBeInTheDocument();
  });

  it('disables submit and shows configuration guidance when Supabase env is missing', () => {
    render(<LoginView isConfigured={false} onLogin={vi.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent(/VITE_SUPABASE_URL/i);
    expect(screen.getByRole('button', { name: /entrar no sistema/i })).toBeDisabled();
  });

  it('displays server error alert and toggles password visibility', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn().mockResolvedValue({
      ok: false,
      error: 'E-mail ou senha inválidos.',
    });

    render(<LoginView isConfigured={true} onLogin={onLogin} />);

    const emailInput = screen.getByLabelText(/e-mail institucional/i);
    const passwordInput = screen.getByLabelText(/^senha$/i);
    expect(passwordInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: /mostrar senha/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.type(emailInput, 'ti@anglopinda.com.br');
    await user.type(passwordInput, 'SenhaIncorreta1');
    await user.click(screen.getByRole('button', { name: /entrar no sistema/i }));

    expect(onLogin).toHaveBeenCalledWith('ti@anglopinda.com.br', 'SenhaIncorreta1');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
  });

  it('switches to forgot password mode, submits reset request and returns to login', async () => {
    const user = userEvent.setup();
    const onRequestPasswordReset = vi.fn().mockResolvedValue({
      ok: true,
      message:
        'Se este e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha em instantes.',
    });

    render(
      <LoginView
        isConfigured={true}
        onLogin={vi.fn()}
        onRequestPasswordReset={onRequestPasswordReset}
      />
    );

    await user.type(screen.getByLabelText(/e-mail institucional/i), 'operador@anglopinda.com.br');
    await user.click(screen.getByRole('button', { name: /esqueci minha senha/i }));

    expect(screen.getByRole('heading', { name: /recuperar senha/i })).toBeInTheDocument();
    const forgotEmailInput = screen.getByLabelText(/e-mail institucional/i);
    expect(forgotEmailInput).toHaveValue('operador@anglopinda.com.br');

    await user.click(screen.getByRole('button', { name: /enviar link de recuperação/i }));

    expect(onRequestPasswordReset).toHaveBeenCalledWith('operador@anglopinda.com.br');
    expect(await screen.findByRole('status')).toHaveTextContent(
      /se este e-mail estiver cadastrado e ativo/i
    );

    await user.click(screen.getByRole('button', { name: /voltar ao login/i }));
    expect(screen.getByRole('heading', { name: /entrar no painel de ti/i })).toBeInTheDocument();
  });

  it('renders recovery mode, submits new password and supports cancel action', async () => {
    const user = userEvent.setup();
    const onCompletePasswordRecovery = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: 'As senhas informadas não coincidem.',
      })
      .mockResolvedValueOnce({
        ok: true,
        message: 'Senha redefinida com sucesso. Entre com sua nova senha.',
      });
    const onCancelRecovery = vi.fn().mockResolvedValue(undefined);

    render(
      <LoginView
        isConfigured={true}
        onLogin={vi.fn()}
        recoveryMode={true}
        onCompletePasswordRecovery={onCompletePasswordRecovery}
        onCancelRecovery={onCancelRecovery}
      />
    );

    expect(screen.getByRole('heading', { name: /definir nova senha/i })).toBeInTheDocument();

    const newPwInput = screen.getByLabelText(/^nova senha$/i);
    const confirmPwInput = screen.getByLabelText(/^confirmar nova senha$/i);

    await user.type(newPwInput, 'NovaSenha123');
    await user.type(confirmPwInput, 'Diferente123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));

    expect(onCompletePasswordRecovery).toHaveBeenCalledWith('NovaSenha123', 'Diferente123');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'As senhas informadas não coincidem.'
    );

    await user.clear(confirmPwInput);
    await user.type(confirmPwInput, 'NovaSenha123');
    await user.click(screen.getByRole('button', { name: /salvar nova senha/i }));
    expect(onCompletePasswordRecovery).toHaveBeenLastCalledWith('NovaSenha123', 'NovaSenha123');

    await user.click(screen.getByRole('button', { name: /cancelar e voltar ao login/i }));
    expect(onCancelRecovery).toHaveBeenCalledTimes(1);
  });

  it('prevents double-submit on login and enforces cooldown button lock', async () => {
    const user = userEvent.setup();
    let resolveLogin!: (value: { ok: boolean; error?: string; retryAfterSeconds?: number }) => void;
    const onLogin = vi.fn(
      () =>
        new Promise<{ ok: boolean; error?: string; retryAfterSeconds?: number }>((resolve) => {
          resolveLogin = resolve;
        })
    );

    render(<LoginView isConfigured={true} onLogin={onLogin} />);

    await user.type(screen.getByLabelText(/e-mail institucional/i), 'ti@anglopinda.com.br');
    await user.type(screen.getByLabelText(/^senha$/i), 'SenhaErrada1');

    const submitBtn = screen.getByRole('button', { name: /entrar no sistema/i });
    await user.dblClick(submitBtn);

    expect(onLogin).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();

    resolveLogin({
      ok: false,
      error: 'E-mail ou senha inválidos. Novo acesso liberado em 15s.',
      retryAfterSeconds: 15,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/liberado em 15s/i);
    expect(screen.getByRole('button', { name: /aguarde 15s/i })).toBeDisabled();
  });

  it('hides initialError/initialNotice outside login mode and clears them when opening forgot password', async () => {
    const user = userEvent.setup();
    const onClearInitialMessages = vi.fn();

    const { rerender } = render(
      <LoginView
        isConfigured={true}
        onLogin={vi.fn()}
        initialError="Link inválido ou já utilizado. Solicite um novo link."
        onClearInitialMessages={onClearInitialMessages}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Link inválido ou já utilizado. Solicite um novo link.'
    );

    await user.click(screen.getByRole('button', { name: /esqueci minha senha/i }));
    expect(onClearInitialMessages).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Recovery mode never shows stale initialNotice
    rerender(
      <LoginView
        isConfigured={true}
        onLogin={vi.fn()}
        recoveryMode={true}
        initialNotice="Aviso antigo"
      />
    );
    expect(screen.queryByText('Aviso antigo')).not.toBeInTheDocument();
  });

  it('does not steal focus on initial render and moves focus to active heading on mode switch', async () => {
    const user = userEvent.setup();
    render(<LoginView isConfigured={true} onLogin={vi.fn()} />);

    const loginHeading = screen.getByRole('heading', { name: /entrar no painel de ti/i });
    expect(document.activeElement).not.toBe(loginHeading);

    await user.click(screen.getByRole('button', { name: /esqueci minha senha/i }));
    const forgotHeading = screen.getByRole('heading', { name: /recuperar senha/i });
    expect(document.activeElement).toBe(forgotHeading);

    await user.click(screen.getByRole('button', { name: /voltar ao login/i }));
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: /entrar no painel de ti/i })
    );
  });
});
