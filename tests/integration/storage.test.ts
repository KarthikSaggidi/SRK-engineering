import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { db } from '../../src/lib/db';
import { upload, readUpload, compactUpload } from '../../src/lib/storage';

if (!new URL(process.env.DATABASE_URL ?? '').searchParams.get('schema')?.startsWith('srk_test_'))
  throw new Error('Storage tests require an isolated test schema.');
let root = '',
  fixture: Buffer;
const previousRoot = process.env.STORAGE_LOCAL_PATH,
  previousProvider = process.env.STORAGE_PROVIDER;
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'srk-storage-'));
  process.env.STORAGE_LOCAL_PATH = root;
  process.env.STORAGE_PROVIDER = 'local';
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.setSubject('Original attachment metadata '.repeat(2000));
  fixture = Buffer.from(await pdf.save({ useObjectStreams: false }));
});
afterAll(async () => {
  await db.upload.deleteMany({ where: { ownerId: { startsWith: 'storage-test-' } } });
  await rm(root, { recursive: true, force: true });
  if (previousRoot === undefined) delete process.env.STORAGE_LOCAL_PATH;
  else process.env.STORAGE_LOCAL_PATH = previousRoot;
  if (previousProvider === undefined) delete process.env.STORAGE_PROVIDER;
  else process.env.STORAGE_PROVIDER = previousProvider;
});
describe('private upload storage', () => {
  it('stores concurrent duplicate uploads once with separate owners and exact downloads', async () => {
    const [first, second] = await Promise.all([
      upload(
        new File([new Uint8Array(fixture)], 'invoice.pdf', { type: 'application/pdf' }),
        'storage-test-a',
      ),
      upload(
        new File([new Uint8Array(fixture)], 'attachment.pdf', { type: 'application/pdf' }),
        'storage-test-b',
      ),
    ]);
    expect(first.id).not.toBe(second.id);
    expect(first.ownerId).not.toBe(second.ownerId);
    expect(first.key).toBe(second.key);
    expect(first.encoding).toBe('br');
    expect(first.storedSize).toBeLessThan(first.size / 2);
    expect((await readdir(root)).filter((name) => name.startsWith('v1-'))).toHaveLength(1);
    expect((await readdir(root)).some((name) => name.endsWith('.tmp'))).toBe(false);
    expect((await stat(path.join(root, first.key))).mode & 0o777).toBe(0o600);
    expect((await readUpload(first.id)).buffer.equals(fixture)).toBe(true);
    expect((await readUpload(second.id)).buffer.equals(fixture)).toBe(true);
  });
  it('reads legacy objects, compacts them and removes old copies only after all references move', async () => {
    const key = 'legacy-original.pdf';
    await writeFile(path.join(root, key), fixture);
    const first = await db.upload.create({
      data: {
        key,
        name: 'old.pdf',
        mime: 'application/pdf',
        size: fixture.length,
        ownerId: 'storage-test-legacy',
      },
    });
    const second = await db.upload.create({
      data: {
        key,
        name: 'old-copy.pdf',
        mime: 'application/pdf',
        size: fixture.length,
        ownerId: 'storage-test-legacy',
      },
    });
    expect((await readUpload(first.id)).buffer.equals(fixture)).toBe(true);
    expect(await compactUpload(first.id)).toBe(true);
    expect((await readFile(path.join(root, key))).equals(fixture)).toBe(true);
    expect(await compactUpload(second.id)).toBe(true);
    await expect(readFile(path.join(root, key))).rejects.toThrow();
    expect((await readUpload(first.id)).buffer.equals(fixture)).toBe(true);
    expect(await compactUpload(first.id)).toBe(false);
  });
  it('detects corrupted data rather than serving an unreadable attachment', async () => {
    const row = await upload(
      new File([new Uint8Array(fixture)], 'check.pdf', { type: 'application/pdf' }),
      'storage-test-integrity',
    );
    await db.upload.update({ where: { id: row.id }, data: { sha256: '0'.repeat(64) } });
    await expect(readUpload(row.id)).rejects.toThrow('verification');
  });
});
