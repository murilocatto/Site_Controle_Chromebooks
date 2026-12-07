import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginView } from './LoginView';

describe('LoginView', () => {
  it('never renders hardcoded credentials or demo auto-fill button', () => {
    render(<LoginView isConfigured={true} onLogin={vi.fn()} />);

    expect(screen.queryByText(/preencher acesso/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/acesso inicial/i)).not.toBeInTheDocument();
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
});
