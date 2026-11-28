import { describe, it, expect } from 'vitest';
import { whatsappSendSchema } from '../../src/schemas/whatsapp';
import { can } from '../../src/lib/permissions';
const input = () => ({ key: crypto.randomUUID(), phone: '919876543210', text: 'Hello' });
describe('WhatsApp sharing access and validation', () => {
  it('separates company messaging and account-linking permissions', () => {
    expect(can({ role: 'VIEWER' }, 'whatsapp')).toBe(false);
    expect(can({ role: 'ACCOUNTANT' }, 'whatsapp')).toBe(true);
    expect(can({ role: 'ACCOUNTANT' }, 'whatsapp.manage')).toBe(false);
    expect(can({ role: 'ADMIN' }, 'whatsapp.manage')).toBe(true);
  });
  it('requires exactly one valid recipient and nonempty message or attachments', () => {
    expect(whatsappSendSchema.safeParse(input()).success).toBe(true);
    expect(whatsappSendSchema.safeParse({ ...input(), phone: '' }).success).toBe(false);
    expect(whatsappSendSchema.safeParse({ ...input(), phone: '123' }).success).toBe(false);
    expect(whatsappSendSchema.safeParse({ ...input(), chatId: '919876543210@c.us' }).success).toBe(
      false,
    );
    expect(
      whatsappSendSchema.safeParse({ ...input(), phone: '', chatId: '123456789@lid' }).success,
    ).toBe(true);
    expect(whatsappSendSchema.safeParse({ ...input(), text: '' }).success).toBe(false);
  });
  it('limits attachments and rejects duplicate bills and unbounded text', () => {
    expect(whatsappSendSchema.safeParse({ ...input(), documentIds: ['a', 'a'] }).success).toBe(
      false,
    );
    expect(
      whatsappSendSchema.safeParse({
        ...input(),
        documentIds: Array.from({ length: 10 }, (_, i) => String(i)),
        uploadIds: ['upload'],
      }).success,
    ).toBe(false);
    expect(whatsappSendSchema.safeParse({ ...input(), text: 'x'.repeat(4001) }).success).toBe(
      false,
    );
  });
});
