import type { Party, Master, TemplateConfig, Kind } from './domain';
export interface TemplateRecord {
  id: string;
  name: string;
  kind: Kind;
  status: string;
  isDefault: boolean;
  version: number;
  config: TemplateConfig;
  verified: boolean;
  updatedAt: string;
}
export interface CustomField {
  id: string;
  kind: Kind;
  name: string;
  label: string;
  type: string;
  required: boolean;
  print: boolean;
  options: string[];
  defaultValue: string;
  active: boolean;
}
export interface Bootstrap {
  paymentMethods: string[];
  business: Party;
  general: { currency: string; paymentDays: number; quotationDays: number };
  templates: TemplateRecord[];
  customers: Master[];
  products: Master[];
  banks: Record<string, unknown>[];
  taxes: { id: string; name: string; rate: string; active: boolean }[];
  terms: { id: string; name: string; kind: string; text: string; isDefault: boolean }[];
  customFields: CustomField[];
}
export interface PaymentRecord {
  data?: { currency?: string; bankId?: string; chequeNumber?: string; proofId?: string };
  id: string;
  number: string;
  customerId: string;
  customer: { name: string };
  date: string;
  amount: string;
  method: string;
  reference: string;
  notes: string;
  status: string;
  allocated: string;
  unallocated: string;
  refunded: string;
  allocations: { documentId: string; amount: string; document: { number: string } }[];
  refunds: { id: string; amount: string; reason: string }[];
}
export interface PageResult<T> {
  records: T[];
  count: number;
  page: number;
  limit: number;
}
