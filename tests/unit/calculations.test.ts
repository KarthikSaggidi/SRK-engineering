import { describe, it, expect } from 'vitest';
import { emptyData, newLine } from '../../src/config/defaults';
import { calculate } from '../../src/lib/calculations';
import { amountInWords, money, dateText, configureFormatting } from '../../src/lib/format';
import { renderDocument } from '../../src/lib/renderer';
import { defaultTemplate } from '../../src/config/defaults';
import { templateConfigSchema, documentSchema, paymentSchema } from '../../src/schemas';
import { parseCSV } from '../../src/lib/csv';
import { can } from '../../src/lib/permissions';
function data(price = '100', quantity = '1', taxRate = '18') {
  const d = emptyData();
  d.customer = { name: 'Customer' };
  d.placeOfSupply = 'Telangana';
  d.items = [{ ...newLine(), name: 'Product', price, quantity, taxRate }];
  return d;
}
describe('financial arithmetic', () => {
  it('avoids floating-point errors', () =>
    expect(calculate(data('0.1', '3', '0'), 'Telangana').total).toBe('0.30'));
  it('splits intra-state GST', () => {
    const t = calculate(data(), 'Telangana');
    expect(t.cgst).toBe('9.00');
    expect(t.sgst).toBe('9.00');
    expect(t.igst).toBe('0.00');
    expect(t.total).toBe('118.00');
  });
  it('uses place of supply for interstate GST', () => {
    const d = data();
    d.customer.state = 'Telangana';
    d.placeOfSupply = 'Maharashtra';
    const t = calculate(d, 'Telangana');
    expect(t.igst).toBe('18.00');
    expect(t.cgst).toBe('0.00');
  });
  it('extracts inclusive taxes', () => {
    const d = data('118');
    d.items[0].inclusive = true;
    expect(calculate(d, 'Telangana')).toMatchObject({ taxable: '100.00', total: '118.00' });
  });
  it('allocates invoice discount across tax categories', () => {
    const d = data();
    d.items.push({ ...newLine(), name: 'Second', price: '100', taxRate: '5' });
    d.discount = '20';
    expect(calculate(d, 'Telangana')).toMatchObject({
      invoiceDiscount: '20.00',
      taxable: '180.00',
      tax: '20.70',
      total: '200.70',
    });
  });
  it('applies charges and round-off', () => {
    const d = data();
    d.charges = [{ name: 'Shipping', amount: '10', taxRate: '18', inclusive: false }];
    d.roundOff = '0.20';
    expect(calculate(d, 'Telangana').total).toBe('130.00');
  });
  it('supports bill of supply and exempt items', () => {
    const d = data();
    d.invoiceType = 'Bill of Supply';
    expect(calculate(d, 'Telangana').total).toBe('100.00');
    d.invoiceType = 'Tax Invoice';
    d.items[0].exempt = true;
    expect(calculate(d, 'Telangana').tax).toBe('0.00');
  });
  it('handles reverse charge and cess', () => {
    const d = data();
    d.items[0].cessRate = '1';
    expect(calculate(d, 'Telangana').total).toBe('119.00');
    d.reverseCharge = true;
    expect(calculate(d, 'Telangana').total).toBe('100.00');
  });
  it('rejects excessive discounts', () => {
    const d = data();
    d.discount = '101';
    expect(() => calculate(d, 'Telangana')).toThrow();
  });
  it('uses Indian numbering in amount words', () =>
    expect(amountInWords('123456.78')).toBe(
      'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paise Only',
    ));
});
describe('security and validation', () => {
  it('escapes customer and template content and excludes internal notes', () => {
    const d = data();
    d.customer.name = '<script>alert(1)</script>';
    d.internalNotes = 'PRIVATE INTERNAL TEXT';
    const template = defaultTemplate('INVOICE');
    template.blocks.push({ id: 'text', type: 'text', label: 'Text', text: '{{customer.name}}' });
    const html = renderDocument(
      { kind: 'INVOICE', number: null, date: '2026-11-26', dueDate: null, status: 'DRAFT' },
      { data: d, company: { name: 'Business' }, template, totals: calculate(d, 'Telangana') },
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('PRIVATE INTERNAL TEXT');
  });
  it('rejects arbitrary executable template blocks', () => {
    const config = defaultTemplate('INVOICE');
    expect(
      templateConfigSchema.safeParse({
        ...config,
        blocks: [{ id: 'evil', type: 'script', text: 'fetch()' }],
      }).success,
    ).toBe(false);
  });
  it('rejects style injection', () =>
    expect(
      templateConfigSchema.safeParse({
        ...defaultTemplate('INVOICE'),
        accent: 'red; background:url(http://evil)',
      }).success,
    ).toBe(false));
  it('rejects invalid calendar dates', () =>
    expect(
      documentSchema.safeParse({
        kind: 'INVOICE',
        customerId: 'id',
        date: '2026-02-31',
        dueDate: null,
        templateId: null,
        data: data(),
      }).success,
    ).toBe(false));
  it('rejects fractional paise payments', () =>
    expect(
      paymentSchema.safeParse({
        customerId: 'c',
        date: '2026-11-26',
        amount: '1.001',
        method: 'Cash',
        reference: '',
        notes: '',
        confirmAdvance: true,
        idempotencyKey: crypto.randomUUID(),
        allocations: [],
      }).success,
    ).toBe(false));
  it('enforces role separation', () => {
    expect(can({ role: 'VIEWER' }, 'issue')).toBe(false);
    expect(can({ role: 'ACCOUNTANT' }, 'payments')).toBe(true);
    expect(can({ role: 'ADMIN' }, 'form22.issue')).toBe(false);
    expect(can({ role: 'ADMIN', permissions: ['form22.issue'] }, 'form22.issue')).toBe(true);
  });
  it('parses CSV quoted commas, newlines, quotes and BOM', () =>
    expect(parseCSV('\ufeffname,description\r\n"A, B","Two\nlines ""quoted"""')).toEqual([
      { name: 'A, B', description: 'Two\nlines "quoted"' },
    ]));
  it('rejects ambiguous CSV headers', () => expect(() => parseCSV('name,name\nx,y')).toThrow());
});
describe('discount rounding edge cases', () => {
  it('preserves cents across many lines without negative taxable values', () => {
    const d = emptyData();
    d.items = Array.from({ length: 100 }, (_, i) => ({
      ...newLine(),
      name: `Line ${i}`,
      price: '0.01',
      taxRate: '0',
    }));
    d.discount = '0.99';
    const result = calculate(d, '');
    expect(result.total).toBe('0.01');
    expect(result.lines.every((line) => Number(line.taxable) >= 0)).toBe(true);
  });
});

describe('exact monetary presentation', () => {
  it('preserves paise above the JavaScript safe integer limit', () =>
    expect(money('9007199254740993.25')).toBe('₹9,00,71,99,25,47,40,993.25'));
  it('supports incomplete live currency inputs without crashing the editor', () =>
    expect(money('1.25', '')).toBe('₹1.25'));
  it('formats negative adjustments exactly', () => expect(money('-0.20')).toBe('-₹0.20'));
});

describe('configurable presentation', () => {
  it('honors date formats and preserves date-only calendar values across timezones', () => {
    expect(dateText('2026-11-26', { dateFormat: 'yyyy-MM-dd', timezone: 'America/New_York' })).toBe(
      '2026-11-26',
    );
    expect(dateText('2026-11-26', { dateFormat: 'MM/dd/yyyy' })).toBe('11/26/2026');
  });
  it('applies configured currency and locale without losing paise', () => {
    configureFormatting({ currency: 'USD', language: 'en-US' });
    expect(money('1000.25')).toBe('$1,000.25');
    configureFormatting({ currency: 'INR', language: 'en-IN' });
  });
});

describe('non-GST invoices', () => {
  it('excludes GST and cess from products and taxable charges even with stored tax rates', () => {
    const d = data('118');
    d.gstMode = 'NON_GST';
    d.items[0].inclusive = true;
    d.items[0].cessRate = '5';
    d.charges = [{ name: 'Shipping', amount: '59', inclusive: true, taxRate: '18' }];
    const totals = calculate(d, 'Telangana');
    expect(totals.total).toBe('177.00');
    expect(totals.tax).toBe('0.00');
    expect(totals.taxable).toBe('118.00');
    expect(totals.cgst).toBe('0.00');
    expect(totals.sgst).toBe('0.00');
    expect(totals.igst).toBe('0.00');
    expect(totals.cess).toBe('0.00');
  });
  it('restores original GST rates when switching back to GST', () => {
    const d = data();
    d.gstMode = 'NON_GST';
    expect(calculate(d, 'Telangana').total).toBe('100.00');
    d.gstMode = 'GST';
    expect(calculate(d, 'Telangana').total).toBe('118.00');
    delete d.gstMode;
    expect(calculate(d, 'Telangana').total).toBe('118.00');
  });
  it('renders non-GST documents without tax columns, taxable labels or reverse-charge statements', () => {
    const d = data();
    d.gstMode = 'NON_GST';
    d.reverseCharge = true;
    const html = renderDocument(
      { kind: 'INVOICE', number: 'TEST', date: '2026-11-27', dueDate: null, status: 'DRAFT' },
      {
        data: d,
        totals: calculate(d, 'Telangana'),
        company: { name: 'Company' },
        template: defaultTemplate('INVOICE'),
      },
    );
    expect(html).toContain('Non-GST Invoice');
    expect(html).toContain('No GST charged');
    expect(html).not.toContain('<th>Tax</th>');
    expect(html).not.toContain('Taxable amount');
    expect(html).not.toContain('reverse charge');
  });
});
