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
      ? 'bg-anglo-red text-white hover:bg-anglo-redHover focus-visible:outline-anglo-red'
      : tone === 'warning'
        ? 'bg-amber-700 text-white hover:bg-amber-800 focus-visible:outline-amber-800'
        : 'bg-anglo-navy text-white hover:bg-anglo-blue focus-visible:outline-anglo-navy';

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
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50"
          >
            {dialog.cancelLabel ?? 'Cancelar'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors duration-150 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${confirmClasses}`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? 'Processando…' : dialog.confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              tone === 'danger'
                ? 'bg-rose-50 text-anglo-red'
                : tone === 'warning'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-blue-50 text-anglo-navy'
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="leading-relaxed text-slate-800">{dialog.description}</p>
        </div>
        {dialog.consequence && (
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
            {dialog.consequence}
          </p>
        )}
      </div>
    </Modal>
  );
};
