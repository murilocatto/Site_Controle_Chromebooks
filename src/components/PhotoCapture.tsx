import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, Video, X } from 'lucide-react';
import { captureVideoFrame, compressImageFile } from '../utils/imageUtils';

interface PhotoCaptureProps {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}

export const PhotoCapture: React.FC<PhotoCaptureProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const cameraRequestSeqRef = useRef(0);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [requestingCamera, setRequestingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stopTracks = (stream: MediaStream | null) => {
    if (!stream) return;
    stream.getTracks().forEach((track) => track.stop());
  };

  const stopStream = () => {
    cameraRequestSeqRef.current += 1;
    stopTracks(streamRef.current);
    streamRef.current = null;
    if (mountedRef.current) {
      setRequestingCamera(false);
      setCameraOpen(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cameraRequestSeqRef.current += 1;
      stopTracks(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  const handleOpenLiveCamera = async () => {
    if (disabled || busy) return;
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      nativeCameraInputRef.current?.click();
      return;
    }

    const requestSeq = ++cameraRequestSeqRef.current;
    stopTracks(streamRef.current);
    streamRef.current = null;
    setRequestingCamera(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });

      if (!mountedRef.current || requestSeq !== cameraRequestSeqRef.current) {
        stopTracks(stream);
        return;
      }

      streamRef.current = stream;
      setRequestingCamera(false);
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (!mountedRef.current || requestSeq !== cameraRequestSeqRef.current) {
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      if (!mountedRef.current || requestSeq !== cameraRequestSeqRef.current) {
        return;
      }
      setRequestingCamera(false);
      setCameraError(
        'Não foi possível abrir a câmera ao vivo. Você pode enviar da galeria ou salvar sem foto.'
      );
    }
  };

  const handleTakeSnapshot = () => {
    if (disabled || !videoRef.current) return;
    try {
      const dataUrl = captureVideoFrame(videoRef.current);
      onChange(dataUrl);
      stopStream();
    } catch {
      setCameraError('Falha ao capturar imagem da câmera. Tente pela galeria ou salve sem foto.');
      stopStream();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;
    cameraRequestSeqRef.current += 1;
    setRequestingCamera(false);
    setBusy(true);
    setCameraError(null);
    try {
      const compressed = await compressImageFile(file);
      if (mountedRef.current) {
        onChange(compressed);
      }
    } catch (err) {
      if (mountedRef.current) {
        setCameraError(
          err instanceof Error ? err.message : 'Erro ao processar a foto selecionada.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
          <Camera className="h-4 w-4 text-ink" aria-hidden="true" />
          Foto na Entrega (opcional, pode salvar sem foto)
        </p>
        {value && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            aria-label="Remover foto"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-signal bg-sunken px-3 py-2 text-xs font-medium text-signal transition hover:bg-sunken disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remover foto
          </button>
        )}
      </div>

      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Selecionar foto da galeria"
        disabled={disabled}
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="Capturar foto pela câmera do dispositivo"
        disabled={disabled}
        onChange={handleFileChange}
        className="hidden"
      />

      {cameraOpen ? (
        <div className="space-y-2 rounded-2xl border border-line bg-black p-3">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="max-h-64 w-full rounded-xl object-cover"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={stopStream}
              aria-label="Cancelar captura da câmera"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-inverse px-4 py-2 text-xs font-semibold text-on-inverse hover:bg-inverse/85 disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Cancelar
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleTakeSnapshot}
              aria-label="Capturar foto da câmera"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-inverse px-4 py-2 text-xs font-semibold text-on-inverse transition-colors duration-150 hover:bg-inverse/85 active:scale-[0.98] disabled:opacity-50"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              Capturar Foto
            </button>
          </div>
        </div>
      ) : requestingCamera ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line-strong bg-sunken p-3"
        >
          <span className="text-xs font-medium text-ink-2">Abrindo câmera…</span>
          <button
            type="button"
            onClick={stopStream}
            aria-label="Cancelar abertura da câmera"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-inverse px-4 py-2 text-xs font-medium text-on-inverse hover:bg-inverse/85"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            Cancelar
          </button>
        </div>
      ) : value ? (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken p-3">
          <img
            src={value}
            alt="Foto capturada na entrega"
            width={96}
            height={96}
            className="h-24 w-24 rounded-lg border border-line object-cover"
          />
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-ink">
              Foto anexada ao registro
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled || busy}
                onClick={handleOpenLiveCamera}
                aria-label="Tirar nova foto com a câmera"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-sunken disabled:opacity-50"
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                Nova foto
              </button>
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => galleryInputRef.current?.click()}
                aria-label="Trocar foto pela galeria"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-sunken disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                Trocar pela galeria
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 rounded-xl border border-dashed border-line bg-sunken p-3">
          <button
            type="button"
            disabled={disabled || busy}
            onClick={handleOpenLiveCamera}
            aria-label="Abrir câmera"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-inverse px-4 py-2.5 text-xs font-medium text-on-inverse transition hover:bg-inverse/85 disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            Abrir Câmera
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => galleryInputRef.current?.click()}
            aria-label="Enviar foto da galeria"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-sunken active:scale-[0.98] disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Processando…' : 'Enviar da Galeria'}
          </button>
        </div>
      )}

      {cameraError && (
        <p
          role="alert"
          className="rounded-lg border border-line bg-sunken px-3 py-2 text-xs text-ink"
        >
          {cameraError}
        </p>
      )}
    </div>
  );
};
