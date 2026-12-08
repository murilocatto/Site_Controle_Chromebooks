import type { SupabaseClient } from '@supabase/supabase-js';
import { custodyMediaPathSchema, uuidSchema } from '../../shared/schemas/delivery';
import { hasValidImageMagicBytes } from '../../utils/imageUtils';

export const CUSTODY_MEDIA_BUCKET = 'custody-media';
export const MAX_CUSTODY_MEDIA_BYTES = 5 * 1024 * 1024;
export const ALLOWED_CUSTODY_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const SIGNED_URL_TTL_SECONDS = 60;
const SIGNED_URL_CACHE_TTL_MS = 45_000;

export type AllowedCustodyMimeType = (typeof ALLOWED_CUSTODY_MIME_TYPES)[number];
export type CustodyMediaKind = 'photo' | 'signature' | 'return_signature';
export type CustodyMediaExtension = 'jpg' | 'png' | 'webp';

const DATA_URL_REGEX = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

const EXTENSION_BY_MIME: Record<AllowedCustodyMimeType, CustodyMediaExtension> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

export interface ValidatedMediaBlob {
  blob: Blob;
  mimeType: AllowedCustodyMimeType;
  extension: CustodyMediaExtension;
  byteLength: number;
}

/**
 * Validates a base64 image data URL (JPEG, PNG or WebP, max 5 MB) and converts it into a Blob.
 */
export function dataUrlToValidatedBlob(dataUrl: string): ValidatedMediaBlob {
  const trimmed = dataUrl.trim();
  const match = trimmed.match(DATA_URL_REGEX);
  if (!match) {
    throw new Error(
      'Formato de imagem inválido. Permitido apenas JPEG, PNG ou WebP em base64.'
    );
  }

  const mimeType = match[1] as AllowedCustodyMimeType;
  const base64Payload = match[2];

  if (!ALLOWED_CUSTODY_MIME_TYPES.includes(mimeType)) {
    throw new Error('Tipo MIME de imagem não permitido.');
  }

  const estimatedBytes = Math.floor((base64Payload.length * 3) / 4);
  if (estimatedBytes > MAX_CUSTODY_MEDIA_BYTES + 4) {
    throw new Error('Arquivo de mídia excede o limite máximo de 5 MB.');
  }

  let binary: string;
  try {
    binary = atob(base64Payload);
  } catch {
    throw new Error('Conteúdo base64 inválido na imagem enviada.');
  }

  if (binary.length === 0) {
    throw new Error('Arquivo de mídia vazio.');
  }

  if (binary.length > MAX_CUSTODY_MEDIA_BYTES) {
    throw new Error('Arquivo de mídia excede o limite máximo de 5 MB.');
  }

  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  if (!hasValidImageMagicBytes(bytes, mimeType)) {
    throw new Error(
      'Conteúdo da imagem não corresponde ao formato declarado (JPEG, PNG ou WebP).'
    );
  }

  return {
    blob: new Blob([buffer], { type: mimeType }),
    mimeType,
    extension: EXTENSION_BY_MIME[mimeType],
    byteLength: bytes.byteLength,
  };
}

/**
 * Uploads photo or signature to the private `custody-media` bucket using a safe UUID-scoped path.
 * Never calls `getPublicUrl`.
 */
export async function uploadCustodyMedia(
  client: SupabaseClient,
  assignmentUuid: string,
  kind: CustodyMediaKind,
  dataUrl: string
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const parsedUuid = uuidSchema.safeParse(assignmentUuid);
  if (!parsedUuid.success) {
    return { ok: false, error: 'Identificador UUID inválido para upload de mídia.' };
  }

  if (kind !== 'photo' && kind !== 'signature' && kind !== 'return_signature') {
    return { ok: false, error: 'Tipo de mídia inválido.' };
  }

  let validated: ValidatedMediaBlob;
  try {
    validated = dataUrlToValidatedBlob(dataUrl);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Imagem inválida para envio.',
    };
  }

  const path = `assignments/${parsedUuid.data}/${kind}.${validated.extension}`;
  const parsedPath = custodyMediaPathSchema.safeParse(path);
  if (!parsedPath.success) {
    return { ok: false, error: 'Caminho de destino inválido para mídia.' };
  }

  const { error } = await client.storage
    .from(CUSTODY_MEDIA_BUCKET)
    .upload(parsedPath.data, validated.blob, {
      contentType: validated.mimeType,
      upsert: false,
    });

  if (error) {
    const rawMsg = error.message ?? '';
    if (/(failed to fetch|networkerror|network request failed|load failed|offline)/i.test(rawMsg)) {
      return { ok: false, error: rawMsg };
    }
    return { ok: false, error: 'Não foi possível enviar o arquivo para o armazenamento privado.' };
  }

  return { ok: true, path: parsedPath.data };
}

/**
 * Generates (or returns cached) short-lived signed URL (60s TTL, cached for 45s) from private storage.
 * Never calls `getPublicUrl`.
 */
export async function getSignedCustodyMediaUrl(
  client: SupabaseClient,
  path: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const parsedPath = custodyMediaPathSchema.safeParse(path);
  if (!parsedPath.success) {
    return { ok: false, error: 'Caminho de mídia inválido.' };
  }

  const now = Date.now();
  const cached = signedUrlCache.get(parsedPath.data);
  if (cached && now < cached.expiresAt) {
    return { ok: true, url: cached.url };
  }

  const { data, error } = await client.storage
    .from(CUSTODY_MEDIA_BUCKET)
    .createSignedUrl(parsedPath.data, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return { ok: false, error: 'Não foi possível gerar URL assinada para a mídia.' };
  }

  signedUrlCache.set(parsedPath.data, {
    url: data.signedUrl,
    expiresAt: now + SIGNED_URL_CACHE_TTL_MS,
  });

  return { ok: true, url: data.signedUrl };
}

/**
 * Clears the in-memory signed URL cache (must be called on logout).
 */
export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

/**
 * Removes validated media paths from the private `custody-media` bucket (used on rollback, purge or anonymization).
 */
export async function deleteCustodyMediaPaths(
  client: SupabaseClient,
  paths: string[]
): Promise<{ ok: true; removed: number } | { ok: false; error: string }> {
  const uniqueValidPaths = Array.from(
    new Set(
      paths.filter((p) => custodyMediaPathSchema.safeParse(p).success)
    )
  );

  if (uniqueValidPaths.length === 0) {
    return { ok: true, removed: 0 };
  }

  for (const p of uniqueValidPaths) {
    signedUrlCache.delete(p);
  }

  const { error } = await client.storage
    .from(CUSTODY_MEDIA_BUCKET)
    .remove(uniqueValidPaths);

  if (error) {
    return { ok: false, error: 'Não foi possível remover arquivos do armazenamento privado.' };
  }

  return { ok: true, removed: uniqueValidPaths.length };
}

async function blobToBase64DataUrl(
  blob: Blob,
  mimeType: AllowedCustodyMimeType
): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/**
 * Fetches a short-lived signed image URL, validates MIME type and max size,
 * and converts it into a base64 `data:image/...` URL (or `null` on failure).
 */
export async function fetchSignedImageAsDataUrl(
  signedUrl: string
): Promise<string | null> {
  if (!signedUrl || !signedUrl.trim()) {
    return null;
  }

  try {
    const response = await fetch(signedUrl);
    if (!response.ok) {
      return null;
    }

    const contentLengthHeader = response.headers?.get?.('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_CUSTODY_MEDIA_BYTES) {
        return null;
      }
    }

    const blob = await response.blob();
    const rawMime = (blob.type || response.headers?.get?.('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();

    if (!ALLOWED_CUSTODY_MIME_TYPES.includes(rawMime as AllowedCustodyMimeType)) {
      return null;
    }

    if (blob.size <= 0 || blob.size > MAX_CUSTODY_MEDIA_BYTES) {
      return null;
    }

    const headerBytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (!hasValidImageMagicBytes(headerBytes, rawMime)) {
      return null;
    }

    return await blobToBase64DataUrl(blob, rawMime as AllowedCustodyMimeType);
  } catch {
    return null;
  }
}
