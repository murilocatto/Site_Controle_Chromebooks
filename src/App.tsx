import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Database,
  Download,
  Laptop,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserCog,
  WifiOff,
  X,
} from 'lucide-react';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { DashboardHome } from './components/DashboardHome';
import { DeleteAssignmentModal } from './components/DeleteAssignmentModal';
import { DeliveryFormView } from './components/DeliveryFormView';
import { EditAssignmentModal } from './components/EditAssignmentModal';
import { EquipmentDetailModal } from './components/EquipmentDetailModal';
import { InventoryView } from './components/InventoryView';
import { LoginView } from './components/LoginView';
import { ReportsView } from './components/ReportsView';
import { ReturnContractModal } from './components/ReturnContractModal';
import { SyncConflictModal } from './components/SyncConflictModal';
import type { AuthActionResult } from './features/auth/authService';
import { useAuth } from './features/auth/useAuth';
import type { AuthenticatedStaffUser } from './shared/schemas/auth';
import { useAppStore } from './store/useAppStore';
import { ActiveView, Assignment, ReturnContractPayload } from './types';
import {
  exportFixedDeliveryContractPdf,
  exportFixedReturnContractPdf,
} from './utils/reports';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const auth = useAuth();

  if (auth.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-anglo-ice">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-anglo-navy border-t-transparent" />
          <p className="mt-3 text-sm font-semibold text-anglo-navy">
            Carregando Anglo ChromeControl...
          </p>
        </div>
      </div>
    );
  }

  if (auth.recoveryMode || !auth.user) {
    return (
      <LoginView
        isConfigured={auth.isConfigured}
        onLogin={auth.login}
        recoveryMode={auth.recoveryMode}
        initialNotice={auth.authNotice}
        initialError={auth.authError}
        onClearInitialMessages={auth.clearAuthMessages}
        onRequestPasswordReset={auth.requestPasswordReset}
        onCompletePasswordRecovery={auth.completePasswordRecovery}
        onCancelRecovery={auth.cancelPasswordRecovery}
      />
    );
  }

  return (
    <AuthenticatedWorkspace
      key={auth.user.id}
      user={auth.user}
      onLogout={auth.logout}
      onChangePassword={auth.changePassword}
      onChangeEmail={auth.changeEmail}
    />
  );
}

interface AuthenticatedWorkspaceProps {
  user: AuthenticatedStaffUser;
  onLogout: () => Promise<void>;
  onChangePassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  onChangeEmail: (currentPassword: string, newEmail: string) => Promise<AuthActionResult>;
}

function AuthenticatedWorkspace({
  user,
  onLogout,
  onChangePassword,
  onChangeEmail,
}: AuthenticatedWorkspaceProps) {
  const store = useAppStore(user);
  const [view, setView] = useState<ActiveView>('dashboard');
  const [inventoryPresetFilter, setInventoryPresetFilter] = useState<string>('all');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [deletingAssignment, setDeletingAssignment] = useState<Assignment | null>(null);
  const [returningFixedAssignment, setReturningFixedAssignment] =
    useState<Assignment | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [purgingMedia, setPurgingMedia] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const handleCloseAccountModal = useCallback(() => setAccountModalOpen(false), []);
  const handleCloseEquipmentDetail = useCallback(() => setSelectedEquipmentId(null), []);
  const handleCloseReturnContract = useCallback(() => setReturningFixedAssignment(null), []);

  const conflictCount = store.syncQueue.filter((item) => item.status === 'conflict').length;
  const failedCount = store.syncQueue.filter((item) => item.status === 'failed').length;
  const pendingCount = store.syncQueue.filter((item) => item.status === 'pending').length;
  const prevConflictCountRef = useRef(0);
  const backupCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (conflictCount > prevConflictCountRef.current) {
      setSyncModalOpen(true);
    }
    prevConflictCountRef.current = conflictCount;
  }, [conflictCount]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    if (!backupModalOpen) return;
    backupCloseBtnRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBackupModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [backupModalOpen]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  if (store.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-anglo-ice">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-anglo-navy border-t-transparent" />
          <p className="mt-3 text-sm font-semibold text-anglo-navy">
            Carregando Anglo ChromeControl...
          </p>
        </div>
      </div>
    );
  }

  const selectedEquipment = selectedEquipmentId
    ? store.equipments.find((e) => e.id === selectedEquipmentId) ?? null
    : null;

  const handleNavigate = (nextView: ActiveView, presetFilter?: string) => {
    if (nextView === 'inventory') {
      setInventoryPresetFilter(presetFilter ?? 'all');
    }
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUndo = () => {
    const latest = store.undoStack[0];
    if (!latest) return;
    if (
      !window.confirm(
        `Desfazer o último lançamento?\n\n"${latest.description}"`
      )
    ) {
      return;
    }
    const res = store.undoLastAction();
    if (res.ok) {
      showToast(`Desfeito: ${res.description}`);
    }
  };

  const handleReturn = async (equipmentId: string, restoreFixed: boolean) => {
    const res = await store.returnReserveAndRestoreFixed(equipmentId, restoreFixed);
    if (res.ok) {
      showToast(
        res.queued
          ? 'Sem conexão: devolução salva na fila offline para envio automático.'
          : restoreFixed
            ? 'Reserva devolvida e Chrome Fixo retornado para o titular!'
            : 'Devolução registrada com sucesso.'
      );
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleExportDeliveryContract = async (assignment: Assignment) => {
    try {
      await exportFixedDeliveryContractPdf(assignment, {
        equipments: store.equipments,
        assignments: store.assignments,
        history: store.history,
      });
    } catch {
      showToast('Não foi possível gerar o PDF do Termo de Entrega.');
    }
  };

  const handleExportReturnContract = async (assignment: Assignment) => {
    try {
      await exportFixedReturnContractPdf(assignment, {
        equipments: store.equipments,
        assignments: store.assignments,
        history: store.history,
      });
    } catch {
      showToast('Não foi possível gerar o PDF do Termo de Devolução.');
    }
  };

  const handleConfirmFixedReturn = async (
    equipmentId: string,
    contract: ReturnContractPayload
  ) => {
    const res = await store.returnReserveAndRestoreFixed(equipmentId, false, contract);
    if (res.ok) {
      showToast(
        res.queued
          ? 'Sem conexão: devolução e termo salvos na fila offline.'
          : 'Devolução e Termo registrados com sucesso.'
      );
    } else if (res.error) {
      showToast(res.error);
    }
    return res;
  };

  const handleExportBackup = () => {
    if (user.role !== 'admin') return;
    const payload = {
      exportedAt: new Date().toISOString(),
      school: 'Colégio Anglo Emílio Ribas - Anglo Pindamonhangaba',
      equipments: store.equipments,
      assignments: store.assignments,
      history: store.history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Anglo_Backup_TI_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = store.importBackupJson(text);
    if (res.ok) {
      setBackupModalOpen(false);
      showToast('Backup restaurado com sucesso!');
    } else {
      showToast(res.error ?? 'Falha ao importar backup.');
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      showToast('Aplicativo instalado!');
    }
  };

  return (
    <div className="min-h-screen bg-anglo-ice pb-12">
      {/* Cabeçalho Institucional */}
      <header className="sticky top-0 z-30 border-b border-slate-800/10 bg-anglo-navy text-white shadow-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {view !== 'dashboard' ? (
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                aria-label="Voltar ao Início"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                title="Voltar ao Início"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-anglo-red text-white shadow">
                <Laptop className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-extrabold tracking-tight sm:text-base">
                  Colégio Anglo Emílio Ribas
                </h1>
                <span className="hidden rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-100 sm:inline-block">
                  TI Pindamonhangaba
                </span>
              </div>
              <p className="truncate text-[11px] text-blue-200">
                Operador: {user.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {store.isRemote && !store.isOnline && (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-950"
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline
              </span>
            )}

            {store.isRemote && store.syncQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                  conflictCount > 0 || failedCount > 0
                    ? 'border-rose-300 bg-rose-100 text-rose-950 hover:bg-rose-200'
                    : 'border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200'
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${store.syncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {conflictCount > 0
                  ? `${conflictCount} conflito(s)`
                  : failedCount > 0
                    ? `${failedCount} falha(s)`
                    : `${pendingCount} pendente(s)`}
              </button>
            )}

            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-800"
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                Instalar App
              </button>
            )}

            {!store.isRemote && (
              <button
                type="button"
                disabled={store.undoStack.length === 0}
                onClick={handleUndo}
                title={
                  store.undoStack[0]
                    ? `Desfazer: ${store.undoStack[0].description}`
                    : 'Nenhuma ação recente para desfazer'
                }
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Desfazer último lançamento</span>
                <span className="sm:hidden">Desfazer</span>
              </button>
            )}

            {(!store.isRemote || user.role === 'admin') && (
              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                aria-label={store.isRemote ? 'Backup e LGPD' : 'Backup e Configurações'}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                title={store.isRemote ? 'Persistência e LGPD' : 'Backup e Configurações'}
              >
                <Database className="h-4 w-4" aria-hidden="true" />
                <span className="hidden md:inline">
                  {store.isRemote ? 'Backup / LGPD' : 'Backup'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              aria-label="Minha Conta"
              title="Minha Conta"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <UserCog className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Minha Conta</span>
            </button>

            <button
              type="button"
              onClick={() => void onLogout()}
              aria-label="Sair"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-anglo-red px-3 py-2 text-xs font-bold text-white transition hover:bg-anglo-redHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Barra de navegação rápida */}
        <nav aria-label="Navegação principal" className="relative border-t border-white/10 bg-anglo-blue/50">
          <div className="mx-auto flex max-w-7xl gap-1.5 overflow-x-auto px-4 py-1.5 sm:px-6">
            {(
              [
                ['dashboard', 'Painel Inicial'],
                ['fixed', 'Kits Fixos'],
                ['reserve', 'Diário / Reserva'],
                ['inventory', 'Inventário Geral'],
                ['reports', 'Relatórios'],
              ] as Array<[ActiveView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={view === id ? 'page' : undefined}
                onClick={() => handleNavigate(id)}
                className={`inline-flex min-h-[44px] shrink-0 items-center rounded-xl px-3.5 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  view === id
                    ? 'bg-white text-anglo-navy shadow-sm'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      {/* Conteúdo Principal */}
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {store.loadError && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5 text-sm text-rose-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
              <div>
                <p className="font-extrabold">Falha ao sincronizar com o servidor</p>
                <p className="text-xs font-medium text-rose-900">{store.loadError}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={store.reloadingRemote}
              onClick={() => void store.retryLoadRemote()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-900 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${store.reloadingRemote ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {store.reloadingRemote ? 'Recarregando...' : 'Recarregar dados'}
            </button>
          </div>
        )}
        {view === 'dashboard' && (
          <DashboardHome
            kpis={store.kpis}
            equipments={store.equipments}
            assignments={store.assignments}
            canDelete={user.role === 'admin'}
            onNavigate={handleNavigate}
            onReturnReserveAndRestoreFixed={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
          />
        )}

        {view === 'fixed' && (
          <DeliveryFormView
            key="fixed"
            mode="fixed"
            equipments={store.equipments}
            assignments={store.assignments}
            canDelete={user.role === 'admin'}
            onDeliver={store.deliverEquipment}
            onReturnEquipment={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
            onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
            onExportDeliveryContract={handleExportDeliveryContract}
          />
        )}

        {view === 'reserve' && (
          <DeliveryFormView
            key="reserve"
            mode="reserve"
            equipments={store.equipments}
            assignments={store.assignments}
            canDelete={user.role === 'admin'}
            onDeliver={store.deliverEquipment}
            onReturnEquipment={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
          />
        )}

        {view === 'inventory' && (
          <InventoryView
            key={inventoryPresetFilter}
            equipments={store.equipments}
            assignments={store.assignments}
            initialFilter={inventoryPresetFilter}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onBatchCreate={store.batchCreateEquipments}
            onCreateSingle={store.createSingleEquipment}
            onImportEquipments={store.importEquipmentsBatch}
            canDelete={user.role === 'admin'}
            onDeleteEquipments={async (ids) => {
              const res = await store.deleteEquipments(ids);
              if (res.deleted > 0) {
                showToast(`${res.deleted} equipamento(s) excluído(s).`);
              } else if (res.error) {
                showToast(res.error);
              }
            }}
          />
        )}

        {view === 'reports' && (
          <ReportsView
            equipments={store.equipments}
            assignments={store.assignments}
            history={store.history}
            canDelete={user.role === 'admin'}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
            onDeleteReturnedAssignments={async (ids) => {
              const res = await store.deleteReturnedAssignments(ids);
              if (res.ok) {
                showToast(`${res.deleted} contrato(s) devolvido(s) excluído(s).`);
              } else if (res.error) {
                showToast(res.error);
              }
              return res;
            }}
          />
        )}
      </main>

      {/* Ficha Detalhada */}
      <EquipmentDetailModal
        key={selectedEquipment?.id ?? 'none'}
        equipment={selectedEquipment}
        equipments={store.equipments}
        assignments={store.assignments}
        history={store.history}
        hasChildModalOpen={Boolean(returningFixedAssignment || editingAssignment)}
        onClose={handleCloseEquipmentDetail}
        onReturn={handleReturn}
        onSendMaintenance={async (eqId, note) => {
          const res = await store.sendToMaintenance(eqId, note);
          showToast(
            res.ok
              ? res.queued
                ? 'Sem conexão: envio para manutenção salvo na fila offline.'
                : 'Enviado para manutenção.'
              : res.error ?? 'Erro.'
          );
        }}
        onFinishMaintenance={async (eqId, returnOwner) => {
          const res = await store.finishMaintenance(eqId, returnOwner);
          showToast(
            res.ok
              ? res.queued
                ? 'Sem conexão: conclusão de manutenção salva na fila offline.'
                : 'Manutenção finalizada.'
              : res.error ?? 'Erro.'
          );
        }}
        onEditAssignment={(asg) => setEditingAssignment(asg)}
        onUpdateEquipment={async (eqId, payload) => {
          const res = await store.updateEquipmentDetails(eqId, payload);
          if (res.ok) {
            showToast('Dados do equipamento atualizados com sucesso!');
          } else if (res.conflict) {
            showToast(
              res.error ??
                'Conflito de versão: outro operador alterou o equipamento e os dados foram atualizados.'
            );
          }
          return res;
        }}
        onDeleteEquipment={async (eqId) => {
          const res = await store.deleteEquipments([eqId]);
          if (res.deleted > 0) {
            showToast('Equipamento excluído do inventário.');
          } else if (res.error) {
            showToast(res.error);
          }
        }}
        onDeleteAssignment={async (asgId) => {
          const res = await store.deleteAssignment(asgId);
          showToast(
            res.ok
              ? 'Registro excluído e equipamento liberado.'
              : res.error ?? 'Erro ao excluir registro.'
          );
        }}
        onAnonymizeAssignment={async (asgId) => {
          const res = await store.anonymizeReturnedAssignment(asgId);
          showToast(
            res.ok
              ? 'Dados pessoais anonimizados conforme LGPD.'
              : res.error ?? 'Erro ao anonimizar registro.'
          );
        }}
        onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
        onExportDeliveryContract={handleExportDeliveryContract}
        onExportReturnContract={handleExportReturnContract}
        canDelete={user.role === 'admin'}
      />

      {/* Modal Termo de Devolução (Kit Fixo) */}
      <ReturnContractModal
        assignment={returningFixedAssignment}
        equipments={store.equipments}
        onClose={handleCloseReturnContract}
        onConfirmReturn={handleConfirmFixedReturn}
        onDownloadReturnPdf={handleExportReturnContract}
      />

      {/* Modal Escolher o que Excluir (registro, Chromebook e/ou carregador) */}
      <DeleteAssignmentModal
        assignment={deletingAssignment}
        canDelete={user.role === 'admin'}
        onClose={() => setDeletingAssignment(null)}
        onDeleteRecordOnly={async (asgId) => {
          const res = await store.deleteAssignment(asgId);
          showToast(
            res.ok
              ? 'Registro excluído e equipamentos liberados.'
              : res.error ?? 'Erro ao excluir.'
          );
        }}
        onDeleteEquipments={async (ids) => {
          const res = await store.deleteEquipments(ids);
          if (res.deleted > 0) {
            showToast(`${res.deleted} item(ns) excluído(s) do inventário.`);
          } else if (res.error) {
            showToast(res.error);
          }
        }}
      />

      {/* Modal Editar / Completar Cadastro */}
      <EditAssignmentModal
        key={editingAssignment?.id ?? 'none'}
        assignment={editingAssignment}
        onClose={() => setEditingAssignment(null)}
        onSave={async (payload) => {
          const res = await store.updateAssignmentDetails(payload);
          if (res.ok) {
            showToast(
              res.queued
                ? 'Sem conexão: alteração salva na fila offline para envio automático.'
                : 'Cadastro atualizado com sucesso!'
            );
          } else if (res.conflict) {
            setEditingAssignment(null);
            showToast(
              res.error ??
                'Conflito de versão: outro operador alterou o registro e os dados foram atualizados. Abra novamente para editar.'
            );
          }
          return res;
        }}
      />

      {/* Modal Minha Conta */}
      <AccountSettingsModal
        open={accountModalOpen}
        user={user}
        onClose={handleCloseAccountModal}
        onChangePassword={onChangePassword}
        onChangeEmail={onChangeEmail}
      />

      {/* Modal Backup / Dados */}
      {backupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-lgpd-modal-title"
            className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between bg-anglo-navy px-5 py-4 text-white">
              <h3 id="backup-lgpd-modal-title" className="text-base font-extrabold">
                {store.isRemote ? 'Backup / LGPD' : 'Backup e Dados Locais'}
              </h3>
              <button
                ref={backupCloseBtnRef}
                type="button"
                onClick={() => setBackupModalOpen(false)}
                aria-label="Fechar modal de backup"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-blue-100 hover:bg-white/15 hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs text-slate-600">
              {store.isRemote ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                  <p className="flex items-center gap-1.5 font-extrabold">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    Persistência segura ativa no Supabase
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-emerald-800">
                    Equipamentos, entregas, mídias privadas (URLs assinadas de 60s) e
                    histórico de auditoria são armazenados com controle de versão e
                    auditoria imutável no servidor.
                  </p>
                </div>
              ) : (
                <p>
                  Os dados (incluindo fotos e assinaturas) são salvos automaticamente no
                  navegador via <strong>IndexedDB</strong>. Faça um backup JSON periódico
                  para segurança.
                </p>
              )}

              <div className="flex flex-col gap-2">
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white hover:bg-anglo-blue"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Baixar Backup Completo (.json)
                  </button>
                )}

                {!store.isRemote && user.role === 'admin' && (
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50">
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Restaurar Backup (.json)
                    <input
                      type="file"
                      accept="application/json"
                      onChange={handleImportBackup}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {store.isRemote && user.role === 'admin' && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 font-bold text-slate-700">
                    Conformidade LGPD (Retenção de Mídias)
                  </p>
                  <button
                    type="button"
                    disabled={purgingMedia}
                    onClick={async () => {
                      if (
                        !window.confirm(
                          'Expurgar fotos e assinaturas de devoluções com retenção vencida (180 dias)?'
                        )
                      ) {
                        return;
                      }
                      setPurgingMedia(true);
                      try {
                        const res = await store.purgeExpiredCustodyMedia();
                        if (res.ok) {
                          const count = res.purgedCount ?? 0;
                          showToast(
                            count > 0
                              ? `${count} arquivo(s) de mídia expirado(s) removido(s).`
                              : 'Nenhuma mídia expirada encontrada para expurgo.'
                          );
                        } else {
                          showToast(res.error ?? 'Erro ao expurgar mídias expiradas.');
                        }
                      } finally {
                        setPurgingMedia(false);
                      }
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {purgingMedia
                      ? 'Expurgando mídias...'
                      : 'Expurgar Mídias Expiradas (LGPD 180 dias)'}
                  </button>
                </div>
              )}

              {!store.isRemote && user.role === 'admin' && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 font-bold text-slate-700">Ambiente de Testes / Início Limpo</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          window.confirm(
                            'Restaurar os 20 Chromebooks e 20 carregadores de demonstração?'
                          )
                        ) {
                          await store.resetDemo();
                          setBackupModalOpen(false);
                          showToast('Dados de demonstração restaurados.');
                        }
                      }}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100"
                    >
                      Restaurar Demo
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          window.confirm(
                            'ATENÇÃO: Isso apagará todos os registros locais para começar do zero. Confirmar?'
                          )
                        ) {
                          await store.clearDatabase();
                          setBackupModalOpen(false);
                          showToast('Banco local zerado.');
                        }
                      }}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100"
                    >
                      Zerar Tudo
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Sincronização Offline e Resolução de Conflitos */}
      <SyncConflictModal
        open={syncModalOpen}
        items={store.syncQueue}
        isOnline={store.isOnline}
        syncing={store.syncing}
        onClose={() => setSyncModalOpen(false)}
        onDiscard={async (id) => {
          await store.discardSyncItem(id);
          showToast('Alteração local descartada. Versão do servidor mantida.');
        }}
        onRetryWithLatest={async (id) => {
          const res = await store.retrySyncItemWithLatestVersion(id);
          if (!res) {
            showToast('Não foi possível reenviar agora. Verifique a conexão e tente novamente.');
          } else if (res.conflicts > 0) {
            showToast('Novo conflito detectado ao reenviar. Revise os detalhes na fila.');
          } else if (res.failed > 0) {
            showToast('O reenvio falhou no servidor. Revise o motivo exibido na fila.');
          } else if (res.synced > 0) {
            showToast('Alteração reenviada e sincronizada com o servidor.');
          }
        }}
        onSyncNow={async () => {
          const res = await store.syncNow();
          if (res.conflicts > 0) {
            setSyncModalOpen(true);
            showToast(`${res.conflicts} conflito(s) detectado(s). Revise antes de prosseguir.`);
          } else if (res.synced > 0) {
            showToast(`${res.synced} operação(ões) sincronizada(s) com o servidor.`);
          } else if (res.failed > 0) {
            showToast(`${res.failed} operação(ões) falhou(aram) na sincronização.`);
          }
        }}
      />

      {/* Toast de feedback */}
      {toastMsg && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;
