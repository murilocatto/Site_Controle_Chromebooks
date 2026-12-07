import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  UserCog,
  X,
} from 'lucide-react';
import type { AuthActionResult } from '../features/auth/authService';
import type { AuthenticatedStaffUser } from '../shared/schemas/auth';

type AccountTab = 'password' | 'email';

export interface AccountSettingsModalProps {
  open: boolean;
  user: AuthenticatedStaffUser;
  onClose: () => void;
  onChangePassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  onChangeEmail: (currentPassword: string, newEmail: string) => Promise<AuthActionResult>;
}

interface PasswordInputFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggleVisible: () => void;
  toggleShowLabel: string;
  toggleHideLabel: string;
  autoComplete: string;
  placeholder: string;
  helperText?: string;
}

const PasswordInputField: React.FC<PasswordInputFieldProps> = ({
  id,
  label,
  value,
  onChange,
  visible,
  onToggleVisible,
  toggleShowLabel,
  toggleHideLabel,
  autoComplete,
  placeholder,
  helperText,
}) => (
  <div>
    <label htmlFor={id} className="block text-sm font-semibold text-slate-800">
      {label}
    </label>
    <div className="relative mt-1.5 flex h-11 items-center overflow-hidden rounded-xl border border-slate-500 bg-white focus-within:border-anglo-navy focus-within:ring-2 focus-within:ring-anglo-navy/25">
      <Lock
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
        aria-hidden="true"
      />
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        required
        minLength={8}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-full w-full border-0 bg-transparent pl-10 pr-2 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none"
      />
      <button
        type="button"
        onClick={onToggleVisible}
        aria-label={visible ? toggleHideLabel : toggleShowLabel}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-anglo-navy"
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
    {helperText && <p className="mt-1 text-xs text-slate-600">{helperText}</p>}
  </div>
);

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  open,
  user,
  onClose,
  onChangePassword,
  onChangeEmail,
}) => {
  if (!open) {
    return null;
  }

  return (
    <AccountSettingsDialog
      user={user}
      onClose={onClose}
      onChangePassword={onChangePassword}
      onChangeEmail={onChangeEmail}
    />
  );
};

interface AccountSettingsDialogProps {
  user: AuthenticatedStaffUser;
  onClose: () => void;
  onChangePassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  onChangeEmail: (currentPassword: string, newEmail: string) => Promise<AuthActionResult>;
}

const AccountSettingsDialog: React.FC<AccountSettingsDialogProps> = ({
  user,
  onClose,
  onChangePassword,
  onChangeEmail,
}) => {
  const [activeTab, setActiveTab] = useState<AccountTab>('password');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  // Password tab state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  // Email tab state
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [showEmailCurrentPw, setShowEmailCurrentPw] = useState(false);

  // Shared feedback & throttle state
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      prev?.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleSelectTab = (tab: AccountTab) => {
    setActiveTab(tab);
    setError(null);
    setNotice(null);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await onChangePassword(currentPassword, newPassword, confirmPassword);
      if (res.ok) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setNotice(res.message ?? 'Senha alterada com sucesso.');
      } else {
        setError(res.error ?? 'Não foi possível alterar a senha.');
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

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await onChangeEmail(emailCurrentPassword, newEmail);
      if (res.ok) {
        setEmailCurrentPassword('');
        setNotice(
          res.message ??
            'Confirmação enviada. Abra o link enviado para o novo e-mail (e para o e-mail atual, se solicitado) para concluir a troca.'
        );
      } else {
        setError(res.error ?? 'Não foi possível iniciar a alteração de e-mail.');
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

  const roleLabel = user.role === 'admin' ? 'Administrador' : 'Operador';
  const isDisabled = submitting || cooldownSeconds > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-settings-title"
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <UserCog className="h-5 w-5 shrink-0 text-blue-100" aria-hidden="true" />
            <h2 id="account-settings-title" className="text-base font-extrabold">
              Minha Conta
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações da conta"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-blue-100 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Staff identity summary */}
          <div className="rounded-2xl border border-slate-200 bg-anglo-ice p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900">{user.name}</p>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-bold text-anglo-navy">
                {roleLabel}
              </span>
            </div>
            <p className="mt-1 break-all text-xs text-slate-600">{user.email}</p>
          </div>

          {/* Segmented tab bar */}
          <div
            role="tablist"
            aria-label="Opções de segurança da conta"
            className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1"
          >
            <button
              id="tab-change-password"
              type="button"
              role="tab"
              aria-selected={activeTab === 'password'}
              aria-controls="panel-change-password"
              onClick={() => handleSelectTab('password')}
              className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                activeTab === 'password'
                  ? 'bg-anglo-navy text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              Alterar senha
            </button>
            <button
              id="tab-change-email"
              type="button"
              role="tab"
              aria-selected={activeTab === 'email'}
              aria-controls="panel-change-email"
              onClick={() => handleSelectTab('email')}
              className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                activeTab === 'email'
                  ? 'bg-anglo-navy text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              Alterar e-mail
            </button>
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-950"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-anglo-red" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'password' && (
            <form
              id="panel-change-password"
              role="tabpanel"
              aria-labelledby="tab-change-password"
              onSubmit={handlePasswordSubmit}
              noValidate
              className="space-y-3.5"
            >
              <PasswordInputField
                id="account-current-password"
                label="Senha atual"
                value={currentPassword}
                onChange={setCurrentPassword}
                visible={showCurrentPw}
                onToggleVisible={() => setShowCurrentPw((prev) => !prev)}
                toggleShowLabel="Mostrar senha atual"
                toggleHideLabel="Ocultar senha atual"
                autoComplete="current-password"
                placeholder="Digite sua senha atual"
              />

              <PasswordInputField
                id="account-new-password"
                label="Nova senha"
                value={newPassword}
                onChange={setNewPassword}
                visible={showNewPw}
                onToggleVisible={() => setShowNewPw((prev) => !prev)}
                toggleShowLabel="Mostrar nova senha"
                toggleHideLabel="Ocultar nova senha"
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                helperText="Mínimo de 8 caracteres. Deve ser diferente da senha atual."
              />

              <PasswordInputField
                id="account-confirm-password"
                label="Confirmar nova senha"
                value={confirmPassword}
                onChange={setConfirmPassword}
                visible={showConfirmPw}
                onToggleVisible={() => setShowConfirmPw((prev) => !prev)}
                toggleShowLabel="Mostrar confirmação de senha"
                toggleHideLabel="Ocultar confirmação de senha"
                autoComplete="new-password"
                placeholder="Repita a nova senha"
              />

              <button
                type="submit"
                disabled={isDisabled}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 text-sm font-semibold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Salvando senha...
                  </>
                ) : cooldownSeconds > 0 ? (
                  <span className="tabular-nums">Aguarde {cooldownSeconds}s</span>
                ) : (
                  'Salvar nova senha'
                )}
              </button>
            </form>
          )}

          {activeTab === 'email' && (
            <form
              id="panel-change-email"
              role="tabpanel"
              aria-labelledby="tab-change-email"
              onSubmit={handleEmailSubmit}
              noValidate
              className="space-y-3.5"
            >
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <p>
                  E-mail atual: <strong className="break-all text-slate-900">{user.email}</strong>
                </p>
                <p className="mt-1 leading-relaxed">
                  Um link de confirmação será enviado para o novo endereço. Ao confirmar, seu perfil
                  será sincronizado automaticamente.
                </p>
              </div>

              <div>
                <label htmlFor="account-new-email" className="block text-sm font-semibold text-slate-800">
                  Novo e-mail
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                    aria-hidden="true"
                  />
                  <input
                    id="account-new-email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="novo.email@escola.com.br"
                    className="h-11 w-full rounded-xl border border-slate-500 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-navy focus:outline-none focus:ring-2 focus:ring-anglo-navy/25"
                  />
                </div>
              </div>

              <PasswordInputField
                id="account-email-current-password"
                label="Senha atual"
                value={emailCurrentPassword}
                onChange={setEmailCurrentPassword}
                visible={showEmailCurrentPw}
                onToggleVisible={() => setShowEmailCurrentPw((prev) => !prev)}
                toggleShowLabel="Mostrar senha atual"
                toggleHideLabel="Ocultar senha atual"
                autoComplete="current-password"
                placeholder="Confirme com sua senha atual"
              />

              <button
                type="submit"
                disabled={isDisabled}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 text-sm font-semibold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Enviando solicitação...
                  </>
                ) : cooldownSeconds > 0 ? (
                  <span className="tabular-nums">Aguarde {cooldownSeconds}s</span>
                ) : (
                  'Solicitar troca de e-mail'
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
