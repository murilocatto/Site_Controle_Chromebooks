import { describe, expect, it } from 'vitest';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  DEFAULT_MAX_DIMENSION,
  MAX_IMAGE_FILE_BYTES,
  computeScaledDimensions,
  validateImageFile,
} from './imageUtils';

describe('imageUtils constants', () => {
  it('exposes expected MIME whitelist, max size and default dimension', () => {
    expect(ALLOWED_IMAGE_MIME_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(MAX_IMAGE_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(DEFAULT_MAX_DIMENSION).toBe(1280);
  });
});

describe('computeScaledDimensions', () => {
  it('scales down landscape image respecting maxWidth and preserving aspect ratio', () => {
    expect(computeScaledDimensions(2000, 1000, 1024, 1024)).toEqual({
      width: 1024,
      height: 512,
    });
  });

  it('scales down extreme portrait image (1000x4000) respecting maxHeight', () => {
    expect(computeScaledDimensions(1000, 4000, 1024, 1024)).toEqual({
      width: 256,
      height: 1024,
    });
  });

  it('does not upscale images smaller than maxWidth and maxHeight', () => {
    expect(computeScaledDimensions(800, 600, 1024, 1024)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('returns zero dimensions for invalid inputs', () => {
    expect(computeScaledDimensions(0, 100, 1024, 1024)).toEqual({ width: 0, height: 0 });
    expect(computeScaledDimensions(100, -10, 1024, 1024)).toEqual({ width: 0, height: 0 });
  });
});

describe('validateImageFile', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])(
    'accepts valid %s file within 5 MB limit',
    (mimeType) => {
      expect(validateImageFile({ type: mimeType, size: 1024 })).toEqual({ ok: true });
      expect(
        validateImageFile({ type: mimeType, size: MAX_IMAGE_FILE_BYTES })
      ).toEqual({ ok: true });
    }
  );

  it('rejects svg and pdf files', () => {
    const svgResult = validateImageFile({ type: 'image/svg+xml', size: 512 });
    expect(svgResult.ok).toBe(false);

    const pdfResult = validateImageFile({ type: 'application/pdf', size: 1024 });
    expect(pdfResult.ok).toBe(false);
  });

  it('rejects empty files (0 bytes)', () => {
    const result = validateImageFile({ type: 'image/jpeg', size: 0 });
    expect(result.ok).toBe(false);
  });

  it('rejects files larger than 5 MB', () => {
    const result = validateImageFile({
      type: 'image/jpeg',
      size: MAX_IMAGE_FILE_BYTES + 1,
    });
    expect(result.ok).toBe(false);
  });
});
