import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

let openModalCount = 0;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  titleId: string;
  closeLabel?: string;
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
  navy: 'border-b border-[#E4DFD6] bg-white text-[#161513] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#F3F1EC]',
  danger:
    'border-b border-rose-200 bg-rose-50/80 text-rose-950 dark:border-rose-500/30 dark:bg-rose-950/35 dark:text-rose-100',
  amber:
    'border-b border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-100',
  slate:
    'border-b border-[#E4DFD6] bg-[#FAF8F4] text-[#161513] dark:border-[#242B37] dark:bg-[#11151C] dark:text-[#F3F1EC]',
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  titleId,
  closeLabel = 'Fechar janela',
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
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openModalCount += 1;
    const prevOverflow = document.body.style.overflow;
    if (openModalCount === 1) {
      document.body.style.overflow = 'hidden';
    }

    if (closeBtnRef.current) {
      closeBtnRef.current.focus();
    } else {
      dialogRef.current?.focus();
    }

    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = prevOverflow;
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open || hasChildModalOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!disableClose) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => {
        if (el.closest('[hidden], [aria-hidden="true"]')) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });

      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, disableClose, hasChildModalOpen]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center bg-[#0B1F3A]/55 p-0 backdrop-blur-[3px] dark:bg-black/75 sm:items-center sm:p-4`}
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
        className={`flex max-h-[90vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-2xl border border-[#E4DFD6] bg-white text-[#161513] shadow-[0_24px_48px_-12px_rgba(11,31,58,0.24)] outline-none dark:border-[#242B37] dark:bg-[#151921] dark:text-[#F3F1EC] dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] sm:rounded-xl`}
      >
        <div
          className={`flex items-center justify-between gap-3 px-5 py-3.5 ${HEADER_ACCENT_CLASSES[headerVariant]}`}
        >
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-[15px] font-semibold leading-snug">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-0.5 text-xs text-[#57534E] dark:text-[#9CA3AF]">{subtitle}</div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerActions}
            <button
              ref={closeBtnRef}
              type="button"
              disabled={disableClose}
              onClick={onClose}
              aria-label={closeLabel}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#78716C] transition-colors duration-150 hover:bg-[#EDEAE3] hover:text-[#161513] active:scale-[0.97] disabled:opacity-40 dark:text-[#9CA3AF] dark:hover:bg-[#1C222D] dark:hover:text-[#F3F1EC]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>

        {footer && (
          <div className="border-t border-[#E4DFD6] bg-[#FAF8F4] px-5 py-3 safe-area-bottom dark:border-[#242B37] dark:bg-[#11151C]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
