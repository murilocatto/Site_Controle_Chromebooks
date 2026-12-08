import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Keyboard, X } from 'lucide-react';
import { parseScannedCode } from '../utils/formatters';

interface QrScannerModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onDetected: (rawValue: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  title = 'Ler QR Code do Equipamento',
  onClose,
  onDetected,
}) => {
  const regionId = useId().replace(/:/g, '_');
  const titleId = `qr-scanner-title-${regionId}`;
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualFallback, setManualFallback] = useState('');

  useEffect(() => {
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onDetected, onClose]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setErrorMsg(null);
        setManualFallback('');
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      prev?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    handledRef.current = false;

    let cancelled = false;
    let started = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setErrorMsg(null);
        setManualFallback('');
      }
    });
    const html5QrCode = new Html5Qrcode(regionId);
    scannerRef.current = html5QrCode;

    const stopSafely = (instance: Html5Qrcode) => {
      try {
        if (instance.isScanning) {
          void instance
            .stop()
            .then(() => {
              try {
                instance.clear();
              } catch {
                // Ignore clear error if DOM already unmounted
              }
            })
            .catch(() => {});
        }
      } catch {
        // Ignore stop error if scanner already halted
      }
    };

    html5QrCode
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          if (handledRef.current || cancelled) return;
          handledRef.current = true;
          void html5QrCode
            .stop()
            .catch(() => {})
            .finally(() => {
              if (!cancelled) {
                onDetectedRef.current(decodedText);
                onCloseRef.current();
              }
            });
        },
        () => {
          // Quadro sem leitura válida; continua escaneando silenciosamente.
        }
      )
      .then(() => {
        started = true;
        if (cancelled) {
          stopSafely(html5QrCode);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : 'Não foi possível acessar a câmera.';
        setErrorMsg(
          `Câmera indisponível neste dispositivo ou permissão negada (${msg}). Você pode digitar o código abaixo.`
        );
      });

    return () => {
      cancelled = true;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance && started) {
        stopSafely(instance);
      }
    };
  }, [open, regionId]);

  if (!open) return null;

  const handleClose = () => {
    setErrorMsg(null);
    setManualFallback('');
    onClose();
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualFallback.trim();
    if (!trimmed) return;
    const parsed = parseScannedCode(trimmed);
    if (!parsed.valid) {
      setErrorMsg('Código inválido. Use até 40 caracteres alfanuméricos sem símbolos perigosos.');
      return;
    }
    setErrorMsg(null);
    setManualFallback('');
    onDetected(trimmed);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Camera className="h-5 w-5 text-red-400" aria-hidden="true" />
            <h3 id={titleId} className="text-base font-bold">
              {title}
            </h3>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            aria-label="Fechar leitor de QR Code"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            <div id={regionId} className="min-h-[250px] w-full" />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
            >
              {errorMsg}
            </div>
          )}

          <p className="text-center text-xs text-slate-600">
            Aponte a câmera para o QR Code ou código de barras do equipamento.
          </p>

          <form onSubmit={handleManualSubmit} className="border-t border-slate-100 pt-3">
            <label
              htmlFor="qr-manual-code-input"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600"
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              Ou digite o código do equipamento manualmente:
            </label>
            <div className="flex gap-2">
              <input
                id="qr-manual-code-input"
                type="text"
                maxLength={40}
                value={manualFallback}
                onChange={(e) => setManualFallback(e.target.value)}
                placeholder="Digite o código do equipamento"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
              <button
                type="submit"
                className="min-h-[44px] shrink-0 rounded-xl bg-anglo-navy px-4 py-2 text-sm font-semibold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                Usar
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
