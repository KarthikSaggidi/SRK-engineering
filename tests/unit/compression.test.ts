import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  compressBuffer,
  compressJSON,
  decompressBuffer,
  decompressJSON,
  isCompressedJSON,
  MAX_ARCHIVE_BYTES,
} from '../../src/lib/compression';
import { compressGeneratedPDF } from '../../src/lib/pdf-compression';

describe('lossless storage compression', () => {
  it('round-trips large Unicode document data and repeated print markup exactly', async () => {
    const original = {
      amount: '94400.00',
      customer: 'శ్రీ / SRK',
      html: '<td>SGST 7,200; CGST 7,200</td>'.repeat(4000),
    };
    const packed = await compressJSON(original);
    expect(isCompressedJSON(packed)).toBe(true);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(original).length / 4);
    expect(await decompressJSON(packed)).toEqual(original);
    expect(await compressJSON(packed)).toEqual(packed);
  });
  it('keeps legacy JSON, nulls and small records readable', async () => {
    const record = { total: '118.00' };
    expect(await compressJSON(record)).toEqual(record);
    expect(await decompressJSON(record)).toEqual(record);
    expect(await decompressJSON(null)).toBeNull();
  });
  it('leaves incompressible bytes unchanged instead of increasing storage', async () => {
    const original = randomBytes(8192);
    const packed = await compressBuffer(original);
    expect(packed.encoding).toBe('identity');
    expect(packed.buffer.equals(original)).toBe(true);
  });
  it('rejects damaged archives, unsupported encodings and excessive expansion', async () => {
    const packed = await compressJSON({ html: 'invoice'.repeat(10000) });
    if (!isCompressedJSON(packed)) throw new Error('Expected compressed fixture');
    await expect(decompressJSON({ ...packed, sha256: '0'.repeat(64) })).rejects.toThrow('checksum');
    await expect(decompressJSON({ ...packed, $srk: 'unknown' })).rejects.toThrow('Invalid');
    await expect(decompressJSON({ ...packed, bytes: 5 })).rejects.toThrow();
    await expect(decompressJSON({ ...packed, data: packed.data + '!' })).rejects.toThrow('Invalid');
    await expect(decompressBuffer(Buffer.from('bad'), MAX_ARCHIVE_BYTES + 1)).rejects.toThrow(
      'size',
    );
  });
  it('writes smaller ordinary PDFs while preserving page size, metadata and text streams', async () => {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.TimesRoman);
    for (let i = 0; i < 3; i++)
      source.addPage([595, 842]).drawText(`SRK INVOICE ${i + 1} SGST CGST 94,400`, { font });
    source.setTitle('SRK invoice');
    const original = Buffer.from(await source.save({ useObjectStreams: false }));
    const optimized = await compressGeneratedPDF(original);
    const result = await PDFDocument.load(optimized, { updateMetadata: false });
    expect(optimized.length).toBeLessThan(original.length);
    expect(optimized.subarray(0, 5).toString()).toBe('%PDF-');
    expect(result.getPageCount()).toBe(3);
    expect(result.getTitle()).toBe('SRK invoice');
    expect(result.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    const again = await compressGeneratedPDF(optimized);
    expect(again.length).toBeLessThanOrEqual(optimized.length);
  });
});
