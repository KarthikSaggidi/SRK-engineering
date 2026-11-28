import { describe, it, expect } from 'vitest';
import { emptyData } from '../../src/config/defaults';
import {
  prepareSrkQuotation,
  srkQuotationTemplate,
  srkBusiness,
} from '../../src/config/srk-quotation';
import { calculate } from '../../src/lib/calculations';
import { renderDocument, templateCSS } from '../../src/lib/renderer';
import { templateConfigSchema } from '../../src/schemas';
function render(amount = '70000') {
  const data = prepareSrkQuotation(emptyData());
  data.customer = { name: 'Test customer', billingAddress: 'Test customer\nHyderabad' };
  data.items[0].name = 'HALF-CLOSED CONTAINER';
  data.items[0].price = amount;
  data.placeOfSupply = 'Telangana';
  const snapshot = {
    data,
    template: srkQuotationTemplate(),
    company: srkBusiness,
    totals: calculate(data, 'Telangana'),
  };
  return {
    data,
    snapshot,
    html: () =>
      renderDocument(
        { kind: 'QUOTATION', status: 'DRAFT', number: null, date: '2026-11-27', dueDate: null },
        snapshot,
      ),
  };
}
describe('SRK reference quotation', () => {
  it('uses the source Letter page and fixed reference layout with embedded fonts', () => {
    const config = srkQuotationTemplate();
    expect(templateConfigSchema.safeParse(config).success).toBe(true);
    expect(templateConfigSchema.safeParse({ ...config, paper: 'A4' }).success).toBe(false);
    expect(templateCSS(config)).toContain('data:font/woff2;base64,');
  });
  it('renders editable recipient, purpose and amount with accurate GST and words', () => {
    const { html } = render();
    const output = html();
    expect(output).toContain('QUOTATION');
    expect(output).not.toContain('TAX INVOICE');
    expect(output).toContain('HALF-CLOSED CONTAINER');
    expect(output.match(/Test customer/g)).toHaveLength(1);
    expect(output).toContain('SGST @ 9%');
    expect(output).toContain('CGST @ 9%');
    expect(output).toContain('82,600');
    expect(output).toContain('EIGHTY TWO THOUSAND SIX HUNDRED RUPEES ONLY');
    expect(output).not.toContain('DRAFT');
  });
  it('retains paise in rates and amounts and escapes free-text entries', () => {
    const { data, html } = render('100.50');
    data.items[0].name = '<script>alert(1)</script>';
    const output = html();
    expect(output).toContain('100.50/-');
    expect(output).toContain('118');
    expect(output).toContain('59');
    expect(output).not.toContain('<script>');
    expect(output).toContain('&lt;script&gt;');
    expect(output).toContain('PAISE ONLY');
    expect(output).not.toContain('PAISE RUPEES');
  });
});
