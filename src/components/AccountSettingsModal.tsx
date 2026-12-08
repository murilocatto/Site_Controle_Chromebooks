import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AuthActionResult } from '../features/auth/authService';
import {
  enrollTotpMfa,
  getMfaStatus,
  unenrollTotpMfa,
  verifyTotpMfa,
  type MfaEnrollmentData,
  type MfaStatusSummary,
} from '../features/auth/mfaService';
import { Modal } from '../shared/components/Modal';
import { PasswordInput } from '../shared/components/PasswordInput';
import { getSupabaseClient } from '../shared/lib/supabase';
import { MIN_NEW_PASSWORD_LENGTH, type AuthenticatedStaffUser } from '../shared/schemas/auth';

type AccountTab = 'password' | 'email' | 'mfa';

const TABS: Array<{ id: AccountTab; label: string; tabId: string; panelId: string }> = [
  {
    id: 'password',
    label: 'Alterar senha',
    tabId: 'tab-change-password',
    panelId: 'panel-change-password',
  },
  {
    id: 'email',
    label: 'Alterar e-mail',
    tabId: 'tab-change-email',
    panelId: 'panel-change-email',
  },
  {
    id: 'mfa',
    label: 'Segurança (2FA)',
    tabId: 'tab-mfa-security',
    panelId: 'panel-mfa-security',
  },
];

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
  onMfaChanged?: () => Promise<unknown> | void;
}

export const AccountSettingsModal: React.FC<AccountSettingsModalProps> = ({
  open,
  user,
  onClose,
  onChangePassword,
  onChangeEmail,
  onMfaChanged,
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
      onMfaChanged={onMfaChanged}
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
  onMfaChanged?: () => Promise<unknown> | void;
}

const AccountSettingsDialog: React.FC<AccountSettingsDialogProps> = ({
  user,
  onClose,
  onChangePassword,
  onChangeEmail,
  onMfaChanged,
}) => {
  const [activeTab, setActiveTab] = useState<AccountTab>('password');
  const tabRefs = useRef<Record<AccountTab, HTMLButtonElement | null>>({
    password: null,
    email: null,
    mfa: null,
  });

  // Password tab state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Email tab state
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');

  // MFA tab state
  const [mfaStatus, setMfaStatus] = useState<MfaStatusSummary | null>(null);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [enrollment, setEnrollment] = useState<MfaEnrollmentData | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Shared feedback & throttle state
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const loadMfaState = async () => {
    setMfaLoading(true);
    try {
      const res = await getMfaStatus(getSupabaseClient());
      if (res.ok) {
        setMfaStatus(res.data);
      } else {
        setError(res.error);
      }
    } finally {
      setMfaLoading(false);
    }
  };

  const handleSelectTab = (tab: AccountTab) => {
    setActiveTab(tab);
    setError(null);
    setNotice(null);
    if (tab === 'mfa' && mfaStatus === null) {
      void loadMfaState();
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = TABS[nextIndex].id;
      handleSelectTab(targetTab);
      tabRefs.current[targetTab]?.focus();
    }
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

  const handleStartMfaEnroll = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await enrollTotpMfa(getSupabaseClient());
      if (res.ok) {
        setEnrollment(res.data);
        setTotpCode('');
      } else {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await verifyTotpMfa(getSupabaseClient(), enrollment.factorId, totpCode);
      if (res.ok) {
        setEnrollment(null);
        setTotpCode('');
        setNotice('Autenticação em 2 etapas (TOTP) ativada com sucesso.');
        await loadMfaState();
        await onMfaChanged?.();
      } else {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnenrollMfa = async (factorId: string) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await unenrollTotpMfa(getSupabaseClient(), factorId);
      if (res.ok) {
        setNotice('Fator 2FA removido desta conta.');
        await loadMfaState();
        await onMfaChanged?.();
      } else {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const roleLabel = user.role === 'admin' ? 'Administrador' : 'Operador';
  const isDisabled = submitting || cooldownSeconds > 0;
  const supabaseAvailable = Boolean(getSupabaseClient());

  return (
    <Modal
      open
      onClose={onClose}
      title="Minha Conta"
      titleId="account-settings-title"
      closeLabel="Fechar configurações da conta"
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        {/* Staff identity summary */}
        <div className="rounded-xl border border-slate-200 bg-anglo-ice p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-900">{user.name}</p>
            <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-bold text-anglo-navy">
              {roleLabel}
            </span>
          </div>
          <p className="mt-1 break-all text-xs text-slate-600">{user.email}</p>
        </div>

        {/* WAI-ARIA segmented tab bar with Arrow/Home/End support */}
        <div
          role="tablist"
          aria-label="Opções de segurança da conta"
          className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1"
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={tab.tabId}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={tab.panelId}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => handleSelectTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={`min-h-[44px] rounded-lg px-2 text-xs font-bold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                activeTab === tab.id
                  ? 'bg-anglo-navy text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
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
            id="account-modal-error"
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
            <PasswordInput
              id="account-current-password"
              name="currentPassword"
              label="Senha atual"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              placeholder="Digite sua senha atual"
              minLength={8}
              showLabel="Mostrar senha atual"
              hideLabel="Ocultar senha atual"
            />

            <PasswordInput
              id="account-new-password"
              name="newPassword"
              label="Nova senha"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              placeholder={`Mínimo ${MIN_NEW_PASSWORD_LENGTH} caracteres`}
              minLength={MIN_NEW_PASSWORD_LENGTH}
              showLabel="Mostrar nova senha"
              hideLabel="Ocultar nova senha"
              helperText={`Mínimo de ${MIN_NEW_PASSWORD_LENGTH} caracteres. Ao salvar, outras sessões ativas são encerradas.`}
            />

            <PasswordInput
              id="account-confirm-password"
              name="confirmPassword"
              label="Confirmar nova senha"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              placeholder="Repita a nova senha"
              minLength={MIN_NEW_PASSWORD_LENGTH}
              showLabel="Mostrar confirmação de senha"
              hideLabel="Ocultar confirmação de senha"
            />

            <button
              type="submit"
              disabled={isDisabled}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Salvando senha…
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
                  name="newEmail"
                  type="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  spellCheck={false}
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="novo.email@anglopinda.com.br"
                  className="h-11 w-full rounded-xl border border-slate-400 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                />
              </div>
            </div>

            <PasswordInput
              id="account-email-current-password"
              name="emailCurrentPassword"
              label="Senha atual"
              value={emailCurrentPassword}
              onChange={setEmailCurrentPassword}
              autoComplete="current-password"
              placeholder="Confirme com sua senha atual"
              minLength={8}
              showLabel="Mostrar senha atual"
              hideLabel="Ocultar senha atual"
            />

            <button
              type="submit"
              disabled={isDisabled}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Enviando solicitação…
                </>
              ) : cooldownSeconds > 0 ? (
                <span className="tabular-nums">Aguarde {cooldownSeconds}s</span>
              ) : (
                'Solicitar troca de e-mail'
              )}
            </button>
          </form>
        )}

        {activeTab === 'mfa' && (
          <div
            id="panel-mfa-security"
            role="tabpanel"
            aria-labelledby="tab-mfa-security"
            className="space-y-3.5 text-xs text-slate-700"
          >
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-anglo-primary" aria-hidden="true" />
                Autenticação em 2 etapas (TOTP)
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Recomendada para toda a equipe de TI e obrigatória no padrão-ouro para contas{' '}
                <strong>Administrador</strong>. Compatível com Google Authenticator, 1Password e
                Microsoft Authenticator.
              </p>
            </div>

            {!supabaseAvailable ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                O gerenciamento de 2FA fica disponível quando o sistema está conectado ao Supabase.
              </p>
            ) : mfaLoading ? (
              <p role="status" className="py-4 text-center text-slate-600">
                Verificando fatores 2FA…
              </p>
            ) : enrollment ? (
              <form onSubmit={handleVerifyEnrollment} className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
                <p className="font-bold text-slate-900">
                  1. Escaneie o QR Code no aplicativo autenticador:
                </p>
                {enrollment.qrCodeSvg && (
                  <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-3">
                    <img
                      src={enrollment.qrCodeSvg}
                      alt="QR Code para cadastrar autenticação em 2 etapas"
                      width={180}
                      height={180}
                      className="h-[180px] w-[180px]"
                    />
                  </div>
                )}
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <p className="text-[11px] font-semibold text-slate-600">
                    Ou digite a chave manualmente:
                  </p>
                  <code className="mt-1 block break-all font-mono text-xs font-bold text-anglo-navy">
                    {enrollment.secret}
                  </code>
                </div>
                <div>
                  <label htmlFor="mfa-enroll-code" className="block text-xs font-semibold text-slate-800">
                    2. Código de 6 dígitos gerado pelo aplicativo
                  </label>
                  <div className="relative mt-1.5">
                    <KeyRound
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                      aria-hidden="true"
                    />
                    <input
                      id="mfa-enroll-code"
                      name="enrollTotpCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      spellCheck={false}
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="h-11 w-full rounded-xl border border-slate-400 bg-white pl-9 pr-3 font-mono text-sm tracking-[0.25em] text-slate-900 tabular-nums focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setEnrollment(null);
                      setTotpCode('');
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || totpCode.length !== 6}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-anglo-navy px-3 text-xs font-bold text-white hover:bg-anglo-blue disabled:opacity-50"
                  >
                    {submitting ? 'Ativando…' : 'Confirmar e ativar'}
                  </button>
                </div>
              </form>
            ) : mfaStatus && mfaStatus.verifiedTotpFactors.length > 0 ? (
              <div className="space-y-2.5">
                {mfaStatus.verifiedTotpFactors.map((factor) => (
                  <div
                    key={factor.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-emerald-950">{factor.friendlyName}</p>
                      <p className="text-emerald-800">
                        Ativo ({mfaStatus.currentLevel === 'aal2' ? 'Sessão AAL2' : 'Sessão AAL1'})
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleUnenrollMfa(factor.id)}
                      aria-label={`Remover autenticador ${factor.friendlyName}`}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-rose-300 bg-white px-3 text-xs font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleStartMfaEnroll()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                Ativar autenticador 2FA (TOTP)
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
