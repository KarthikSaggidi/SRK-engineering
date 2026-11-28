import 'dotenv/config';
import { db } from '../src/lib/db';
import { notify, setting } from '../src/services/shared';
import { balance } from '../src/services/documents';
import { today } from '../src/lib/format';
export async function generateNotifications() {
  const preferences = await setting('notifications', {
    overdue: true,
    upcoming: true,
    expiring: true,
  });
  const now = today((await setting('general', { timezone: 'Asia/Kolkata' })).timezone),
    later = new Date(now);
  later.setUTCDate(later.getUTCDate() + 7);
  const max = later.toISOString().slice(0, 10);
  const documents = await db.document.findMany({
    where: { dueDate: { lte: later }, status: { in: ['ISSUED', 'SENT'] } },
  });
  for (const doc of documents) {
    const due = doc.dueDate!.toISOString().slice(0, 10);
    if (doc.kind === 'INVOICE') {
      const b = await balance(db, doc.id);
      if (Number(b.balance) <= 0) continue;
      if (due < now && preferences.overdue)
        await notify(
          db,
          `overdue:${doc.id}:${due}`,
          `Invoice ${doc.number} is overdue`,
          `/invoices/${doc.id}`,
        );
      else if (due >= now && due <= max && preferences.upcoming)
        await notify(
          db,
          `due:${doc.id}:${due}`,
          `Invoice ${doc.number} is due soon`,
          `/invoices/${doc.id}`,
        );
    }
    if (doc.kind === 'QUOTATION' && due >= now && preferences.expiring)
      await notify(
        db,
        `expiring:${doc.id}:${due}`,
        `Quotation ${doc.number} expires soon`,
        `/quotations/${doc.id}`,
      );
  }
  await db.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
if (process.argv[1]?.endsWith('notify.ts'))
  generateNotifications()
    .then(() => console.log('Due-date checks completed.'))
    .finally(() => db.$disconnect());
