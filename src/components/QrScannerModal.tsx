import React, { useEffect, useId, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import { Keyboard } from 'lucide-react';
import { Modal } from '../shared/components/Modal';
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
    handledRef.current = false;

    let cancelled = false;
    let started = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setErrorMsg(null);
        setManualFallback('');
      }
    });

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

    // Dynamically import html5-qrcode only when scanner opens (keeps login & initial bundle lean)
    void import('html5-qrcode')
      .then(({ Html5Qrcode: Html5QrcodeCtor }) => {
        if (cancelled) return;
        const html5QrCode = new Html5QrcodeCtor(regionId);
        scannerRef.current = html5QrCode;

        return html5QrCode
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
          });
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
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      titleId={titleId}
      closeLabel="Fechar leitor de QR Code"
      maxWidthClass="max-w-md"
      zIndexClass="z-[58]"
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-line bg-black">
          <div id={regionId} className="min-h-[250px] w-full" />
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-line bg-sunken p-3 text-xs text-ink"
          >
            {errorMsg}
          </div>
        )}

        <p className="text-center text-xs text-ink-2">
          Aponte a câmera para o QR Code ou código de barras do equipamento.
        </p>

        <form onSubmit={handleManualSubmit} className="border-t border-line pt-3">
          <label
            htmlFor="qr-manual-code-input"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink"
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            Ou digite o código do equipamento manualmente:
          </label>
          <div className="flex gap-2">
            <input
              id="qr-manual-code-input"
              name="manualEquipmentCode"
              type="text"
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              value={manualFallback}
              onChange={(e) => setManualFallback(e.target.value)}
              placeholder="Digite o código do equipamento…"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-line-strong px-3 py-2 text-sm text-ink placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
            />
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-inverse px-4 py-2 text-sm font-semibold text-on-inverse transition-colors duration-150 hover:bg-inverse/85 active:scale-[0.98]"
            >
              Usar
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
