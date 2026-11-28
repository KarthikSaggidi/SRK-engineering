import { describe, it, expect } from 'vitest';
import { documentFileName } from '../../src/lib/document-file-name';
describe('document download names', () => {
  it('names invoices using number and business', () => {
    expect(
      documentFileName(
        { kind: 'INVOICE', number: '21', date: '2026-11-27' },
        'SRK ENGINEERING WORKS',
      ),
    ).toBe('21-SRK ENGINEERING WORKS.pdf');
  });
  it('names quotations using the document date', () => {
    expect(
      documentFileName({ kind: 'QUOTATION', number: '21', date: new Date('2026-11-27') }, 'SRK'),
    ).toBe('27-11-2026 - quotation.pdf');
  });
  it('names Form 22 using its invoice number', () => {
    expect(
      documentFileName({ kind: 'FORM22', number: '99', date: '2026-11-27' }, 'SRK', '21'),
    ).toBe('21- FORM 22A.pdf');
  });
  it('removes unsafe filename characters without losing spaces', () => {
    const name = documentFileName(
      { kind: 'INVOICE', number: 'INV/21', date: '2026-11-27' },
      'A"B\r\n/Works',
    );
    expect(name).not.toMatch(/["\r\n/]/);
    expect(name).toMatch(/\.pdf$/);
  });
});
