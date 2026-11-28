import { z } from 'zod';
export const whatsappSendSchema = z
  .object({
    key: z.uuid(),
    phone: z
      .string()
      .regex(/^$|^[1-9]\d{6,14}$/)
      .default(''),
    chatId: z
      .string()
      .regex(/^$|^\d{5,20}@(?:c\.us|lid)$/)
      .default(''),
    text: z.string().max(4000).default(''),
    documentIds: z.array(z.string().min(1).max(100)).max(10).default([]),
    uploadIds: z.array(z.string().min(1).max(100)).max(10).default([]),
    includeDrafts: z.boolean().default(false),
  })
  .refine((v) => !!v.phone !== !!v.chatId, 'Choose a chat or enter one international phone number.')
  .refine(
    (v) => v.documentIds.length + v.uploadIds.length <= 10,
    'Send up to 10 attachments at a time.',
  )
  .refine(
    (v) => !!v.text.trim() || v.documentIds.length + v.uploadIds.length > 0,
    'Enter a message or select attachments.',
  )
  .refine(
    (v) =>
      new Set(v.documentIds).size === v.documentIds.length &&
      new Set(v.uploadIds).size === v.uploadIds.length,
    'Duplicate attachments are not allowed.',
  );
