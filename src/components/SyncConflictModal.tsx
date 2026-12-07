import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { SyncQueueItem, SyncQueueStatus } from '../features/sync/syncQueue';

export interface SyncConflictModalProps {
  open: boolean;
  items: SyncQueueItem[];
  isOnline: boolean;
  syncing: boolean;
  onClose: () => void;
  onDiscard: (id: string) => void | Promise<void>;
  onRetryWithLatest: (id: string) => void | Promise<void>;
  onSyncNow: () => void | Promise<void>;
}

const RETRYABLE_PAYLOAD_TYPES = new Set<SyncQueueItem['payload']['type']>([
  'update_assignment_details',
  'send_to_maintenance',
  'finish_maintenance',
  'return_equipment',
]);

const STATUS_GROUP_META: Array<{
  status: SyncQueueStatus;
  title: string;
  badgeLabel: string;
  badgeClasses: string;
  cardClasses: string;
}> = [
  {
    status: 'conflict',
    title: 'Conflito de versão',
    badgeLabel: 'Conflito de versão',
    badgeClasses: 'border border-rose-300 bg-rose-100 text-rose-900',
    cardClasses: 'border-rose-300 bg-rose-50/70',
  },
  {
    status: 'failed',
    title: 'Falha',
    badgeLabel: 'Falha',
    badgeClasses: 'border border-rose-300 bg-rose-100 text-rose-900',
    cardClasses: 'border-rose-300 bg-rose-50/70',
  },
  {
    status: 'pending',
    title: 'Pendente de envio',
    badgeLabel: 'Pendente de envio',
    badgeClasses: 'border border-amber-300 bg-amber-100 text-amber-950',
    cardClasses: 'border-amber-300 bg-amber-50/60',
  },
];

function formatQueueTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SyncConflictModal: React.FC<SyncConflictModalProps> = ({
  open,
  items,
  isOnline,
  syncing,
  onClose,
  onDiscard,
  onRetryWithLatest,
  onSyncNow,
}) => {
  const [busyAction, setBusyAction] = useState<{
    id: string;
    kind: 'discard' | 'retry';
  } | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const pendingCount = items.filter((item) => item.status === 'pending').length;
  const conflictCount = items.filter((item) => item.status === 'conflict').length;
  const failedCount = items.filter((item) => item.status === 'failed').length;

  const handleDiscardClick = async (id: string) => {
    if (busyAction) return;
    setBusyAction({ id, kind: 'discard' });
    try {
      await onDiscard(id);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryClick = async (id: string) => {
    if (busyAction) return;
    setBusyAction({ id, kind: 'retry' });
    try {
      await onRetryWithLatest(id);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-3 sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-conflict-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div>
            <h2
              id="sync-conflict-modal-title"
              className="text-base font-extrabold text-white"
            >
              Fila de Sincronização e Conflitos
            </h2>
            <p className="mt-0.5 text-xs text-blue-100">
              {conflictCount} conflito(s), {failedCount} falha(s) e {pendingCount}{' '}
              pendente(s) de envio.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de sincronização"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-blue-100 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {!isOnline && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
              <span>
                Modo offline ativo. Os envios permanecem salvos localmente e serão
                sincronizados quando a conexão retornar.
              </span>
            </div>
          )}

          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm font-medium text-slate-600">
              Nenhuma alteração pendente ou em conflito na fila local.
            </div>
          ) : (
            STATUS_GROUP_META.map((group) => {
              const groupItems = items.filter((item) => item.status === group.status);
              if (groupItems.length === 0) return null;

              return (
                <section key={group.status} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      {group.title} ({groupItems.length})
                    </h3>
                  </div>

                  <div className="space-y-3">
                    {groupItems.map((item) => {
                      const canRetryWithLatest =
                        (item.status === 'conflict' || item.status === 'failed') &&
                        RETRYABLE_PAYLOAD_TYPES.has(item.payload.type);
                      const isBusy = busyAction?.id === item.id || syncing;
                      const isDiscarding =
                        busyAction?.id === item.id && busyAction.kind === 'discard';
                      const isRetrying =
                        busyAction?.id === item.id && busyAction.kind === 'retry';

                      return (
                        <article
                          key={item.id}
                          className={`rounded-2xl border p-4 ${group.cardClasses}`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${group.badgeClasses}`}
                              >
                                {item.status === 'conflict' && (
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {item.status === 'failed' && (
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {item.status === 'pending' && (
                                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {group.badgeLabel}
                              </span>
                              <p className="text-sm font-extrabold text-slate-900">
                                {item.summary}
                              </p>
                              <p className="text-xs font-medium text-slate-700">
                                Registrado em {formatQueueTimestamp(item.createdAt)}
                              </p>
                            </div>
                          </div>

                          {item.errorMessage && (
                            <div className="mt-3 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-900">
                              Motivo do servidor: {item.errorMessage}
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDiscardClick(item.id)}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              {isDiscarding
                                ? 'Descartando...'
                                : 'Descartar minha alteração (manter servidor)'}
                            </button>

                            {canRetryWithLatest && (
                              <button
                                type="button"
                                disabled={isBusy || !isOnline}
                                onClick={() => void handleRetryClick(item.id)}
                                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`}
                                  aria-hidden="true"
                                />
                                {isRetrying
                                  ? 'Reenviando...'
                                  : 'Reenviar com versão atual do servidor'}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100"
          >
            Fechar
          </button>

          <button
            type="button"
            disabled={!isOnline || syncing || pendingCount === 0}
            onClick={() => void onSyncNow()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2 text-xs font-extrabold text-white transition hover:bg-anglo-blue disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncing ? 'Sincronizando...' : 'Sincronizar pendentes agora'}
          </button>
        </div>
      </div>
    </div>
  );
};
