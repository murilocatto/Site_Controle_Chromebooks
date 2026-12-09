import { useEffect, useLayoutEffect, useRef } from 'react';

const dialogs: HTMLElement[] = [];
let originalOverflow = '';

function focusableElements(dialog: HTMLElement) {
  const selector = 'a[href], button, input, select, textarea, [tabindex]';
  return Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.tabIndex < 0 || el.matches(':disabled, input[type="hidden"]')) return false;
    if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

interface DialogFocusOptions {
  open: boolean;
  onClose: () => void;
  disableClose?: boolean;
  hasChildModalOpen?: boolean;
  focusKey?: string;
}

export function useDialogFocus({
  open,
  onClose,
  disableClose,
  hasChildModalOpen,
  focusKey,
}: DialogFocusOptions) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialogs.length === 0) {
      originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogs.push(dialog);
    return () => {
      const wasTop = dialogs.at(-1) === dialog;
      dialogs.splice(dialogs.indexOf(dialog), 1);
      if (dialogs.length === 0) document.body.style.overflow = originalOverflow;
      if (wasTop && trigger?.isConnected) trigger.focus();
    };
  }, [open]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog || dialogs.at(-1) !== dialog) return;
    const target = dialog.querySelector<HTMLElement>('[data-dialog-focus]:not(:disabled)');
    const close = dialog.querySelector<HTMLElement>('[data-dialog-close]:not(:disabled)');
    (target ?? close ?? focusableElements(dialog)[0] ?? dialog).focus();
  }, [open, focusKey]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog || hasChildModalOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (!dialog || dialogs.at(-1) !== dialog || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!disableClose) onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const elements = focusableElements(dialog);
      const first = elements[0];
      const last = elements.at(-1);
      const active = document.activeElement;
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose, disableClose, hasChildModalOpen]);

  return dialogRef;
}
