import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALLOWED_CUSTODY_MIME_TYPES,
  CUSTODY_MEDIA_BUCKET,
  MAX_CUSTODY_MEDIA_BYTES,
  dataUrlToValidatedBlob,
  deleteCustodyMediaPaths,
  downloadCustodyImage,
  uploadCustodyMedia,
} from './custodyMediaService';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('custodyMediaService', () => {
  it('exposes expected private bucket and limits constants', () => {
    expect(CUSTODY_MEDIA_BUCKET).toBe('custody-media');
    expect(MAX_CUSTODY_MEDIA_BYTES).toBe(5 * 1024 * 1024);
    expect(ALLOWED_CUSTODY_MIME_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp']);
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

    expect(await downloadCustodyImage(client, '../secret.png')).toBeNull();
    expect(await downloadCustodyImage(client, 'https://example.invalid/photo.png')).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it('downloads authenticated images, checks their content, and never returns a URL', async () => {
    const path = `assignments/${VALID_UUID}/photo.png`;
    const download = vi.fn()
      .mockResolvedValueOnce({ data: dataUrlToValidatedBlob(TINY_PNG_DATA_URL).blob })
      .mockResolvedValueOnce({ data: new Blob(['not a PNG'], { type: 'image/png' }) })
      .mockResolvedValueOnce({ error: { message: 'forbidden' } });
    const from = vi.fn().mockReturnValue({ download });
    const client = { storage: { from } } as unknown as SupabaseClient;

    expect(await downloadCustodyImage(client, path)).toBe(TINY_PNG_DATA_URL);
    expect(await downloadCustodyImage(client, path)).toBeNull();
    expect(await downloadCustodyImage(client, path)).toBeNull();
    expect(from).toHaveBeenCalledWith(CUSTODY_MEDIA_BUCKET);
    expect(download).toHaveBeenCalledWith(path);
  });

  it('deletes only unique validated media paths', async () => {
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    const client = { storage: { from: () => ({ remove }) } } as unknown as SupabaseClient;
    const path = `assignments/${VALID_UUID}/photo.png`;

    expect(await deleteCustodyMediaPaths(client, [path, path, '../traversal.png']))
      .toEqual({ ok: true, removed: 1 });
    expect(remove).toHaveBeenCalledWith([path]);
  });
});
