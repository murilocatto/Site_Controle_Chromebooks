import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCodePreviewProps {
  value: string;
  label?: string;
  size?: number;
}

export const QrCodePreview: React.FC<QrCodePreviewProps> = ({
  value,
  label,
  size = 156,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0F294A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const safeFile =
      value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'codigo';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `QR-${safeFile}.png`;
    link.click();
  };

  return (
    <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-3">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`QR Code ${value}`}
          style={{ width: size, height: size }}
          className="rounded-lg"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-700"
        >
          Gerando QR...
        </div>
      )}
      <div className="mt-2 text-center">
        <p className="font-mono text-xs font-bold text-anglo-navy">{value}</p>
        {label && <p className="text-[11px] text-slate-500">{label}</p>}
      </div>
      {dataUrl && (
        <button
          type="button"
          onClick={handleDownload}
          className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Baixar etiqueta
        </button>
      )}
    </div>
  );
};
