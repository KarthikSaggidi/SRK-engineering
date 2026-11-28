import Decimal from 'decimal.js';
import { db } from '@/lib/db';
import { financialState } from './documents';
import { setting } from './shared';
import { today } from '@/lib/format';
export async function dashboard(url: URL) {
  const businessDay = today((await setting('general', { timezone: 'Asia/Kolkata' })).timezone);
  const from = url.searchParams.get('from'),
    to = url.searchParams.get('to');
  const date = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) };
  const currency =
    url.searchParams.get('currency') || (await setting('general', { currency: 'INR' })).currency;
  const [allDocuments, allPayments, activity] = await Promise.all([
    db.document.findMany({
      where: { ...(from || to ? { date } : {}), data: { path: ['currency'], equals: currency } },
      select: {
        id: true,
        kind: true,
        number: true,
        status: true,
        customerId: true,
        date: true,
        dueDate: true,
        total: true,
        createdAt: true,
        customer: { select: { name: true } },
        allocations: { where: { payment: { status: 'POSTED' } }, select: { amount: true } },
        creditNotes: { select: { amount: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    db.payment.findMany({
      where: { ...(from || to ? { date } : {}), data: { path: ['currency'], equals: currency } },
      select: {
        id: true,
        number: true,
        status: true,
        customerId: true,
        date: true,
        amount: true,
        method: true,
        reference: true,
        refunds: true,
        customer: { select: { name: true } },
        allocations: { select: { amount: true } },
      },
      orderBy: { date: 'desc' },
    }),
    db.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, userName: true, action: true, entityType: true, createdAt: true },
    }),
  ]);
  const documents = allDocuments,
    payments = allPayments;
  const invoices = documents
    .filter((d) => d.kind === 'INVOICE')
    .map((d) => ({ ...d, ...financialState(d, businessDay) }));
  const issued = invoices.filter((d) => d.status === 'ISSUED');
  const validPayments = payments.filter((p) => p.status === 'POSTED');
  const net = (p: (typeof payments)[number]) =>
    new Decimal(p.amount.toString()).minus(
      p.refunds.reduce((s, r) => s.plus(r.amount.toString()), new Decimal(0)),
    );
  const sum = (values: string[]) => values.reduce((s, v) => s.plus(v), new Decimal(0)).toFixed(2);
  const revenue = validPayments.reduce((s, p) => s.plus(net(p)), new Decimal(0)).toFixed(2);
  const quotations = documents.filter((d) => d.kind === 'QUOTATION'),
    form22 = documents.filter((d) => d.kind === 'FORM22');
  const months = new Map<
    string,
    {
      month: string;
      invoiced: number;
      collected: number;
      invoices: number;
      quotations: number;
      certificates: number;
    }
  >();
  for (let i = 11; i >= 0; i--) {
    const now = new Date(businessDay);
    now.setUTCDate(1);
    now.setUTCMonth(now.getUTCMonth() - i);
    const key = now.toISOString().slice(0, 7);
    months.set(key, {
      month: key,
      invoiced: 0,
      collected: 0,
      invoices: 0,
      quotations: 0,
      certificates: 0,
    });
  }
  for (const d of documents) {
    const m = months.get(d.date.toISOString().slice(0, 7));
    if (m) {
      if (d.kind === 'INVOICE') {
        m.invoices++;
        if (d.status === 'ISSUED') m.invoiced += Number(d.total);
      }
      if (d.kind === 'QUOTATION') m.quotations++;
      if (d.kind === 'FORM22') m.certificates++;
    }
  }
  for (const p of validPayments) {
    const m = months.get(p.date.toISOString().slice(0, 7));
    if (m) m.collected += net(p).toNumber();
  }
  const methodMap = new Map<string, Decimal>();
  for (const p of validPayments)
    methodMap.set(p.method, (methodMap.get(p.method) ?? new Decimal(0)).plus(net(p)));
  return {
    currency,
    summary: {
      revenue,
      paid: sum(issued.map((d) => d.paid)),
      invoiced: sum(issued.map((d) => d.total.toString())),
      outstanding: sum(issued.map((d) => d.balance)),
      overdue: sum(issued.filter((d) => d.paymentStatus === 'OVERDUE').map((d) => d.balance)),
      invoices: invoices.length,
      quotations: quotations.length,
      form22: form22.length,
      payments: validPayments.length,
      advances: validPayments
        .reduce(
          (s, p) =>
            s
              .plus(net(p))
              .minus(p.allocations.reduce((a, r) => a.plus(r.amount.toString()), new Decimal(0))),
          new Decimal(0),
        )
        .toFixed(2),
      refunds: sum(payments.flatMap((p) => p.refunds.map((r) => r.amount.toString()))),
      today: validPayments
        .filter((p) => p.date.toISOString().slice(0, 10) === businessDay)
        .reduce((s, p) => s.plus(net(p)), new Decimal(0))
        .toFixed(2),
    },
    trend: [...months.values()],
    paymentStatus: ['PAID', 'PARTIALLY_PAID', 'UNPAID', 'OVERDUE'].map((name) => ({
      name,
      value: issued.filter((d) => d.paymentStatus === name).length,
    })),
    paymentMethods: [...methodMap].map(([name, value]) => ({ name, value: value.toNumber() })),
    conversion: {
      converted: quotations.filter((d) => d.status === 'CONVERTED').length,
      total: quotations.length,
    },
    recentInvoices: invoices.slice(0, 6),
    recentQuotations: quotations.slice(0, 5),
    recentForm22: form22.slice(0, 5),
    recentPayments: payments.slice(0, 5),
    outstanding: issued.filter((d) => Number(d.balance) > 0).slice(0, 8),
    upcoming: issued
      .filter(
        (d) =>
          Number(d.balance) > 0 && d.dueDate && d.dueDate.toISOString().slice(0, 10) >= businessDay,
      )
      .sort((a, b) => Number(a.dueDate) - Number(b.dueDate))
      .slice(0, 5),
    expiring: quotations
      .filter(
        (d) =>
          ['SENT', 'DRAFT'].includes(d.status) &&
          d.dueDate &&
          d.dueDate.toISOString().slice(0, 10) >= businessDay,
      )
      .slice(0, 5),
    activity,
  };
}
