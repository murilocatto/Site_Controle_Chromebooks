import React, { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  RefreshCw,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { SyncQueueItem, SyncQueueStatus } from '../features/sync/syncQueue';
import { Modal } from '../shared/components/Modal';
import { formatDateTimeBR } from '../utils/formatters';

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
  'deliver_equipment',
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
    <Modal
      open={open}
      onClose={onClose}
      title="Fila de Sincronização e Conflitos"
      subtitle={
        <span className="tabular-nums">
          {conflictCount} conflito(s), {failedCount} falha(s) e {pendingCount} pendente(s) de envio.
        </span>
      }
      titleId="sync-conflict-modal-title"
      closeLabel="Fechar janela de sincronização"
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98]"
          >
            Fechar
          </button>

          <button
            type="button"
            disabled={!isOnline || syncing || pendingCount === 0}
            onClick={() => void onSyncNow()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2 text-xs font-extrabold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncing ? 'Sincronizando…' : 'Sincronizar pendentes agora'}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {!isOnline && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
            <span>
              Modo offline ativo. Os envios permanecem salvos localmente e serão sincronizados
              quando a conexão retornar.
            </span>
          </div>
        )}

        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm font-medium text-slate-600">
            Nenhuma alteração pendente ou em conflito na fila local.
          </div>
        ) : (
          STATUS_GROUP_META.map((group) => {
            const groupItems = items.filter((item) => item.status === group.status);
            if (groupItems.length === 0) return null;

            return (
              <section key={group.status} className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="text-xs font-bold text-slate-800 tabular-nums">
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
                        className={`rounded-xl border p-4 ${group.cardClasses}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${group.badgeClasses}`}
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
                            <p className="break-words text-sm font-extrabold text-slate-900">
                              {item.summary}
                            </p>
                            <p className="text-xs font-medium text-slate-700 tabular-nums">
                              Registrado em {formatDateTimeBR(item.createdAt)}
                            </p>
                          </div>
                        </div>

                        {item.errorMessage && (
                          <div
                            role="alert"
                            className="mt-3 break-words rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-900"
                          >
                            Motivo do servidor: {item.errorMessage}
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDiscardClick(item.id)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            {isDiscarding
                              ? 'Descartando…'
                              : 'Descartar minha alteração (manter servidor)'}
                          </button>

                          {canRetryWithLatest && (
                            <button
                              type="button"
                              disabled={isBusy || !isOnline}
                              onClick={() => void handleRetryClick(item.id)}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                              />
                              {isRetrying
                                ? 'Reenviando…'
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
    </Modal>
  );
};
