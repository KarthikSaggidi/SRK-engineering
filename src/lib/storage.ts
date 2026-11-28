import { mkdir, writeFile, readFile, link, unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { fileTypeFromBuffer } from 'file-type';
import { db } from './db';
import { AppError } from './errors';
import { compressBuffer, decompressBuffer, digest } from './compression';
const allowed: Record<string, string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
};
function s3() {
  return new S3Client({
    region: process.env.STORAGE_REGION ?? 'auto',
    endpoint: process.env.STORAGE_ENDPOINT || undefined,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.STORAGE_ACCESS_KEY ?? '',
      secretAccessKey: process.env.STORAGE_SECRET_KEY ?? '',
    },
  });
}
const localRoot = () => path.resolve(process.env.STORAGE_LOCAL_PATH ?? 'storage');
async function storeBlob(buffer: Buffer, mime: string, extension: string) {
  const packed = await compressBuffer(buffer);
  const key = `v1-${digest(packed.buffer)}.${extension}${packed.encoding === 'br' ? '.br' : ''}`;
  if (process.env.STORAGE_PROVIDER === 's3') {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await s3().send(
          new PutObjectCommand({
            Bucket: process.env.STORAGE_BUCKET,
            Key: key,
            Body: packed.buffer,
            ContentType: packed.encoding === 'identity' ? mime : 'application/octet-stream',
            ServerSideEncryption: 'AES256',
            IfNoneMatch: '*',
          }),
        );
        break;
      } catch (error) {
        // A concurrent upload of the same bytes already owns this object.
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
          ?.httpStatusCode;
        if (status === 412) break;
        if (status !== 409 || attempt === 2) throw error;
      }
    }
  } else {
    const root = localRoot();
    await mkdir(root, { recursive: true, mode: 0o700 });
    const temporary = path.join(root, `.upload-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, packed.buffer, { mode: 0o600, flag: 'wx' });
      try {
        // Publish a complete object atomically; never expose a half-written file.
        await link(temporary, path.join(root, key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
  }
  return {
    key,
    encoding: packed.encoding,
    storedSize: packed.buffer.length,
    sha256: digest(buffer),
  };
}
export async function upload(file: File, userId: string) {
  const max = Number(process.env.UPLOAD_MAX_SIZE ?? 10485760);
  if (file.size > max || file.size === 0)
    throw new AppError('File is empty or exceeds the upload size limit.');
  const buffer = Buffer.from(await file.arrayBuffer());
  const type = await fileTypeFromBuffer(buffer);
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!type || !allowed[type.mime]?.includes(extension))
    throw new AppError('Only genuine PNG, JPEG, WebP and PDF files are accepted.');
  if (type.mime.startsWith('image/')) {
    try {
      const meta = await sharp(buffer, { limitInputPixels: 25000000 }).metadata();
      if (!meta.width || !meta.height || meta.width > 10000 || meta.height > 10000)
        throw new Error('dimensions');
      await sharp(buffer, { limitInputPixels: 25000000 }).stats();
    } catch {
      throw new AppError('Image is corrupt or exceeds the supported dimensions.');
    }
  }
  if (type.mime === 'application/pdf') {
    const text = buffer.toString('latin1');
    if (/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA)\b/i.test(text))
      throw new AppError('Active PDF content is not accepted.');
  }
  const stored = await storeBlob(buffer, type.mime, type.ext);
  return db.upload.create({
    data: {
      name: path.basename(file.name).slice(0, 200),
      ...stored,
      mime: type.mime,
      size: file.size,
      ownerId: userId,
    },
  });
}
export async function readUpload(id: string) {
  const file = await db.upload.findUnique({ where: { id } });
  if (!file) throw new AppError('File not found.', 404);
  const stored =
    process.env.STORAGE_PROVIDER === 's3'
      ? Buffer.from(
          await (
            await s3().send(
              new GetObjectCommand({ Bucket: process.env.STORAGE_BUCKET, Key: file.key }),
            )
          ).Body!.transformToByteArray(),
        )
      : await readFile(path.join(localRoot(), path.basename(file.key)));
  if (!['identity', 'br'].includes(file.encoding))
    throw new AppError('Unknown file encoding.', 500);
  const buffer = file.encoding === 'br' ? await decompressBuffer(stored, file.size) : stored;
  if (buffer.length !== file.size || (file.sha256 && digest(buffer) !== file.sha256))
    throw new AppError('Stored file verification failed.', 500);
  return { file, buffer };
}

export async function compactUpload(id: string) {
  const { file, buffer } = await readUpload(id);
  const extension = allowed[file.mime]?.[0];
  if (!extension) throw new AppError('Unsupported stored file type.');
  const stored = await storeBlob(buffer, file.mime, extension);
  if (
    file.key === stored.key &&
    file.storedSize === stored.storedSize &&
    file.sha256 === stored.sha256
  )
    return false;
  const updated = await db.upload.updateMany({
    where: { id, key: file.key, encoding: file.encoding },
    data: stored,
  });
  if (
    updated.count &&
    file.key !== stored.key &&
    !(await db.upload.count({ where: { key: file.key } }))
  ) {
    if (process.env.STORAGE_PROVIDER === 's3')
      await s3().send(
        new DeleteObjectCommand({ Bucket: process.env.STORAGE_BUCKET, Key: file.key }),
      );
    else await unlink(path.join(localRoot(), path.basename(file.key)));
  }
  return updated.count > 0;
}

const imageCache = new Map<string, string>();
export async function imageData(id: string) {
  const cached = imageCache.get(id);
  if (cached) return cached;
  const { file, buffer } = await readUpload(id);
  if (!file.mime.startsWith('image/')) throw new AppError('Company assets must be images.');
  const normalized = await sharp(buffer, { limitInputPixels: 25000000 })
    .resize({ width: 1200, height: 600, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
  const data = `data:image/png;base64,${normalized.toString('base64')}`;
  if (imageCache.size >= 32) imageCache.delete(imageCache.keys().next().value!);
  imageCache.set(id, data);
  return data;
}
