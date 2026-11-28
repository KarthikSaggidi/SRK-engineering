import { describe, it, expect } from 'vitest';
import { emptyData } from '../../src/config/defaults';
import { srkInvoiceTemplate, srkBusiness, prepareSrkInvoice } from '../../src/config/srk-quotation';
import { calculate } from '../../src/lib/calculations';
import { renderDocument, templateCSS } from '../../src/lib/renderer';
import { templateConfigSchema } from '../../src/schemas';
function invoice(nonGST = false) {
  const data = prepareSrkInvoice(emptyData());
  data.customer = {
    name: 'DATTA',
    billingAddress: 'DATTA\nHyderabad, Telangana',
    gstin: '36DDLPA4640D1ZW',
  };
  data.items[0].name = 'CLOSED CONTAINER';
  data.items[0].price = '80000';
  data.placeOfSupply = 'Telangana';
  data.vehicle = { chassis: 'MB1AB42E9TRMV6165', engineNumber: 'MTH028701P' };
  if (nonGST) data.gstMode = 'NON_GST';
  const snapshot = {
    data,
    company: srkBusiness,
    template: srkInvoiceTemplate(),
    totals: calculate(data, 'Telangana'),
  };
  return {
    data,
    snapshot,
    html: () =>
      renderDocument(
        { kind: 'INVOICE', status: 'DRAFT', number: '58', date: '2026-09-22', dueDate: null },
        snapshot,
      ),
  };
}
describe('SRK invoice reference', () => {
  it('renders the tax invoice, customer GSTIN and both vehicle identifiers with consistent totals', () => {
    const { snapshot, html } = invoice();
    const output = html();
    expect(output).toContain('TAX INVOICE');
    expect(output).toContain('Invoice No:- 58');
    expect(output).toContain('Date:22.09.2026');
    expect(output).toContain('GSTIN:36DDLPA4640D1ZW');
    expect(output).toContain('CHASSIS NO:-MB1AB42E9TRMV6165');
    expect(output).toContain('ENGINE NO:-MTH028701P');
    expect(snapshot.totals.sgst).toBe('7200.00');
    expect(snapshot.totals.cgst).toBe('7200.00');
    expect(snapshot.totals.total).toBe('94400.00');
    expect(output).toContain('94,400');
    expect(output).toContain('NINETY FOUR THOUSAND FOUR HUNDRED RUPEES ONLY');
    expect(output).not.toContain('Quotation No');
    expect(output).not.toContain('DRAFT');
  });
  it('retains the reference layout for non-GST documents without presenting them as tax invoices', () => {
    const { snapshot, html } = invoice(true);
    const output = html();
    expect(snapshot.totals.total).toBe('80000.00');
    expect(output).toContain('NON-GST INVOICE');
    expect(output).not.toContain('>TAX INVOICE<');
    expect(output).not.toContain('SGST @ 9%');
    expect(output).toContain('No GST charged');
  });
  it('uses embedded serif fonts and validated portrait Letter settings, and escapes entered fields', () => {
    const { data, snapshot, html } = invoice();
    expect(templateConfigSchema.safeParse(snapshot.template).success).toBe(true);
    expect(templateConfigSchema.safeParse({ ...snapshot.template, paper: 'A4' }).success).toBe(
      false,
    );
    expect(templateCSS(snapshot.template)).toContain('font-family:SRKTinos');
    data.items[0].name = '<script>alert(1)</script>';
    expect(html()).not.toContain('<script>');
    expect(html()).toContain('&lt;script&gt;');
  });
});
