const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Computes standard IEEE 802.3 CRC-32 checksum using polynomial 0xEDB88320.
 */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const UNSAFE_ZIP_SEGMENT_CHARS = /[<>:"|?*]/g;
const WINDOWS_RESERVED_BASENAME_REGEX = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Sanitizes a ZIP entry path against directory traversal, control chars, and unsafe filename symbols.
 */
export function sanitizeZipEntryPath(rawPath: string): string {
  const rawSegments = String(rawPath ?? '').split(/[/\\]+/);
  const cleanSegments: string[] = [];

  for (const segment of rawSegments) {
    const trimmed = stripControlChars(segment)
      .replace(UNSAFE_ZIP_SEGMENT_CHARS, '')
      .trim()
      .replace(/^\.+|\.+$/g, '')
      .trim();

    if (!trimmed || trimmed === '.' || trimmed === '..') {
      continue;
    }
    const dotIdx = trimmed.indexOf('.');
    const baseName = dotIdx >= 0 ? trimmed.slice(0, dotIdx) : trimmed;
    const safeSegment = WINDOWS_RESERVED_BASENAME_REGEX.test(baseName)
      ? `_${trimmed}`
      : trimmed;
    cleanSegments.push(safeSegment);
  }

  return cleanSegments.length > 0 ? cleanSegments.join('/') : 'documento.pdf';
}

function deduplicateZipEntryPath(
  sanitizedPath: string,
  usedLowerPaths: Set<string>
): string {
  if (!usedLowerPaths.has(sanitizedPath.toLowerCase())) {
    usedLowerPaths.add(sanitizedPath.toLowerCase());
    return sanitizedPath;
  }

  const lastSlash = sanitizedPath.lastIndexOf('/');
  const dir = lastSlash >= 0 ? sanitizedPath.slice(0, lastSlash + 1) : '';
  const filename = lastSlash >= 0 ? sanitizedPath.slice(lastSlash + 1) : sanitizedPath;
  const lastDot = filename.lastIndexOf('.');
  const stem = lastDot > 0 ? filename.slice(0, lastDot) : filename;
  const ext = lastDot > 0 ? filename.slice(lastDot) : '';

  let counter = 2;
  let candidate = `${dir}${stem}_${counter}${ext}`;
  while (usedLowerPaths.has(candidate.toLowerCase())) {
    counter += 1;
    candidate = `${dir}${stem}_${counter}${ext}`;
  }
  usedLowerPaths.add(candidate.toLowerCase());
  return candidate;
}

function getDosDateTime(date: Date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(date.getFullYear(), 1980);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();

  const dosTime =
    ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);

  return { dosTime, dosDate };
}

export const MAX_ZIP_ENTRIES = 0xfffe;
export const MAX_ZIP_NAME_BYTES = 0xffff;
export const MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024;

interface PreparedZipEntry {
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc: number;
  offset: number;
}

/**
 * Builds a standard PKZIP 2.0 archive (Store method 0, UTF-8 flag 0x0800) with zero external dependencies.
 */
export function createZipBlob(
  entries: Array<{ filename: string; data: Uint8Array }>
): Blob {
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(
      `Limite máximo de ${MAX_ZIP_ENTRIES} arquivos no pacote ZIP excedido.`
    );
  }

  const encoder = new TextEncoder();
  const usedPaths = new Set<string>();
  const { dosTime, dosDate } = getDosDateTime();

  const prepared: PreparedZipEntry[] = [];
  let localAreaSize = 0;
  let centralAreaSize = 0;

  for (const entry of entries) {
    const safePath = deduplicateZipEntryPath(
      sanitizeZipEntryPath(entry.filename),
      usedPaths
    );
    const nameBytes = encoder.encode(safePath);
    if (nameBytes.length > MAX_ZIP_NAME_BYTES) {
      throw new Error(
        `Nome do arquivo no pacote ZIP excede o limite de ${MAX_ZIP_NAME_BYTES} bytes.`
      );
    }

    const data = entry.data;
    const nextLocalAreaSize = localAreaSize + 30 + nameBytes.length + data.length;
    const nextCentralAreaSize = centralAreaSize + 46 + nameBytes.length;
    if (nextLocalAreaSize + nextCentralAreaSize + 22 > MAX_ZIP_TOTAL_BYTES) {
      throw new Error('Tamanho total do pacote ZIP excede o limite máximo de 250 MB.');
    }

    const crc = crc32(data);
    const offset = localAreaSize;

    prepared.push({ nameBytes, data, crc, offset });
    localAreaSize = nextLocalAreaSize;
    centralAreaSize = nextCentralAreaSize;
  }

  const parts: BlobPart[] = [];

  for (const item of prepared) {
    const localHeader = new Uint8Array(30);
    const view = new DataView(localHeader.buffer);
    // Local file header (0x04034b50)
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true); // Version needed to extract (2.0)
    view.setUint16(6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(8, 0, true); // Compression method: Store (0)
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, item.crc, true);
    view.setUint32(18, item.data.length, true);
    view.setUint32(22, item.data.length, true);
    view.setUint16(26, item.nameBytes.length, true);
    view.setUint16(28, 0, true); // Extra field length

    parts.push(
      localHeader as BlobPart,
      item.nameBytes as BlobPart,
      item.data as BlobPart
    );
  }

  const centralDirOffset = localAreaSize;
  for (const item of prepared) {
    const centralHeader = new Uint8Array(46);
    const view = new DataView(centralHeader.buffer);
    // Central directory header (0x02014b50)
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true); // Version made by
    view.setUint16(6, 20, true); // Version needed to extract
    view.setUint16(8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(10, 0, true); // Compression method: Store (0)
    view.setUint16(12, dosTime, true);
    view.setUint16(14, dosDate, true);
    view.setUint32(16, item.crc, true);
    view.setUint32(20, item.data.length, true);
    view.setUint32(24, item.data.length, true);
    view.setUint16(28, item.nameBytes.length, true);
    view.setUint16(30, 0, true); // Extra field length
    view.setUint16(32, 0, true); // File comment length
    view.setUint16(34, 0, true); // Disk number start
    view.setUint16(36, 0, true); // Internal file attributes
    view.setUint32(38, 0, true); // External file attributes
    view.setUint32(42, item.offset, true); // Relative offset of local header

    parts.push(centralHeader as BlobPart, item.nameBytes as BlobPart);
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  // End of central directory record (0x06054b50)
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true); // Disk number
  eocdView.setUint16(6, 0, true); // Central directory start disk
  eocdView.setUint16(8, prepared.length, true);
  eocdView.setUint16(10, prepared.length, true);
  eocdView.setUint32(12, centralAreaSize, true);
  eocdView.setUint32(16, centralDirOffset, true);
  eocdView.setUint16(20, 0, true); // Comment length
  parts.push(eocd as BlobPart);

  return new Blob(parts, { type: 'application/zip' });
}
