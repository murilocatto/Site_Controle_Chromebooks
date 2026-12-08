import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALLOWED_CUSTODY_MIME_TYPES,
  CUSTODY_MEDIA_BUCKET,
  MAX_CUSTODY_MEDIA_BYTES,
  SIGNED_URL_TTL_SECONDS,
  clearSignedUrlCache,
  dataUrlToValidatedBlob,
  deleteCustodyMediaPaths,
  fetchSignedImageAsDataUrl,
  getSignedCustodyMediaUrl,
  uploadCustodyMedia,
} from './custodyMediaService';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('custodyMediaService', () => {
  beforeEach(() => {
    clearSignedUrlCache();
    vi.restoreAllMocks();
  });

  it('exposes expected private bucket and limits constants', () => {
    expect(CUSTODY_MEDIA_BUCKET).toBe('custody-media');
    expect(MAX_CUSTODY_MEDIA_BYTES).toBe(5 * 1024 * 1024);
    expect(ALLOWED_CUSTODY_MIME_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(SIGNED_URL_TTL_SECONDS).toBe(60);
  });

  it('rejects disallowed MIME types such as SVG and PDF', () => {
    expect(() =>
      dataUrlToValidatedBlob('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')
    ).toThrow(/inválido/i);

    expect(() =>
      dataUrlToValidatedBlob('data:application/pdf;base64,JVBERi0xLjQK')
    ).toThrow(/inválido/i);
  });

  it('rejects payloads larger than 5 MB', () => {
    const overLimitBytes = MAX_CUSTODY_MEDIA_BYTES + 16;
    const base64Len = Math.ceil(overLimitBytes / 3) * 4;
    const oversizedDataUrl = `data:image/jpeg;base64,${'A'.repeat(base64Len)}`;

    expect(() => dataUrlToValidatedBlob(oversizedDataUrl)).toThrow(/5 MB/i);
  });

  it('uploads validated image to safe UUID path with upsert:false and never calls getPublicUrl', async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: 'ok' }, error: null });
    const getPublicUrl = vi.fn();
    const from = vi.fn().mockReturnValue({ upload, getPublicUrl });
    const client = { storage: { from } } as unknown as SupabaseClient;

    const res = await uploadCustodyMedia(client, VALID_UUID, 'photo', TINY_PNG_DATA_URL);
    expect(res).toEqual({
      ok: true,
      path: `assignments/${VALID_UUID}/photo.png`,
    });
    expect(from).toHaveBeenCalledWith('custody-media');
    expect(upload).toHaveBeenCalledTimes(1);
    const [uploadedPath, uploadedBlob, options] = upload.mock.calls[0];
    expect(uploadedPath).toBe(`assignments/${VALID_UUID}/photo.png`);
    expect(uploadedBlob).toBeInstanceOf(Blob);
    expect(options).toEqual({ contentType: 'image/png', upsert: false });
    expect(getPublicUrl).not.toHaveBeenCalled();

    const returnSigRes = await uploadCustodyMedia(
      client,
      VALID_UUID,
      'return_signature',
      TINY_PNG_DATA_URL
    );
    expect(returnSigRes).toEqual({
      ok: true,
      path: `assignments/${VALID_UUID}/return_signature.png`,
    });
  });

  it('rejects path traversal and non-UUID assignment ids before touching storage', async () => {
    const from = vi.fn();
    const client = { storage: { from } } as unknown as SupabaseClient;

    const badUpload = await uploadCustodyMedia(
      client,
      '../outside',
      'signature',
      TINY_PNG_DATA_URL
    );
    expect(badUpload.ok).toBe(false);

    const badSigned = await getSignedCustodyMediaUrl(client, '../secret.png');
    expect(badSigned.ok).toBe(false);

    const badExternal = await getSignedCustodyMediaUrl(
      client,
      'https://evil.test/photo.png'
    );
    expect(badExternal.ok).toBe(false);

    expect(from).not.toHaveBeenCalled();
  });

  it('uses createSignedUrl(path, 60) exclusively, caches result, and clears cache on clearSignedUrlCache()', async () => {
    const createSignedUrl = vi
      .fn()
      .mockResolvedValueOnce({
        data: { signedUrl: 'https://supabase.local/signed-1' },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { signedUrl: 'https://supabase.local/signed-2' },
        error: null,
      });
    const getPublicUrl = vi.fn();
    const from = vi.fn().mockReturnValue({ createSignedUrl, getPublicUrl });
    const client = { storage: { from } } as unknown as SupabaseClient;

    const path = `assignments/${VALID_UUID}/signature.png`;

    const first = await getSignedCustodyMediaUrl(client, path);
    expect(first).toEqual({ ok: true, url: 'https://supabase.local/signed-1' });
    expect(createSignedUrl).toHaveBeenCalledWith(path, 60);

    // Second call uses in-memory cache
    const second = await getSignedCustodyMediaUrl(client, path);
    expect(second).toEqual({ ok: true, url: 'https://supabase.local/signed-1' });
    expect(createSignedUrl).toHaveBeenCalledTimes(1);

    // Clear cache (logout) -> next call hits createSignedUrl again
    clearSignedUrlCache();
    const third = await getSignedCustodyMediaUrl(client, path);
    expect(third).toEqual({ ok: true, url: 'https://supabase.local/signed-2' });
    expect(createSignedUrl).toHaveBeenCalledTimes(2);
    expect(getPublicUrl).not.toHaveBeenCalled();
  });

  it('deletes only valid custody paths via storage.remove and invalidates cache', async () => {
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://supabase.local/signed-1' },
      error: null,
    });
    const from = vi.fn().mockReturnValue({ remove, createSignedUrl });
    const client = { storage: { from } } as unknown as SupabaseClient;

    const validPath = `assignments/${VALID_UUID}/photo.png`;
    await getSignedCustodyMediaUrl(client, validPath);

    const res = await deleteCustodyMediaPaths(client, [
      validPath,
      validPath,
      '../traversal.png',
    ]);
    expect(res).toEqual({ ok: true, removed: 1 });
    expect(remove).toHaveBeenCalledWith([validPath]);

    // Cache should have been invalidated for deleted path
    await getSignedCustodyMediaUrl(client, validPath);
    expect(createSignedUrl).toHaveBeenCalledTimes(2);
  });

  it('fetchSignedImageAsDataUrl converts valid signed image responses to data URL and rejects invalid/failed ones', async () => {
    const validBlob = dataUrlToValidatedBlob(TINY_PNG_DATA_URL).blob;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'content-type': 'image/png' }),
        blob: async () => validBlob,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        headers: new Headers(),
        blob: async () => validBlob,
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'content-type': 'image/svg+xml' }),
        blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'content-type': 'image/jpeg' }),
        blob: async () =>
          new Blob([new Uint8Array(MAX_CUSTODY_MEDIA_BYTES + 1)], { type: 'image/jpeg' }),
      })
      .mockRejectedValueOnce(new Error('network failure'));

    vi.stubGlobal('fetch', fetchMock);

    try {
      const okUrl = await fetchSignedImageAsDataUrl('https://supabase.local/signed-ok');
      expect(okUrl).toBe(TINY_PNG_DATA_URL);

      const httpErr = await fetchSignedImageAsDataUrl('https://supabase.local/signed-403');
      expect(httpErr).toBeNull();

      const badMime = await fetchSignedImageAsDataUrl('https://supabase.local/signed-svg');
      expect(badMime).toBeNull();

      const tooLarge = await fetchSignedImageAsDataUrl('https://supabase.local/signed-big');
      expect(tooLarge).toBeNull();

      const networkErr = await fetchSignedImageAsDataUrl('https://supabase.local/signed-net');
      expect(networkErr).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
