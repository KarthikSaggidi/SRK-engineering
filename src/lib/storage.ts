import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { fileTypeFromBuffer } from 'file-type';
import { db } from './db';
import { AppError } from './errors';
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
  const key = `${randomUUID()}.${type.ext}`;
  if (process.env.STORAGE_PROVIDER === 's3') {
    await s3().send(
      new PutObjectCommand({
        Bucket: process.env.STORAGE_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: type.mime,
        ServerSideEncryption: 'AES256',
      }),
    );
  } else {
    const root = path.resolve(process.env.STORAGE_LOCAL_PATH ?? 'storage');
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, key), buffer, { mode: 0o600 });
  }
  return db.upload.create({
    data: {
      name: path.basename(file.name).slice(0, 200),
      key,
      mime: type.mime,
      size: file.size,
      ownerId: userId,
    },
  });
}
export async function readUpload(id: string) {
  const file = await db.upload.findUnique({ where: { id } });
  if (!file) throw new AppError('File not found.', 404);
  const buffer =
    process.env.STORAGE_PROVIDER === 's3'
      ? Buffer.from(
          await (
            await s3().send(
              new GetObjectCommand({ Bucket: process.env.STORAGE_BUCKET, Key: file.key }),
            )
          ).Body!.transformToByteArray(),
        )
      : await readFile(
          path.join(
            path.resolve(process.env.STORAGE_LOCAL_PATH ?? 'storage'),
            path.basename(file.key),
          ),
        );
  return { file, buffer };
}

const imageCache = new Map<string, string>();
export async function imageData(id: string) {
  const cached = imageCache.get(id);
  if (cached) return cached;
  const { file, buffer } = await readUpload(id);
  if (!file.mime.startsWith('image/')) throw new AppError('Company assets must be images.');
  const normalized = await sharp(buffer, { limitInputPixels: 25000000 })
    .resize({ width: 1200, height: 600, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
  const data = `data:image/png;base64,${normalized.toString('base64')}`;
  if (imageCache.size >= 32) imageCache.delete(imageCache.keys().next().value!);
  imageCache.set(id, data);
  return data;
}
