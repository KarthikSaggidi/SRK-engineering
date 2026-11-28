import http from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
const allowedMedia = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const chatPattern = /^\d{5,20}@(?:c\.us|lid)$/;
const error = (message, status = 400) => Object.assign(new Error(message), { status });
export function createBridge({ token, dataPath, createClient, createMedia }) {
  if (!token || token.length < 32)
    throw new Error('WHATSAPP_BRIDGE_TOKEN must contain at least 32 characters');
  let client,
    state = 'disconnected',
    qr = null,
    qrImage = null,
    account = null,
    generation = 0;
  let queue = Promise.resolve();
  const serial = (task) => {
    const result = queue.then(task, task);
    queue = result.catch(() => {});
    return result;
  };
  async function connect() {
    if (['initializing', 'qr', 'authenticated', 'ready'].includes(state)) return;
    const epoch = ++generation;
    if (client) await client.destroy().catch(() => {});
    state = 'initializing';
    qrImage = null;
    qr = null;
    account = null;
    client = createClient();
    const on = (event, callback) =>
      client.on(event, (...args) => {
        if (epoch === generation) callback(...args);
      });
    on('qr_image', (value) => {
      if (state === 'ready' || state === 'authenticated') return;
      qrImage = value;
      qr = null;
      state = 'qr';
    });
    on('qr', (value) => {
      qrImage = null;
      qr = value;
      state = 'qr';
    });
    on('authenticated', () => {
      qr = null;
      qrImage = null;
      state = 'authenticated';
    });
    on('ready', () => {
      qr = null;
      qrImage = null;
      state = 'ready';
      account = client.info?.wid?.user ?? null;
    });
    on('auth_failure', () => {
      qr = null;
      qrImage = null;
      state = 'auth_failure';
    });
    on('disconnected', () => {
      qr = null;
      qrImage = null;
      account = null;
      state = 'disconnected';
    });
    void client.initialize().catch(() => {
      if (epoch === generation) {
        qr = null;
        qrImage = null;
        state = 'error';
      }
    });
  }
  const ready = () => {
    if (state !== 'ready') throw error('Connect WhatsApp and scan the QR code first.', 409);
  };
  async function chat(id) {
    if (!chatPattern.test(id)) throw error('Choose an individual WhatsApp chat.');
    return client.getChatById(id);
  }
  function message(m) {
    return {
      id: m.id._serialized,
      body: m.body?.slice(0, 10000) ?? '',
      fromMe: m.fromMe,
      timestamp: m.timestamp,
      hasMedia: m.hasMedia,
      type: m.type,
      ack: m.ack,
    };
  }
  async function journal(file, data) {
    await mkdir(dataPath, { recursive: true, mode: 0o700 });
    await writeFile(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
    await rename(file + '.tmp', file);
  }
  async function dispatch(input) {
    ready();
    if (!/^[a-zA-Z0-9:_-]{16,160}$/.test(input.key ?? '')) throw error('Invalid send key');
    const file = path.join(
      dataPath,
      'send-' + createHash('sha256').update(input.key).digest('hex') + '.json',
    );
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ chatId: input.chatId, text: input.text, files: input.files }))
      .digest('hex');
    try {
      const previous = JSON.parse(await readFile(file, 'utf8'));
      if (previous.fingerprint !== fingerprint)
        throw error('Send key already belongs to another message.', 409);
      return previous.status === 'SENDING' ? { ...previous, status: 'UNCERTAIN' } : previous;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (
      typeof input.text !== 'string' ||
      input.text.length > 4000 ||
      !Array.isArray(input.files) ||
      input.files.length > 10
    )
      throw error('Send up to 10 attachments with a message of up to 4,000 characters.');
    if (!input.text.trim() && !input.files.length)
      throw error('Write a message or choose attachments.');
    let bytes = 0;
    for (const f of input.files) {
      if (
        !allowedMedia.has(f.mime) ||
        typeof f.data !== 'string' ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data) ||
        !f.data.length ||
        typeof f.name !== 'string' ||
        f.name.length > 200
      )
        throw error('Invalid attachment');
      const size = Buffer.byteLength(f.data, 'base64');
      bytes += size;
      if (size > 10 * 1024 * 1024 || bytes > 25 * 1024 * 1024)
        throw error('Attachments exceed the size limit.');
    }
    let recipient = input.chatId;
    if (!recipient) {
      if (!/^[1-9]\d{6,14}$/.test(input.phone ?? ''))
        throw error('Enter an international phone number including country code.');
      const number = await client.getNumberId(input.phone);
      if (!number) throw error('This phone number is not registered on WhatsApp.');
      recipient = number._serialized;
    }
    if (!chatPattern.test(recipient)) throw error('Only individual recipients are supported.');
    const result = {
      fingerprint,
      status: 'SENDING',
      chatId: recipient,
      messages: [],
      total: input.files.length + (input.text.trim() ? 1 : 0),
      updatedAt: new Date().toISOString(),
    };
    await journal(file, result);
    try {
      if (input.text.trim()) {
        const sent = await client.sendMessage(recipient, input.text.trim());
        result.messages.push({ id: sent.id._serialized, name: 'Message' });
        await journal(file, result);
      }
      for (const f of input.files) {
        const sent = await client.sendMessage(recipient, createMedia(f.mime, f.data, f.name), {
          sendMediaAsDocument: true,
        });
        result.messages.push({ id: sent.id._serialized, name: f.name });
        await journal(file, result);
      }
      result.status = 'SENT';
    } catch {
      // A timeout/disconnect may happen after WhatsApp accepted the message. Never retry automatically.
      result.status = 'UNCERTAIN';
    }
    result.updatedAt = new Date().toISOString();
    await journal(file, result);
    return result;
  }
  async function route(req, res) {
    const secret = Buffer.from(req.headers.authorization ?? ''),
      expected = Buffer.from(`Bearer ${token}`);
    if (secret.length !== expected.length || !timingSafeEqual(secret, expected))
      throw error('Unauthorized', 401);
    const url = new URL(req.url, 'http://bridge.local');
    if (req.method === 'GET' && url.pathname === '/status') return { state, qr, qrImage, account };
    if (req.method === 'POST' && url.pathname === '/connect') {
      await serial(connect);
      return { state };
    }
    if (req.method === 'POST' && url.pathname === '/disconnect') {
      await serial(async () => {
        if (client) await client.logout();
        ++generation;
        qr = null;
        qrImage = null;
        account = null;
        state = 'disconnected';
        if (client) await client.destroy().catch(() => {});
        client = null;
      });
      return { state };
    }
    if (req.method === 'POST' && url.pathname === '/send') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 36 * 1024 * 1024) throw error('Request too large', 413);
        chunks.push(chunk);
      }
      let input;
      try {
        input = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        throw error('Invalid JSON');
      }
      return serial(() => dispatch(input));
    }
    if (req.method === 'GET' && url.pathname === '/dispatch') {
      const key = url.searchParams.get('key') ?? '';
      if (!/^[a-zA-Z0-9:_-]{16,160}$/.test(key)) throw error('Invalid send key');
      try {
        const result = JSON.parse(
          await readFile(
            path.join(dataPath, 'send-' + createHash('sha256').update(key).digest('hex') + '.json'),
            'utf8',
          ),
        );
        return result.status === 'SENDING' ? { ...result, status: 'UNCERTAIN' } : result;
      } catch (e) {
        if (e.code === 'ENOENT') throw error('Send not found', 404);
        throw e;
      }
    }
    ready();
    if (req.method === 'GET' && url.pathname === '/chats') {
      const chats = await client.getChats();
      return chats
        .filter((c) => !c.isGroup && chatPattern.test(c.id._serialized))
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 100)
        .map((c) => ({
          id: c.id._serialized,
          name: c.name,
          unread: c.unreadCount,
          timestamp: c.timestamp,
        }));
    }
    if (req.method === 'GET' && url.pathname === '/messages') {
      const c = await chat(url.searchParams.get('chatId') ?? '');
      return (await c.fetchMessages({ limit: 50 })).map(message);
    }
    if (req.method === 'GET' && url.pathname === '/media') {
      const c = await chat(url.searchParams.get('chatId') ?? '');
      const messages = await c.fetchMessages({ limit: 50 });
      const m = messages.find((m) => m.id._serialized === url.searchParams.get('id'));
      if (!m?.hasMedia) throw error('Attachment not found in this conversation.', 404);
      if (Number(m._data?.size ?? 0) > 10 * 1024 * 1024)
        throw error('This attachment exceeds the 10 MB limit.');
      const media = await m.downloadMedia();
      if (!media || !allowedMedia.has(media.mimetype) || media.data.length > 14 * 1024 * 1024)
        throw error('This attachment type or size is not supported.');
      res.writeHead(200, {
        'Content-Type': media.mimetype,
        'Content-Disposition':
          'attachment; filename="' +
          String(media.filename ?? 'attachment')
            .replace(/[^\w. -]/g, '_')
            .slice(0, 180) +
          '"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(Buffer.from(media.data, 'base64'));
      return;
    }
    throw error('Not found', 404);
  }
  const server = http.createServer(async (req, res) => {
    try {
      const result = await route(req, res);
      if (!res.writableEnded) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
      }
    } catch (e) {
      if (!res.headersSent)
        res.writeHead(e.status ?? 503, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
      res.end(
        JSON.stringify({
          error: e.status ? e.message : 'WhatsApp is unavailable. Reconnect and try again.',
        }),
      );
    }
  });
  server.requestTimeout = 120000;
  return {
    server,
    close: async () => {
      ++generation;
      if (client) await client.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}
