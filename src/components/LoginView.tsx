import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AuthActionResult, LoginResult } from '../features/auth/authService';
import { PasswordInput } from '../shared/components/PasswordInput';
import { PrivacyNoticeModal } from '../shared/components/PrivacyNoticeModal';
import { MIN_NEW_PASSWORD_LENGTH } from '../shared/schemas/auth';

type LoginMode = 'login' | 'forgot' | 'recovery' | 'mfa';

interface LoginViewProps {
  isConfigured: boolean;
  onLogin: (email: string, password: string) => Promise<LoginResult>;
  recoveryMode?: boolean;
  mfaChallengeMode?: boolean;
  initialNotice?: string | null;
  initialError?: string | null;
  onClearInitialMessages?: () => void;
  onRequestPasswordReset?: (email: string) => Promise<AuthActionResult>;
  onCompletePasswordRecovery?: (
    newPassword: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  onCancelRecovery?: () => Promise<void>;
  onVerifyMfaChallenge?: (code: string) => Promise<AuthActionResult>;
  onCancelMfa?: () => Promise<void>;
}

export const LoginView: React.FC<LoginViewProps> = ({
  isConfigured,
  onLogin,
  recoveryMode = false,
  mfaChallengeMode = false,
  initialNotice = null,
  initialError = null,
  onClearInitialMessages,
  onRequestPasswordReset,
  onCompletePasswordRecovery,
  onCancelRecovery,
  onVerifyMfaChallenge,
  onCancelMfa,
}) => {
  const [mode, setMode] = useState<LoginMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const effectiveMode: LoginMode = recoveryMode
    ? 'recovery'
    : mfaChallengeMode
      ? 'mfa'
      : mode;

  const modeHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const prevEffectiveModeRef = useRef<LoginMode>(effectiveMode);

  useEffect(() => {
    if (prevEffectiveModeRef.current !== effectiveMode) {
      prevEffectiveModeRef.current = effectiveMode;
      modeHeadingRef.current?.focus();
    }
  }, [effectiveMode]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);
    onClearInitialMessages?.();

    try {
      const res = await onLogin(email, password);
      if (!res.ok) {
        setError(res.error ?? 'Não foi possível autenticar. Tente novamente.');
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setCooldownSeconds(res.retryAfterSeconds);
        }
      }
    } catch {
      setError('Falha de comunicação com o servidor de autenticação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0 || !onRequestPasswordReset) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await onRequestPasswordReset(email);
      if (res.ok) {
        setNotice(
          res.message ??
            'Se este e-mail estiver cadastrado e ativo, você receberá um link para redefinir sua senha em instantes.'
        );
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setCooldownSeconds(res.retryAfterSeconds);
        }
      } else {
        setError(res.error ?? 'Não foi possível solicitar a recuperação de senha.');
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setCooldownSeconds(res.retryAfterSeconds);
        }
      }
    } catch {
      setError('Falha de comunicação com o servidor de autenticação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !onCompletePasswordRecovery) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await onCompletePasswordRecovery(newPassword, confirmPassword);
      if (res.ok) {
        setNewPassword('');
        setConfirmPassword('');
        setMode('login');
      } else {
        setError(res.error ?? 'Não foi possível redefinir a senha.');
      }
    } catch {
      setError('Falha de comunicação com o servidor de autenticação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !onVerifyMfaChallenge) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await onVerifyMfaChallenge(mfaCode);
      if (res.ok) {
        setMfaCode('');
      } else {
        setError(res.error ?? 'Código 2FA inválido.');
      }
    } catch {
      setError('Falha de comunicação com o servidor de autenticação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenForgot = () => {
    setError(null);
    setNotice(null);
    setCooldownSeconds(0);
    onClearInitialMessages?.();
    setMode('forgot');
  };

  const handleBackToLogin = () => {
    setError(null);
    setNotice(null);
    setCooldownSeconds(0);
    setMode('login');
  };

  const handleCancelRecoveryClick = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setNewPassword('');
    setConfirmPassword('');
    try {
      await onCancelRecovery?.();
      setMode('login');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelMfaClick = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setMfaCode('');
    try {
      await onCancelMfa?.();
      setMode('login');
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = error ?? (effectiveMode === 'login' ? initialError : null);
  const activeNotice = notice ?? (effectiveMode === 'login' ? initialNotice : null);
  const isSubmitDisabled = submitting || cooldownSeconds > 0 || !isConfigured;

  return (
    <main className="grid min-h-screen grid-cols-1 bg-anglo-ice lg:grid-cols-12">
      {/* Institutional left column (compact on mobile so login CTA stays above 844px fold) */}
      <section className="flex flex-col justify-between bg-anglo-navy px-5 py-5 text-white safe-area-top sm:px-8 lg:col-span-5 lg:px-12 lg:py-12">
        <div>
          <div className="flex items-center gap-3">
            <svg
              width="32"
              height="32"
              viewBox="0 0 36 36"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0 lg:h-9 lg:w-9"
            >
              <rect width="36" height="36" rx="8" fill="#163A6B" />
              <rect x="7" y="10" width="22" height="14" rx="2" stroke="#FFFFFF" strokeWidth="2" />
              <circle cx="18" cy="17" r="2.6" fill="#7BAA4D" />
              <path d="M4 27H32" stroke="#3280C1" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span className="text-sm font-semibold tracking-tight text-white">
              Anglo Pinda · Colégio Emílio Ribas
            </span>
          </div>

          <h1 className="mt-4 text-2xl font-bold tracking-[-0.015em] text-white sm:text-3xl lg:mt-16 lg:text-4xl">
            Anglo ChromeControl
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[#D7E2F0] lg:mt-4 lg:text-base">
            Controle patrimonial de Chromebooks e carregadores da unidade Anglo Pinda · Colégio
            Emílio Ribas Educação Bilíngue.
          </p>
        </div>

        <dl className="hidden grid-cols-2 gap-6 border-t border-white/15 pt-6 text-xs text-[#D7E2F0] lg:mt-12 lg:grid">
          <div>
            <dt className="font-semibold text-white">Acesso restrito</dt>
            <dd className="mt-1 leading-relaxed">
              Contas institucionais do setor de TI com autorização por papel e suporte a 2FA no
              servidor.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-white">Auditoria e LGPD</dt>
            <dd className="mt-1 leading-relaxed">
              Registros imutáveis no banco e termos em armazenamento privado com URL temporária.
            </dd>
          </div>
        </dl>
      </section>

      {/* Operational login form column */}
      <section className="flex flex-col items-center justify-start px-5 py-6 sm:px-8 lg:col-span-7 lg:justify-center lg:px-16 lg:py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {effectiveMode === 'login' && (
            <>
              <h2
                ref={modeHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold tracking-[-0.015em] text-slate-900 focus:outline-none sm:text-2xl"
              >
                Entrar no painel de TI
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Use seu e-mail institucional cadastrado pelo administrador para continuar.
              </p>
            </>
          )}

          {effectiveMode === 'forgot' && (
            <>
              <h2
                ref={modeHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold tracking-[-0.015em] text-slate-900 focus:outline-none sm:text-2xl"
              >
                Recuperar senha
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Informe seu e-mail institucional para receber o link de redefinição de senha.
              </p>
            </>
          )}

          {effectiveMode === 'recovery' && (
            <>
              <h2
                ref={modeHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold tracking-[-0.015em] text-slate-900 focus:outline-none sm:text-2xl"
              >
                Definir nova senha
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Crie uma nova senha com pelo menos {MIN_NEW_PASSWORD_LENGTH} caracteres. Após
                salvar, faça login novamente.
              </p>
            </>
          )}

          {effectiveMode === 'mfa' && (
            <>
              <h2
                ref={modeHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold tracking-[-0.015em] text-slate-900 focus:outline-none sm:text-2xl"
              >
                Verificação em 2 etapas
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Digite o código de 6 dígitos exibido no seu aplicativo autenticador.
              </p>
            </>
          )}

          {!isConfigured && (
            <div
              role="status"
              className="mt-4 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-semibold">Ambiente de autenticação pendente</p>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
                  Defina <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> e{' '}
                  <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> no{' '}
                  <code className="font-mono">.env</code> local para liberar o login.
                </p>
              </div>
            </div>
          )}

          {activeNotice && (
            <div
              role="status"
              aria-live="polite"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-950"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{activeNotice}</span>
            </div>
          )}

          {activeError && (
            <div
              id="login-form-error"
              role="alert"
              aria-live="assertive"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-anglo-red" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          )}

          {effectiveMode === 'login' && (
            <>
              <form onSubmit={handleLoginSubmit} noValidate className="mt-5 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800">
                    E-mail institucional
                  </label>
                  <div className="relative mt-1.5">
                    <Mail
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      inputMode="email"
                      spellCheck={false}
                      aria-invalid={Boolean(activeError) || undefined}
                      aria-describedby={activeError ? 'login-form-error' : undefined}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@anglopinda.com.br"
                      className="h-11 w-full rounded-xl border border-slate-400 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                    />
                  </div>
                </div>

                <PasswordInput
                  id="login-password"
                  name="password"
                  label="Senha"
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                  placeholder="Digite sua senha"
                  minLength={8}
                  invalid={Boolean(activeError)}
                  describedBy={activeError ? 'login-form-error' : undefined}
                  showLabel="Mostrar senha"
                  hideLabel="Ocultar senha"
                />

                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Validando acesso…
                    </>
                  ) : cooldownSeconds > 0 ? (
                    <span className="tabular-nums">Aguarde {cooldownSeconds}s</span>
                  ) : (
                    'Entrar no sistema'
                  )}
                </button>
              </form>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleOpenForgot}
                    className="inline-flex min-h-[44px] items-center text-sm font-semibold text-anglo-navy underline decoration-anglo-navy/60 underline-offset-4 hover:decoration-anglo-navy focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    Esqueci minha senha
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivacyOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-slate-600 underline decoration-slate-400 underline-offset-4 hover:text-anglo-navy focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Privacidade (LGPD)
                  </button>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Precisa de acesso? Solicite ao administrador de TI da unidade.
                </p>
              </div>
            </>
          )}

          {effectiveMode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} noValidate className="mt-5 space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-sm font-semibold text-slate-800">
                  E-mail institucional
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                    aria-hidden="true"
                  />
                  <input
                    id="forgot-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    spellCheck={false}
                    aria-invalid={Boolean(activeError) || undefined}
                    aria-describedby={activeError ? 'login-form-error' : undefined}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@anglopinda.com.br"
                    className="h-11 w-full rounded-xl border border-slate-400 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitDisabled || !onRequestPasswordReset}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Enviando…
                  </>
                ) : cooldownSeconds > 0 ? (
                  <span className="tabular-nums">Aguarde {cooldownSeconds}s</span>
                ) : (
                  'Enviar link de recuperação'
                )}
              </button>

              <button
                type="button"
                onClick={handleBackToLogin}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Voltar ao login
              </button>
            </form>
          )}

          {effectiveMode === 'recovery' && (
            <form onSubmit={handleRecoverySubmit} noValidate className="mt-5 space-y-4">
              <PasswordInput
                id="recovery-new-password"
                name="newPassword"
                label="Nova senha"
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                placeholder={`Mínimo ${MIN_NEW_PASSWORD_LENGTH} caracteres`}
                minLength={MIN_NEW_PASSWORD_LENGTH}
                invalid={Boolean(activeError)}
                describedBy={activeError ? 'login-form-error' : undefined}
                showLabel="Mostrar nova senha"
                hideLabel="Ocultar nova senha"
              />

              <PasswordInput
                id="recovery-confirm-password"
                name="confirmPassword"
                label="Confirmar nova senha"
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                placeholder="Repita a nova senha"
                minLength={MIN_NEW_PASSWORD_LENGTH}
                invalid={Boolean(activeError)}
                describedBy={activeError ? 'login-form-error' : undefined}
                showLabel="Mostrar confirmação de senha"
                hideLabel="Ocultar confirmação de senha"
              />

              <button
                type="submit"
                disabled={submitting || !isConfigured || !onCompletePasswordRecovery}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Salvando senha…
                  </>
                ) : (
                  'Salvar nova senha'
                )}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCancelRecoveryClick()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
              >
                Cancelar e voltar ao login
              </button>
            </form>
          )}

          {effectiveMode === 'mfa' && (
            <form onSubmit={handleMfaSubmit} noValidate className="mt-5 space-y-4">
              <div>
                <label htmlFor="mfa-totp-code" className="block text-sm font-semibold text-slate-800">
                  Código do autenticador (6 dígitos)
                </label>
                <div className="relative mt-1.5">
                  <KeyRound
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                    aria-hidden="true"
                  />
                  <input
                    id="mfa-totp-code"
                    name="totpCode"
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    spellCheck={false}
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="h-11 w-full rounded-xl border border-slate-400 bg-white pl-10 pr-3.5 font-mono text-base tracking-[0.25em] text-slate-900 placeholder:text-slate-500 tabular-nums focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || mfaCode.length !== 6}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Verificando…
                  </>
                ) : (
                  'Confirmar código'
                )}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCancelMfaClick()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50"
              >
                Cancelar e sair
              </button>
            </form>
          )}
        </div>

        <p className="mt-4 max-w-md text-center text-xs leading-relaxed text-slate-600 lg:hidden">
          Acesso restrito ao setor de TI com auditoria no servidor e termos protegidos por LGPD.
        </p>
      </section>

      <PrivacyNoticeModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </main>
  );
};
