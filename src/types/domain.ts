import type { Preferences } from './preferences';
export const kinds = ['INVOICE', 'QUOTATION', 'FORM22', 'RECEIPT', 'CREDIT_NOTE'] as const;
export type Kind = (typeof kinds)[number];
export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'ACCOUNTANT' | 'VIEWER';
export interface Party {
  name: string;
  legalName?: string;
  website?: string;
  logoId?: string;
  signatureId?: string;
  sealId?: string;
  logoData?: string;
  signatureData?: string;
  sealData?: string;
  companyName?: string;
  email?: string;
  phone?: string;
  gstin?: string;
  pan?: string;
  billingAddress?: string;
  shippingAddress?: string;
  state?: string;
  city?: string;
  pin?: string;
  country?: string;
}
export interface Line {
  id: string;
  name: string;
  description: string;
  sku: string;
  hsn: string;
  quantity: string;
  unit: string;
  price: string;
  discountType: 'FIXED' | 'PERCENT';
  discount: string;
  taxRate: string;
  cessRate: string;
  inclusive: boolean;
  exempt: boolean;
}
export interface Charge {
  name: string;
  amount: string;
  taxRate: string;
  inclusive: boolean;
}
export interface DocumentData {
  gstMode?: 'GST' | 'NON_GST';
  invoiceNumberMode?: 'AUTO' | 'MANUAL';
  customer: Party;
  invoiceType: 'Tax Invoice' | 'Bill of Supply' | 'Commercial Invoice';
  reference: string;
  poNumber: string;
  poDate: string;
  currency: string;
  placeOfSupply: string;
  reverseCharge: boolean;
  subject: string;
  items: Line[];
  charges: Charge[];
  discountType: 'FIXED' | 'PERCENT';
  discount: string;
  roundOff: string;
  notes: string;
  internalNotes: string;
  terms: string;
  paymentTerms: string;
  deliveryTerms: string;
  warranty: string;
  bankId: string;
  customFields: Record<string, string | boolean>;
  vehicle: Record<string, string>;
  manufacturer: Record<string, string>;
}
export interface Block {
  id: string;
  type: string;
  label: string;
  text?: string;
  color?: string;
  background?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  padding?: number;
  hidden?: boolean;
  columns?: string[];
}
export interface TemplateConfig {
  layout?: 'STANDARD' | 'SRK_QUOTATION' | 'SRK_INVOICE' | 'SRK_FORM22A';
  accent: string;
  font: string;
  fontSize: number;
  margin: number;
  paper: 'A4' | 'A5' | 'Letter' | 'Legal';
  landscape: boolean;
  footer: string;
  blocks: Block[];
}
export interface Totals {
  gross: string;
  itemDiscount: string;
  invoiceDiscount: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  cess: string;
  charges: string;
  tax: string;
  roundOff: string;
  total: string;
  lines: { gross: string; discount: string; taxable: string; tax: string; total: string }[];
}
export interface Snapshot {
  formatting?: Preferences;
  data: DocumentData;
  company: Party;
  template: TemplateConfig;
  totals: Totals;
  bank?: Record<string, unknown>;
  renderedHtml?: string;
  renderedBody?: string;
  renderedCSS?: string;
}
export interface RecordDoc {
  id: string;
  kind: Kind;
  number: string | null;
  status: string;
  customerId: string;
  invoiceId?: string | null;
  receivedDate?: string | null;
  deliveryDate?: string | null;
  sourceCompany?: Party;
  date: string;
  dueDate: string | null;
  total: string;
  data: DocumentData;
  snapshot: Snapshot | null;
  templateId: string | null;
  version: number;
  balance?: string;
  paid?: string;
  paymentStatus?: string;
  customer?: { name: string };
  createdAt: string;
}
export interface Master {
  id: string;
  name: string;
  data: Record<string, unknown>;
  email?: string;
  phone?: string;
  gstin?: string;
  sku?: string;
  active: boolean;
}
