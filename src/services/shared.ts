import type { Prisma, User } from '@prisma/client';
import { db, json } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { monthNames } from '@/types/preferences';
import { defaultBusiness } from '@/config/defaults';
import type { Party } from '@/types/domain';
export type Actor = Pick<User, 'id' | 'name' | 'role' | 'permissions'>;
export async function setting<T>(
  key: string,
  fallback: T,
  tx: Prisma.TransactionClient = db,
): Promise<T> {
  const row = await tx.setting.findUnique({ where: { key } });
  return row ? (row.value as T) : fallback;
}
export const business = (tx: Prisma.TransactionClient = db) =>
  setting<Party>('business', defaultBusiness, tx);
export async function audit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  changes?: unknown,
  reason?: string,
) {
  await tx.auditLog.create({
    data: {
      userId: actor.id,
      userName: actor.name,
      action,
      entityType,
      entityId,
      changes: changes ? json(changes) : undefined,
      reason,
    },
  });
}
async function numberSeries(tx: Prisma.TransactionClient, kind: string, date: Date) {
  const defaults: Record<string, string> = {
    INVOICE: 'INV',
    QUOTATION: 'QT',
    FORM22: 'F22',
    PAYMENT: 'PAY',
    CREDIT_NOTE: 'CN',
  };
  const configs = await setting<
    Record<
      string,
      { prefix: string; suffix?: string; padding: number; start: number; reset: string }
    >
  >('sequences', {}, tx);
  if (kind === 'INVOICE' || kind === 'QUOTATION')
    return {
      key: `${kind}:plain`,
      start: configs[kind]?.start ?? 1,
      format: (value: number) => String(value),
    };
  const c = configs[kind] ?? { prefix: defaults[kind], padding: 4, start: 1, reset: 'financial' };
  const year = date.getUTCFullYear();
  const preferences = await setting('general', { financialYear: 'April' }, tx);
  const firstMonth = Math.max(0, monthNames.indexOf(preferences.financialYear));
  const start = date.getUTCMonth() < firstMonth ? year - 1 : year;
  const period =
    c.reset === 'continuous'
      ? ''
      : c.reset === 'calendar'
        ? String(year)
        : `${String(start).slice(-2)}-${String(start + (firstMonth === 0 ? 0 : 1)).slice(-2)}`;
  const key = `${kind}:${period}`;
  return {
    key,
    start: c.start ?? 1,
    format: (value: number) =>
      [c.prefix, period, String(value).padStart(c.padding, '0')].filter(Boolean).join('/') +
      (c.suffix ?? ''),
  };
}
export async function number(tx: Prisma.TransactionClient, kind: string, date: Date) {
  const series = await numberSeries(tx, kind, date);
  const sequence = await tx.sequence.upsert({
    where: { key: series.key },
    create: { key: series.key, value: series.start },
    update: { value: { increment: 1 } },
  });
  const value = Math.max(sequence.value, series.start);
  if (value !== sequence.value)
    await tx.sequence.update({ where: { key: series.key }, data: { value } });
  return series.format(value);
}
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  kind: string,
  date: Date,
  reserve = false,
) {
  const series = await numberSeries(tx, kind, date);
  const sequence = await tx.sequence.findUnique({ where: { key: series.key } });
  let candidate = Math.max(sequence ? sequence.value + 1 : series.start, series.start);
  for (let i = 0; i < 1000; i++, candidate++) {
    const value = reserve ? await number(tx, kind, date) : series.format(candidate);
    if (
      !(await tx.document.findUnique({
        where: { kind_number: { kind, number: value } },
        select: { id: true },
      }))
    )
      return value;
  }
  throw new AppError('No free document number found. Update the numbering settings.');
}
export async function sameNumberSeries(
  tx: Prisma.TransactionClient,
  kind: string,
  a: Date,
  b: Date,
) {
  return (await numberSeries(tx, kind, a)).key === (await numberSeries(tx, kind, b)).key;
}
export function found<T>(value: T | null, entity = 'Record'): T {
  if (!value) throw new AppError(`${entity} was not found.`, 404);
  return value;
}
export async function notify(
  tx: Prisma.TransactionClient,
  eventKey: string,
  title: string,
  href: string,
) {
  const users = await tx.user.findMany({ where: { active: true }, select: { id: true } });
  await tx.notification.createMany({
    data: users.map((u) => ({ userId: u.id, eventKey, title, href })),
    skipDuplicates: true,
  });
}
export function pageParams(url: URL) {
  const page = Math.min(100000, Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1))),
    limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
  return { page, limit, skip: (page - 1) * limit };
}
