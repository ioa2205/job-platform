/**
 * Guards against ZIP "decompression bombs" before a library unpacks an uploaded archive (DOCX is a ZIP).
 * Every entry is actually inflated with a hard output cap, so sizes declared in the archive cannot lie.
 * Peak memory stays near the remaining budget; nothing is written anywhere.
 */
import { inflateRawSync } from "node:zlib";

export class ArchiveLimitError extends Error {
  constructor(
    readonly reason: "malformed" | "too_large" | "too_many_entries" | "unsupported",
    message: string,
  ) {
    super(message);
    this.name = "ArchiveLimitError";
  }
}

export type ZipLimits = { maxTotalBytes: number; maxEntries: number };

/** Real CVs unpack to well under 15 MB (text plus a few images); the upload itself is at most MAX_UPLOAD_MB. */
export const DOCX_LIMITS: ZipLimits = { maxTotalBytes: 40 * 1024 * 1024, maxEntries: 1000 };

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function findEndOfCentralDirectory(data: Buffer): number {
  // The record is 22 bytes plus a comment of up to 65,535 bytes at the very end of the file.
  const stop = Math.max(0, data.length - 22 - 0xffff);
  for (let i = data.length - 22; i >= stop; i--) if (data.readUInt32LE(i) === EOCD) return i;
  return -1;
}

/** Throws ArchiveLimitError when the archive is malformed or unpacks beyond the limits. */
export function assertZipWithinLimits(data: Buffer, limits: ZipLimits = DOCX_LIMITS): void {
  const malformed = () => new ArchiveLimitError("malformed", "The archive is damaged");
  if (data.length < 22) throw malformed();
  const eocd = findEndOfCentralDirectory(data);
  if (eocd < 0) throw malformed();
  const entries = data.readUInt16LE(eocd + 10);
  const centralSize = data.readUInt32LE(eocd + 12);
  const centralOffset = data.readUInt32LE(eocd + 16);
  // ZIP64 markers: never needed for a document of a few megabytes.
  if (entries === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) {
    throw new ArchiveLimitError("unsupported", "ZIP64 archives are not supported");
  }
  if (entries > limits.maxEntries) throw new ArchiveLimitError("too_many_entries", "The archive has too many files");
  if (centralOffset + centralSize > data.length) throw malformed();

  let cursor = centralOffset;
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (cursor + 46 > data.length || data.readUInt32LE(cursor) !== CENTRAL) throw malformed();
    const method = data.readUInt16LE(cursor + 10);
    const compressedSize = data.readUInt32LE(cursor + 20);
    const nameLength = data.readUInt16LE(cursor + 28);
    const extraLength = data.readUInt16LE(cursor + 30);
    const commentLength = data.readUInt16LE(cursor + 32);
    const localOffset = data.readUInt32LE(cursor + 42);
    cursor += 46 + nameLength + extraLength + commentLength;

    if (localOffset + 30 > data.length || data.readUInt32LE(localOffset) !== LOCAL) throw malformed();
    const start = localOffset + 30 + data.readUInt16LE(localOffset + 26) + data.readUInt16LE(localOffset + 28);
    if (start + compressedSize > data.length) throw malformed();

    const remaining = limits.maxTotalBytes - total;
    let size: number;
    if (method === 0) {
      size = compressedSize; // stored
    } else if (method === 8) {
      try {
        size = inflateRawSync(data.subarray(start, start + compressedSize), { maxOutputLength: remaining + 1 }).length;
      } catch (err) {
        if (err instanceof RangeError || (err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
          throw new ArchiveLimitError("too_large", "The archive unpacks to more than the allowed size");
        }
        throw malformed();
      }
    } else {
      throw new ArchiveLimitError("unsupported", "Unsupported compression method");
    }
    total += size;
    if (total > limits.maxTotalBytes) throw new ArchiveLimitError("too_large", "The archive unpacks to more than the allowed size");
  }
}
