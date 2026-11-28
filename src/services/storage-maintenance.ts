import { db, json } from '@/lib/db';
import { compressJSON, compressBuffer, digest } from '@/lib/compression';
import { compactUpload, readUpload } from '@/lib/storage';
import { decompressJSON } from '@/lib/compression';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '@prisma/client';

async function rewriteArchive<T>(
  table: 'Document' | 'Payment',
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  // Table-owner maintenance only. The exclusive DDL lock prevents any other
  // session from writing while the encoding changes. Rollback restores the
  // trigger automatically if the update or verification fails.
  const trigger = table === 'Document' ? 'document_history' : 'payment_history';
  return db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
      await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER ${trigger}`);
      const result = await work(tx);
      await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER ${trigger}`);
      return result;
    },
    { timeout: 20000 },
  );
}

async function* batches<T extends { id: string }>(fetch: (after: string) => Promise<T[]>) {
  let after = '';
  for (;;) {
    const rows = await fetch(after);
    if (!rows.length) return;
    for (const row of rows) yield row;
    after = rows.at(-1)!.id;
  }
}
const page = (after: string) => ({
  where: { id: { gt: after } },
  orderBy: { id: 'asc' as const },
  take: 25,
});

// Encoding-only maintenance: optimistic checks preserve concurrent application changes.
export async function compactStorage(apply = false) {
  const stats = {
    mode: apply ? 'applied' : 'preview',
    snapshotsChanged: 0,
    receiptsChanged: 0,
    uploadsChanged: 0,
    jsonBytesBefore: 0,
    jsonBytesAfter: 0,
    uploadBytesBefore: 0,
    uploadBytesAfter: 0,
    remoteUploadsSkipped: process.env.STORAGE_PROVIDER === 's3',
  };
  for (const model of ['document', 'creditNote'] as const) {
    for await (const row of batches((after) =>
      model === 'document'
        ? db.document.findMany({
            ...page(after),
            select: { id: true, snapshot: true, updatedAt: true },
          })
        : db.creditNote.findMany({ ...page(after), select: { id: true, snapshot: true } }),
    )) {
      if (!row.snapshot) continue;
      const packed = json(await compressJSON(row.snapshot));
      const before = JSON.stringify(row.snapshot),
        after = JSON.stringify(packed);
      stats.jsonBytesBefore += Buffer.byteLength(before);
      stats.jsonBytesAfter += Buffer.byteLength(after);
      if (Buffer.byteLength(after) >= Buffer.byteLength(before)) continue;
      if (!isDeepStrictEqual(await decompressJSON(packed), row.snapshot))
        throw new Error('Snapshot round-trip verification failed; no rewrite attempted.');
      if (apply) {
        const args = {
          where: { id: row.id, snapshot: { equals: row.snapshot } },
          data: { snapshot: packed },
        };
        const changed =
          model === 'document'
            ? await rewriteArchive('Document', (tx) =>
                tx.document.updateMany({
                  ...args,
                  data: {
                    ...args.data,
                    ...('updatedAt' in row && row.updatedAt instanceof Date
                      ? { updatedAt: row.updatedAt }
                      : {}),
                  },
                }),
              )
            : await db.creditNote.updateMany(args);
        stats.snapshotsChanged += changed.count;
      } else stats.snapshotsChanged++;
    }
  }
  for await (const row of batches((after) =>
    db.payment.findMany({ ...page(after), select: { id: true, data: true } }),
  )) {
    const data = row.data as Record<string, unknown>;
    if (!data.receipt) continue;
    const packed = json({ ...data, receipt: await compressJSON(data.receipt) });
    const before = JSON.stringify(data),
      after = JSON.stringify(packed);
    stats.jsonBytesBefore += Buffer.byteLength(before);
    stats.jsonBytesAfter += Buffer.byteLength(after);
    if (Buffer.byteLength(after) >= Buffer.byteLength(before)) continue;
    if (apply) {
      if (
        !isDeepStrictEqual(
          {
            ...(packed as object),
            receipt: await decompressJSON((packed as Record<string, unknown>).receipt),
          },
          data,
        )
      )
        throw new Error('Receipt round-trip verification failed; no rewrite attempted.');
      const changed = await rewriteArchive('Payment', (tx) =>
        tx.payment.updateMany({
          where: { id: row.id, data: { equals: json(row.data) } },
          data: { data: packed },
        }),
      );
      stats.receiptsChanged += changed.count;
    } else stats.receiptsChanged++;
  }
  if (!stats.remoteUploadsSkipped) {
    const originalObjects = new Map<string, number>(),
      compactObjects = new Map<string, number>();
    for await (const row of batches((after) =>
      db.upload.findMany({ ...page(after), select: { id: true } }),
    )) {
      const { file, buffer } = await readUpload(row.id);
      originalObjects.set(file.key, file.storedSize ?? file.size);
      const packed = await compressBuffer(buffer);
      compactObjects.set(digest(packed.buffer), packed.buffer.length);
      if (apply && (await compactUpload(row.id))) stats.uploadsChanged++;
      else if (!apply && (!file.key.startsWith('v1-') || !file.sha256)) stats.uploadsChanged++;
    }
    stats.uploadBytesBefore = [...originalObjects.values()].reduce((sum, n) => sum + n, 0);
    stats.uploadBytesAfter = [...compactObjects.values()].reduce((sum, n) => sum + n, 0);
  }
  return stats;
}
