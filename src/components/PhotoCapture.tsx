import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, Video, X } from 'lucide-react';
import { captureVideoFrame, compressImageFile } from '../utils/imageUtils';

interface PhotoCaptureProps {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}

export const PhotoCapture: React.FC<PhotoCaptureProps> = ({ value, onChange }) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleOpenLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      nativeCameraInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        'Não foi possível abrir a câmera ao vivo. Você pode enviar da galeria ou salvar sem foto.'
      );
    }
  };

  const handleTakeSnapshot = () => {
    if (!videoRef.current) return;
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
    if (!file) return;
    setBusy(true);
    setCameraError(null);
    try {
      const compressed = await compressImageFile(file);
      onChange(compressed);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Erro ao processar a foto selecionada.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
          <Camera className="h-4 w-4 text-anglo-blue" />
          Foto na Entrega (opcional — pode salvar sem foto)
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remover foto
          </button>
        )}
      </div>

      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {cameraOpen ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-950 p-3">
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
              onClick={stopStream}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-600"
            >
              <X className="h-4 w-4" />
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleTakeSnapshot}
              className="inline-flex items-center gap-1.5 rounded-xl bg-anglo-red px-4 py-2 text-xs font-semibold text-white hover:bg-anglo-redHover"
            >
              <Camera className="h-4 w-4" />
              Capturar Foto
            </button>
          </div>
        </div>
      ) : value ? (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <img
            src={value}
            alt="Foto capturada na entrega"
            className="h-24 w-24 rounded-xl border border-slate-200 object-cover"
          />
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-emerald-700">
              Foto anexada ao registro
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleOpenLiveCamera}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Video className="h-3.5 w-3.5" />
                Nova foto
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Trocar pela galeria
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleOpenLiveCamera}
            className="inline-flex items-center gap-2 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-anglo-blue disabled:opacity-50"
          >
            <Camera className="h-4 w-4" />
            Abrir Câmera
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            {busy ? 'Processando...' : 'Enviar da Galeria'}
          </button>
        </div>
      )}

      {cameraError && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {cameraError}
        </p>
      )}
    </div>
  );
};
