import { describe, expect, it } from 'vitest';
import {
  crc32,
  createZipBlob,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_NAME_BYTES,
  MAX_ZIP_TOTAL_BYTES,
  sanitizeZipEntryPath,
} from './zipBuilder';

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('zipBuilder', () => {
  it('computes standard IEEE 802.3 CRC-32 for "123456789"', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('sanitizes path traversal, control characters, and unsafe filename characters', () => {
    expect(sanitizeZipEntryPath('../../evil.pdf')).toBe('evil.pdf');
    expect(sanitizeZipEntryPath('..\\..\\secret\\doc<1>.pdf')).toBe('secret/doc1.pdf');
    expect(sanitizeZipEntryPath('Comodatos/./Termo\x00:A?.pdf')).toBe('Comodatos/TermoA.pdf');
    expect(sanitizeZipEntryPath('../../../')).toBe('documento.pdf');
    expect(sanitizeZipEntryPath('')).toBe('documento.pdf');
  });

  it('builds valid PKZIP 2.0 signatures, sanitizes traversal, and deduplicates filenames', async () => {
    const payloadA = new TextEncoder().encode('PDF-A');
    const payloadB = new TextEncoder().encode('PDF-B');
    const payloadC = new TextEncoder().encode('PDF-C');

    const blob = createZipBlob([
      { filename: '../../evil.pdf', data: payloadA },
      { filename: 'Evil.pdf', data: payloadB },
      { filename: 'Comodatos/Termo_9º_Ano.pdf', data: payloadC },
    ]);

    expect(blob.type).toBe('application/zip');
    const bytes = await blobToUint8Array(blob);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Local file header signature PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // General purpose bit flag 0x0800 (UTF-8)
    expect(view.getUint16(6, true)).toBe(0x0800);
    // Compression method 0 (Store)
    expect(view.getUint16(8, true)).toBe(0);

    // Verify all expected entry names and signatures appear in archive
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    expect(decoded).toContain('PK\x03\x04');
    expect(decoded).toContain('PK\x01\x02');
    expect(decoded).toContain('PK\x05\x06');
    expect(decoded).toContain('evil.pdf');
    expect(decoded).toContain('Evil_2.pdf');
    expect(decoded).toContain('Comodatos/Termo_9º_Ano.pdf');
    expect(decoded).not.toContain('../');

    // End of central directory is at the last 22 bytes
    const eocdOffset = bytes.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(3);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(3);

    // Verify central directory header offset & CRC-32 of first entry
    const centralDirOffset = view.getUint32(eocdOffset + 16, true);
    expect(view.getUint32(centralDirOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(centralDirOffset + 16, true)).toBe(crc32(payloadA));
    expect(view.getUint32(centralDirOffset + 42, true)).toBe(0);
  });

  it('enforces PKZIP 2.0 entry count, filename byte length, and 250 MB archive bounds', () => {
    expect(MAX_ZIP_ENTRIES).toBe(0xfffe);
    expect(MAX_ZIP_NAME_BYTES).toBe(0xffff);
    expect(MAX_ZIP_TOTAL_BYTES).toBe(250 * 1024 * 1024);

    const tiny = new Uint8Array([1, 2, 3]);
    expect(() =>
      createZipBlob([{ filename: `${'a'.repeat(MAX_ZIP_NAME_BYTES + 1)}.pdf`, data: tiny }])
    ).toThrow(/limite/i);

    const tooManyEntries = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({
      filename: `f-${i}.pdf`,
      data: tiny,
    }));
    expect(() => createZipBlob(tooManyEntries)).toThrow(/limite máximo/i);

    const oversizedPayload = { length: MAX_ZIP_TOTAL_BYTES } as unknown as Uint8Array;
    expect(() =>
      createZipBlob([{ filename: 'huge.pdf', data: oversizedPayload }])
    ).toThrow(/250 MB/);
  });
});
