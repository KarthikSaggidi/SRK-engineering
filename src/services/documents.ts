import { renderDocument, htmlDocument, templateCSS } from '@/lib/renderer';
import { imageData } from '@/lib/storage';
import { loadSnapshot, storeSnapshot } from '@/lib/snapshot-storage';
import QRCode from 'qrcode';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import { db, json, transaction } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { calculate } from '@/lib/calculations';
import { documentSchema, dataSchema } from '@/schemas';
import { can } from '@/lib/permissions';
import { defaultTemplate, emptyData, newLine, defaultGeneral } from '@/config/defaults';
import { today } from '@/lib/format';
import { dateOnly, invoicePurpose, form22Dates, missingForm22Details } from '@/lib/form22';
import type { DocumentData, Kind, Snapshot, TemplateConfig } from '@/types/domain';
import {
  audit,
  business,
  found,
  number,
  nextDocumentNumber,
  sameNumberSeries,
  pageParams,
  setting,
  type Actor,
} from './shared';
export async function balance(tx: Prisma.TransactionClient, id: string) {
  const doc = found(
    await tx.document.findUnique({
      where: { id },
      include: { allocations: { include: { payment: true } }, creditNotes: true },
    }),
  );
  return financialState(doc, today((await setting('general', defaultGeneral, tx)).timezone));
}
export function financialState(
  doc: {
    total: { toString(): string };
    status: string;
    dueDate: Date | null;
    allocations: { amount: { toString(): string }; payment?: { status: string } }[];
    creditNotes: { amount: { toString(): string } }[];
  },
  businessDay = today(),
) {
  const paid = doc.allocations
    .filter((a) => !a.payment || a.payment.status === 'POSTED')
    .reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0));
  const credit = doc.creditNotes.reduce((s, c) => s.plus(c.amount.toString()), new Decimal(0));
  const outstanding = new Decimal(doc.total.toString()).minus(paid).minus(credit);
  const paymentStatus = outstanding.lte(0)
    ? 'PAID'
    : doc.status === 'ISSUED' && doc.dueDate && doc.dueDate.toISOString().slice(0, 10) < businessDay
      ? 'OVERDUE'
      : paid.gt(0)
        ? 'PARTIALLY_PAID'
        : 'UNPAID';
  return {
    paid: paid.toFixed(2),
    credit: credit.toFixed(2),
    balance: outstanding.toFixed(2),
    paymentStatus,
  };
}
export async function getDocument(id: string, tx: Prisma.TransactionClient = db) {
  const doc = found(
    await tx.document.findUnique({ where: { id }, include: { customer: true } }),
    'Document',
  );
  const businessDay = today((await setting('general', defaultGeneral, tx)).timezone);
  const sourceInvoice =
    doc.kind === 'FORM22' && doc.invoiceId
      ? await tx.document.findUnique({ where: { id: doc.invoiceId }, select: { snapshot: true } })
      : null;
  const sourceCompany = (await loadSnapshot(sourceInvoice?.snapshot ?? null))?.company;
  const result = {
    ...doc,
    snapshot: await loadSnapshot(doc.snapshot),
    ...(sourceCompany ? { sourceCompany } : {}),
    ...(doc.kind === 'INVOICE' ? await balance(tx, id) : {}),
  };
  if (
    result.kind === 'QUOTATION' &&
    ['SENT', 'DRAFT'].includes(result.status) &&
    doc.dueDate &&
    doc.dueDate.toISOString().slice(0, 10) < businessDay
  )
    return { ...result, effectiveStatus: 'EXPIRED' };
  return result;
}
export async function listDocuments(kind: Kind, url: URL) {
  const { page, limit, skip } = pageParams(url);
  const businessDay = today((await setting('general', defaultGeneral)).timezone);
  const q = url.searchParams.get('q') ?? '';
  const status = url.searchParams.get('status');
  const where: Prisma.DocumentWhereInput = {
    kind,
    ...(status === 'EXPIRED'
      ? { status: { in: ['DRAFT', 'SENT'] }, dueDate: { lt: new Date(businessDay) } }
      : status
        ? { status }
        : {}),
    ...(url.searchParams.get('customerId')
      ? { customerId: url.searchParams.get('customerId')! }
      : {}),
    ...(q
      ? {
          OR: [
            { number: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
            { chassis: { contains: q, mode: 'insensitive' } },
            { engine: { contains: q, mode: 'insensitive' } },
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
  const sort = url.searchParams.get('sort');
  const orderBy: Prisma.DocumentOrderByWithRelationInput =
    sort === 'total'
      ? { total: 'desc' }
      : sort === 'number'
        ? { number: 'asc' }
        : { createdAt: 'desc' };
  const [records, count] = await Promise.all([
    db.document.findMany({
      where,
      ...(url.searchParams.get('paymentStatus') ? {} : { skip, take: limit }),
      orderBy,
      omit: { snapshot: true },
      include: {
        customer: true,
        allocations: { where: { payment: { status: 'POSTED' } }, select: { amount: true } },
        creditNotes: { select: { amount: true } },
      },
    }),
    db.document.count({ where }),
  ]);
  const enriched = await Promise.all(
    records.map(async (r) => ({
      ...r,
      ...(kind === 'INVOICE' ? financialState(r, businessDay) : {}),
      effectiveStatus:
        kind === 'QUOTATION' &&
        ['DRAFT', 'SENT'].includes(r.status) &&
        r.dueDate &&
        r.dueDate.toISOString().slice(0, 10) < businessDay
          ? 'EXPIRED'
          : r.status,
    })),
  );
  const paymentStatus = url.searchParams.get('paymentStatus');
  const filtered = paymentStatus
    ? enriched.filter(
        (r) =>
          r.status === 'ISSUED' &&
          (paymentStatus === 'OUTSTANDING'
            ? Number(r.balance) > 0
            : r.paymentStatus === paymentStatus),
      )
    : enriched;
  return {
    records: paymentStatus ? filtered.slice(skip, skip + limit) : filtered,
    count: paymentStatus ? filtered.length : count,
    page,
    limit,
  };
}
function form22Data(
  source: DocumentData,
  invoiceNumber: string,
  current?: DocumentData,
  dates?: { receivedDate: string; deliveryDate: string },
): DocumentData {
  return {
    ...structuredClone(source),
    reference: invoiceNumber,
    internalNotes: '',
    vehicle: {
      ...current?.vehicle,
      ...source.vehicle,
      ...dates,
      linkedInvoice: invoiceNumber,
      workDescription: invoicePurpose(source),
    },
    manufacturer: { ...source.manufacturer, ...current?.manufacturer },
  };
}
function checkHandoverDates(
  received: string | Date | null | undefined,
  delivery: string | Date | null | undefined,
  invoiceDate: Date | string,
) {
  const start = dateOnly(received),
    end = dateOnly(delivery) || dateOnly(invoiceDate);
  documentSchema
    .pick({ receivedDate: true, deliveryDate: true })
    .parse({ receivedDate: start || null, deliveryDate: end || null });
  if (start && start > end)
    throw new AppError('Vehicle received date must be on or before the delivery date.', 422);
}
async function syncInvoiceForm22(
  tx: Prisma.TransactionClient,
  invoice: {
    id: string;
    number: string | null;
    customerId: string;
    date: Date;
    receivedDate: Date | null;
    deliveryDate: Date | null;
    data: Prisma.JsonValue;
    snapshot: Prisma.JsonValue | null;
    chassis: string | null;
    engine: string | null;
  },
  actor: Actor,
) {
  const linked = await tx.document.findUnique({ where: { invoiceId: invoice.id } });
  if (linked?.status !== 'DRAFT') return;
  const source = ((await loadSnapshot(invoice.snapshot))?.data ??
    invoice.data) as unknown as DocumentData;
  const dates = form22Dates({ ...invoice, data: source });
  await tx.document.update({
    where: { id: linked.id },
    data: {
      number: invoice.number,
      customerId: invoice.customerId,
      date: new Date(dates.deliveryDate),
      chassis: invoice.chassis,
      engine: invoice.engine,
      data: json(
        form22Data(source, invoice.number ?? '', linked.data as unknown as DocumentData, dates),
      ),
      version: { increment: 1 },
    },
  });
  await audit(tx, actor, 'FORM22_SYNCED_FROM_INVOICE', 'FORM22', linked.id, {
    invoiceId: invoice.id,
  });
}
export async function saveInvoiceVehicleDates(id: string, input: unknown, actor: Actor) {
  if (!can(actor, 'edit')) throw new AppError('Permission denied.', 403);
  const dates = documentSchema
    .pick({ receivedDate: true, deliveryDate: true })
    .required()
    .parse(input);
  return transaction(async (tx) => {
    const invoice = found(await tx.document.findUnique({ where: { id } }), 'Invoice');
    if (invoice.kind !== 'INVOICE' || invoice.status === 'CANCELLED')
      throw new AppError('Select an active invoice.');
    const linked = await tx.document.findUnique({ where: { invoiceId: id } });
    if (linked && linked.status !== 'DRAFT')
      throw new AppError('An issued Form 22 A already preserves these vehicle dates.', 409);
    checkHandoverDates(dates.receivedDate, dates.deliveryDate, invoice.date);
    const result = await tx.document.update({
      where: { id },
      data: {
        receivedDate: dates.receivedDate ? new Date(dates.receivedDate) : null,
        deliveryDate: dates.deliveryDate ? new Date(dates.deliveryDate) : null,
        version: { increment: 1 },
      },
    });
    await syncInvoiceForm22(tx, result, actor);
    await audit(tx, actor, 'INVOICE_VEHICLE_DATES_UPDATED', 'INVOICE', id, {
      receivedDate: dates.receivedDate ?? null,
      deliveryDate: dates.deliveryDate ?? null,
    });
    return result;
  });
}
export async function createForm22(invoiceId: string, actor: Actor) {
  if (!can(actor, 'create')) throw new AppError('Permission denied.', 403);
  return transaction(async (tx) => {
    const invoice = found(await tx.document.findUnique({ where: { id: invoiceId } }), 'Invoice');
    if (invoice.kind !== 'INVOICE' || invoice.status === 'CANCELLED')
      throw new AppError('Select an active invoice.');
    if (!invoice.number) throw new AppError('Save the invoice number before creating Form 22.');
    const existing = await tx.document.findUnique({ where: { invoiceId } });
    if (existing && existing.status !== 'DRAFT') return existing;
    const frozen = await loadSnapshot(invoice.snapshot);
    const source = structuredClone((frozen?.data ?? invoice.data) as unknown as DocumentData);
    const company = frozen?.company ?? (await business(tx));
    source.manufacturer = {
      name: company.name,
      address: company.billingAddress ?? '',
      ...source.manufacturer,
    };
    source.internalNotes = '';
    const template = await tx.template.findFirst({
      where: { kind: 'FORM22', status: { not: 'ARCHIVED' } },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    const dates = form22Dates({ ...invoice, data: source });
    checkHandoverDates(dates.receivedDate, dates.deliveryDate, invoice.date);
    if ((template?.config as unknown as TemplateConfig | undefined)?.layout === 'SRK_FORM22A') {
      const missing = missingForm22Details(source, dates.receivedDate);
      if (missing.length)
        throw new AppError(
          `Complete the invoice before generating Form 22 A: ${missing.join(', ')}.`,
          422,
        );
    }
    const payload = {
      kind: 'FORM22',
      number: invoice.number,
      invoiceId,
      customerId: invoice.customerId,
      date: new Date(dates.deliveryDate),
      total: '0',
      data: json(
        form22Data(
          source,
          invoice.number,
          existing?.data as unknown as DocumentData | undefined,
          dates,
        ),
      ),
      templateId: template?.id,
      chassis: invoice.chassis,
      engine: invoice.engine,
    };
    if (
      existing &&
      existing.templateId === payload.templateId &&
      existing.date.getTime() === payload.date.getTime() &&
      JSON.stringify(existing.data) === JSON.stringify(payload.data)
    )
      return existing;
    const result = existing
      ? await tx.document.update({
          where: { id: existing.id },
          data: { ...payload, version: { increment: 1 } },
        })
      : await tx.document.create({ data: payload });
    await audit(
      tx,
      actor,
      existing ? 'FORM22_REGENERATED_FROM_INVOICE' : 'FORM22_CREATED_FROM_INVOICE',
      'FORM22',
      result.id,
      {
        invoiceId,
        invoiceNumber: invoice.number,
      },
    );
    return result;
  });
}
export async function saveDocument(input: unknown, actor: Actor, id?: string) {
  const candidate = input as Record<string, unknown> | null;
  if (!id && candidate?.kind === 'FORM22')
    return createForm22(
      z.string().min(1, 'Select an invoice to create Form 22.').parse(candidate.invoiceId),
      actor,
    );
  const addressEntry =
    ['QUOTATION', 'INVOICE'].includes(String(candidate?.kind)) && candidate?.customerId === '';
  const value = addressEntry
    ? documentSchema.extend({ customerId: z.literal('') }).parse(input)
    : documentSchema.parse(input);
  if (value.data.gstMode === 'NON_GST') {
    value.data.invoiceType = 'Commercial Invoice';
    value.data.reverseCharge = false;
  }
  for (const key of ['chassis', 'engineNumber', 'motorNumber'])
    if (value.data.vehicle[key])
      value.data.vehicle[key] = value.data.vehicle[key].trim().toUpperCase();
  return transaction(async (tx) => {
    const old = id ? found(await tx.document.findUnique({ where: { id } })) : null;
    if (old && (old.status !== 'DRAFT' || old.kind !== value.kind))
      throw new AppError('Only an editable document of the same type can be changed.', 409);
    if (old && old.version !== value.version)
      throw new AppError('Another administrator changed this document. Reload before saving.', 409);
    const template = value.templateId
      ? found(await tx.template.findUnique({ where: { id: value.templateId } }), 'Template')
      : null;
    if (template && (template.kind !== value.kind || template.status === 'ARCHIVED'))
      throw new AppError('Select a template for this document type.');
    const referenceLayout = (template?.config as unknown as TemplateConfig | undefined)?.layout;
    const referenceQuotation =
      (value.kind === 'QUOTATION' && referenceLayout === 'SRK_QUOTATION') ||
      (value.kind === 'INVOICE' && referenceLayout === 'SRK_INVOICE');
    if (referenceQuotation && value.data.currency !== 'INR')
      throw new AppError(
        'The SRK reference layout uses Indian rupees. Select INR or a standard template.',
      );
    if (value.kind === 'FORM22' && old?.invoiceId) {
      const source = found(
        await tx.document.findUnique({ where: { id: old.invoiceId } }),
        'Invoice',
      );
      if (source.status === 'CANCELLED') throw new AppError('The linked invoice is cancelled.');
      const sourceData = ((await loadSnapshot(source.snapshot))?.data ??
        source.data) as unknown as DocumentData;
      value.customerId = source.customerId;
      const dates = form22Dates({ ...source, data: sourceData });
      value.date = dates.deliveryDate;
      value.data = dataSchema.parse(form22Data(sourceData, source.number ?? '', value.data, dates));
    }
    let customerId = value.customerId;
    if (!customerId) {
      if (!referenceQuotation) throw new AppError('Select a customer first.');
      const address = z
        .string()
        .trim()
        .min(1, 'Enter the To address.')
        .max(5000)
        .parse(value.data.customer.billingAddress);
      if (!address) throw new AppError('Enter the To address.');
      const existing = await tx.customer.findFirst({
        where: {
          name: value.data.customer.name,
          active: true,
          data: { path: ['billingAddress'], equals: address },
        },
      });
      const customer =
        existing ??
        (await tx.customer.create({
          data: {
            name: value.data.customer.name,
            email: value.data.customer.email || '',
            phone: value.data.customer.phone || '',
            gstin: value.data.customer.gstin || '',
            data: json({ ...value.data.customer, billingAddress: address }),
          },
        }));
      customerId = customer.id;
      if (!existing)
        await audit(
          tx,
          actor,
          value.kind === 'INVOICE'
            ? 'CUSTOMER_CREATED_FROM_INVOICE'
            : 'CUSTOMER_CREATED_FROM_QUOTATION',
          'Customer',
          customer.id,
        );
    }
    found(await tx.customer.findFirst({ where: { id: customerId, active: true } }), 'Customer');
    const company = await business(tx);
    const custom = await setting<
      { name: string; label: string; kind: string; required: boolean; active: boolean }[]
    >('custom-fields', [], tx);
    for (const f of custom.filter((f) => f.kind === value.kind && f.required && f.active)) {
      if (value.data.customFields[f.name] === undefined || value.data.customFields[f.name] === '')
        throw new AppError(`${f.label} is required.`, 422);
    }
    const totals = calculate(value.data, String(company.state ?? ''));
    if (new Decimal(totals.total).gte('1000000000000000000'))
      throw new AppError('Document total exceeds the supported financial limit.', 422);
    if (value.data.vehicle.chassis && !/^[A-HJ-NPR-Z0-9-]{5,50}$/i.test(value.data.vehicle.chassis))
      throw new AppError('Chassis / VIN must contain 5–50 valid letters, digits or hyphens.', 422);
    let invoiceNumber: string | undefined;
    if (value.kind === 'INVOICE')
      checkHandoverDates(
        value.receivedDate === undefined ? old?.receivedDate : value.receivedDate,
        value.deliveryDate === undefined ? old?.deliveryDate : value.deliveryDate,
        value.date,
      );
    if (value.kind === 'INVOICE' || value.kind === 'QUOTATION') {
      const mode = value.data.invoiceNumberMode ?? 'AUTO';
      value.data.invoiceNumberMode = mode;
      if (mode === 'MANUAL') {
        invoiceNumber = value.number?.trim();
        if (!invoiceNumber)
          throw new AppError('Enter a document number or select automatic numbering.');
        if (!/^[1-9][0-9]{0,8}$/.test(invoiceNumber))
          throw new AppError('Use a positive document number, for example 21.');
        const duplicate = await tx.document.findUnique({
          where: { kind_number: { kind: value.kind, number: invoiceNumber } },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== old?.id)
          throw new AppError('This document number is already in use. Choose another number.', 409);
        const key = `${value.kind}:plain`;
        const current = await tx.sequence.findUnique({ where: { key } });
        if (!current) await tx.sequence.create({ data: { key, value: Number(invoiceNumber) } });
        else if (current.value < Number(invoiceNumber))
          await tx.sequence.update({ where: { key }, data: { value: Number(invoiceNumber) } });
      } else {
        const previousMode =
          (old?.data as unknown as DocumentData | undefined)?.invoiceNumberMode ?? 'AUTO';
        invoiceNumber =
          old?.number &&
          /^[1-9][0-9]*$/.test(old.number) &&
          previousMode === 'AUTO' &&
          (await sameNumberSeries(tx, value.kind, old.date, new Date(value.date)))
            ? old.number
            : await nextDocumentNumber(tx, value.kind, new Date(value.date), true);
      }
    }
    const row = {
      ...(invoiceNumber ? { number: invoiceNumber } : {}),
      kind: value.kind,
      customerId,
      date: new Date(value.date),
      dueDate: value.dueDate ? new Date(value.dueDate) : null,
      total: value.kind === 'FORM22' ? '0' : totals.total,
      data: json(value.data),
      templateId: value.templateId,
      chassis: value.data.vehicle.chassis || null,
      engine: value.data.vehicle.engineNumber || value.data.vehicle.motorNumber || null,
      ...(value.kind === 'INVOICE'
        ? {
            ...(value.receivedDate !== undefined
              ? { receivedDate: value.receivedDate ? new Date(value.receivedDate) : null }
              : {}),
            ...(value.deliveryDate !== undefined
              ? { deliveryDate: value.deliveryDate ? new Date(value.deliveryDate) : null }
              : {}),
          }
        : {}),
    };
    const result = old
      ? await tx.document.update({
          where: { id: old.id, version: old.version },
          data: { ...row, version: { increment: 1 } },
        })
      : await tx.document.create({ data: row });
    if (value.kind === 'INVOICE') await syncInvoiceForm22(tx, result, actor);
    if (old && invoiceNumber && invoiceNumber !== old.number)
      await audit(tx, actor, 'DOCUMENT_NUMBER_CHANGED', value.kind, result.id, {
        from: old.number,
        to: invoiceNumber,
        mode: value.data.invoiceNumberMode,
      });
    await audit(tx, actor, old ? 'DOCUMENT_UPDATED' : 'DOCUMENT_CREATED', value.kind, result.id, {
      version: result.version,
    });
    return result;
  });
}
export async function buildSnapshot(
  tx: Prisma.TransactionClient,
  doc: {
    data: Prisma.JsonValue | Prisma.InputJsonValue;
    kind: string;
    templateId: string | null;
    invoiceId?: string | null;
  },
  requirePublished = false,
): Promise<Snapshot> {
  const data = doc.data as unknown as DocumentData;
  const sourceInvoice =
    doc.kind === 'FORM22' && doc.invoiceId
      ? await tx.document.findUnique({ where: { id: doc.invoiceId }, select: { snapshot: true } })
      : null;
  const company =
    (await loadSnapshot(sourceInvoice?.snapshot ?? null))?.company ?? (await business(tx));
  const template = doc.templateId
    ? await tx.template.findUnique({ where: { id: doc.templateId } })
    : await tx.template.findFirst({
        where: { kind: doc.kind, isDefault: true, status: 'PUBLISHED' },
      });
  if (requirePublished && template && template.status !== 'PUBLISHED')
    throw new AppError('Publish the selected template before issuing.');
  const banks = await setting<Record<string, unknown>[]>('banks', [], tx);
  const { internalNotes: _, ...publicData } = data;
  void _;
  const custom = await setting<{ name: string; print: boolean }[]>('custom-fields', [], tx);
  publicData.customFields = Object.fromEntries(
    Object.entries(data.customFields).filter(
      ([key]) => !key.startsWith('attachment_') && !custom.some((f) => f.name === key && !f.print),
    ),
  );
  for (const key of ['logo', 'signature', 'seal'] as const) {
    const id = company[`${key}Id`];
    if (id) {
      company[`${key}Data`] = await imageData(id);
    }
  }
  const selectedBank = banks.find((b) => b.id === data.bankId);
  if (selectedBank?.upi)
    selectedBank.qrData = await QRCode.toDataURL(
      `upi://pay?pa=${encodeURIComponent(String(selectedBank.upi))}&pn=${encodeURIComponent(company.name)}`,
    );
  return {
    data: publicData as DocumentData,
    formatting: await setting('general', defaultGeneral, tx),
    company,
    template: template
      ? (template.config as unknown as TemplateConfig)
      : defaultTemplate(doc.kind as Kind),
    totals: calculate(data, String(company.state ?? '')),
    bank: selectedBank,
  };
}
export async function documentAction(
  id: string,
  action: string,
  input: Record<string, unknown>,
  actor: Actor,
) {
  return transaction(async (tx) => {
    const businessDay = today((await setting('general', defaultGeneral, tx)).timezone);
    const doc = found(await tx.document.findUnique({ where: { id } }), 'Document');
    if (action === 'duplicate') {
      if (!can(actor, 'create')) throw new AppError('Permission denied.', 403);
      if (doc.kind === 'FORM22') throw new AppError('Create Form 22 by selecting an invoice.');
      const result = await tx.document.create({
        data: {
          kind: doc.kind,
          ...(['INVOICE', 'QUOTATION'].includes(doc.kind)
            ? { number: await nextDocumentNumber(tx, doc.kind, new Date(businessDay), true) }
            : {}),
          customerId: doc.customerId,
          date: new Date(businessDay),
          dueDate: doc.dueDate,
          total: doc.total,
          data: ['INVOICE', 'QUOTATION'].includes(doc.kind)
            ? json({ ...(doc.data as unknown as DocumentData), invoiceNumberMode: 'AUTO' })
            : (doc.data as Prisma.InputJsonValue),
          templateId: doc.templateId,
          chassis: doc.chassis,
          engine: doc.engine,
        },
      });
      await audit(tx, actor, 'DOCUMENT_DUPLICATED', doc.kind, result.id, { sourceId: id });
      return result;
    }
    if (action === 'issue') {
      if (!can(actor, doc.kind === 'FORM22' ? 'form22.issue' : 'issue'))
        throw new AppError('Issuance permission is required.', 403);
      if (doc.status === 'ISSUED') return doc;
      if (doc.status !== 'DRAFT') throw new AppError('Only saved documents can be issued.', 409);
      const data = doc.data as unknown as DocumentData;
      if (!data.customer.name) throw new AppError('Customer name is required.');
      if (doc.kind === 'FORM22') {
        if (process.env.FORM22_ISSUANCE_ENABLED !== 'true')
          throw new AppError(
            'Form 22 issuance is disabled. Configure the verified statutory template and manufacturer authorization first.',
            403,
          );
        if (doc.invoiceId) {
          const invoice = found(
            await tx.document.findUnique({ where: { id: doc.invoiceId } }),
            'Invoice',
          );
          if (invoice.status !== 'ISSUED')
            throw new AppError('Issue the linked invoice before issuing Form 22.');
        }
        const template = doc.templateId
          ? await tx.template.findUnique({ where: { id: doc.templateId } })
          : null;
        if (!template?.verified || template.status !== 'PUBLISHED' || !template.verification)
          throw new AppError(
            'An independently verified and published Form 22 template is required.',
            403,
          );
        if (
          !doc.chassis ||
          !doc.engine ||
          !data.vehicle.make ||
          !data.vehicle.model ||
          !data.manufacturer.name ||
          !data.manufacturer.signatory
        )
          throw new AppError(
            'Vehicle identifiers, manufacturer and authorized signatory are required.',
          );
        if (
          await tx.document.findFirst({
            where: {
              kind: 'FORM22',
              status: 'ISSUED',
              OR: [
                { chassis: { equals: doc.chassis, mode: 'insensitive' } },
                { engine: { equals: doc.engine, mode: 'insensitive' } },
              ],
              id: { not: id },
            },
          })
        )
          throw new AppError('An issued certificate already exists for this vehicle.', 409);
      } else {
        if (!data.items.length || data.items.some((item) => !item.name.trim()))
          throw new AppError('At least one item is required.');
        if (!data.placeOfSupply) throw new AppError('Place of supply is required.');
        const company = await business(tx);
        if (
          !company.name ||
          company.name === 'Your business' ||
          !company.state ||
          !company.billingAddress
        )
          throw new AppError('Complete the business name, address and state in Settings.');
        if (data.invoiceType === 'Tax Invoice' && !company.gstin)
          throw new AppError('A business GSTIN is required for a Tax Invoice.');
      }
      const snapshot = await buildSnapshot(tx, doc, true);
      const assignedNumber = doc.number ?? (await nextDocumentNumber(tx, doc.kind, doc.date, true));
      const issuedStatus = doc.kind === 'QUOTATION' ? 'SENT' : 'ISSUED';
      snapshot.renderedBody = renderDocument(
        {
          kind: doc.kind as Kind,
          number: assignedNumber,
          date: doc.date.toISOString(),
          dueDate: doc.dueDate?.toISOString() ?? null,
          status: issuedStatus,
        },
        snapshot,
      );
      snapshot.renderedCSS = templateCSS(snapshot.template);
      snapshot.renderedHtml = htmlDocument(snapshot.renderedBody, snapshot.template);
      const result = await tx.document.update({
        where: { id, version: doc.version },
        data: {
          number: assignedNumber,
          status: issuedStatus,
          snapshot: await storeSnapshot(snapshot),
          version: { increment: 1 },
        },
      });
      await audit(tx, actor, 'DOCUMENT_ISSUED', doc.kind, id, { number: result.number });
      return result;
    }
    if (action === 'cancel') {
      if (!can(actor, 'issue')) throw new AppError('Permission denied.', 403);
      const reason = String(input.reason ?? '').trim();
      if (reason.length < 5)
        throw new AppError('A cancellation reason of at least five characters is required.');
      if (doc.kind === 'INVOICE') {
        const b = await balance(tx, id);
        if (new Decimal(b.paid).gt(0) || new Decimal(b.credit).gt(0))
          throw new AppError('Reverse payments and resolve credits before cancellation.');
      }
      if (doc.status === 'CANCELLED') throw new AppError('Document is already cancelled.', 409);
      const result = await tx.document.update({
        where: { id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
      await audit(tx, actor, 'DOCUMENT_CANCELLED', doc.kind, id, undefined, reason);
      return result;
    }
    if (action === 'status') {
      if (doc.kind !== 'QUOTATION' || !can(actor, 'issue'))
        throw new AppError('Permission denied.', 403);
      const status = String(input.status);
      const transitions: Record<string, string[]> = {
        DRAFT: ['SENT'],
        SENT: ['ACCEPTED', 'REJECTED'],
        ACCEPTED: [],
        REJECTED: [],
      };
      if (!(transitions[doc.status] ?? []).includes(status))
        throw new AppError('Invalid quotation status transition.', 409);
      if (status === 'SENT')
        throw new AppError('Use Issue Document to send and freeze this quotation.');
      if (doc.dueDate && doc.dueDate.toISOString().slice(0, 10) < businessDay)
        throw new AppError('This quotation has expired.');
      const result = await tx.document.update({
        where: { id },
        data: { status, version: { increment: 1 } },
      });
      await audit(tx, actor, 'QUOTATION_STATUS', 'QUOTATION', id, { status });
      return result;
    }
    if (action === 'convert') {
      if (!can(actor, 'create') || doc.kind !== 'QUOTATION')
        throw new AppError('Permission denied.', 403);
      const existing = await tx.document.findUnique({ where: { sourceId: id } });
      if (existing) return existing;
      if (doc.status !== 'ACCEPTED') throw new AppError('Accept the quotation before conversion.');
      if (doc.dueDate && doc.dueDate.toISOString().slice(0, 10) < businessDay)
        throw new AppError('Expired quotations cannot be converted.');
      const invoice = await tx.document.create({
        data: {
          kind: 'INVOICE',
          number: await nextDocumentNumber(tx, 'INVOICE', new Date(businessDay), true),
          customerId: doc.customerId,
          date: new Date(businessDay),
          dueDate: null,
          total: doc.total,
          data: json({ ...(doc.data as unknown as DocumentData), invoiceNumberMode: 'AUTO' }),
          sourceId: id,
        },
      });
      await tx.document.update({
        where: { id },
        data: { status: 'CONVERTED', version: { increment: 1 } },
      });
      await audit(tx, actor, 'QUOTATION_CONVERTED', 'QUOTATION', id, { invoiceId: invoice.id });
      return invoice;
    }
    throw new AppError('Unknown document action.', 404);
  });
}
export async function deleteDocument(id: string, actor: Actor) {
  return transaction(async (tx) => {
    const doc = found(await tx.document.findUnique({ where: { id } }));
    if (doc.status !== 'DRAFT') throw new AppError('Only unissued documents may be deleted.', 409);
    if (await tx.document.findUnique({ where: { invoiceId: id } }))
      throw new AppError('Delete the linked Form 22 before deleting this invoice.', 409);
    if (doc.sourceId)
      throw new AppError(
        'Converted documents preserve the quotation link and cannot be deleted. Cancel instead.',
      );
    await tx.document.delete({ where: { id } });
    await audit(tx, actor, 'DRAFT_DELETED', doc.kind, id);
    return { deleted: true };
  });
}
export async function createCredit(
  input: { documentId: string; amount: string; reason: string; idempotencyKey: string },
  actor: Actor,
) {
  return transaction(async (tx) => {
    const existing = await tx.creditNote.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
    const doc = found(await tx.document.findUnique({ where: { id: input.documentId } }));
    if (doc.kind !== 'INVOICE' || doc.status !== 'ISSUED')
      throw new AppError('Select an issued invoice.');
    const b = await balance(tx, doc.id);
    const amount = new Decimal(input.amount);
    if (amount.lte(0) || amount.gt(b.balance))
      throw new AppError(
        'Credit must not exceed the outstanding balance. Refund or reallocate existing payments first.',
      );
    const assigned = await number(tx, 'CREDIT_NOTE', new Date());
    const original = found(await loadSnapshot(doc.snapshot), 'Issued snapshot');
    const creditData = {
      ...emptyData(),
      customer: original.data.customer,
      currency: original.data.currency,
      reference: doc.number ?? '',
      items: [
        {
          ...newLine(),
          name: 'Credit adjustment',
          description: input.reason,
          price: amount.toFixed(2),
          exempt: true,
        },
      ],
      paymentTerms: '',
      terms: input.reason,
    };
    const snapshot = await buildSnapshot(tx, {
      kind: 'CREDIT_NOTE',
      data: json(creditData),
      templateId: null,
    });
    snapshot.company = original.company;
    snapshot.renderedBody = renderDocument(
      {
        kind: 'CREDIT_NOTE',
        number: assigned,
        date: new Date().toISOString(),
        dueDate: null,
        status: 'ISSUED',
      },
      snapshot,
    );
    snapshot.renderedCSS = templateCSS(snapshot.template);
    snapshot.renderedHtml = htmlDocument(snapshot.renderedBody, snapshot.template);
    const result = await tx.creditNote.create({
      data: {
        documentId: doc.id,
        number: assigned,
        amount: amount.toFixed(2),
        reason: input.reason,
        snapshot: await storeSnapshot(snapshot),
        idempotencyKey: input.idempotencyKey,
      },
    });
    await audit(
      tx,
      actor,
      'CREDIT_NOTE_CREATED',
      'CREDIT_NOTE',
      result.id,
      { amount: input.amount },
      input.reason,
    );
    return result;
  });
}
export async function documentSnapshot(id: string, forOutput = false) {
  const doc = await getDocument(id);
  const snapshot = doc.snapshot ?? (await buildSnapshot(db, doc));
  if (forOutput && doc.kind === 'FORM22' && snapshot.template.layout === 'SRK_FORM22A') {
    const missing = missingForm22Details(snapshot.data, snapshot.data.vehicle.receivedDate || '');
    if (missing.length)
      throw new AppError(
        `Complete the linked invoice before printing Form 22 A: ${missing.join(', ')}.`,
        422,
      );
    checkHandoverDates(
      snapshot.data.vehicle.receivedDate,
      snapshot.data.vehicle.deliveryDate,
      doc.date,
    );
  }
  return {
    doc,
    snapshot,
  };
}
export async function documentPayments(id: string) {
  return db.paymentAllocation.findMany({
    where: { documentId: id },
    include: { payment: { include: { refunds: true } } },
    orderBy: { createdAt: 'desc' },
  });
}
