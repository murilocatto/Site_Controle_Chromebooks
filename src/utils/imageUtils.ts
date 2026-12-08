export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_DIMENSION = 1280;

export type ImageValidationResult = { ok: true } | { ok: false; error: string };

/**
 * Verifies real file content magic bytes against the declared image MIME type (JPEG, PNG, or WebP).
 */
export function hasValidImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  const normalized = mimeType.trim().toLowerCase();
  if (normalized === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (normalized === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (normalized === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

/**
 * Validates image file header magic bytes asynchronously to prevent spoofed MIME types.
 */
export async function validateImageFileMagicBytes(file: File): Promise<ImageValidationResult> {
  const base = validateImageFile(file);
  if (!base.ok) return base;

  try {
    const headerBuf = await file.slice(0, 12).arrayBuffer();
    const headerBytes = new Uint8Array(headerBuf);
    if (!hasValidImageMagicBytes(headerBytes, file.type)) {
      return {
        ok: false,
        error: 'Conteúdo do arquivo não corresponde a uma imagem JPEG, PNG ou WebP válida.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Não foi possível verificar o cabeçalho do arquivo de imagem.',
    };
  }
}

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
  const validation = await validateImageFileMagicBytes(file);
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
