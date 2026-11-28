import { describe, it, expect } from 'vitest';
import { emptyData, newLine } from '../../src/config/defaults';
import { srkForm22Template } from '../../src/config/srk-form22';
import { srkBusiness } from '../../src/config/srk-quotation';
import { invoicePurpose, form22Dates, missingForm22Details } from '../../src/lib/form22';
import { renderDocument } from '../../src/lib/renderer';
import { calculate } from '../../src/lib/calculations';
function fixture() {
  const data = emptyData();
  data.customer = { name: 'BHUKYA PRASHANTH' };
  data.items = [
    {
      ...newLine(),
      name: 'CLOSED CONTAINER',
      description: 'ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
      price: '30000',
      taxRate: '18',
    },
  ];
  data.vehicle = {
    chassis: 'MB1AB42E6TRKX3080',
    engineNumber: 'KTH035751P',
    receivedDate: '2026-07-28',
    deliveryDate: '2026-11-26',
  };
  return data;
}
describe('invoice to Form 22 A mapping', () => {
  it('includes item descriptions rather than losing the vehicle specification', () => {
    expect(invoicePurpose(fixture())).toBe(
      'CLOSED CONTAINER\nON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
    );
  });
  it('defaults delivery to the invoice date and never guesses received date', () => {
    const data = emptyData();
    expect(form22Dates({ data, date: '2026-11-26' })).toEqual({
      receivedDate: '',
      deliveryDate: '2026-11-26',
    });
  });
  it('uses explicit invoice metadata over old vehicle date strings', () => {
    expect(
      form22Dates({
        data: fixture(),
        date: '2026-11-26',
        receivedDate: new Date('2026-08-01'),
        deliveryDate: '2026-11-27',
      }),
    ).toEqual({ receivedDate: '2026-08-01', deliveryDate: '2026-11-27' });
  });
  it('reports all missing essentials before generation', () => {
    expect(missingForm22Details(emptyData(), '')).toEqual([
      'purpose / vehicle description',
      'chassis number',
      'engine / motor number',
      'vehicle received date',
    ]);
  });
  it('renders the supplied form fields without invoice amounts or worksheet content', () => {
    const data = fixture();
    const html = renderDocument(
      { kind: 'FORM22', number: '61', date: '2026-11-26', dueDate: null, status: 'DRAFT' },
      {
        data,
        company: srkBusiness,
        template: srkForm22Template(),
        totals: calculate(data, 'Telangana'),
      },
    );
    for (const text of [
      'FORM NO. 22 - A',
      'CLOSED CONTAINER',
      'ON BADA DOST I5 TNDD CC - NON AC BSVI-PH2 DIESEL',
      'MB1AB42E6TRKX3080',
      'KTH035751P',
      '28-07-2026',
      '26-11-2026',
      'SRK ENGINEERING WORKS',
      'AUTHORIZED SIGNATORY',
    ])
      expect(html).toContain(text);
    for (const text of ['DRAFT', 'worksheet', '30,000', 'BHUKYA PRASHANTH', 'CGST'])
      expect(html).not.toContain(text);
  });
  it('substitutes later invoices and escapes supplied text', () => {
    const data = fixture();
    data.items[0].name = 'OPEN CONTAINER';
    data.items[0].description = 'ON VEHICLE <script>alert(1)</script>';
    data.vehicle.chassis = 'NEXTVAN123';
    data.vehicle.engineNumber = 'NEXTENGINE';
    data.vehicle.receivedDate = '2027-01-02';
    data.vehicle.deliveryDate = '2027-01-09';
    const html = renderDocument(
      { kind: 'FORM22', number: '90', date: '2027-01-09', dueDate: null, status: 'DRAFT' },
      {
        data,
        company: { name: 'Another Workshop' },
        template: srkForm22Template(),
        totals: calculate(data, 'Telangana'),
      },
    );
    for (const text of [
      'OPEN CONTAINER',
      'NEXTVAN123',
      'NEXTENGINE',
      '02-01-2027',
      '09-01-2027',
      'Another Workshop',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('KTH035751P');
    expect(html).not.toContain('<script>');
  });
});
