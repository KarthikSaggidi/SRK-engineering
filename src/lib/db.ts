import { PrismaClient, Prisma } from '@prisma/client';
import { setTimeout as retryDelay } from 'node:timers/promises';
const globalDB = globalThis as unknown as { prisma?: PrismaClient };
export const db = globalDB.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalDB.prisma = db;
export const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function transaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.$transaction(work, { isolationLevel: 'Serializable', timeout: 20000 });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        (e.code === 'P2034' || e.code === 'P2002') &&
        attempt < 4
      ) {
        // Stagger conflicting requests so simultaneous document creation can settle.
        await retryDelay(10 * 2 ** attempt + Math.floor(Math.random() * 15));
        continue;
      }
      throw e;
    }
  }
  throw new Error('Transaction retry exhausted');
}
