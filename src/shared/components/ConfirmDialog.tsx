import React, { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Modal } from './Modal';

export interface ConfirmDialogState {
  title: string;
  description: string;
  consequence?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDialogProps {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ dialog, onClose }) => {
  const [busy, setBusy] = useState(false);

  if (!dialog) return null;

  const tone = dialog.tone ?? 'danger';
  const headerVariant = tone === 'danger' ? 'danger' : tone === 'warning' ? 'amber' : 'navy';
  const confirmClasses =
    tone === 'danger'
      ? 'bg-rose-700 text-white hover:bg-rose-800 focus-visible:outline-rose-700'
      : tone === 'warning'
        ? 'bg-amber-700 text-white hover:bg-amber-800 focus-visible:outline-amber-800'
        : 'bg-[#0B1F3A] text-white hover:bg-[#163A6B] focus-visible:outline-[#0B1F3A] dark:bg-[#2B7CD3] dark:hover:bg-[#3B8CE3]';

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await dialog.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(dialog)}
      onClose={onClose}
      title={dialog.title}
      titleId="confirm-dialog-title"
      closeLabel="Cancelar e fechar confirmação"
      headerVariant={headerVariant}
      maxWidthClass="max-w-md"
      zIndexClass="z-[60]"
      disableClose={busy}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#D3CEC5] bg-white px-4 py-2 text-xs font-medium text-[#161513] transition-colors duration-150 hover:bg-[#FAF8F4] active:scale-[0.98] disabled:opacity-50 dark:border-[#2E3746] dark:bg-[#1C222D] dark:text-[#E5E3DD] dark:hover:bg-[#252D3B]"
          >
            {dialog.cancelLabel ?? 'Cancelar'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-colors duration-150 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${confirmClasses}`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? 'Processando…' : dialog.confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-[#57534E] dark:text-[#9CA3AF]">
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              tone === 'danger'
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                : tone === 'warning'
                  ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                  : 'bg-[#E8F1F8] text-[#0B1F3A] dark:bg-[#38BDF8]/15 dark:text-[#7DD3FC]'
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="leading-relaxed text-[#161513] dark:text-[#F3F1EC]">{dialog.description}</p>
        </div>
        {dialog.consequence && (
          <p className="rounded-lg border border-[#E4DFD6] bg-[#FAF8F4] px-3.5 py-2.5 text-xs leading-relaxed text-[#57534E] dark:border-[#242B37] dark:bg-[#11151C] dark:text-[#9CA3AF]">
            {dialog.consequence}
          </p>
        )}
      </div>
    </Modal>
  );
};
