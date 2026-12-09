import React from 'react';
import { useDialogFocus } from './useDialogFocus';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  titleId: string;
  closeLabel?: string;
  focusKey?: string;
  headerVariant?: 'navy' | 'danger' | 'amber' | 'slate';
  maxWidthClass?: string;
  zIndexClass?: string;
  disableClose?: boolean;
  hasChildModalOpen?: boolean;
  closeOnBackdropClick?: boolean;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const HEADER_ACCENT_CLASSES: Record<NonNullable<ModalProps['headerVariant']>, string> = {
  navy: 'border-b border-line bg-surface text-ink',
  danger:
    'border-b border-signal bg-sunken/80 text-signal',
  amber:
    'border-b border-line bg-sunken/80 text-ink',
  slate:
    'border-b border-line bg-sunken text-ink',
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  titleId,
  closeLabel = 'Fechar janela',
  focusKey,
  headerVariant = 'navy',
  maxWidthClass = 'max-w-lg',
  zIndexClass = 'z-50',
  disableClose = false,
  hasChildModalOpen = false,
  closeOnBackdropClick = false,
  headerActions,
  footer,
  children,
}) => {
  const dialogRef = useDialogFocus({ open, onClose, disableClose, hasChildModalOpen, focusKey });

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center bg-black/55 p-0 backdrop-blur-[3px] sm:items-center sm:p-4`}
      onMouseDown={(e) => {
        if (closeOnBackdropClick && !disableClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`flex max-h-[90vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-2xl border border-line bg-surface text-ink shadow-overlay outline-none sm:rounded-xl`}
      >
        <div
          className={`flex items-center justify-between gap-3 px-5 py-3.5 ${HEADER_ACCENT_CLASSES[headerVariant]}`}
        >
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-[15px] font-semibold leading-snug">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-0.5 text-xs text-ink-2">{subtitle}</div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              data-dialog-close
              type="button"
              disabled={disableClose}
              onClick={onClose}
              aria-label={closeLabel}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink active:scale-[0.97] disabled:opacity-40"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>

        {footer && (
          <div className="border-t border-line bg-sunken px-5 py-3 safe-area-bottom">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
