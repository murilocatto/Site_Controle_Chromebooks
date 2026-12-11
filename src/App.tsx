import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  FileText,
  HardDrive,
  Laptop,
  LayoutGrid,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  Smartphone,
  Sun,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { DashboardHome } from './components/DashboardHome';
import { DeliveryFormView } from './components/DeliveryFormView';
import { EditAssignmentModal } from './components/EditAssignmentModal';
import { EquipmentDetailModal } from './components/EquipmentDetailModal';
import { InventoryView } from './components/InventoryView';
import { ReportsView } from './components/ReportsView';
import { ReturnContractModal } from './components/ReturnContractModal';
import { DeviceEnrollView } from './shared/components/DeviceEnrollView';
import { Toast, type ToastMessage, type ToastTone } from './shared/components/Toast';
import { WorkspaceSkeleton } from './shared/components/WorkspaceSkeleton';
import { useTheme, type ThemePreference } from './shared/theme/useTheme';
import { useAppStore } from './store/useAppStore';
import { ActiveView, Assignment, EquipmentStatus, ReturnContractPayload } from './types';
import {
  exportFixedDeliveryContractPdf,
  exportFixedReturnContractPdf,
} from './utils/reports';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const store = useAppStore();
  const { preference, isDark, setPreference, toggleTheme } = useTheme();
  const [view, setView] = useState<ActiveView>('dashboard');
  const [openDeliveryFormOnMount, setOpenDeliveryFormOnMount] = useState(false);
  const [prefillDeliveryCode, setPrefillDeliveryCode] = useState('');
  const [inventoryPresetFilter, setInventoryPresetFilter] = useState<string>('all');
  const [inventoryPresetSearch, setInventoryPresetSearch] = useState<string>('');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [returningFixedAssignment, setReturningFixedAssignment] =
    useState<Assignment | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const handleCloseEquipmentDetail = useCallback(() => setSelectedEquipmentId(null), []);
  const handleCloseReturnContract = useCallback(() => setReturningFixedAssignment(null), []);

  const toastTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((text: string, tone: ToastTone = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = ++toastIdRef.current;
    setToast({ id, text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  if (store.loading) {
    return <WorkspaceSkeleton label="Carregando Chromebooks Anglo Pinda…" />;
  }

  const retryButton = store.loadError && (
    <button
      type="button"
      disabled={store.reloadingRemote}
      onClick={() => void store.retryLoadRemote()}
      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-inverse px-4 text-sm font-semibold text-on-inverse transition-opacity hover:opacity-90 disabled:opacity-50"
    >
      <RefreshCw className="h-4 w-4" aria-hidden="true" />
      {store.reloadingRemote ? 'Carregando…' : 'Tentar novamente'}
    </button>
  );

  if (store.needsEnroll) {
    return <DeviceEnrollView onSubmit={store.enroll} />;
  }

  if (store.loadError && !store.hasLoaded) {
    return (
      <main id="main-content" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-5 px-6 py-12 text-ink">
        <div role="alert" className="space-y-2">
          <AlertTriangle className="h-5 w-5 text-signal" aria-hidden="true" />
          <h1 className="text-2xl font-semibold tracking-tight">
            Não foi possível carregar os registros
          </h1>
          <p className="text-sm text-ink-2">{store.loadError}</p>
        </div>
        {retryButton}
      </main>
    );
  }

  const selectedEquipment = selectedEquipmentId
    ? store.equipments.find((e) => e.id === selectedEquipmentId) ?? null
    : null;

  const handleNavigate = (
    nextView: ActiveView,
    presetFilter?: EquipmentStatus | 'all' | 'new',
    openForm?: boolean,
    prefillCode?: string,
    inventorySearch?: string
  ) => {
    if (nextView === 'inventory') {
      setInventoryPresetFilter(presetFilter && presetFilter !== 'new' ? presetFilter : 'all');
      setInventoryPresetSearch(inventorySearch ?? '');
    }
    setOpenDeliveryFormOnMount(Boolean(openForm || presetFilter === 'new'));
    setPrefillDeliveryCode(prefillCode ?? '');
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveReturn = async (equipmentId: string, restoreFixed: boolean) => {
    const res = await store.returnReserveAndRestoreFixed(equipmentId, restoreFixed);
    if (res.ok) {
      showToast(
        restoreFixed ? 'Reserva devolvida e fixo restaurado ao titular.' : 'Devolução registrada.',
        'success'
      );
    } else if (res.error) {
      showToast(res.error, 'error');
    }
    return res.ok;
  };

  const handleReturn = async (equipmentId: string, restoreFixed: boolean) => {
    await saveReturn(equipmentId, restoreFixed);
  };

  const handleExportDeliveryContract = async (assignment: Assignment) => {
    try {
      await exportFixedDeliveryContractPdf(assignment, {
        equipments: store.equipments,
        assignments: store.assignments,
        history: store.history,
      });
    } catch {
      showToast('Não foi possível gerar o PDF do termo de entrega.', 'error');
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
      showToast('Não foi possível gerar o PDF do termo de devolução.', 'error');
    }
  };

  const handleConfirmFixedReturn = async (
    equipmentId: string,
    contract: ReturnContractPayload
  ) => {
    const res = await store.returnReserveAndRestoreFixed(equipmentId, false, contract);
    if (res.ok) {
      showToast('Devolução e termo registrados.', 'success');
    } else if (res.error) {
      showToast(res.error, 'error');
    }
    return res;
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      showToast('Aplicativo instalado.', 'success');
    }
  };

  const navItems: Array<{
    id: ActiveView;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Resumo', mobileLabel: 'Resumo', icon: LayoutGrid },
    {
      id: 'fixed',
      label: 'Kits fixos',
      mobileLabel: 'Fixos',
      icon: Laptop,
      count: store.kpis.fixedInUse,
    },
    {
      id: 'reserve',
      label: 'Reservas',
      mobileLabel: 'Reservas',
      icon: ArrowLeftRight,
      count: store.kpis.reserveInUse,
    },
    {
      id: 'inventory',
      label: 'Inventário',
      mobileLabel: 'Inventário',
      icon: HardDrive,
      count: store.equipments.length,
    },
    { id: 'reports', label: 'Relatórios', mobileLabel: 'Relatórios', icon: FileText },
  ];

  const sendToMaintenance = async (equipmentId: string, note: string) => {
    const res = await store.sendToMaintenance(equipmentId, note);
    showToast(
      res.ok ? 'Enviado para manutenção.' : res.error ?? 'Não foi possível enviar para manutenção.',
      res.ok ? 'success' : 'error'
    );
    return res.ok;
  };

  const finishMaintenance = async (equipmentId: string, returnOwner: boolean) => {
    const res = await store.finishMaintenance(equipmentId, returnOwner);
    showToast(
      res.ok ? 'Manutenção concluída.' : res.error ?? 'Não foi possível concluir a manutenção.',
      res.ok ? 'success' : 'error'
    );
    return res.ok;
  };

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { value: 'light', label: 'Claro', icon: Sun },
    { value: 'system', label: 'Sistema', icon: Monitor },
    { value: 'dark', label: 'Escuro', icon: Moon },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink lg:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:border focus:border-line focus:bg-surface focus:px-3.5 focus:py-2 focus:text-xs focus:font-medium focus:text-ink focus:shadow-overlay"
      >
        Pular para o conteúdo
      </a>

      {/* Barra lateral: papel neutro; o item ativo é a única folha destacada */}
      <aside className="hidden w-60 shrink-0 border-r border-line bg-rail lg:block">
        <div className="sticky top-0 flex h-screen flex-col justify-between">
          <div className="flex flex-col px-3 pt-5">
            <div className="px-2.5 pb-6">
              <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-ink">
                Chromebooks
              </p>
              <p className="mt-0.5 truncate text-xs text-ink-3">Anglo Pinda · TI</p>
            </div>

            {/* Gatilho global da paleta de comandos (Ctrl+K) */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Abrir busca rápida e comandos (Ctrl+K)"
              className="mb-5 flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink-3 transition-colors duration-150 hover:border-line-strong hover:text-ink"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Buscar</span>
              </span>
              <kbd className="rounded border border-line bg-sunken px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-3">
                Ctrl K
              </kbd>
            </button>

            <nav aria-label="Navegação principal" className="space-y-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleNavigate(item.id)}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-sm transition-colors duration-150 ${
                      active
                        ? 'bg-surface font-medium text-ink ring-1 ring-line'
                        : 'text-ink-2 hover:bg-line/50 hover:text-ink'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-ink' : 'text-ink-3'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className={`num text-xs ${active ? 'text-ink-2' : 'text-ink-3'}`}>
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-0.5 border-t border-line px-3 py-3">
            {/* Seletor de tema (Claro / Sistema / Escuro) */}
            <div
              role="group"
              aria-label="Tema da interface"
              className="mb-2 grid grid-cols-3 rounded-lg bg-line/50 p-0.5"
            >
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = preference === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreference(opt.value)}
                    className={`inline-flex min-h-[32px] items-center justify-center gap-1 rounded-md px-1.5 text-xs transition-colors duration-150 ${
                      active
                        ? 'bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-ink-2 transition-colors duration-150 hover:bg-line/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                Instalar aplicativo
              </button>
            )}

          </div>
        </div>
      </aside>

      {/* Cabeçalho compacto institucional (Mobile) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-canvas/90 px-4 backdrop-blur-md safe-area-top lg:hidden">
        <p className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.02em] text-ink">
          Chromebooks
        </p>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Abrir busca rápida"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink"
          >
            {isDark ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Área Principal */}
      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-8 sm:pt-8 lg:pb-12"
      >
        {store.loadError && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
            <div role="alert" className="flex min-w-0 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-signal" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Não foi possível atualizar os registros</p>
                <p className="text-xs text-ink-2">Tente novamente para consultar o estado atual do inventário.</p>
              </div>
            </div>
            {retryButton}
          </div>
        )}

        {view === 'dashboard' && (
          <DashboardHome
            available={store.kpis.availableChromes}
            equipments={store.equipments}
            assignments={store.assignments}
            history={store.history}
            onBorrow={() => handleNavigate('reserve', undefined, true)}
            onReports={() => handleNavigate('reports')}
            onReturn={saveReturn}
            onFixedReturn={setReturningFixedAssignment}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
          />
        )}

        {view === 'fixed' && (
          <DeliveryFormView
            key={`fixed-${openDeliveryFormOnMount ? 'open' : 'closed'}-${prefillDeliveryCode}`}
            mode="fixed"
            initialFormOpen={openDeliveryFormOnMount}
            prefillEquipmentCode={prefillDeliveryCode}
            equipments={store.equipments}
            assignments={store.assignments}
            onDeliver={store.deliverEquipment}
            onReturnEquipment={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
            onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
            onExportDeliveryContract={handleExportDeliveryContract}
          />
        )}

        {view === 'reserve' && (
          <DeliveryFormView
            key={`reserve-${openDeliveryFormOnMount ? 'open' : 'closed'}-${prefillDeliveryCode}`}
            mode="reserve"
            initialFormOpen={openDeliveryFormOnMount}
            prefillEquipmentCode={prefillDeliveryCode}
            equipments={store.equipments}
            assignments={store.assignments}
            onDeliver={store.deliverEquipment}
            onReturnEquipment={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
          />
        )}

        {view === 'inventory' && (
          <InventoryView
            key={`${inventoryPresetFilter}-${inventoryPresetSearch}`}
            equipments={store.equipments}
            assignments={store.assignments}
            initialFilter={inventoryPresetFilter}
            initialSearch={inventoryPresetSearch}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onQuickDeliver={(mode, code) => handleNavigate(mode, undefined, true, code)}
            onQuickReturn={handleReturn}
            onQuickFinishMaintenance={finishMaintenance}
            onBatchCreate={store.batchCreateEquipments}
            onCreateSingle={store.createSingleEquipment}
            onImportEquipments={store.importEquipmentsBatch}
          />
        )}

        {view === 'reports' && (
          <ReportsView
            equipments={store.equipments}
            assignments={store.assignments}
            history={store.history}
          />
        )}
      </main>

      {/* Navegação inferior estilo app nativo (Mobile) */}
      <nav
        aria-label="Navegação inferior"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-canvas/95 backdrop-blur-md safe-area-bottom lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => handleNavigate(item.id)}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors duration-150 ${
                active ? 'font-semibold text-ink' : 'font-medium text-ink-3 hover:text-ink-2'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-ink"
                />
              )}
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Ficha Detalhada */}
      <EquipmentDetailModal
        key={selectedEquipment ? `eq-${selectedEquipment.id}` : 'eq-none'}
        equipment={selectedEquipment}
        equipments={store.equipments}
        assignments={store.assignments}
        history={store.history}
        hasChildModalOpen={Boolean(returningFixedAssignment || editingAssignment)}
        onClose={handleCloseEquipmentDetail}
        onReturn={saveReturn}
        onSendMaintenance={sendToMaintenance}
        onFinishMaintenance={finishMaintenance}
        onEditAssignment={setEditingAssignment}
        onUpdateEquipment={async (eqId, payload) => {
          const res = await store.updateEquipmentDetails(eqId, payload);
          if (res.ok) {
            showToast('Equipamento atualizado.', 'success');
          }
          return res;
        }}
        onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
        onExportDeliveryContract={handleExportDeliveryContract}
        onExportReturnContract={handleExportReturnContract}
      />

      {/* Modal Termo de Devolução (Kit Fixo) */}
      <ReturnContractModal
        assignment={returningFixedAssignment}
        equipments={store.equipments}
        onClose={handleCloseReturnContract}
        onConfirmReturn={handleConfirmFixedReturn}
        onDownloadReturnPdf={handleExportReturnContract}
      />

      {/* Modal Editar Cadastro */}
      <EditAssignmentModal
        key={editingAssignment ? `edit-${editingAssignment.id}` : 'edit-none'}
        assignment={editingAssignment}
        onClose={() => setEditingAssignment(null)}
        onSave={async (payload) => {
          const res = await store.updateAssignmentDetails(payload);
          if (res.ok) {
            showToast('Cadastro salvo.', 'success');
          }
          return res;
        }}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        equipments={store.equipments}
        assignments={store.assignments}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onSelectEquipment={(eq) => setSelectedEquipmentId(eq.id)}
        onQuickAction={(action) => {
          if (action === 'new_fixed') handleNavigate('fixed', undefined, true);
          else if (action === 'new_reserve') handleNavigate('reserve', undefined, true);
          else if (action === 'inventory') handleNavigate('inventory');
          else if (action === 'reports') handleNavigate('reports');
        }}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
