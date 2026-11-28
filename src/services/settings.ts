import { monthNames } from '@/types/preferences';
import { z } from 'zod';
import { json, transaction } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { partySchema } from '@/schemas';
import { audit, type Actor } from './shared';
const str = z.string().max(5000);
const numberString = z.string().regex(/^\d+(\.\d{1,2})?$/);
const schemas: Record<string, z.ZodType> = {
  business: partySchema,
  general: z.object({
    appName: str,
    currency: z.string().regex(/^[A-Z]{3}$/),
    timezone: z.string().refine((v) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: v });
        return true;
      } catch {
        return false;
      }
    }),
    dateFormat: z.enum(['dd MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd']),
    financialYear: z.string().refine((v) => monthNames.includes(v), 'Choose a valid month name.'),
    language: z.string().refine((v) => {
      try {
        new Intl.Locale(v);
        return true;
      } catch {
        return false;
      }
    }, 'Use a valid locale such as en-IN.'),
    quotationDays: z.number().int().min(1).max(3650),
    paymentDays: z.number().int().min(0).max(3650),
    precision: z.literal(2),
  }),
  banks: z
    .array(
      z.object({
        id: str,
        name: str,
        accountHolder: str,
        accountNumber: str,
        ifsc: str,
        branch: str,
        upi: str,
        active: z.boolean(),
        isDefault: z.boolean(),
      }),
    )
    .max(30),
  taxes: z
    .array(
      z.object({
        id: str,
        name: str,
        rate: numberString.refine((v) => Number(v) <= 100),
        category: z.enum(['GST', 'CESS', 'EXEMPT', 'ZERO']),
        active: z.boolean(),
        hsn: str,
      }),
    )
    .max(100),
  terms: z
    .array(z.object({ id: str, name: str, kind: str, text: str, isDefault: z.boolean() }))
    .max(100),
  sequences: z.record(
    z.string(),
    z.object({
      prefix: z.string().min(1).max(20),
      suffix: z.string().max(20),
      padding: z.number().int().min(1).max(12),
      start: z.number().int().min(1).max(999999999),
      reset: z.enum(['financial', 'calendar', 'continuous']),
    }),
  ),
  'custom-fields': z
    .array(
      z.object({
        id: str,
        kind: z.enum(['INVOICE', 'QUOTATION', 'FORM22']),
        name: z.string().regex(/^[a-zA-Z]\w{0,49}$/),
        label: str,
        type: z.enum(['text', 'textarea', 'number', 'date', 'select', 'checkbox', 'email', 'tel']),
        required: z.boolean(),
        print: z.boolean(),
        options: z.array(str),
        defaultValue: str,
        active: z.boolean(),
      }),
    )
    .max(100),
  'payment-methods': z.array(str.min(1).max(50)).min(1).max(30),
  notifications: z.object({ overdue: z.boolean(), upcoming: z.boolean(), expiring: z.boolean() }),
};
export async function saveSetting(key: string, input: unknown, actor: Actor) {
  const schema = schemas[key];
  if (!schema) throw new AppError('Unknown settings section.', 404);
  let value = schema.parse(input);
  if (key === 'business') {
    const fields = value as Record<string, unknown>;
    for (const field of ['logoData', 'signatureData', 'sealData']) delete fields[field];
  }
  if (key === 'general') value = { ...(value as Record<string, unknown>), precision: 2 };
  return transaction(async (tx) => {
    const result = await tx.setting.upsert({
      where: { key },
      create: { key, value: json(value) },
      update: { value: json(value) },
    });
    await audit(tx, actor, 'SETTINGS_CHANGED', 'Setting', key, { section: key });
    return result.value;
  });
}
