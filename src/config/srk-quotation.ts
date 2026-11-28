import { defaultTemplate, newLine } from './defaults';
import type { DocumentData, TemplateConfig, Party } from '@/types/domain';
export const srkQuotationId = 'srk-reference-quotation';
export const srkBusiness: Party = {
  name: 'SRK ENGINEERING WORKS',
  legalName: 'SRK ENGINEERING WORKS',
  gstin: '36CEGPR0812D1ZT',
  phone: '7893819323',
  state: 'Telangana',
  billingAddress:
    'Sy. No. 153/A, Bhadurpally Village,\nDundigal , Medchal M-Giri Dt. Hyderabad – 043',
};
export const srkTerms = [
  '1. Our risk and responsibility ceases on delivery of the vehicles',
  '2. We are not responsible for any damages/ shortages in transit.',
  '3. Subject to Hyderabad Jurisdiction only.',
  '4. 3% p.m. Interest will be charged extra if payment is not made in due time.',
  '5. Payment by A/c. Payee Cheque or Draft only.',
].join('\n');
export function srkQuotationTemplate(): TemplateConfig {
  return {
    ...defaultTemplate('QUOTATION'),
    layout: 'SRK_QUOTATION',
    paper: 'Letter',
    margin: 9.4,
    accent: '#000000',
    fontSize: 12,
    footer: '',
  };
}
export function prepareSrkQuotation(data: DocumentData): DocumentData {
  return {
    ...data,
    currency: 'INR',
    items: [{ ...newLine(), unit: 'No', taxRate: '18', hsn: '8899 82' }],
    terms: srkTerms,
    paymentTerms: '',
    deliveryTerms: '',
    warranty: '',
  };
}

export const srkInvoiceId = 'srk-reference-invoice';
export function srkInvoiceTemplate(): TemplateConfig {
  return {
    ...srkQuotationTemplate(),
    layout: 'SRK_INVOICE',
    blocks: defaultTemplate('INVOICE').blocks,
  };
}
export const prepareSrkInvoice = prepareSrkQuotation;
