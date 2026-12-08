import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  const toneClasses =
    toast.tone === 'error'
      ? 'border-rose-200 bg-white text-rose-950 dark:border-rose-500/40 dark:bg-[#151921] dark:text-rose-100'
      : 'border-[#E4DFD6] bg-white text-[#161513] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#F3F1EC]';

  const Icon =
    toast.tone === 'error'
      ? AlertCircle
      : toast.tone === 'success'
        ? CheckCircle2
        : Info;

  const iconColor =
    toast.tone === 'error'
      ? 'text-rose-600 dark:text-rose-400'
      : toast.tone === 'success'
        ? 'text-teal-600 dark:text-teal-400'
        : 'text-[#005490] dark:text-[#38BDF8]';

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={`fixed bottom-20 right-4 z-[70] flex max-w-sm items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-[0_12px_32px_-8px_rgba(11,31,58,0.2)] dark:shadow-[0_16px_40px_-8px_rgba(0,0,0,0.65)] lg:bottom-5 ${toneClasses}`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar notificação"
        className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#78716C] transition-colors duration-150 hover:bg-[#EDEAE3] hover:text-[#161513] dark:text-[#9CA3AF] dark:hover:bg-[#1C222D] dark:hover:text-[#F3F1EC]"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
