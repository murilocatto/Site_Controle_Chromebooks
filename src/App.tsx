import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Database,
  Download,
  Laptop,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DashboardHome } from './components/DashboardHome';
import { DeleteAssignmentModal } from './components/DeleteAssignmentModal';
import { DeliveryFormView } from './components/DeliveryFormView';
import { EditAssignmentModal } from './components/EditAssignmentModal';
import { EquipmentDetailModal } from './components/EquipmentDetailModal';
import { InventoryView } from './components/InventoryView';
import { LoginView } from './components/LoginView';
import { ReportsView } from './components/ReportsView';
import { useAuth } from './features/auth/useAuth';
import type { AuthenticatedStaffUser } from './shared/schemas/auth';
import { useAppStore } from './store/useAppStore';
import { ActiveView, Assignment } from './types';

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

  if (!auth.user) {
    return <LoginView isConfigured={auth.isConfigured} onLogin={auth.login} />;
  }

  return (
    <AuthenticatedWorkspace
      key={auth.user.id}
      user={auth.user}
      onLogout={auth.logout}
    />
  );
}

interface AuthenticatedWorkspaceProps {
  user: AuthenticatedStaffUser;
  onLogout: () => Promise<void>;
}

function AuthenticatedWorkspace({ user, onLogout }: AuthenticatedWorkspaceProps) {
  const store = useAppStore(user);
  const [view, setView] = useState<ActiveView>('dashboard');
  const [inventoryPresetFilter, setInventoryPresetFilter] = useState<string>('all');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [deletingAssignment, setDeletingAssignment] = useState<Assignment | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [purgingMedia, setPurgingMedia] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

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
        restoreFixed
          ? 'Reserva devolvida e Chrome Fixo retornado para o titular!'
          : 'Devolução registrada com sucesso.'
      );
    } else if (res.error) {
      showToast(res.error);
    }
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
          <div className="flex items-center gap-3">
            {view !== 'dashboard' ? (
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
                title="Voltar ao Início"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-anglo-red text-white shadow">
                <Laptop className="h-5 w-5" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-extrabold tracking-tight sm:text-base">
                  Colégio Anglo Emílio Ribas
                </h1>
                <span className="hidden rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-100 sm:inline-block">
                  TI Pindamonhangaba
                </span>
              </div>
              <p className="text-[11px] text-blue-200">
                Operador: {user.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-600"
              >
                <Smartphone className="h-3.5 w-3.5" />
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Desfazer último lançamento</span>
                <span className="sm:hidden">Desfazer</span>
              </button>
            )}

            {(!store.isRemote || user.role === 'admin') && (
              <button
                type="button"
                onClick={() => setBackupModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
                title={store.isRemote ? 'Persistência e LGPD' : 'Backup e Configurações'}
              >
                <Database className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {store.isRemote ? 'Backup / LGPD' : 'Backup'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-anglo-red px-3 py-2 text-xs font-bold text-white transition hover:bg-anglo-redHover"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Barra de navegação rápida */}
        <nav className="border-t border-white/10 bg-anglo-blue/50">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 sm:px-6">
            {(
              [
                ['dashboard', 'Painel Inicial'],
                ['fixed', '1. Kits Fixos'],
                ['reserve', '2. Diário / Reserva'],
                ['inventory', '3. Inventário Geral'],
                ['reports', '4. Relatórios'],
              ] as Array<[ActiveView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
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
            mode="fixed"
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

        {view === 'reserve' && (
          <DeliveryFormView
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
          />
        )}
      </main>

      {/* Ficha Detalhada */}
      <EquipmentDetailModal
        equipment={selectedEquipment}
        equipments={store.equipments}
        assignments={store.assignments}
        history={store.history}
        onClose={() => setSelectedEquipmentId(null)}
        onReturn={handleReturn}
        onSendMaintenance={async (eqId, note) => {
          const res = await store.sendToMaintenance(eqId, note);
          showToast(res.ok ? 'Enviado para manutenção.' : res.error ?? 'Erro.');
        }}
        onFinishMaintenance={async (eqId, returnOwner) => {
          const res = await store.finishMaintenance(eqId, returnOwner);
          showToast(res.ok ? 'Manutenção finalizada.' : res.error ?? 'Erro.');
        }}
        onEditAssignment={(asg) => setEditingAssignment(asg)}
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
        canDelete={user.role === 'admin'}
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
            showToast('Cadastro atualizado com sucesso!');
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

      {/* Modal Backup / Dados */}
      {backupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-anglo-navy px-5 py-4 text-white">
              <h3 className="text-base font-extrabold">
                {store.isRemote ? 'Backup / LGPD' : 'Backup e Dados Locais'}
              </h3>
              <button
                type="button"
                onClick={() => setBackupModalOpen(false)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs text-slate-600">
              {store.isRemote ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                  <p className="flex items-center gap-1.5 font-extrabold">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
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
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white hover:bg-anglo-blue"
                  >
                    <Download className="h-4 w-4" />
                    Baixar Backup Completo (.json)
                  </button>
                )}

                {!store.isRemote && user.role === 'admin' && (
                  <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
                    <Upload className="h-4 w-4" />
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
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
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
                      className="flex-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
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
                      className="flex-1 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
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
