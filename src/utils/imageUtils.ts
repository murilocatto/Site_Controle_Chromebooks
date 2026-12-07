export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_DIMENSION = 1280;

export type ImageValidationResult = { ok: true } | { ok: false; error: string };

/**
 * Computes proportional dimensions constrained by both maxWidth and maxHeight without upscaling.
 */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(maxWidth) ||
    !Number.isFinite(maxHeight) ||
    width <= 0 ||
    height <= 0 ||
    maxWidth <= 0 ||
    maxHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Validates MIME type (JPEG/PNG/WebP) and file size (1 byte up to 5 MB).
 */
export function validateImageFile(
  file: Pick<File, 'type' | 'size'>
): ImageValidationResult {
  const normalizedMime = file.type.trim().toLowerCase();
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    return {
      ok: false,
      error: 'Formato de imagem inválido. Utilize apenas JPEG, PNG ou WebP.',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'O arquivo de imagem está vazio.',
    };
  }

  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return {
      ok: false,
      error: 'A imagem excede o limite máximo de 5 MB.',
    };
  }

  return { ok: true };
}

/**
 * Comprime imagens da câmera/galeria para JPEG leve antes de salvar no IndexedDB,
 * garantindo fluidez mesmo com centenas de registros e inclusão rápida no PDF.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 1024,
  maxHeight = 1024,
  quality = 0.75
): Promise<string> {
  const validation = validateImageFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo não é uma imagem válida.'));
      img.onload = () => {
        const { width, height } = computeScaledDimensions(
          img.width,
          img.height,
          maxWidth,
          maxHeight
        );
        if (width <= 0 || height <= 0) {
          reject(new Error('Dimensões da imagem inválidas.'));
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Contexto gráfico indisponível.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Captura quadro atual de um elemento <video> para JPEG comprimido.
 */
export function captureVideoFrame(
  video: HTMLVideoElement,
  maxWidth = 1024,
  maxHeight = 1024,
  quality = 0.75
): string {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const { width, height } = computeScaledDimensions(vw, vh, maxWidth, maxHeight);
  if (width <= 0 || height <= 0) {
    throw new Error('Dimensões de vídeo inválidas.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto de captura indisponível.');
  }
  ctx.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
