import Decimal from 'decimal.js';
import type { Prisma } from '@prisma/client';
import { db, json, transaction } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { paymentSchema } from '@/schemas';
import { audit, found, notify, number, pageParams, setting, type Actor } from './shared';
import { balance, buildSnapshot } from './documents';
import { emptyData, newLine, paymentMethods } from '@/config/defaults';
import { renderDocument, htmlDocument, documentCSS } from '@/lib/renderer';
import type { Party } from '@/types/domain';
import { storeSnapshot } from '@/lib/snapshot-storage';
async function allocate(
  tx: Prisma.TransactionClient,
  paymentId: string,
  allocations: { documentId: string; amount: string }[],
  confirmAdvance: boolean,
) {
  const payment = found(
    await tx.payment.findUnique({ where: { id: paymentId }, include: { refunds: true } }),
  );
  if (payment.status !== 'POSTED') throw new AppError('Reversed payments cannot be allocated.');
  const available = new Decimal(payment.amount.toString()).minus(
    payment.refunds.reduce((s, r) => s.plus(r.amount.toString()), new Decimal(0)),
  );
  const sum = allocations.reduce((s, a) => s.plus(a.amount), new Decimal(0));
  if (sum.gt(available)) throw new AppError('Allocations exceed the available payment amount.');
  if (sum.lt(available) && !confirmAdvance)
    throw new AppError('Confirm that excess payment is retained as customer advance.');
  if (new Set(allocations.map((a) => a.documentId)).size !== allocations.length)
    throw new AppError('Select each invoice only once.');
  await tx.paymentAllocation.deleteMany({ where: { paymentId } });
  for (const a of allocations) {
    const doc = found(await tx.document.findUnique({ where: { id: a.documentId } }));
    if (doc.customerId !== payment.customerId || doc.kind !== 'INVOICE' || doc.status !== 'ISSUED')
      throw new AppError('Allocations require issued invoices for the selected customer.');
    const paymentCurrency = (payment.data as { currency?: string }).currency ?? 'INR';
    if ((doc.data as { currency?: string }).currency !== paymentCurrency)
      throw new AppError(
        'Payment and invoice currencies must match. Cross-currency allocation requires a separate exchange workflow.',
      );
    const b = await balance(tx, doc.id);
    if (new Decimal(a.amount).lte(0) || new Decimal(a.amount).gt(b.balance))
      throw new AppError('Allocation exceeds the current invoice outstanding amount.', 409);
    await tx.paymentAllocation.create({
      data: { paymentId, documentId: doc.id, amount: a.amount },
    });
  }
}
export async function createPayment(input: unknown, actor: Actor) {
  const value = paymentSchema.parse(input);
  return transaction(async (tx) => {
    const existing = await tx.payment.findUnique({
      where: { idempotencyKey: value.idempotencyKey },
    });
    if (existing) return existing;
    const customer = found(
      await tx.customer.findFirst({ where: { id: value.customerId, active: true } }),
      'Customer',
    );
    const allowedMethods = await setting('payment-methods', paymentMethods, tx);
    if (!allowedMethods.includes(value.method))
      throw new AppError('This payment method is disabled. Choose an enabled method.');
    const currency = value.currency ?? (await setting('general', { currency: 'INR' }, tx)).currency;
    const assigned = await number(tx, 'PAYMENT', new Date(value.date));
    const receiptData = {
      ...emptyData(),
      customer: customer.data as unknown as Party,
      currency,
      reference: value.reference,
      items: [
        {
          ...newLine(),
          name: `Payment received · ${value.method}`,
          description: value.notes,
          price: value.amount,
          exempt: true,
        },
      ],
      paymentTerms: '',
      terms: 'Payment receipt',
    };
    const receipt = await buildSnapshot(tx, {
      kind: 'RECEIPT',
      data: json(receiptData),
      templateId: null,
    });
    receipt.renderedBody = renderDocument(
      { kind: 'RECEIPT', number: assigned, date: value.date, dueDate: null, status: 'ISSUED' },
      receipt,
    );
    receipt.renderedCSS = documentCSS;
    receipt.renderedHtml = htmlDocument(receipt.renderedBody, receipt.template);
    const payment = await tx.payment.create({
      data: {
        number: assigned,
        customerId: value.customerId,
        date: new Date(value.date),
        amount: value.amount,
        method: value.method,
        reference: value.reference,
        notes: value.notes,
        idempotencyKey: value.idempotencyKey,
        data: json({
          receipt: await storeSnapshot(receipt),
          currency,
          bankId: value.bankId,
          chequeNumber: value.chequeNumber,
          proofId: value.proofId,
        }),
      },
    });
    await allocate(tx, payment.id, value.allocations, value.confirmAdvance);
    await audit(tx, actor, 'PAYMENT_CREATED', 'PAYMENT', payment.id, {
      amount: value.amount,
      allocations: value.allocations,
    });
    await notify(tx, `payment:${payment.id}`, `Payment ${payment.number} recorded`, '/payments');
    return payment;
  });
}
export async function paymentAction(
  id: string,
  action: string,
  input: Record<string, unknown>,
  actor: Actor,
) {
  return transaction(async (tx) => {
    const payment = found(
      await tx.payment.findUnique({ where: { id }, include: { allocations: true, refunds: true } }),
      'Payment',
    );
    if (action === 'allocate') {
      const parsed = paymentSchema.pick({ allocations: true, confirmAdvance: true }).parse(input);
      await allocate(tx, id, parsed.allocations, parsed.confirmAdvance);
      await audit(
        tx,
        actor,
        'PAYMENT_REALLOCATED',
        'PAYMENT',
        id,
        { before: payment.allocations, after: parsed.allocations },
        String(input.reason ?? 'Allocation updated'),
      );
      return payment;
    }
    if (action === 'reverse') {
      const reason = String(input.reason ?? '').trim();
      if (reason.length < 5)
        throw new AppError('A reason of at least five characters is required.');
      if (payment.refunds.length) throw new AppError('Refunded payments cannot be reversed.');
      if (payment.status !== 'POSTED') throw new AppError('Payment is already reversed.', 409);
      const result = await tx.payment.update({ where: { id }, data: { status: 'REVERSED' } });
      await audit(tx, actor, 'PAYMENT_REVERSED', 'PAYMENT', id, undefined, reason);
      await notify(tx, `reversal:${id}`, `${payment.number} was reversed`, '/payments');
      return result;
    }
    if (action === 'refund') {
      const amount = new Decimal(String(input.amount ?? '0'));
      const key = String(input.idempotencyKey ?? '');
      if (key.length < 16) throw new AppError('Idempotency key is required.');
      const existing = await tx.refund.findUnique({ where: { idempotencyKey: key } });
      if (existing) return existing;
      const reason = String(input.reason ?? '').trim();
      if (reason.length < 5) throw new AppError('A refund reason is required.');
      const refunded = payment.refunds.reduce(
        (s, r) => s.plus(r.amount.toString()),
        new Decimal(0),
      );
      if (
        payment.status !== 'POSTED' ||
        amount.lte(0) ||
        amount.decimalPlaces() > 2 ||
        amount.gt(new Decimal(payment.amount.toString()).minus(refunded))
      )
        throw new AppError('Invalid refund amount.');
      const available = new Decimal(payment.amount.toString()).minus(refunded).minus(amount);
      let excess = payment.allocations
        .reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0))
        .minus(available);
      for (const allocation of payment.allocations) {
        if (excess.lte(0)) break;
        const released = Decimal.min(excess, allocation.amount.toString());
        const remaining = new Decimal(allocation.amount.toString()).minus(released);
        if (remaining.eq(0)) await tx.paymentAllocation.delete({ where: { id: allocation.id } });
        else
          await tx.paymentAllocation.update({
            where: { id: allocation.id },
            data: { amount: remaining.toFixed(2) },
          });
        excess = excess.minus(released);
      }
      const result = await tx.refund.create({
        data: { paymentId: id, amount: amount.toFixed(2), reason, idempotencyKey: key },
      });
      await audit(
        tx,
        actor,
        'REFUND_CREATED',
        'PAYMENT',
        id,
        { amount: amount.toFixed(2), allocationsBefore: payment.allocations },
        reason,
      );
      return result;
    }
    throw new AppError('Unknown payment action.', 404);
  });
}
export async function listPayments(url: URL) {
  const { page, limit, skip } = pageParams(url),
    q = url.searchParams.get('q') ?? '';
  const where: Prisma.PaymentWhereInput = {
    ...(url.searchParams.get('customerId')
      ? { customerId: url.searchParams.get('customerId')! }
      : {}),
    ...(url.searchParams.get('method') ? { method: url.searchParams.get('method')! } : {}),
    ...(q
      ? {
          OR: [
            { number: { contains: q, mode: 'insensitive' } },
            { reference: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
    ...(url.searchParams.get('from') || url.searchParams.get('to')
      ? {
          date: {
            ...(url.searchParams.get('from')
              ? { gte: new Date(url.searchParams.get('from')!) }
              : {}),
            ...(url.searchParams.get('to') ? { lte: new Date(url.searchParams.get('to')!) } : {}),
          },
        }
      : {}),
  };
  const [records, count] = await Promise.all([
    db.payment.findMany({
      where,
      include: {
        customer: true,
        allocations: { include: { document: { select: { number: true } } } },
        refunds: true,
      },
      orderBy: { date: 'desc' },
      skip,
      take: limit,
    }),
    db.payment.count({ where }),
  ]);
  return {
    records: records.map((p) => {
      const allocated = p.allocations.reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0));
      const refunded = p.refunds.reduce((s, r) => s.plus(r.amount.toString()), new Decimal(0));
      const metadata = p.data as {
        currency?: string;
        bankId?: string;
        chequeNumber?: string;
        proofId?: string;
      };
      return {
        ...p,
        data: {
          currency: metadata.currency ?? 'INR',
          bankId: metadata.bankId,
          chequeNumber: metadata.chequeNumber,
          proofId: metadata.proofId,
        },
        allocated: allocated.toFixed(2),
        refunded: refunded.toFixed(2),
        unallocated:
          p.status === 'POSTED'
            ? new Decimal(p.amount.toString()).minus(allocated).minus(refunded).toFixed(2)
            : '0.00',
      };
    }),
    count,
    page,
    limit,
  };
}
