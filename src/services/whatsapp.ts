import { z } from 'zod';
import { whatsappSendSchema } from '@/schemas/whatsapp';
import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { can } from '@/lib/permissions';
import { readUpload } from '@/lib/storage';
import { audit, found, type Actor } from './shared';
import { documentPDF } from './document-pdf';
import type { WhatsAppResult, WhatsAppStatus } from '@/types/whatsapp';

function configured() {
  return (
    !!process.env.WHATSAPP_BRIDGE_URL && (process.env.WHATSAPP_BRIDGE_TOKEN?.length ?? 0) >= 32
  );
}
export async function bridgeRequest(path: string, body?: unknown) {
  if (!configured())
    throw new AppError(
      'The WhatsApp connection service is not configured. Follow the setup guide.',
      503,
    );
  const base = new URL(process.env.WHATSAPP_BRIDGE_URL!);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new AppError('Invalid WhatsApp service configuration.', 503);
  try {
    return await fetch(new URL(path, base), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_BRIDGE_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(path === '/send' ? 110000 : 30000),
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    throw new AppError(
      'WhatsApp service is unavailable. If a send was in progress, check its status before sending again.',
      503,
    );
  }
}
async function bridgeJSON<T>(path: string, body?: unknown): Promise<T> {
  const response = await bridgeRequest(path, body);
  const result = await response.json();
  if (!response.ok)
    throw new AppError(
      typeof result.error === 'string' ? result.error : 'WhatsApp operation failed.',
      response.status,
    );
  return result as T;
}
export async function whatsappStatus(actor: Actor): Promise<WhatsAppStatus> {
  if (!configured()) return { configured: false, state: 'not_configured' };
  const value = await bridgeJSON<{
    state: string;
    qr: string | null;
    qrImage?: string | null;
    account: string | null;
  }>('/status');
  return {
    configured: true,
    state: value.state,
    account: value.account,
    pairingMethod: value.qrImage ? 'CAMERA' : 'LINKED_DEVICE',
    qrData: can(actor, 'whatsapp.manage')
      ? value.qrImage?.startsWith('data:image/png;base64,')
        ? value.qrImage
        : value.qr
          ? await QRCode.toDataURL(value.qr, { width: 300, margin: 2 })
          : null
      : null,
  };
}
export async function whatsappConnect(action: 'connect' | 'disconnect', actor: Actor) {
  const result = await bridgeJSON('/' + action, {});
  await audit(db, actor, `WHATSAPP_${action.toUpperCase()}`, 'WhatsApp', 'connection');
  return result;
}
export async function sendWhatsApp(input: unknown, actor: Actor) {
  const value = whatsappSendSchema.parse(input);
  if (value.documentIds.length && !can(actor, 'exports'))
    throw new AppError('Export permission is required to share documents.', 403);
  const existing = await whatsappDispatch(value.key, actor).catch((e: unknown) => {
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  // A previous attempt may already have reached WhatsApp. A new send never repeats it.
  if (existing) return existing;
  const status = await whatsappStatus(actor);
  if (status.state !== 'ready') throw new AppError('Connect WhatsApp before sending.', 409);
  const files: { mime: string; data: string; name: string }[] = [];
  let bytes = 0;
  const append = (buffer: Buffer, mime: string, name: string) => {
    bytes += buffer.length;
    if (buffer.length > 10 * 1024 * 1024 || bytes > 25 * 1024 * 1024)
      throw new AppError('Send attachments up to 10 MB each and 25 MB combined.', 413);
    files.push({
      mime,
      name: name.replace(/[^\w. -]/g, '_').slice(0, 200),
      data: buffer.toString('base64'),
    });
  };
  for (const id of value.documentIds) {
    const doc = found(
      await db.document.findUnique({ where: { id }, select: { kind: true, status: true } }),
      'Document',
    );
    if (!['INVOICE', 'QUOTATION'].includes(doc.kind))
      throw new AppError('Only invoices and quotations can be shared here.');
    if (doc.status === 'CANCELLED') throw new AppError('Cancelled documents cannot be shared.');
    if (doc.status === 'DRAFT' && !value.includeDrafts)
      throw new AppError('Confirm that you want to share documents that have not been issued.');
    const { buffer, name } = await documentPDF(id);
    append(buffer, 'application/pdf', name);
  }
  for (const id of value.uploadIds) {
    const row = found(await db.upload.findUnique({ where: { id } }), 'Attachment');
    if (row.ownerId !== actor.id)
      throw new AppError('Only your own uploaded attachments can be sent.', 403);
    const { file, buffer } = await readUpload(id);
    append(buffer, file.mime, file.name);
  }
  await audit(db, actor, 'WHATSAPP_SEND_REQUESTED', 'WhatsApp', value.key, {
    documentIds: value.documentIds,
    uploadIds: value.uploadIds,
    attachmentCount: files.length,
  });
  const result = await bridgeJSON<WhatsAppResult>('/send', {
    key: `${actor.id}:${value.key}`,
    phone: value.phone,
    chatId: value.chatId,
    text: value.text,
    files,
  });
  await audit(db, actor, `WHATSAPP_${result.status}`, 'WhatsApp', value.key, {
    sent: result.messages.length,
    total: result.total,
  });
  return result;
}
export function whatsappDispatch(key: string, actor: Actor) {
  z.uuid().parse(key);
  return bridgeJSON<WhatsAppResult>(`/dispatch?key=${encodeURIComponent(`${actor.id}:${key}`)}`);
}
export function whatsappChats() {
  return bridgeJSON('/chats');
}
export function whatsappMessages(url: URL) {
  const chat = z
    .string()
    .regex(/^\d{5,20}@(?:c\.us|lid)$/)
    .parse(url.searchParams.get('chatId'));
  return bridgeJSON('/messages?chatId=' + encodeURIComponent(chat));
}
export async function whatsappMedia(url: URL) {
  const chat = z
    .string()
    .regex(/^\d{5,20}@(?:c\.us|lid)$/)
    .parse(url.searchParams.get('chatId'));
  const id = z.string().min(1).max(200).parse(url.searchParams.get('id'));
  const response = await bridgeRequest(`/media?${new URLSearchParams({ chatId: chat, id })}`);
  if (!response.ok) throw new AppError('Attachment unavailable.', response.status);
  return new Response(response.body, {
    headers: {
      'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream',
      'Content-Disposition': response.headers.get('Content-Disposition') ?? 'attachment',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
