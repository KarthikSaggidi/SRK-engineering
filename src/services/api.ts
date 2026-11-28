import { z } from 'zod';
import { nextDocumentNumber } from './shared';
import { documentPDF } from './document-pdf';
import {
  whatsappStatus,
  whatsappConnect,
  whatsappDispatch,
  whatsappChats,
  whatsappMessages,
  whatsappMedia,
  sendWhatsApp,
} from './whatsapp';
import { db, transaction } from '@/lib/db';
import { parseCSV } from '@/lib/csv';
import { requireUser } from '@/lib/auth';
import { can, permissions, rolePermissions, type Permission } from '@/lib/permissions';
import { AppError, errorResponse } from '@/lib/errors';
import { rateLimit } from '@/lib/rate-limit';
import {
  moduleKind,
  defaultTemplate,
  defaultBusiness,
  defaultGeneral,
  emptyData,
  paymentMethods,
} from '@/config/defaults';
import type { DocumentData, Snapshot, TemplateConfig } from '@/types/domain';
import {
  getDocument,
  listDocuments,
  saveDocument,
  saveInvoiceVehicleDates,
  documentAction,
  deleteDocument,
  createCredit,
  documentSnapshot,
  documentPayments,
  balance,
} from './documents';
import { createPayment, paymentAction, listPayments } from './payments';
import { saveTemplate, templateAction } from './templates';
import { listMaster, saveMaster, archiveMaster, saveUser } from './masters';
import { saveSetting } from './settings';
import { dashboard } from './dashboard';
import { forgotPassword, resetPassword, updateProfile } from './account';
import { setting, found, pageParams, audit } from './shared';
import QRCode from 'qrcode';
import { upload, readUpload, imageData } from '@/lib/storage';
import { renderDocument, htmlDocument } from '@/lib/renderer';
import { generatePDF } from '@/lib/pdf';
import { loadSnapshot } from '@/lib/snapshot-storage';
const ok = (data: unknown, status = 200) =>
  Response.json({ data }, { status, headers: { 'Cache-Control': 'private, no-store' } });
async function readableRecord<T extends object>(record: T) {
  const data = (record as { data?: Record<string, unknown> }).data;
  return {
    ...record,
    ...('snapshot' in record ? { snapshot: await loadSnapshot(record.snapshot) } : {}),
    ...(data?.receipt ? { data: { ...data, receipt: await loadSnapshot(data.receipt) } } : {}),
  };
}
function csrf(request: Request) {
  if (['GET', 'HEAD'].includes(request.method)) return;
  const origin = request.headers.get('origin');
  const expected = new URL(process.env.APP_URL ?? request.url).origin;
  if (!origin || origin !== expected) throw new AppError('Invalid request origin.', 403);
}
async function body(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') ?? 0) > 2 * 1024 * 1024)
    throw new AppError('Request is too large.', 413);
  const text = await request.text();
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new AppError('Request is too large.', 413);
  try {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) throw new AppError('Invalid JSON body.', 400);
    throw error;
  }
}
function csvResponse(rows: Record<string, unknown>[], name: string) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => {
    let text =
      v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const csv =
    '\ufeff' +
    [keys.map(cell).join(','), ...rows.map((row) => keys.map((k) => cell(row[k])).join(','))].join(
      '\r\n',
    );
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
export async function handleAPI(request: Request, path: string[]) {
  try {
    csrf(request);
    const [resource, id, action] = path;
    const method = request.method;
    const url = new URL(request.url);
    if (resource === 'account' && id === 'forgot' && method === 'POST')
      return ok(await forgotPassword(await body(request)));
    if (resource === 'account' && id === 'reset' && method === 'POST')
      return ok(await resetPassword(await body(request)));
    const actor = await requireUser();
    await rateLimit(`api:${actor.id}`, 500, 60);
    const need = (p: Permission) => {
      if (!can(actor, p)) throw new AppError('You do not have permission for this action.', 403);
    };
    if (resource === 'whatsapp') {
      need('whatsapp');
      if (id === 'status' && method === 'GET') return ok(await whatsappStatus(actor));
      if (['connect', 'disconnect'].includes(id) && method === 'POST') {
        need('whatsapp.manage');
        await rateLimit(`wa-connect:${actor.id}`, 6, 60);
        return ok(await whatsappConnect(id as 'connect' | 'disconnect', actor));
      }
      if (id === 'chats' && method === 'GET') return ok(await whatsappChats());
      if (id === 'messages' && method === 'GET') return ok(await whatsappMessages(url));
      if (id === 'media' && method === 'GET') return whatsappMedia(url);
      if (id === 'dispatch' && action && method === 'GET')
        return ok(await whatsappDispatch(action, actor));
      if (id === 'send' && method === 'POST') {
        await rateLimit(`wa-send:${actor.id}`, 20, 60);
        return ok(await sendWhatsApp(await body(request), actor));
      }
      throw new AppError('WhatsApp endpoint not found.', 404);
    }
    if (resource === 'payment-methods' && method === 'GET')
      return ok(await setting('payment-methods', paymentMethods));
    if (resource === 'empty' && method === 'GET') return ok(null);
    if (resource === 'me') {
      if (method === 'GET')
        return ok({
          id: actor.id,
          name: actor.name,
          email: actor.email,
          role: actor.role,
          permissions: permissions.filter((p) => can(actor, p)),
        });
      if (method === 'PATCH') return ok(await updateProfile(await body(request), actor));
    }
    if (resource === 'bootstrap' && method === 'GET') {
      const [business, general, templates, customers, products, banks, taxes, terms, customFields] =
        await Promise.all([
          setting('business', defaultBusiness),
          setting('general', defaultGeneral),
          db.template.findMany({
            where: { status: { not: 'ARCHIVED' } },
            orderBy: { name: 'asc' },
          }),
          db.customer.findMany({ where: { active: true }, take: 100, orderBy: { name: 'asc' } }),
          db.product.findMany({ where: { active: true }, take: 100, orderBy: { name: 'asc' } }),
          setting('banks', []),
          setting('taxes', []),
          setting('terms', []),
          setting('custom-fields', []),
        ]);
      await Promise.all(
        (['logo', 'signature', 'seal'] as const).map(async (key) => {
          const id = business[`${key}Id`];
          if (id) business[`${key}Data`] = await imageData(id);
        }),
      );
      for (const bank of banks as Record<string, unknown>[]) {
        if (bank.upi)
          bank.qrData = await QRCode.toDataURL(
            `upi://pay?pa=${encodeURIComponent(String(bank.upi))}&pn=${encodeURIComponent(business.name)}`,
          );
      }
      const enabledPaymentMethods = await setting('payment-methods', paymentMethods);
      return ok({
        paymentMethods: enabledPaymentMethods,
        business,
        general,
        templates,
        customers,
        products,
        banks,
        taxes,
        terms,
        customFields,
      });
    }
    if (['invoice-number', 'quotation-number'].includes(resource) && method === 'GET') {
      const date = z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((v) => !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v)
        .parse(url.searchParams.get('date'));
      return ok({
        number: await nextDocumentNumber(
          db,
          resource === 'invoice-number' ? 'INVOICE' : 'QUOTATION',
          new Date(date),
        ),
      });
    }
    if (resource === 'dashboard' && method === 'GET') return ok(await dashboard(url));
    if (['invoices', 'quotations', 'form22'].includes(resource)) {
      const kind = moduleKind(resource);
      if (!id) {
        if (method === 'GET') return ok(await listDocuments(kind, url));
        if (method === 'POST') {
          need('create');
          const input = await body(request);
          return ok(await readableRecord(await saveDocument({ ...input, kind }, actor)), 201);
        }
      } else {
        const record = await getDocument(id);
        if (record.kind !== kind) throw new AppError('Document not found.', 404);
        if (!action) {
          if (method === 'GET') return ok(record);
          if (method === 'PATCH') {
            need('edit');
            return ok(
              await readableRecord(
                await saveDocument({ ...(await body(request)), kind }, actor, id),
              ),
            );
          }
          if (method === 'DELETE') {
            need('delete');
            return ok(await deleteDocument(id, actor));
          }
        }
        if (action === 'payments' && method === 'GET') return ok(await documentPayments(id));
        if (kind === 'INVOICE' && action === 'vehicle-dates' && method === 'POST')
          return ok(
            await readableRecord(await saveInvoiceVehicleDates(id, await body(request), actor)),
          );
        if (action === 'preview' && method === 'GET') return ok(await documentSnapshot(id));
        if (action === 'pdf' && method === 'GET') {
          await rateLimit(`pdf:${actor.id}`, 20, 60);
          const { buffer, name } = await documentPDF(id);
          return new Response(new Uint8Array(buffer), {
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `attachment; filename="${name}"`,
              'Cache-Control': 'private, no-store',
            },
          });
        }
        if (method === 'POST')
          return ok(
            await readableRecord(await documentAction(id, action, await body(request), actor)),
          );
      }
    }
    if (resource === 'payments') {
      if (!id) {
        if (method === 'GET') return ok(await listPayments(url));
        if (method === 'POST') {
          need('payments');
          return ok(await readableRecord(await createPayment(await body(request), actor)), 201);
        }
      } else {
        if (!action && method === 'GET')
          return ok(
            await readableRecord(
              found(
                await db.payment.findUnique({
                  where: { id },
                  include: {
                    customer: true,
                    allocations: { include: { document: true } },
                    refunds: true,
                  },
                }),
              ),
            ),
          );
        if (action === 'receipt' && method === 'GET') {
          const payment = found(
            await db.payment.findUnique({
              where: { id },
              include: {
                customer: true,
                refunds: true,
                allocations: { include: { document: true } },
              },
            }),
          );
          const frozen = await loadSnapshot(
            (payment.data as unknown as { receipt?: unknown }).receipt ?? null,
          );
          if (frozen?.renderedHtml) {
            let html = frozen.renderedHtml;
            if (payment.status === 'REVERSED')
              html = html.replace(
                '<body>',
                '<body><div style="font-weight:bold;color:#a33;padding:15px">REVERSED RECEIPT</div>',
              );
            if (payment.refunds.length)
              html = html.replace(
                '<body>',
                `<body><p style="padding:15px">Refunds recorded: ${payment.refunds.map((r) => r.amount.toFixed(2)).join(', ')}</p>`,
              );
            const pdf = await generatePDF(html, frozen.template);
            return new Response(new Uint8Array(pdf), {
              headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': 'attachment; filename="receipt.pdf"',
                'Cache-Control': 'private, no-store',
              },
            });
          }
          const company = await setting('business', defaultBusiness);
          const template = await db.template.findFirst({
            where: { kind: 'RECEIPT', isDefault: true, status: 'PUBLISHED' },
          });
          const config = template
            ? (template.config as unknown as TemplateConfig)
            : defaultTemplate('RECEIPT');
          const data: DocumentData = {
            ...emptyData(),
            customer: payment.customer.data as unknown as DocumentData['customer'],
            items: [
              {
                id: payment.id,
                name: `${payment.status === 'REVERSED' ? 'REVERSED · ' : ''}Payment received · ${payment.method}`,
                description: `${payment.reference}\n${payment.allocations.map((a) => a.document.number).join(', ')}${payment.refunds.length ? '\nRefunded: ' + payment.refunds.map((r) => r.amount).join(', ') : ''}`,
                sku: '',
                hsn: '',
                quantity: '1',
                unit: '',
                price: payment.amount.toString(),
                discountType: 'FIXED',
                discount: '0',
                taxRate: '0',
                cessRate: '0',
                inclusive: false,
                exempt: true,
              },
            ],
            terms: '',
            notes: payment.notes,
          };
          const { calculate } = await import('@/lib/calculations');
          const snapshot: Snapshot = {
            data,
            company,
            template: config,
            totals: calculate(data, String(company.state ?? '')),
          };
          const html = htmlDocument(
            renderDocument(
              {
                kind: 'RECEIPT',
                number: payment.number,
                date: payment.date.toISOString(),
                dueDate: null,
                status: payment.status === 'REVERSED' ? 'CANCELLED' : 'ISSUED',
              },
              snapshot,
            ),
            config,
          );
          const buffer = await generatePDF(html, config);
          return new Response(new Uint8Array(buffer), {
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `attachment; filename="receipt.pdf"`,
            },
          });
        }
        if (method === 'POST') {
          need('payments');
          return ok(
            await readableRecord(await paymentAction(id, action, await body(request), actor)),
          );
        }
      }
    }
    if (resource === 'credit-notes' && id && action === 'pdf' && method === 'GET') {
      const credit = found(await db.creditNote.findUnique({ where: { id } }), 'Credit note');
      const snapshot = found(await loadSnapshot(credit.snapshot), 'Credit snapshot');
      if (!snapshot.renderedHtml) throw new AppError('Historical credit PDF unavailable.');
      const pdf = await generatePDF(snapshot.renderedHtml, snapshot.template);
      return new Response(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="credit-note.pdf"',
          'Cache-Control': 'private, no-store',
        },
      });
    }
    if (resource === 'credit-notes') {
      if (method === 'GET')
        return ok(
          await db.creditNote.findMany({
            orderBy: { createdAt: 'desc' },
            take: 100,
            select: {
              id: true,
              number: true,
              documentId: true,
              amount: true,
              reason: true,
              createdAt: true,
            },
          }),
        );
      if (method === 'POST') {
        need('issue');
        const input = z
          .object({
            documentId: z.string(),
            amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
            reason: z.string().min(5).max(1000),
            idempotencyKey: z.string().min(16),
          })
          .parse(await body(request));
        return ok(await readableRecord(await createCredit(input, actor)), 201);
      }
    }
    if (['customers', 'products'].includes(resource) && id === 'import' && method === 'POST') {
      need('settings');
      const { csv } = z.object({ csv: z.string().max(2000000) }).parse(await body(request));
      const rows = parseCSV(csv);
      let count = 0;
      await transaction(async (tx) => {
        for (const row of rows) {
          const input =
            resource === 'customers'
              ? {
                  ...row,
                  name: row.name,
                  email: row.email ?? '',
                  gstin: row.gstin ?? '',
                  active: row.active !== 'false',
                }
              : {
                  ...row,
                  name: row.name,
                  sku: row.sku ?? '',
                  price: row.price ?? '0',
                  taxRate: row.taxRate ?? '0',
                  description: row.description ?? '',
                  hsn: row.hsn ?? '',
                  unit: row.unit ?? 'Nos',
                  inclusive: row.inclusive === 'true',
                  active: row.active !== 'false',
                };
          await saveMaster(resource, input, actor, undefined, tx);
          count++;
        }
      });
      return ok({ count });
    }
    if (['customers', 'products'].includes(resource)) {
      if (!id) {
        if (method === 'GET') return ok(await listMaster(resource, url));
        if (method === 'POST') {
          need('settings');
          return ok(await saveMaster(resource, await body(request), actor), 201);
        }
      } else {
        if (method === 'GET') {
          const row =
            resource === 'customers'
              ? await db.customer.findUnique({ where: { id } })
              : await db.product.findUnique({ where: { id } });
          if (!row) throw new AppError('Record not found.', 404);
          if (resource === 'customers') {
            const [documents, payments] = await Promise.all([
              db.document.findMany({ where: { customerId: id }, orderBy: { date: 'desc' } }),
              db.payment.findMany({
                where: { customerId: id },
                include: { allocations: true, refunds: true },
              }),
            ]);
            return ok({
              ...row,
              documents: await Promise.all(
                documents.map(async (d) => ({
                  ...d,
                  ...(d.kind === 'INVOICE' ? await balance(db, d.id) : {}),
                })),
              ),
              payments,
            });
          }
          return ok(row);
        }
        if (method === 'PATCH') {
          need('settings');
          return ok(await saveMaster(resource, await body(request), actor, id));
        }
        if (method === 'DELETE') {
          need('settings');
          return ok(await archiveMaster(resource, id, actor));
        }
      }
    }
    if (resource === 'templates') {
      if (id === 'import' && method === 'POST') {
        need('templates');
        return ok(await saveTemplate(await body(request), actor), 201);
      }
      if (id === 'export' && method === 'GET') {
        need('templates');
        return new Response(
          JSON.stringify(
            await db.template.findMany({
              where: { status: { not: 'ARCHIVED' } },
              select: { name: true, kind: true, config: true },
            }),
            null,
            2,
          ),
          {
            headers: {
              'Content-Type': 'application/json',
              'Content-Disposition': 'attachment; filename="templates.json"',
            },
          },
        );
      }
      if (!id) {
        if (method === 'GET')
          return ok(
            await db.template.findMany({
              where: { status: { not: 'ARCHIVED' } },
              orderBy: { updatedAt: 'desc' },
            }),
          );
        if (method === 'POST') {
          need('templates');
          return ok(await saveTemplate(await body(request), actor), 201);
        }
      } else {
        if (action === 'versions' && method === 'GET')
          return ok(
            await db.templateVersion.findMany({
              where: { templateId: id },
              orderBy: { version: 'desc' },
            }),
          );
        if (!action && method === 'GET')
          return ok(found(await db.template.findUnique({ where: { id } })));
        if (!action && method === 'PATCH') {
          need('templates');
          return ok(await saveTemplate(await body(request), actor, id));
        }
        if (action && method === 'POST') {
          need('templates');
          return ok(await templateAction(id, action, await body(request), actor));
        }
      }
    }
    if (resource === 'settings' && id) {
      need('settings');
      if (method === 'GET')
        return ok(
          await setting(
            id,
            id === 'business'
              ? defaultBusiness
              : id === 'general'
                ? defaultGeneral
                : id === 'sequences'
                  ? {}
                  : id === 'payment-methods'
                    ? paymentMethods
                    : id === 'notifications'
                      ? { overdue: true, upcoming: true, expiring: true }
                      : [],
          ),
        );
      if (method === 'PUT') {
        const text = await request.text();
        if (Buffer.byteLength(text) > 2 * 1024 * 1024)
          throw new AppError('Request is too large.', 413);
        const value: unknown = JSON.parse(text);
        return ok(await saveSetting(id, value, actor));
      }
    }
    if (resource === 'users') {
      need('users');
      if (!id && method === 'GET')
        return ok(
          await db.user.findMany({
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              active: true,
              permissions: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'asc' },
          }),
        );
      if (method === 'POST' || method === 'PATCH')
        return ok(await saveUser(await body(request), actor, id), id ? 200 : 201);
    }
    if (resource === 'roles') {
      need('users');
      return ok(rolePermissions);
    }
    if (resource === 'permissions') {
      need('users');
      return ok(permissions);
    }
    if (resource === 'audit-logs' && method === 'GET') {
      need('audit');
      const { page, limit, skip } = pageParams(url);
      const q = url.searchParams.get('q') ?? '';
      const where = q
        ? {
            OR: [
              { action: { contains: q, mode: 'insensitive' as const } },
              { userName: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {};
      return ok({
        records: await db.auditLog.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        count: await db.auditLog.count({ where }),
        page,
        limit,
      });
    }
    if (resource === 'notifications') {
      if (method === 'GET')
        return ok({
          records: await db.notification.findMany({
            where: { userId: actor.id },
            take: 50,
            orderBy: { createdAt: 'desc' },
          }),
          unread: await db.notification.count({ where: { userId: actor.id, read: false } }),
        });
      if (method === 'PATCH') {
        await db.notification.updateMany({
          where: { userId: actor.id, ...(id ? { id } : {}) },
          data: { read: true },
        });
        return ok({ updated: true });
      }
    }
    if (resource === 'search' && method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      if (q.length < 2) return ok([]);
      const [documents, customers, products, payments] = await Promise.all([
        db.document.findMany({
          where: {
            OR: [
              { number: { contains: q, mode: 'insensitive' } },
              { chassis: { contains: q, mode: 'insensitive' } },
              { engine: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
            ],
          },
          take: 12,
          include: { customer: true },
        }),
        can(actor, 'settings')
          ? db.customer.findMany({
              where: {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { phone: { contains: q } },
                  { gstin: { contains: q, mode: 'insensitive' } },
                ],
              },
              take: 5,
            })
          : [],
        can(actor, 'settings')
          ? db.product.findMany({ where: { name: { contains: q, mode: 'insensitive' } }, take: 5 })
          : [],
        db.payment.findMany({
          where: {
            OR: [
              { number: { contains: q, mode: 'insensitive' } },
              { reference: { contains: q, mode: 'insensitive' } },
            ],
          },
          take: 5,
        }),
      ]);
      return ok([
        ...documents.map((d) => ({
          id: d.id,
          label: `${d.number ?? 'Unnumbered'} · ${d.customer.name}`,
          group: d.kind,
          href: `/${d.kind === 'INVOICE' ? 'invoices' : d.kind === 'QUOTATION' ? 'quotations' : 'form22'}/${d.id}`,
        })),
        ...customers.map((c) => ({
          id: c.id,
          label: c.name,
          group: 'Customers',
          href: `/settings/customers?edit=${c.id}`,
        })),
        ...products.map((p) => ({
          id: p.id,
          label: p.name,
          group: 'Products',
          href: `/settings/products?edit=${p.id}`,
        })),
        ...payments.map((p) => ({
          id: p.id,
          label: p.number,
          group: 'Payments',
          href: `/payments?search=${encodeURIComponent(p.number)}`,
        })),
      ]);
    }
    if (resource === 'uploads') {
      if (method === 'POST') {
        need('create');
        const form = await request.formData();
        const file = form.get('file');
        if (!(file instanceof File)) throw new AppError('A file is required.');
        const result = await upload(file, actor.id);
        await audit(db, actor, 'FILE_UPLOADED', 'Upload', result.id);
        return ok({ id: result.id, name: result.name, mime: result.mime }, 201);
      }
      if (id && method === 'GET') {
        const { file, buffer } = await readUpload(id);
        return new Response(new Uint8Array(buffer), {
          headers: {
            'Content-Type': file.mime,
            'Content-Disposition': `attachment; filename="${file.name.replace(/[^\w. -]/g, '_')}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }
    }
    if (resource === 'exports' && method === 'GET') {
      need('exports');
      const type = url.searchParams.get('type') ?? 'invoices';
      if (['invoices', 'quotations', 'form22'].includes(type)) {
        url.searchParams.set('limit', '100');
        const rows = [];
        let page = 1;
        for (;;) {
          url.searchParams.set('page', String(page++));
          const data = await listDocuments(moduleKind(type), url);
          rows.push(
            ...data.records.map((r) => ({
              number: r.number ?? 'Unnumbered',
              customer: r.customer.name,
              date: r.date.toISOString().slice(0, 10),
              dueDate: r.dueDate?.toISOString().slice(0, 10),
              total: r.total.toString(),
              status: r.status,
              ...('balance' in r
                ? { outstanding: r.balance, paid: r.paid, paymentStatus: r.paymentStatus }
                : {}),
            })),
          );
          if (rows.length >= data.count) break;
        }
        return csvResponse(rows, type);
      }
      if (type === 'payments') {
        url.searchParams.set('limit', '100');
        const rows = [];
        let page = 1;
        for (;;) {
          url.searchParams.set('page', String(page++));
          const data = await listPayments(url);
          rows.push(
            ...data.records.map((r) => ({
              number: r.number,
              date: r.date,
              customer: r.customer.name,
              amount: r.amount.toString(),
              allocated: r.allocated,
              unallocated: r.unallocated,
              method: r.method,
              reference: r.reference,
              status: r.status,
            })),
          );
          if (rows.length >= data.count) break;
        }
        return csvResponse(rows, type);
      }
      if (type === 'customers' || type === 'products') {
        need('settings');
        const rows =
          type === 'customers' ? await db.customer.findMany() : await db.product.findMany();
        return csvResponse(
          rows.map((r) => ({
            id: r.id,
            name: r.name,
            ...(r.data as Record<string, unknown>),
            active: r.active,
          })),
          type,
        );
      }
      if (type === 'audit-logs') {
        need('audit');
        return csvResponse(await db.auditLog.findMany({ orderBy: { createdAt: 'desc' } }), type);
      }
      if (['taxes', 'templates'].includes(type)) {
        need('settings');
        return csvResponse(
          type === 'taxes'
            ? await setting<Record<string, unknown>[]>('taxes', [])
            : (await db.template.findMany()).map((t) => ({ ...t, config: t.config })),
          type,
        );
      }
      throw new AppError('Unsupported export type.');
    }
    throw new AppError('Endpoint not found.', 404);
  } catch (error) {
    return errorResponse(error);
  }
}
