import { z } from 'zod';
const nonnegative = z.string().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a non-negative number');
const positive = nonnegative.refine((v) => Number(v) > 0, 'Must be greater than zero');
const rate = nonnegative.refine((v) => Number(v) <= 100, 'Maximum 100%');
const text = z.string().max(10000);
export const partySchema = z
  .object({
    name: z.string().min(1).max(200),
    email: z.union([z.email(), z.literal('')]).optional(),
    phone: z.string().max(30).optional(),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Invalid GSTIN')
      .optional(),
  })
  .catchall(z.unknown());
export const lineSchema = z.object({
  id: z.string(),
  name: z.string().max(300),
  description: text,
  sku: z.string().max(100),
  hsn: z.string().max(20),
  quantity: positive,
  unit: z.string().max(30),
  price: nonnegative,
  discountType: z.enum(['FIXED', 'PERCENT']),
  discount: nonnegative,
  taxRate: rate,
  cessRate: rate,
  inclusive: z.boolean(),
  exempt: z.boolean(),
});
export const dataSchema = z.object({
  gstMode: z.enum(['GST', 'NON_GST']).optional(),
  invoiceNumberMode: z.enum(['AUTO', 'MANUAL']).optional(),
  customer: partySchema,
  invoiceType: z.enum(['Tax Invoice', 'Bill of Supply', 'Commercial Invoice']),
  reference: text,
  poNumber: text,
  poDate: z.string(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  placeOfSupply: z.string().max(100),
  reverseCharge: z.boolean(),
  subject: text,
  items: z.array(lineSchema).max(500),
  charges: z
    .array(
      z.object({
        name: z.string().min(1),
        amount: nonnegative,
        taxRate: rate,
        inclusive: z.boolean(),
      }),
    )
    .max(30),
  discountType: z.enum(['FIXED', 'PERCENT']),
  discount: nonnegative,
  roundOff: z.string().regex(/^-?\d{1,3}(\.\d{1,2})?$/),
  notes: text,
  internalNotes: text,
  terms: text,
  paymentTerms: text,
  deliveryTerms: text,
  warranty: text,
  bankId: z.string(),
  customFields: z.record(z.string(), z.union([z.string().max(10000), z.boolean()])),
  vehicle: z.record(z.string(), z.string().max(1000)),
  manufacturer: z.record(z.string(), z.string().max(1000)),
});
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) => !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    'Invalid date',
  );
export const documentSchema = z.object({
  kind: z.enum(['INVOICE', 'QUOTATION', 'FORM22']),
  customerId: z.string().min(1),
  number: z.string().trim().max(64).optional(),
  date,
  dueDate: date.nullable(),
  receivedDate: date.nullable().optional(),
  deliveryDate: date.nullable().optional(),
  templateId: z.string().nullable(),
  version: z.number().int().positive().optional(),
  data: dataSchema,
});
export const paymentSchema = z.object({
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  customerId: z.string().min(1),
  date,
  amount: positive.refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Use at most two decimal places'),
  method: z.string().min(1).max(50),
  reference: z.string().max(200),
  notes: text,
  bankId: z.string().optional(),
  chequeNumber: z.string().optional(),
  proofId: z.string().optional(),
  confirmAdvance: z.boolean(),
  idempotencyKey: z.string().min(16).max(100),
  allocations: z
    .array(
      z.object({
        documentId: z.string(),
        amount: positive.refine(
          (v) => /^\d+(\.\d{1,2})?$/.test(v),
          'Use at most two decimal places',
        ),
      }),
    )
    .max(100),
});
export const templateConfigSchema = z
  .object({
    layout: z.enum(['STANDARD', 'SRK_QUOTATION', 'SRK_INVOICE', 'SRK_FORM22A']).optional(),
    accent: z.string().regex(/^#[\da-fA-F]{6}$/),
    font: z.enum(['Arial', 'Georgia', 'Helvetica', 'Times New Roman']),
    fontSize: z.number().min(8).max(24),
    margin: z.number().min(8).max(40),
    paper: z.enum(['A4', 'A5', 'Letter', 'Legal']),
    landscape: z.boolean(),
    footer: z.string().max(1000),
    blocks: z
      .array(
        z.object({
          id: z.string().min(1).max(100),
          type: z.enum([
            'company',
            'title',
            'customer',
            'items',
            'totals',
            'words',
            'bank',
            'terms',
            'signature',
            'vehicle',
            'manufacturer',
            'text',
            'divider',
            'spacer',
            'pagebreak',
            'customFields',
            'dates',
            'shipping',
            'notes',
          ]),
          label: z.string().max(100),
          text: z.string().max(5000).optional(),
          color: z
            .string()
            .regex(/^#[\da-fA-F]{6}$/)
            .optional(),
          background: z
            .string()
            .regex(/^#[\da-fA-F]{6}$/)
            .optional(),
          fontSize: z.number().min(8).max(48).optional(),
          align: z.enum(['left', 'center', 'right']).optional(),
          padding: z.number().min(0).max(60).optional(),
          hidden: z.boolean().optional(),
          columns: z.array(z.enum(['name', 'hsn', 'quantity', 'price', 'tax', 'total'])).optional(),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    (c) =>
      !['SRK_QUOTATION', 'SRK_INVOICE'].includes(c.layout ?? '') ||
      (c.paper === 'Letter' && !c.landscape && c.margin === 9.4),
    'The SRK reference layout uses portrait Letter paper with 9.4 mm margins.',
  )
  .refine(
    (c) => new Set(c.blocks.map((b) => b.id)).size === c.blocks.length,
    'Block IDs must be unique',
  );
export const templateSchema = z.object({
  name: z.string().min(1).max(100),
  kind: z.enum(['INVOICE', 'QUOTATION', 'FORM22', 'RECEIPT', 'CREDIT_NOTE']),
  config: templateConfigSchema,
  version: z.number().int().optional(),
});
export const passwordSchema = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/, 'Include lowercase')
  .regex(/[A-Z]/, 'Include uppercase')
  .regex(/\d/, 'Include a number')
  .refine(
    (v) => new TextEncoder().encode(v).length <= 72,
    'Password must fit within 72 UTF-8 bytes.',
  );
export const userSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.email(),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'ACCOUNTANT', 'VIEWER']),
  active: z.boolean(),
  permissions: z.array(
    z.enum([
      'view',
      'create',
      'edit',
      'delete',
      'issue',
      'payments',
      'templates',
      'settings',
      'form22.issue',
      'users',
      'exports',
      'audit',
    ]),
  ),
  password: passwordSchema.optional(),
});
