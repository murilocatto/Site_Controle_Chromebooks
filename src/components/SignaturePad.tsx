import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool } from 'lucide-react';

interface SignaturePadProps {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
  label?: string;
}

const CANVAS_HEIGHT = 220;

export const SignaturePad: React.FC<SignaturePadProps> = ({
  value,
  onChange,
  disabled = false,
  label = 'Assinatura Digital (opcional na hora)',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const lastEmittedValueRef = useRef<string | null>(null);
  const initializedRef = useRef(false);
  const lastCssWidthRef = useRef<number>(0);
  const [hasInk, setHasInk] = useState<boolean>(Boolean(value));

  const setupCanvasContext = (canvas: HTMLCanvasElement, cssWidth: number) => {
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const width = Math.max(Math.round(cssWidth) || 520, 300);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(CANVAS_HEIGHT * dpr);
    lastCssWidthRef.current = width;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, CANVAS_HEIGHT);
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0F294A';
    return { ctx, width };
  };

  // Inicializa o canvas em alta resolução e carrega assinatura existente apenas quando o valor muda externamente.
  useEffect(() => {
    if (initializedRef.current && value === lastEmittedValueRef.current) {
      return;
    }

    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const setup = setupCanvasContext(canvas, rect.width || 520);
    if (!setup) return;
    const { ctx, width } = setup;

    initializedRef.current = true;
    lastEmittedValueRef.current = value;

    if (value) {
      const img = new Image();
      if (!value.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (cancelled) return;
        ctx.drawImage(img, 0, 0, width, CANVAS_HEIGHT);
        hasStrokeRef.current = true;
        setHasInk(true);
      };
      img.src = value;
    } else {
      hasStrokeRef.current = false;
      queueMicrotask(() => {
        if (!cancelled) {
          setHasInk(false);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [value]);

  // Preserve drawn strokes & accurate pointer mapping when viewport rotates or resizes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(Math.round(entry.contentRect.width), 300);
      if (
        !initializedRef.current ||
        drawingRef.current ||
        Math.abs(nextWidth - lastCssWidthRef.current) < 4
      ) {
        return;
      }

      const snapshot = hasStrokeRef.current ? canvas.toDataURL('image/png') : null;
      const setup = setupCanvasContext(canvas, nextWidth);
      if (!setup) return;

      if (snapshot) {
        const img = new Image();
        img.onload = () => {
          setup.ctx.drawImage(img, 0, 0, setup.width, CANVAS_HEIGHT);
        };
        img.src = snapshot;
      }
    });

    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const getCoordinates = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const logicalWidth = lastCssWidthRef.current || rect.width || 520;
    const scaleX = rect.width > 0 ? logicalWidth / rect.width : 1;
    const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof canvas.setPointerCapture === 'function') {
      canvas.setPointerCapture(e.pointerId);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCoordinates(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    drawingRef.current = true;
    hasStrokeRef.current = true;
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || !drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCoordinates(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || !drawingRef.current) return;
    e.preventDefault();
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      typeof canvas.hasPointerCapture === 'function' &&
      canvas.hasPointerCapture(e.pointerId)
    ) {
      canvas.releasePointerCapture(e.pointerId);
    }
    if (hasStrokeRef.current) {
      const nextDataUrl = canvas.toDataURL('image/png');
      lastEmittedValueRef.current = nextDataUrl;
      onChange(nextDataUrl);
    }
  };

  const handleClear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width || 520, 300);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, CANVAS_HEIGHT);
    hasStrokeRef.current = false;
    setHasInk(false);
    lastEmittedValueRef.current = null;
    onChange(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-200">
          <PenTool className="h-4 w-4 text-anglo-primary dark:text-blue-400" aria-hidden="true" />
          {label}
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={handleClear}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
          Limpar assinatura
        </button>
      </div>

      <div
        className={`signature-paper relative overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-white dark:border-slate-600 ${
          disabled ? 'pointer-events-none opacity-60' : ''
        }`}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={hasInk ? 'Assinatura digital preenchida' : 'Área para desenhar assinatura digital'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onTouchStart={(e) => e.preventDefault()}
          onTouchMove={(e) => e.preventDefault()}
          className="signature-canvas block h-[220px] w-full cursor-crosshair"
        />
        {!hasInk && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center text-slate-600">
            <p className="text-sm font-medium">Assine aqui com o dedo, caneta ou mouse</p>
            <p className="mt-1 text-xs">
              Rolagem da tela bloqueada automaticamente durante o traço
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
