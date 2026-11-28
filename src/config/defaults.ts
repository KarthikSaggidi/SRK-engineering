import type { DocumentData, Kind, TemplateConfig, Party, Line } from '@/types/domain';
export const newLine = (): Line => ({
  id: crypto.randomUUID(),
  name: '',
  description: '',
  sku: '',
  hsn: '',
  quantity: '1',
  unit: 'Nos',
  price: '0',
  discountType: 'PERCENT',
  discount: '0',
  taxRate: '0',
  cessRate: '0',
  inclusive: false,
  exempt: false,
});
export const emptyData = (): DocumentData => ({
  gstMode: 'GST',
  invoiceNumberMode: 'AUTO',
  customer: { name: '' },
  invoiceType: 'Tax Invoice',
  reference: '',
  poNumber: '',
  poDate: '',
  currency: 'INR',
  placeOfSupply: '',
  reverseCharge: false,
  subject: '',
  items: [newLine()],
  charges: [],
  discountType: 'FIXED',
  discount: '0',
  roundOff: '0',
  notes: '',
  internalNotes: '',
  terms: '',
  paymentTerms: 'Payment due within 30 days.',
  deliveryTerms: '',
  warranty: '',
  bankId: '',
  customFields: {},
  vehicle: {},
  manufacturer: {},
});
export const defaultBusiness: Party = {
  name: 'Your business',
  legalName: '',
  billingAddress: '',
  state: '',
  gstin: '',
  pan: '',
  email: '',
  phone: '',
  website: '',
};
export const defaultGeneral = {
  appName: 'SRK Document Desk',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  dateFormat: 'dd MMM yyyy',
  financialYear: 'April',
  language: 'en-IN',
  quotationDays: 30,
  paymentDays: 30,
  precision: 2,
};
export function defaultTemplate(kind: Kind): TemplateConfig {
  return {
    accent: '#142b45',
    font: 'Arial',
    fontSize: 11,
    margin: 16,
    paper: 'A4',
    landscape: false,
    footer: 'Thank you for your business.',
    blocks: (kind === 'FORM22'
      ? ['company', 'title', 'customer', 'manufacturer', 'vehicle', 'text', 'signature']
      : [
          'company',
          'title',
          'dates',
          'customer',
          'items',
          'totals',
          'words',
          'bank',
          'terms',
          'signature',
        ]
    ).map((type, i) => ({
      id: `block-${i}`,
      type,
      label: type.charAt(0).toUpperCase() + type.slice(1),
      ...(type === 'text'
        ? { text: 'Vehicle information worksheet. Not a statutory certificate.' }
        : {}),
    })),
  };
}
export const moduleKind = (module: string): Kind =>
  module === 'invoices' ? 'INVOICE' : module === 'quotations' ? 'QUOTATION' : 'FORM22';
export const kindModule = (kind: string) =>
  kind === 'INVOICE' ? 'invoices' : kind === 'QUOTATION' ? 'quotations' : 'form22';
export const labels: Record<string, string> = {
  INVOICE: 'Invoice',
  QUOTATION: 'Quotation',
  FORM22: 'Form 22',
  RECEIPT: 'Payment receipt',
  CREDIT_NOTE: 'Credit note',
};

export const paymentMethods = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cheque',
  'Other',
];
