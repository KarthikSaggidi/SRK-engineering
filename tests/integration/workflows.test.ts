import 'dotenv/config';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { db, json } from '../../src/lib/db';
import { emptyData, newLine, defaultTemplate, defaultGeneral } from '../../src/config/defaults';
import {
  saveDocument,
  createForm22,
  saveInvoiceVehicleDates,
  documentAction,
  getDocument,
  createCredit,
  deleteDocument,
  documentSnapshot,
} from '../../src/services/documents';
import { createPayment, paymentAction } from '../../src/services/payments';
import { saveTemplate, templateAction } from '../../src/services/templates';
import { saveMaster } from '../../src/services/masters';
import { saveSetting } from '../../src/services/settings';
import { handleAPI } from '../../src/services/api';
import { compactStorage } from '../../src/services/storage-maintenance';
import { isCompressedJSON } from '../../src/lib/compression';
import { loadSnapshot } from '../../src/lib/snapshot-storage';
import type { DocumentData } from '../../src/types/domain';
import type { Document as StoredDocument } from '@prisma/client';
// These tests use a dedicated schema. The runner refuses the application schema.
const url = process.env.DATABASE_URL ?? '';
const safe = new URL(url).searchParams.get('schema')?.startsWith('srk_test_');
if (!safe)
  throw new Error(
    'Run npm run test:integration via scripts/test-integration.ts; tests require an isolated srk_test_ schema.',
  );
let customerId = '',
  templateId = '';
const actor = {
  id: 'integration-actor',
  name: 'Integration QA',
  role: 'SUPER_ADMIN',
  permissions: [] as string[],
};
function data(): DocumentData {
  const d = emptyData();
  d.customer = { name: 'Integration customer', billingAddress: 'Hyderabad' };
  d.placeOfSupply = 'Telangana';
  d.items = [{ ...newLine(), name: 'Service', price: '100', taxRate: '18' }];
  return d;
}
async function draft(kind = 'INVOICE'): Promise<StoredDocument> {
  if (kind === 'FORM22') return createForm22((await issue()).id, actor);
  return saveDocument(
    {
      kind,
      customerId,
      date: '2026-11-26',
      dueDate: '2026-12-26',
      templateId: kind === 'INVOICE' ? templateId : null,
      data:
        kind === 'FORM22'
          ? {
              ...data(),
              items: [],
              vehicle: {
                make: 'Make',
                model: 'Model',
                chassis: 'TESTVAN00001',
                engineNumber: 'ENGINE01',
              },
              manufacturer: { name: 'Manufacturer', signatory: 'Reviewer' },
            }
          : data(),
    },
    actor,
  );
}
async function issue() {
  const d = await draft();
  return documentAction(d.id, 'issue', {}, actor);
}
async function pay(
  id: string,
  amount = '118',
  allocations?: { documentId: string; amount: string }[],
  confirmAdvance = false,
  key = crypto.randomUUID(),
) {
  return createPayment(
    {
      customerId,
      date: '2026-11-26',
      amount,
      method: 'UPI',
      reference: 'TEST',
      notes: '',
      allocations: allocations ?? [{ documentId: id, amount }],
      confirmAdvance,
      idempotencyKey: key,
    },
    actor,
  );
}
beforeAll(async () => {
  await db.setting.create({
    data: {
      key: 'business',
      value: json({
        name: 'Integration Business',
        state: 'Telangana',
        billingAddress: 'Test address',
        gstin: '36ABCDE1234F1Z5',
      }),
    },
  });
  customerId = (
    await saveMaster(
      'customers',
      {
        name: 'Integration customer',
        email: 'customer@example.test',
        gstin: '',
        billingAddress: 'Hyderabad',
      },
      actor,
    )
  ).id;
  const t = await saveTemplate(
    { name: 'Integration template', kind: 'INVOICE', config: defaultTemplate('INVOICE') },
    actor,
  );
  templateId = t.id;
  await templateAction(t.id, 'publish', {}, actor);
});
afterAll(() => db.$disconnect());
describe('persistent financial workflows', () => {
  it('compacts legacy snapshots and receipts without changing financial history or its protections', async () => {
    const source = await issue();
    const frozen = (await documentSnapshot(source.id)).snapshot;
    const legacy = await db.document.create({
      data: {
        kind: 'INVOICE',
        status: 'ISSUED',
        number: '900000001',
        customerId,
        date: new Date('2026-11-26'),
        total: '118',
        data: json(frozen.data),
        snapshot: json(frozen),
      },
    });
    const receipt = await db.payment.create({
      data: {
        number: 'LEGACY-STORAGE-RECEIPT',
        customerId,
        date: new Date('2026-11-26'),
        amount: '118',
        method: 'UPI',
        idempotencyKey: crypto.randomUUID(),
        data: json({ receipt: frozen, currency: 'INR' }),
      },
    });
    const credit = await db.creditNote.create({
      data: {
        documentId: legacy.id,
        number: 'LEGACY-STORAGE-CREDIT',
        amount: '1',
        reason: 'Storage fixture',
        snapshot: json(frozen),
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect((await compactStorage()).mode).toBe('preview');
    expect(
      isCompressedJSON(
        (await db.document.findUniqueOrThrow({ where: { id: legacy.id } })).snapshot,
      ),
    ).toBe(false);
    const compacted = await compactStorage(true);
    expect(compacted.snapshotsChanged).toBeGreaterThanOrEqual(2);
    expect(compacted.receiptsChanged).toBe(1);
    const after = await db.document.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(after.version).toBe(legacy.version);
    expect(after.updatedAt).toEqual(legacy.updatedAt);
    expect(after.total).toEqual(legacy.total);
    expect((await documentSnapshot(legacy.id)).snapshot).toEqual(frozen);
    expect(
      await loadSnapshot(
        (await db.creditNote.findUniqueOrThrow({ where: { id: credit.id } })).snapshot,
      ),
    ).toEqual(frozen);
    const storedReceipt = (await db.payment.findUniqueOrThrow({ where: { id: receipt.id } }))
      .data as { receipt: unknown };
    expect(await loadSnapshot(storedReceipt.receipt)).toEqual(frozen);
    await expect(
      db.document.update({ where: { id: legacy.id }, data: { total: '1' } }),
    ).rejects.toThrow('immutable');
    await expect(
      db.payment.update({ where: { id: receipt.id }, data: { amount: '1' } }),
    ).rejects.toThrow('immutable');
    const again = await compactStorage(true);
    expect(again.snapshotsChanged).toBe(0);
    expect(again.receiptsChanged).toBe(0);
  });
  it('creates, edits and detects stale drafts', async () => {
    const d = await draft();
    const updated = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId,
        version: d.version,
        data: { ...data(), notes: 'Updated' },
      },
      actor,
      d.id,
    );
    expect(updated.version).toBe(2);
    await expect(
      saveDocument(
        {
          kind: 'INVOICE',
          customerId,
          date: '2026-11-26',
          dueDate: null,
          templateId,
          version: 1,
          data: data(),
        },
        actor,
        d.id,
      ),
    ).rejects.toThrow('Another administrator');
  });
  it('recalculates totals on backend and freezes issuance snapshots', async () => {
    const doc = await issue();
    expect(doc.total.toString()).toBe('118');
    expect(doc.number).toMatch(/^[1-9][0-9]*$/);
    const before = await documentSnapshot(doc.id);
    const stored = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(isCompressedJSON(stored.snapshot)).toBe(true);
    expect(JSON.stringify(stored.snapshot).length).toBeLessThan(
      JSON.stringify(before.snapshot).length,
    );
    await saveSetting(
      'business',
      {
        name: 'Changed business',
        state: 'Telangana',
        billingAddress: 'New address',
        gstin: '36ABCDE1234F1Z5',
      },
      actor,
    );
    expect((await documentSnapshot(doc.id)).snapshot.company.name).toBe(
      before.snapshot.company.name,
    );
    await expect(deleteDocument(doc.id, actor)).rejects.toThrow('Only unissued');
    await expect(
      db.document.update({ where: { id: doc.id }, data: { total: '1' } }),
    ).rejects.toThrow();
  });
  it('assigns unique numbers during concurrent issuance', async () => {
    const drafts = await Promise.all(Array.from({ length: 4 }, () => draft()));
    const results = await Promise.all(drafts.map((d) => documentAction(d.id, 'issue', {}, actor)));
    expect(new Set(results.map((d) => d.number)).size).toBe(4);
  });
  it('supports partial payments, multiple payments and refunds', async () => {
    const d = await issue();
    const p = await pay(d.id, '40');
    expect((await getDocument(d.id)).balance).toBe('78.00');
    await pay(d.id, '78');
    expect((await getDocument(d.id)).paymentStatus).toBe('PAID');
    await paymentAction(
      p.id,
      'refund',
      { amount: '10', reason: 'Partial customer refund', idempotencyKey: crypto.randomUUID() },
      actor,
    );
    expect((await getDocument(d.id)).balance).toBe('10.00');
  });
  it('reverses payments and rejects deletion', async () => {
    const d = await issue(),
      p = await pay(d.id);
    await paymentAction(p.id, 'reverse', { reason: 'Duplicate collection corrected' }, actor);
    expect((await getDocument(d.id)).balance).toBe('118.00');
    await expect(db.payment.delete({ where: { id: p.id } })).rejects.toThrow();
  });
  it('prevents accidental over-allocation and retains confirmed advances', async () => {
    const d = await issue();
    await expect(pay(d.id, '200')).rejects.toThrow('exceeds');
    const p = await pay(d.id, '200', [{ documentId: d.id, amount: '118' }], true);
    expect(p.amount.toString()).toBe('200');
    expect((await getDocument(d.id)).balance).toBe('0.00');
  });
  it('makes payment requests idempotent', async () => {
    const d = await issue(),
      key = crypto.randomUUID();
    const p1 = await pay(d.id, '118', undefined, false, key),
      p2 = await pay(d.id, '118', undefined, false, key);
    expect(p1.id).toBe(p2.id);
  });
  it('protects concurrent payment allocation', async () => {
    const d = await issue();
    const results = await Promise.allSettled([pay(d.id), pay(d.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await getDocument(d.id)).balance).toBe('0.00');
  });
  it('supports one receipt across multiple invoices and reallocation', async () => {
    const a = await issue(),
      b = await issue();
    const p = await pay(a.id, '100', [
      { documentId: a.id, amount: '50' },
      { documentId: b.id, amount: '50' },
    ]);
    expect((await getDocument(a.id)).balance).toBe('68.00');
    await paymentAction(
      p.id,
      'allocate',
      { allocations: [{ documentId: a.id, amount: '100' }], confirmAdvance: false },
      actor,
    );
    expect((await getDocument(b.id)).balance).toBe('118.00');
  });
  it('posts credits and rejects credit over-allocation', async () => {
    const d = await issue();
    await createCredit(
      {
        documentId: d.id,
        amount: '18',
        reason: 'Agreed price correction',
        idempotencyKey: crypto.randomUUID(),
      },
      actor,
    );
    expect((await getDocument(d.id)).balance).toBe('100.00');
    await expect(
      createCredit(
        {
          documentId: d.id,
          amount: '101',
          reason: 'Too much credit',
          idempotencyKey: crypto.randomUUID(),
        },
        actor,
      ),
    ).rejects.toThrow('exceed');
  });
  it('converts accepted quotations exactly once', async () => {
    const q = await draft('QUOTATION');
    await documentAction(q.id, 'issue', {}, actor);
    await documentAction(q.id, 'status', { status: 'ACCEPTED' }, actor);
    const [a, b] = await Promise.all([
      documentAction(q.id, 'convert', {}, actor),
      documentAction(q.id, 'convert', {}, actor),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.number).toMatch(/^[1-9][0-9]*$/);
    expect(a.sourceId).toBe(q.id);
    expect((await getDocument(q.id)).status).toBe('CONVERTED');
  });
  it('rejects expired quotation transitions', async () => {
    const q = await saveDocument(
      {
        kind: 'QUOTATION',
        customerId,
        date: '2020-01-01',
        dueDate: '2020-01-02',
        templateId: null,
        data: data(),
      },
      actor,
    );
    await documentAction(q.id, 'issue', {}, actor);
    await expect(documentAction(q.id, 'status', { status: 'ACCEPTED' }, actor)).rejects.toThrow(
      'expired',
    );
  });
  it('blocks Form 22 issuance without production authorization', async () => {
    const f = await draft('FORM22');
    await expect(documentAction(f.id, 'issue', {}, actor)).rejects.toThrow('disabled');
    await expect(documentAction(f.id, 'issue', {}, { ...actor, role: 'ADMIN' })).rejects.toThrow(
      'permission',
    );
  });
  it('publishes versions and preserves issued layouts', async () => {
    const doc = await issue(),
      before = (await documentSnapshot(doc.id)).snapshot.template;
    const t = await db.template.findUniqueOrThrow({ where: { id: templateId } });
    await saveTemplate(
      {
        name: t.name,
        kind: t.kind,
        version: t.version,
        config: { ...defaultTemplate('INVOICE'), accent: '#ff0000' },
      },
      actor,
      t.id,
    );
    expect((await documentSnapshot(doc.id)).snapshot.template).toEqual(before);
    await templateAction(t.id, 'publish', {}, actor);
    expect(await db.templateVersion.count({ where: { templateId } })).toBe(2);
    await templateAction(t.id, 'restore', { version: 1 }, actor);
    expect((await db.template.findUniqueOrThrow({ where: { id: templateId } })).status).toBe(
      'DRAFT',
    );
    await templateAction(t.id, 'publish', {}, actor);
  });
  it('rejects unauthenticated API requests and CSRF', async () => {
    const write = await handleAPI(
      new Request('http://localhost:3000/api/invoices', {
        method: 'POST',
        headers: { origin: 'http://attacker.test' },
        body: '{}',
      }),
      ['invoices'],
    );
    expect(write.status).toBe(403);
  });
  it('protects audit history from ordinary modification', async () => {
    const log = await db.auditLog.findFirstOrThrow();
    await expect(db.auditLog.delete({ where: { id: log.id } })).rejects.toThrow();
  });
});

describe('account recovery', () => {
  it('consumes reset tokens once and revokes sessions', async () => {
    const { randomBytes, createHash } = await import('node:crypto');
    const { resetPassword } = await import('../../src/services/account');
    const { compare } = await import('bcryptjs');
    const user = await db.user.create({
      data: {
        name: 'Reset user',
        email: 'reset@example.test',
        passwordHash: 'unused',
        role: 'VIEWER',
      },
    });
    const raw = randomBytes(32).toString('hex');
    await db.passwordResetToken.create({
      data: {
        email: user.email,
        tokenHash: createHash('sha256').update(raw).digest('hex'),
        expiresAt: new Date(Date.now() + 100000),
      },
    });
    await resetPassword({ token: raw, password: 'UpdatedPassword123!' });
    const updated = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await compare('UpdatedPassword123!', updated.passwordHash)).toBe(true);
    expect(updated.sessionVersion).toBe(1);
    await expect(resetPassword({ token: raw, password: 'AnotherPassword123!' })).rejects.toThrow(
      'invalid or expired',
    );
  });
  it('rejects expired recovery tokens', async () => {
    const { randomBytes, createHash } = await import('node:crypto');
    const { resetPassword } = await import('../../src/services/account');
    const raw = randomBytes(32).toString('hex');
    await db.passwordResetToken.create({
      data: {
        email: 'reset@example.test',
        tokenHash: createHash('sha256').update(raw).digest('hex'),
        expiresAt: new Date(0),
      },
    });
    await expect(resetPassword({ token: raw, password: 'UpdatedPassword123!' })).rejects.toThrow(
      'expired',
    );
  });
});

describe('currency integrity', () => {
  it('rejects a payment allocated to an invoice in another currency', async () => {
    const d = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId,
        data: { ...data(), currency: 'USD' },
      },
      actor,
    );
    await documentAction(d.id, 'issue', {}, actor);
    await expect(
      createPayment(
        {
          customerId,
          date: '2026-11-26',
          amount: '118',
          currency: 'INR',
          method: 'Cash',
          reference: '',
          notes: '',
          confirmAdvance: false,
          idempotencyKey: crypto.randomUUID(),
          allocations: [{ documentId: d.id, amount: '118' }],
        },
        actor,
      ),
    ).rejects.toThrow('currencies must match');
  });
});

describe('configured payment methods', () => {
  it('enforces the configured collection methods', async () => {
    await saveSetting('payment-methods', ['Cash', 'Custom method'], actor);
    const payload = {
      customerId,
      date: '2026-11-26',
      amount: '10',
      currency: 'INR',
      method: 'Custom method',
      reference: '',
      notes: '',
      confirmAdvance: true,
      idempotencyKey: crypto.randomUUID(),
      allocations: [],
    };
    expect((await createPayment(payload, actor)).method).toBe('Custom method');
    await expect(
      createPayment({ ...payload, method: 'UPI', idempotencyKey: crypto.randomUUID() }, actor),
    ).rejects.toThrow('disabled');
  });
});

describe('delegated administration', () => {
  it('rejects granting permissions beyond the actor authority', async () => {
    const { saveUser } = await import('../../src/services/masters');
    await expect(
      saveUser(
        {
          name: 'Escalation',
          email: 'escalation@example.test',
          role: 'SUPER_ADMIN',
          active: true,
          permissions: [],
          password: 'PasswordForTest123!',
        },
        { ...actor, role: 'ADMIN', permissions: ['users'] },
      ),
    ).rejects.toThrow('beyond your own authority');
  });
});

describe('business date preferences', () => {
  it('uses the configured financial-year boundary and freezes presentation preferences', async () => {
    try {
      await saveSetting(
        'general',
        {
          ...defaultGeneral,
          financialYear: 'July',
          timezone: 'America/New_York',
          dateFormat: 'yyyy-MM-dd',
        },
        actor,
      );
      const draft = await saveDocument(
        {
          kind: 'INVOICE',
          customerId,
          date: '2026-06-30',
          dueDate: '2026-07-30',
          templateId,
          data: data(),
        },
        actor,
      );
      const issued = await documentAction(draft.id, 'issue', {}, actor);
      expect(issued.number).toMatch(/^[1-9][0-9]*$/);
      const snapshot = (await documentSnapshot(draft.id)).snapshot;
      expect(snapshot.formatting?.timezone).toBe('America/New_York');
      expect(snapshot.renderedBody).toContain('2026-06-30');
      await saveSetting('general', defaultGeneral, actor);
      expect((await documentSnapshot(draft.id)).snapshot.renderedBody).toBe(snapshot.renderedBody);
    } finally {
      await saveSetting('general', defaultGeneral, actor);
    }
  });
});

describe('vehicle identity canonicalization', () => {
  it('normalizes chassis and motor identifiers before persistence', async () => {
    const value = {
      ...data(),
      items: [],
      vehicle: { chassis: '  testvan12345  ', motorNumber: ' motor-123 ' },
    };
    const doc = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId: null,
        data: value,
      },
      actor,
    );
    const form = await createForm22(doc.id, actor);
    expect(form.chassis).toBe('TESTVAN12345');
    expect(form.engine).toBe('MOTOR-123');
  });
});

describe('non-GST persistence and issuance', () => {
  it('enforces non-GST totals and document title on the server and freezes the issued snapshot', async () => {
    const d = { ...data(), gstMode: 'NON_GST' as const, reverseCharge: true };
    const saved = await saveDocument(
      { kind: 'INVOICE', customerId, date: '2026-11-27', dueDate: null, templateId, data: d },
      actor,
    );
    expect(saved.total.toFixed(2)).toBe('100.00');
    expect((saved.data as unknown as DocumentData).invoiceType).toBe('Commercial Invoice');
    expect((saved.data as unknown as DocumentData).reverseCharge).toBe(false);
    await documentAction(saved.id, 'issue', {}, actor);
    const { snapshot } = await documentSnapshot(saved.id);
    expect(snapshot.data.gstMode).toBe('NON_GST');
    expect(snapshot.totals.tax).toBe('0.00');
    expect(snapshot.renderedHtml).toContain('Non-GST Invoice');
    await expect(
      saveDocument(
        {
          kind: 'INVOICE',
          customerId,
          date: '2026-11-27',
          dueDate: null,
          templateId,
          version: 1,
          data: { ...d, gstMode: 'GST' },
        },
        actor,
        saved.id,
      ),
    ).rejects.toThrow('Only an editable');
  });
});

describe('reference quotation entry', () => {
  it('creates and reuses a recipient from a typed To address and freezes the reference layout on issue', async () => {
    const { srkQuotationTemplate, prepareSrkQuotation } =
      await import('../../src/config/srk-quotation');
    const template = await saveTemplate(
      { name: 'SRK test reference', kind: 'QUOTATION', config: srkQuotationTemplate() },
      actor,
    );
    await templateAction(template.id, 'publish', {}, actor);
    const value = prepareSrkQuotation(data());
    value.customer = {
      name: 'Typed quotation customer',
      billingAddress: 'Typed quotation customer\nHyderabad, Telangana',
    };
    value.items[0].name = 'HALF-CLOSED CONTAINER';
    value.items[0].price = '70000';
    const input = {
      kind: 'QUOTATION',
      customerId: '',
      templateId: template.id,
      date: '2026-11-27',
      dueDate: null,
      data: value,
    };
    const first = await saveDocument(input, actor);
    const second = await saveDocument(input, actor);
    expect(first.customerId).toBe(second.customerId);
    expect(first.total.toFixed(2)).toBe('82600.00');
    const sent = await documentAction(first.id, 'issue', {}, actor);
    expect(sent.status).toBe('SENT');
    const frozen = (await documentSnapshot(first.id)).snapshot;
    expect(frozen.renderedBody).toContain('HALF-CLOSED CONTAINER');
    expect(frozen.renderedCSS).toContain('SRKCarlito');
    expect(frozen.template.layout).toBe('SRK_QUOTATION');
    expect(frozen.data.customer.billingAddress).toContain('Typed quotation customer');
    await expect(saveDocument({ ...input, templateId: null }, actor)).rejects.toThrow(
      'Select a customer',
    );
  });
});

describe('reference invoice entry and immutable vehicle details', () => {
  it('resolves a typed recipient, normalizes vehicle IDs, and freezes the invoice layout on issue', async () => {
    const { srkInvoiceTemplate, prepareSrkInvoice } =
      await import('../../src/config/srk-quotation');
    const template = await saveTemplate(
      { name: 'SRK invoice QA', kind: 'INVOICE', config: srkInvoiceTemplate() },
      actor,
    );
    await templateAction(template.id, 'publish', {}, actor);
    const value = prepareSrkInvoice(data());
    value.customer = {
      name: 'Typed invoice recipient',
      billingAddress: 'Typed invoice recipient\nHyderabad',
      gstin: '36DDLPA4640D1ZW',
    };
    value.items[0].name = 'CLOSED CONTAINER';
    value.items[0].price = '80000';
    value.vehicle = { chassis: ' mb1ab42e9trmv6165 ', engineNumber: ' mth028701p ' };
    const input = {
      kind: 'INVOICE',
      customerId: '',
      templateId: template.id,
      date: '2026-11-27',
      dueDate: null,
      data: value,
    };
    const first = await saveDocument(input, actor);
    const second = await saveDocument(input, actor);
    expect(first.customerId).toBe(second.customerId);
    expect(first.total.toFixed(2)).toBe('94400.00');
    expect(first.chassis).toBe('MB1AB42E9TRMV6165');
    expect(first.engine).toBe('MTH028701P');
    await documentAction(first.id, 'issue', {}, actor);
    const frozen = (await documentSnapshot(first.id)).snapshot;
    expect(frozen.template.layout).toBe('SRK_INVOICE');
    expect(frozen.renderedCSS).toContain('srk-invoice');
    expect(frozen.renderedBody).toContain('TAX INVOICE');
    expect(frozen.renderedBody).toContain('ENGINE NO:-MTH028701P');
    await expect(
      saveDocument({ ...input, customerId: first.customerId, version: 1 }, actor, first.id),
    ).rejects.toThrow('Only an editable');
    await expect(saveDocument({ ...input, templateId: null }, actor)).rejects.toThrow(
      'Select a customer',
    );
    await expect(
      saveTemplate({ name: 'Wrong kind', kind: 'QUOTATION', config: srkInvoiceTemplate() }, actor),
    ).rejects.toThrow('invoices only');
  });
});

describe('automatic and editable draft invoice numbers', () => {
  it('reserves a unique number on save, permits a manual draft number, and keeps it on issuance', async () => {
    const { nextDocumentNumber } = await import('../../src/services/shared');
    const preview1 = await nextDocumentNumber(db, 'INVOICE', new Date('2026-11-26'));
    const preview2 = await nextDocumentNumber(db, 'INVOICE', new Date('2026-11-26'));
    expect(preview2).toBe(preview1);
    const docs = await Promise.all([draft(), draft(), draft()]);
    expect(new Set(docs.map((d) => d.number)).size).toBe(3);
    expect(docs.every((d) => /^[1-9][0-9]*$/.test(d.number ?? ''))).toBe(true);
    const first = docs[0];
    const manual = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId,
        version: first.version,
        number: '5801',
        data: { ...data(), invoiceNumberMode: 'MANUAL' },
      },
      actor,
      first.id,
    );
    expect(manual.number).toBe('5801');
    await expect(
      saveDocument(
        {
          kind: 'INVOICE',
          customerId,
          date: '2026-11-26',
          dueDate: null,
          templateId,
          version: docs[1].version,
          number: manual.number,
          data: { ...data(), invoiceNumberMode: 'MANUAL' },
        },
        actor,
        docs[1].id,
      ),
    ).rejects.toThrow('already in use');
    expect((await documentAction(first.id, 'issue', {}, actor)).number).toBe('5801');
    await expect(
      saveDocument(
        {
          kind: 'INVOICE',
          customerId,
          date: '2026-11-26',
          dueDate: null,
          templateId,
          version: manual.version + 1,
          number: 'ALTERED',
          data: { ...data(), invoiceNumberMode: 'MANUAL' },
        },
        actor,
        first.id,
      ),
    ).rejects.toThrow('Only an editable');
  });
  it('skips manually occupied numbers and allows switching back to automatic numbering', async () => {
    const { nextDocumentNumber } = await import('../../src/services/shared');
    const candidate = await nextDocumentNumber(db, 'INVOICE', new Date('2026-11-26'));
    const manual = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId,
        number: candidate,
        data: { ...data(), invoiceNumberMode: 'MANUAL' },
      },
      actor,
    );
    const automatic = await draft();
    expect(automatic.number).not.toBe(candidate);
    const reset = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId,
        version: manual.version,
        data: { ...data(), invoiceNumberMode: 'AUTO' },
      },
      actor,
      manual.id,
    );
    expect(reset.number).not.toBe(candidate);
    expect(reset.number).not.toBe(automatic.number);
    expect((await documentAction(reset.id, 'issue', {}, actor)).number).toBe(reset.number);
  });
});

describe('plain numbers and invoice-derived Form 22', () => {
  it('keeps independent invoice and quotation numbers and advances after a manual number', async () => {
    const input = {
      customerId,
      date: '2026-11-27',
      dueDate: null,
      templateId: null,
      number: '9001',
      data: { ...data(), invoiceNumberMode: 'MANUAL' },
    };
    const invoice = await saveDocument({ ...input, kind: 'INVOICE' }, actor);
    const quotation = await saveDocument({ ...input, kind: 'QUOTATION' }, actor);
    expect(invoice.number).toBe('9001');
    expect(quotation.number).toBe('9001');
    expect(Number((await draft()).number)).toBeGreaterThan(9001);
    await expect(saveDocument({ ...input, kind: 'INVOICE' }, actor)).rejects.toThrow(
      'already in use',
    );
    await expect(
      saveDocument({ ...input, kind: 'QUOTATION', number: 'QT-21' }, actor),
    ).rejects.toThrow('positive document number');
  });
  it('automatically saves one form per invoice and keeps copied fields in sync', async () => {
    const d = data();
    d.vehicle = { chassis: 'TESTVAN123', engineNumber: 'ENGINE123', make: 'Test maker' };
    const invoice = await saveDocument(
      { kind: 'INVOICE', customerId, date: '2026-11-27', dueDate: null, templateId: null, data: d },
      actor,
    );
    const forms = await Promise.all([
      createForm22(invoice.id, actor),
      createForm22(invoice.id, actor),
    ]);
    expect(forms[0].id).toBe(forms[1].id);
    expect(forms[0].invoiceId).toBe(invoice.id);
    expect(forms[0].number).toBe(invoice.number);
    const copied = forms[0].data as unknown as DocumentData;
    expect(copied.customer).toEqual(d.customer);
    expect(copied.vehicle.engineNumber).toBe('ENGINE123');
    expect(copied.vehicle.workDescription).toBe('Service');
    d.vehicle.engineNumber = 'ENGINE456';
    d.items[0].name = 'Half closed container';
    const updated = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-27',
        dueDate: null,
        templateId: null,
        version: invoice.version,
        data: d,
      },
      actor,
      invoice.id,
    );
    const form = await getDocument(forms[0].id);
    expect((form.data as unknown as DocumentData).vehicle.engineNumber).toBe('ENGINE456');
    expect((form.data as unknown as DocumentData).vehicle.workDescription).toBe(
      'Half closed container',
    );
    expect(form.number).toBe(updated.number);
    await expect(deleteDocument(invoice.id, actor)).rejects.toThrow();
    await expect(createForm22(invoice.id, { ...actor, role: 'VIEWER' })).rejects.toThrow(
      'Permission',
    );
  });
  it('requires an active invoice rather than independently supplied form fields', async () => {
    await expect(saveDocument({ kind: 'FORM22', data: data() }, actor)).rejects.toThrow();
    const quotation = await draft('QUOTATION');
    await expect(createForm22(quotation.id, actor)).rejects.toThrow('active invoice');
    const invoice = await draft();
    await documentAction(invoice.id, 'cancel', { reason: 'Cancelled source' }, actor);
    await expect(createForm22(invoice.id, actor)).rejects.toThrow('active invoice');
  });
});

describe('reference Form 22 A from the supplied invoice', () => {
  it('copies complete purpose and received/delivery dates into the reference template', async () => {
    const { installSrkForm22 } = await import('../../src/services/srk-quotation-setup');
    await installSrkForm22(actor);
    const d = data();
    d.items = [
      {
        ...newLine(),
        name: 'CLOSED CONTAINER',
        description: 'ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
        price: '30000',
        taxRate: '18',
      },
    ];
    d.vehicle = { chassis: 'MB1AB42E6TRKX3080', engineNumber: 'KTH035751P' };
    const invoice = await saveDocument(
      {
        kind: 'INVOICE',
        customerId,
        date: '2026-11-26',
        dueDate: null,
        templateId: null,
        receivedDate: '2026-07-28',
        deliveryDate: null,
        data: d,
      },
      actor,
    );
    const form = await createForm22(invoice.id, actor);
    const copied = form.data as unknown as DocumentData;
    expect(copied.vehicle.workDescription).toContain('NON AC BSVI-PH2 DIESEL');
    expect(copied.vehicle.receivedDate).toBe('2026-07-28');
    expect(copied.vehicle.deliveryDate).toBe('2026-11-26');
    expect(copied.vehicle.chassis).toBe('MB1AB42E6TRKX3080');
    expect(copied.vehicle.engineNumber).toBe('KTH035751P');
    expect(form.date.toISOString().slice(0, 10)).toBe('2026-11-26');
    const { snapshot } = await documentSnapshot(form.id, true);
    expect(snapshot.template.layout).toBe('SRK_FORM22A');
    const repeated = await createForm22(invoice.id, actor);
    expect(repeated.id).toBe(form.id);
    expect(repeated.version).toBe(form.version);
  });
  it('rejects missing fields and invalid chronology rather than inventing dates or identifiers', async () => {
    const invoice = await draft();
    await expect(createForm22(invoice.id, actor)).rejects.toThrow('chassis number');
    await expect(
      saveInvoiceVehicleDates(
        invoice.id,
        { receivedDate: '2026-12-01', deliveryDate: '2026-11-26' },
        actor,
      ),
    ).rejects.toThrow('on or before');
    await expect(
      saveInvoiceVehicleDates(
        invoice.id,
        { receivedDate: '2026-02-31', deliveryDate: null },
        actor,
      ),
    ).rejects.toThrow();
    await expect(
      saveInvoiceVehicleDates(
        invoice.id,
        { receivedDate: '2026-07-28', deliveryDate: null },
        { ...actor, role: 'VIEWER' },
      ),
    ).rejects.toThrow('Permission');
    expect(await db.document.count({ where: { invoiceId: invoice.id } })).toBe(0);
  });
  it('records vehicle dates after invoice issuance without rewriting its frozen PDF and company', async () => {
    const d = data();
    d.items[0].description = 'ON ANOTHER VEHICLE';
    d.vehicle = { chassis: 'TESTVAN62222', engineNumber: 'ENG62222' };
    const saved = await saveDocument(
      { kind: 'INVOICE', customerId, date: '2026-11-26', dueDate: null, templateId: null, data: d },
      actor,
    );
    const invoice = await documentAction(saved.id, 'issue', {}, actor);
    const frozen = (await documentSnapshot(invoice.id)).snapshot;
    await expect(createForm22(invoice.id, actor)).rejects.toThrow('vehicle received date');
    await saveInvoiceVehicleDates(
      invoice.id,
      { receivedDate: '2026-07-28', deliveryDate: null },
      actor,
    );
    const originalBusiness = await db.setting.findUniqueOrThrow({ where: { key: 'business' } });
    try {
      await db.setting.update({
        where: { key: 'business' },
        data: {
          value: json({ ...(originalBusiness.value as object), name: 'Changed after invoice' }),
        },
      });
      const form = await createForm22(invoice.id, actor);
      expect((await documentSnapshot(form.id, true)).snapshot.company.name).toBe(
        frozen.company.name,
      );
      expect((await getDocument(form.id)).sourceCompany?.name).toBe(frozen.company.name);
      await saveInvoiceVehicleDates(
        invoice.id,
        { receivedDate: '2026-07-28', deliveryDate: '2026-11-27' },
        actor,
      );
      const updated = await getDocument(form.id);
      expect(updated.date.toISOString().slice(0, 10)).toBe('2026-11-27');
      expect((updated.data as unknown as DocumentData).vehicle.deliveryDate).toBe('2026-11-27');
      expect((await documentSnapshot(invoice.id)).snapshot.renderedHtml).toBe(frozen.renderedHtml);
      await saveInvoiceVehicleDates(invoice.id, { receivedDate: null, deliveryDate: null }, actor);
      await expect(documentSnapshot(form.id, true)).rejects.toThrow('vehicle received date');
    } finally {
      await db.setting.update({
        where: { key: 'business' },
        data: { value: originalBusiness.value as never },
      });
    }
  });
});
