import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';

const compress = promisify(brotliCompress);
const decompress = promisify(brotliDecompress);
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const digest = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
export interface CompressedJSON {
  $srk: 'br-json-v1';
  bytes: number;
  sha256: string;
  data: string;
}
export function isCompressedJSON(value: unknown): value is CompressedJSON {
  return !!value && typeof value === 'object' && '$srk' in value;
}
export async function compressBuffer(buffer: Buffer) {
  if (buffer.length < 2048) return { buffer, encoding: 'identity' as const };
  const compressed = await compress(buffer, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 6,
      [constants.BROTLI_PARAM_SIZE_HINT]: buffer.length,
    },
  });
  return compressed.length + 128 < buffer.length * 0.95
    ? { buffer: compressed, encoding: 'br' as const }
    : { buffer, encoding: 'identity' as const };
}
export async function decompressBuffer(buffer: Buffer, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_ARCHIVE_BYTES)
    throw new Error('Invalid compressed data size.');
  const output = await decompress(buffer, { maxOutputLength: bytes });
  if (output.length !== bytes) throw new Error('Compressed data size does not match.');
  return output;
}
export async function compressJSON<T>(value: T): Promise<T | CompressedJSON> {
  if (isCompressedJSON(value)) return value;
  const raw = Buffer.from(JSON.stringify(value));
  if (raw.length > MAX_ARCHIVE_BYTES) throw new Error('Document snapshot exceeds the size limit.');
  const packed = await compressBuffer(raw);
  if (packed.encoding === 'identity') return value;
  const archive: CompressedJSON = {
    $srk: 'br-json-v1',
    bytes: raw.length,
    sha256: digest(raw),
    data: packed.buffer.toString('base64'),
  };
  return Buffer.byteLength(JSON.stringify(archive)) + 128 < raw.length ? archive : value;
}
export async function decompressJSON<T>(value: unknown): Promise<T> {
  if (!isCompressedJSON(value)) return value as T;
  if (
    value.$srk !== 'br-json-v1' ||
    typeof value.data !== 'string' ||
    value.data.length > Math.ceil(MAX_ARCHIVE_BYTES / 3) * 4 ||
    typeof value.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.sha256)
  )
    throw new Error('Invalid compressed document.');
  const encoded = Buffer.from(value.data, 'base64');
  if (encoded.toString('base64') !== value.data) throw new Error('Invalid compressed document.');
  const raw = await decompressBuffer(encoded, value.bytes);
  if (digest(raw) !== value.sha256) throw new Error('Compressed document checksum does not match.');
  return JSON.parse(raw.toString('utf8')) as T;
}
