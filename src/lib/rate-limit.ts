import { db } from './db';
import { AppError } from './errors';
export async function rateLimit(key: string, limit = 10, seconds = 900) {
  const now = new Date();
  const item = await db.rateLimit.upsert({
    where: { key },
    create: { key, count: 1, expiresAt: new Date(now.getTime() + seconds * 1000) },
    update: { count: { increment: 1 } },
  });
  if (item.expiresAt < now) {
    await db.rateLimit.updateMany({
      where: { key, expiresAt: { lt: now } },
      data: { count: 1, expiresAt: new Date(now.getTime() + seconds * 1000) },
    });
    return;
  }
  if (item.count > limit) throw new AppError('Too many attempts. Please try again later.', 429);
}
