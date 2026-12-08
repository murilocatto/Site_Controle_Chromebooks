import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Database,
  Download,
  FileText,
  HardDrive,
  Laptop,
  LayoutGrid,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { DashboardHome } from './components/DashboardHome';
import { DeleteAssignmentModal } from './components/DeleteAssignmentModal';
import { DeliveryFormView } from './components/DeliveryFormView';
import { EditAssignmentModal } from './components/EditAssignmentModal';
import { EquipmentDetailModal } from './components/EquipmentDetailModal';
import { InventoryView } from './components/InventoryView';
import { ReportsView } from './components/ReportsView';
import { ReturnContractModal } from './components/ReturnContractModal';
import { SyncConflictModal } from './components/SyncConflictModal';
import { ConfirmDialog, type ConfirmDialogState } from './shared/components/ConfirmDialog';
import { Modal } from './shared/components/Modal';
import { PrivacyNoticeModal } from './shared/components/PrivacyNoticeModal';
import { Toast, type ToastMessage, type ToastTone } from './shared/components/Toast';
import { WorkspaceSkeleton } from './shared/components/WorkspaceSkeleton';
import type { AuthenticatedStaffUser } from './shared/schemas/auth';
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

const DIRECT_OPERATOR: AuthenticatedStaffUser = {
  id: 'anglo-ti-direct',
  email: 'ti@anglopinda.com.br',
  name: 'TI Anglo Pinda',
  role: 'admin',
};

export function App() {
  return <Workspace user={DIRECT_OPERATOR} />;
}

interface WorkspaceProps {
  user: AuthenticatedStaffUser;
}

function Workspace({ user }: WorkspaceProps) {
  const store = useAppStore(user);
  const { preference, isDark, setPreference, toggleTheme } = useTheme();
  const [view, setView] = useState<ActiveView>('dashboard');
  const [openDeliveryFormOnMount, setOpenDeliveryFormOnMount] = useState(false);
  const [prefillDeliveryCode, setPrefillDeliveryCode] = useState('');
  const [inventoryPresetFilter, setInventoryPresetFilter] = useState<string>('all');
  const [inventoryPresetSearch, setInventoryPresetSearch] = useState<string>('');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [deletingAssignment, setDeletingAssignment] = useState<Assignment | null>(null);
  const [returningFixedAssignment, setReturningFixedAssignment] =
    useState<Assignment | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [purgingMedia, setPurgingMedia] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const handleCloseEquipmentDetail = useCallback(() => setSelectedEquipmentId(null), []);
  const handleCloseReturnContract = useCallback(() => setReturningFixedAssignment(null), []);

  const conflictCount = store.syncQueue.filter((item) => item.status === 'conflict').length;
  const failedCount = store.syncQueue.filter((item) => item.status === 'failed').length;
  const pendingCount = store.syncQueue.filter((item) => item.status === 'pending').length;
  const prevConflictCountRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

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

  const handleUndo = () => {
    const latest = store.undoStack[0];
    if (!latest) return;
    setConfirmDialog({
      title: 'Desfazer último lançamento',
      description: `Reverter "${latest.description}"?`,
      confirmLabel: 'Desfazer',
      tone: 'warning',
      onConfirm: () => {
        const res = store.undoLastAction();
        if (res.ok) {
          showToast(`Desfeito: ${res.description}`, 'success');
        }
      },
    });
  };

  const handleReturn = async (equipmentId: string, restoreFixed: boolean) => {
    const res = await store.returnReserveAndRestoreFixed(equipmentId, restoreFixed);
    if (res.ok) {
      showToast(
        res.queued
          ? 'Sem conexão: devolução salva na fila offline.'
          : restoreFixed
            ? 'Reserva devolvida e fixo restaurado ao titular.'
            : 'Devolução registrada.',
        res.queued ? 'info' : 'success'
      );
    } else if (res.error) {
      showToast(res.error, 'error');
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
      showToast(
        res.queued
          ? 'Sem conexão: devolução salva na fila offline.'
          : 'Devolução e termo salvos.',
        res.queued ? 'info' : 'success'
      );
    } else if (res.error) {
      showToast(res.error, 'error');
    }
    return res;
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      school: 'Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue',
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
    a.download = `Anglo_Backup_Chromebooks_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exportado.', 'success');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = store.importBackupJson(text);
    if (res.ok) {
      setBackupModalOpen(false);
      showToast('Backup restaurado.', 'success');
    } else {
      showToast(res.error ?? 'Falha ao importar backup.', 'error');
    }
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

  const handleFinishMaintenance = async (eqId: string, returnOwner: boolean) => {
    const res = await store.finishMaintenance(eqId, returnOwner);
    showToast(
      res.ok
        ? res.queued
          ? 'Sem conexão: conclusão salva na fila offline.'
          : 'Manutenção concluída.'
        : res.error ?? 'Erro.',
      res.ok ? (res.queued ? 'info' : 'success') : 'error'
    );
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
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900 dark:bg-[#0B1120] dark:text-slate-100 lg:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:border focus:border-slate-300 focus:bg-white focus:px-3.5 focus:py-2 focus:text-xs focus:font-semibold focus:text-slate-900 focus:shadow-lg dark:focus:border-slate-700 dark:focus:bg-slate-900 dark:focus:text-slate-100"
      >
        Pular para o conteúdo
      </a>

      {/* Barra lateral (Desktop) */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200/90 bg-white dark:border-slate-800/90 dark:bg-[#0D1424] lg:block">
        <div className="sticky top-0 flex h-screen flex-col justify-between">
          <div className="flex flex-col p-4">
            <div className="flex items-center gap-2.5 px-2 pb-4 pt-1">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-anglo-navy text-white shadow-sm dark:bg-blue-600">
                <Laptop className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                  Chromebooks
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">Anglo Pinda</p>
              </div>
            </div>

            {/* Gatilho global da paleta de comandos (Ctrl+K) */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Abrir busca rápida e comandos (Ctrl+K)"
              className="mb-3 flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Busca rápida…</span>
              </span>
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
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
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2.5 text-sm transition-colors duration-150 ${
                      active
                        ? 'bg-slate-100 font-semibold text-slate-950 dark:bg-slate-800/90 dark:text-white'
                        : 'font-medium text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active
                            ? 'text-anglo-navy dark:text-blue-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                          active
                            ? 'bg-white font-semibold text-slate-800 shadow-[0_1px_1px_rgba(15,23,42,0.06)] dark:bg-slate-900 dark:text-slate-200'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-1.5 border-t border-slate-200/90 p-3 dark:border-slate-800/90">
            {/* Seletor de tema (Claro / Sistema / Escuro) */}
            <div
              role="group"
              aria-label="Tema da interface"
              className="mb-1 grid grid-cols-3 rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900/90"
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
                    className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {store.isRemote && !store.isOnline && (
              <div
                role="status"
                className="mb-1 flex items-center gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70"
              >
                <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Sem conexão
              </div>
            )}

            {store.isRemote && store.syncQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-semibold tabular-nums transition-colors duration-150 ${
                  conflictCount > 0 || failedCount > 0
                    ? 'bg-rose-50 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${store.syncing ? 'animate-spin' : ''}`}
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
                className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-emerald-800 transition-colors duration-150 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
              >
                <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                Instalar aplicativo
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
                    : 'Nada para desfazer'
                }
                className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
              >
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                Desfazer último
              </button>
            )}

            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
            >
              <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
              Backup e dados
            </button>

            <button
              type="button"
              onClick={() => setPrivacyModalOpen(true)}
              className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              Privacidade (LGPD)
            </button>
          </div>
        </div>
      </aside>

      {/* Cabeçalho compacto translúcido (Mobile) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/90 bg-white/90 px-4 backdrop-blur-md safe-area-top dark:border-slate-800 dark:bg-[#0D1424]/90 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-anglo-navy text-white dark:bg-blue-600">
            <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
            Chromebooks · Anglo Pinda
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Abrir busca rápida"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          {!store.isRemote && store.undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              aria-label="Desfazer último lançamento"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setBackupModalOpen(true)}
            aria-label="Backup e dados"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Database className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Área Principal */}
      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-8 sm:pt-8 lg:pb-12"
      >
        {store.loadError && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Erro ao sincronizar</p>
                <p className="text-xs text-rose-800 dark:text-rose-200">{store.loadError}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={store.reloadingRemote}
              onClick={() => void store.retryLoadRemote()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${store.reloadingRemote ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {store.reloadingRemote ? 'Recarregando…' : 'Tentar novamente'}
            </button>
          </div>
        )}

        {view === 'dashboard' && (
          <DashboardHome
            kpis={store.kpis}
            equipments={store.equipments}
            assignments={store.assignments}
            history={store.history}
            canDelete={true}
            onNavigate={handleNavigate}
            onReturnReserveAndRestoreFixed={handleReturn}
            onFinishMaintenance={handleFinishMaintenance}
            onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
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
            canDelete={true}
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
            key={`reserve-${openDeliveryFormOnMount ? 'open' : 'closed'}-${prefillDeliveryCode}`}
            mode="reserve"
            initialFormOpen={openDeliveryFormOnMount}
            prefillEquipmentCode={prefillDeliveryCode}
            equipments={store.equipments}
            assignments={store.assignments}
            canDelete={true}
            onDeliver={store.deliverEquipment}
            onReturnEquipment={handleReturn}
            onOpenEquipment={(eq) => setSelectedEquipmentId(eq.id)}
            onEditAssignment={(asg) => setEditingAssignment(asg)}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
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
            onQuickFinishMaintenance={handleFinishMaintenance}
            onBatchCreate={store.batchCreateEquipments}
            onCreateSingle={store.createSingleEquipment}
            onImportEquipments={store.importEquipmentsBatch}
            canDelete={true}
            onDeleteEquipments={async (ids) => {
              const res = await store.deleteEquipments(ids);
              if (res.deleted > 0) {
                showToast(`${res.deleted} item(ns) excluído(s).`, 'success');
              } else if (res.error) {
                showToast(res.error, 'error');
              }
            }}
          />
        )}

        {view === 'reports' && (
          <ReportsView
            equipments={store.equipments}
            assignments={store.assignments}
            history={store.history}
            canDelete={true}
            onDeleteAssignmentPrompt={(asg) => setDeletingAssignment(asg)}
            onDeleteReturnedAssignments={async (ids) => {
              const res = await store.deleteReturnedAssignments(ids);
              if (res.ok) {
                showToast(`${res.deleted} contrato(s) excluído(s).`, 'success');
              } else if (res.error) {
                showToast(res.error, 'error');
              }
              return res;
            }}
          />
        )}
      </main>

      {/* Navegação inferior estilo app nativo (Mobile) */}
      <nav
        aria-label="Navegação inferior"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200/90 bg-white/95 backdrop-blur-md safe-area-bottom dark:border-slate-800 dark:bg-[#0D1424]/95 lg:hidden"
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
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] transition-colors duration-150 ${
                active
                  ? 'font-semibold text-anglo-navy dark:text-blue-400'
                  : 'font-medium text-slate-500 dark:text-slate-400'
              }`}
            >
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
        hasChildModalOpen={Boolean(returningFixedAssignment || editingAssignment || confirmDialog)}
        onClose={handleCloseEquipmentDetail}
        onReturn={handleReturn}
        onSendMaintenance={async (eqId, note) => {
          const res = await store.sendToMaintenance(eqId, note);
          showToast(
            res.ok
              ? res.queued
                ? 'Sem conexão: manutenção salva na fila offline.'
                : 'Enviado para manutenção.'
              : res.error ?? 'Erro.',
            res.ok ? (res.queued ? 'info' : 'success') : 'error'
          );
        }}
        onFinishMaintenance={async (eqId, returnOwner) => {
          const res = await store.finishMaintenance(eqId, returnOwner);
          showToast(
            res.ok
              ? res.queued
                ? 'Sem conexão: conclusão salva na fila offline.'
                : 'Manutenção concluída.'
              : res.error ?? 'Erro.',
            res.ok ? (res.queued ? 'info' : 'success') : 'error'
          );
        }}
        onEditAssignment={(asg) => setEditingAssignment(asg)}
        onUpdateEquipment={async (eqId, payload) => {
          const res = await store.updateEquipmentDetails(eqId, payload);
          if (res.ok) {
            showToast('Equipamento atualizado.', 'success');
          } else if (res.conflict) {
            showToast(res.error ?? 'Conflito de versão ao salvar equipamento.', 'error');
          }
          return res;
        }}
        onDeleteEquipment={async (eqId) => {
          const res = await store.deleteEquipments([eqId]);
          if (res.deleted > 0) {
            showToast('Equipamento excluído.', 'success');
          } else if (res.error) {
            showToast(res.error, 'error');
          }
        }}
        onDeleteAssignment={async (asgId) => {
          const res = await store.deleteAssignment(asgId);
          showToast(
            res.ok
              ? 'Registro excluído e equipamento liberado.'
              : res.error ?? 'Erro ao excluir registro.',
            res.ok ? 'success' : 'error'
          );
        }}
        onAnonymizeAssignment={async (asgId) => {
          const res = await store.anonymizeReturnedAssignment(asgId);
          showToast(
            res.ok ? 'Dados anonimizados.' : res.error ?? 'Erro ao anonimizar.',
            res.ok ? 'success' : 'error'
          );
        }}
        onRequestFixedReturn={(asg) => setReturningFixedAssignment(asg)}
        onExportDeliveryContract={handleExportDeliveryContract}
        onExportReturnContract={handleExportReturnContract}
        canDelete={true}
      />

      {/* Modal Termo de Devolução (Kit Fixo) */}
      <ReturnContractModal
        assignment={returningFixedAssignment}
        equipments={store.equipments}
        onClose={handleCloseReturnContract}
        onConfirmReturn={handleConfirmFixedReturn}
        onDownloadReturnPdf={handleExportReturnContract}
      />

      {/* Modal Excluir Registro / Equipamentos */}
      <DeleteAssignmentModal
        assignment={deletingAssignment}
        canDelete={true}
        onClose={() => setDeletingAssignment(null)}
        onDeleteRecordOnly={async (asgId) => {
          const res = await store.deleteAssignment(asgId);
          showToast(
            res.ok ? 'Registro excluído.' : res.error ?? 'Erro ao excluir.',
            res.ok ? 'success' : 'error'
          );
        }}
        onDeleteEquipments={async (ids) => {
          const res = await store.deleteEquipments(ids);
          if (res.deleted > 0) {
            showToast(`${res.deleted} item(ns) excluído(s).`, 'success');
          } else if (res.error) {
            showToast(res.error, 'error');
          }
        }}
      />

      {/* Modal Editar Cadastro */}
      <EditAssignmentModal
        key={editingAssignment ? `edit-${editingAssignment.id}` : 'edit-none'}
        assignment={editingAssignment}
        onClose={() => setEditingAssignment(null)}
        onSave={async (payload) => {
          const res = await store.updateAssignmentDetails(payload);
          if (res.ok) {
            showToast(
              res.queued ? 'Alteração salva na fila offline.' : 'Cadastro salvo.',
              res.queued ? 'info' : 'success'
            );
          } else if (res.conflict) {
            setEditingAssignment(null);
            showToast(
              res.error ?? 'Conflito de versão: os dados foram recarregados.',
              'error'
            );
          }
          return res;
        }}
      />

      {/* Modal Backup e Dados */}
      <Modal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        title="Backup e dados"
        titleId="backup-lgpd-modal-title"
        closeLabel="Fechar backup"
        maxWidthClass="max-w-md"
        hasChildModalOpen={Boolean(confirmDialog || privacyModalOpen)}
      >
        <div className="space-y-4 text-xs text-slate-600 dark:text-slate-400">
          <p className="leading-relaxed">
            {store.isRemote
              ? 'Os dados são salvos no banco Supabase com histórico de alterações e mídias privadas.'
              : 'Os dados, fotos e assinaturas ficam salvos neste navegador (IndexedDB). Exporte um arquivo JSON de tempos em tempos.'}
          </p>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-anglo-navy px-4 text-xs font-medium text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Exportar backup (.json)
            </button>

            {!store.isRemote && (
              <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
                <Upload className="h-4 w-4" aria-hidden="true" />
                Restaurar backup (.json)
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => setPrivacyModalOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Aviso de privacidade (LGPD)
            </button>
          </div>

          {store.isRemote && (
            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                Retenção de mídias (180 dias)
              </p>
              <button
                type="button"
                disabled={purgingMedia}
                onClick={() => {
                  setConfirmDialog({
                    title: 'Expurgar mídias vencidas',
                    description:
                      'Remover fotos e assinaturas de devoluções com mais de 180 dias?',
                    consequence: 'Os arquivos serão apagados permanentemente do Storage.',
                    confirmLabel: 'Expurgar mídias',
                    tone: 'warning',
                    onConfirm: async () => {
                      setPurgingMedia(true);
                      try {
                        const res = await store.purgeExpiredCustodyMedia();
                        if (res.ok) {
                          const count = res.purgedCount ?? 0;
                          showToast(
                            count > 0
                              ? `${count} arquivo(s) removido(s).`
                              : 'Nenhuma mídia vencida encontrada.',
                            'success'
                          );
                        } else {
                          showToast(res.error ?? 'Erro ao expurgar mídias.', 'error');
                        }
                      } finally {
                        setPurgingMedia(false);
                      }
                    },
                  });
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {purgingMedia ? 'Removendo…' : 'Expurgar mídias expiradas'}
              </button>
            </div>
          )}

          {!store.isRemote && (
            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="mb-2 font-semibold text-slate-800 dark:text-slate-200">Dados locais</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDialog({
                      title: 'Restaurar dados de exemplo',
                      description: 'Substituir os registros locais pelos 20 itens de exemplo?',
                      confirmLabel: 'Restaurar exemplo',
                      tone: 'warning',
                      onConfirm: async () => {
                        await store.resetDemo();
                        setBackupModalOpen(false);
                        showToast('Dados de exemplo restaurados.', 'success');
                      },
                    });
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Restaurar exemplo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDialog({
                      title: 'Apagar todos os dados locais',
                      description: 'Remover todos os equipamentos, entregas e histórico deste navegador?',
                      consequence: 'Faça um backup antes se precisar manter os registros.',
                      confirmLabel: 'Zerar banco local',
                      tone: 'danger',
                      onConfirm: async () => {
                        await store.clearDatabase();
                        setBackupModalOpen(false);
                        showToast('Banco local zerado.', 'success');
                      },
                    });
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
                >
                  Zerar banco local
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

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
          else if (action === 'backup') setBackupModalOpen(true);
        }}
      />

      <PrivacyNoticeModal open={privacyModalOpen} onClose={() => setPrivacyModalOpen(false)} />

      <SyncConflictModal
        open={syncModalOpen}
        items={store.syncQueue}
        isOnline={store.isOnline}
        syncing={store.syncing}
        onClose={() => setSyncModalOpen(false)}
        onDiscard={async (id) => {
          await store.discardSyncItem(id);
          showToast('Alteração local descartada.', 'info');
        }}
        onRetryWithLatest={async (id) => {
          const res = await store.retrySyncItemWithLatestVersion(id);
          if (!res) {
            showToast('Não foi possível reenviar agora.', 'error');
          } else if (res.conflicts > 0) {
            showToast('Novo conflito detectado. Revise na fila.', 'error');
          } else if (res.failed > 0) {
            showToast('O reenvio falhou. Revise o motivo na fila.', 'error');
          } else if (res.synced > 0) {
            showToast('Sincronizado com o servidor.', 'success');
          }
        }}
        onSyncNow={async () => {
          const res = await store.syncNow();
          if (res.conflicts > 0) {
            setSyncModalOpen(true);
            showToast(`${res.conflicts} conflito(s) encontrado(s).`, 'error');
          } else if (res.synced > 0) {
            showToast(`${res.synced} operação(ões) sincronizada(s).`, 'success');
          } else if (res.failed > 0) {
            showToast(`${res.failed} operação(ões) falhou(aram).`, 'error');
          }
        }}
      />

      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
