import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBridge } from './bridge.mjs';
const token = 't'.repeat(40);
async function fixture(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'srk-wa-test-'));
  let calls = 0,
    fail = false;
  class Client extends EventEmitter {
    info = { wid: { user: '919876543210' } };
    async initialize() {
      this.emit('qr', 'private-pairing-code');
    }
    async destroy() {}
    async logout() {
      this.emit('disconnected');
    }
    async getNumberId(phone) {
      return phone === '19999999999' ? null : { _serialized: phone + '@c.us' };
    }
    async sendMessage() {
      calls++;
      if (fail) throw Error('connection lost');
      return { id: { _serialized: 'sent-' + calls } };
    }
    async getChats() {
      return [
        {
          id: { _serialized: '919123456789@c.us' },
          name: 'Customer',
          timestamp: 10,
          isGroup: false,
        },
        {
          id: { _serialized: '123456789@lid' },
          name: 'Private ID customer',
          timestamp: 9,
          isGroup: false,
        },
        { id: { _serialized: '123@g.us' }, name: 'Private group', timestamp: 11, isGroup: true },
      ];
    }
    async getChatById() {
      return {
        fetchMessages: async () => [
          {
            id: { _serialized: 'received' },
            body: 'Hello',
            timestamp: 1,
            hasMedia: true,
            downloadMedia: async () => ({
              mimetype: 'application/pdf',
              data: Buffer.from('%PDF-test').toString('base64'),
              filename: 'hello.pdf',
            }),
          },
        ],
      };
    }
  }
  const client = new Client();
  const bridge = createBridge({
    token,
    dataPath: dir,
    createClient: () => client,
    createMedia: (mime, data, name) => ({ mime, data, name }),
  });
  await new Promise((r) => bridge.server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + bridge.server.address().port;
  async function request(route, data, auth = token) {
    const response = await fetch(base + route, {
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      method: data === undefined ? 'GET' : 'POST',
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return {
      status: response.status,
      value: response.headers.get('content-type').includes('json')
        ? await response.json()
        : await response.text(),
    };
  }
  try {
    await run({
      request,
      client,
      calls: () => calls,
      fail: () => {
        fail = true;
      },
    });
  } finally {
    await bridge.close();
    await rm(dir, { force: true, recursive: true });
  }
}
async function ready(f) {
  await f.request('/connect', {});
  f.client.emit('ready');
}
const payload = (key) => ({
  key,
  phone: '919123456789',
  text: 'Invoice attached',
  files: [
    {
      mime: 'application/pdf',
      data: Buffer.from('%PDF-test').toString('base64'),
      name: 'invoice.pdf',
    },
  ],
});
test('requires a strong private service token', () =>
  assert.throws(() => createBridge({ token: 'weak' })));
test('protects QR sessions and exposes connection lifecycle only with authentication', () =>
  fixture(async (f) => {
    assert.equal((await f.request('/status', undefined, 'wrong')).status, 401);
    await f.request('/connect', {});
    assert.equal((await f.request('/status')).value.qr, 'private-pairing-code');
    f.client.emit('qr_image', 'data:image/png;base64,WA==');
    assert.equal((await f.request('/status')).value.qrImage, 'data:image/png;base64,WA==');
    f.client.emit('authenticated');
    assert.equal((await f.request('/status')).value.qr, null);
    f.client.emit('ready');
    assert.equal((await f.request('/status')).value.state, 'ready');
    await f.request('/disconnect', {});
    assert.equal((await f.request('/status')).value.state, 'disconnected');
  }));
test('lists individual chats including private IDs and restricts media to the selected conversation', () =>
  fixture(async (f) => {
    await ready(f);
    assert.equal((await f.request('/chats')).value.length, 2);
    assert.equal((await f.request('/messages?chatId=123@g.us')).status, 400);
    assert.equal((await f.request('/media?chatId=919123456789@c.us&id=foreign')).status, 404);
    assert.equal(
      (await f.request('/media?chatId=919123456789@c.us&id=received')).value,
      '%PDF-test',
    );
  }));
test('sends real media objects once for concurrent identical requests and persists the result', () =>
  fixture(async (f) => {
    await ready(f);
    const input = payload('actor:1234567890abcdef');
    const results = await Promise.all([f.request('/send', input), f.request('/send', input)]);
    assert.equal(f.calls(), 2);
    assert.equal(results[0].value.status, 'SENT');
    assert.equal(results[1].value.messages.length, 2);
    assert.equal((await f.request('/dispatch?key=' + input.key)).value.status, 'SENT');
    assert.equal((await f.request('/send', { ...input, text: 'different' })).status, 409);
    assert.equal(f.calls(), 2);
  }));
test('does not retry a message with uncertain delivery', () =>
  fixture(async (f) => {
    await ready(f);
    f.fail();
    const input = payload('actor:uncertain-1234');
    assert.equal((await f.request('/send', input)).value.status, 'UNCERTAIN');
    assert.equal((await f.request('/send', input)).value.status, 'UNCERTAIN');
    assert.equal(f.calls(), 1);
  }));
test('validates recipients, file limits and offline state before sending', () =>
  fixture(async (f) => {
    assert.equal((await f.request('/send', payload('actor:offline-12345'))).status, 409);
    await ready(f);
    assert.equal(
      (await f.request('/send', { ...payload('actor:wrong-1234567'), phone: '123' })).status,
      400,
    );
    assert.equal(
      (await f.request('/send', { ...payload('actor:unknown-12345'), phone: '19999999999' }))
        .status,
      400,
    );
    assert.equal(
      (
        await f.request('/send', {
          ...payload('actor:file-12345678'),
          files: [{ mime: 'text/html', name: 'bad.html', data: 'YQ==' }],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.request('/send', {
          ...payload('actor:many-12345678'),
          files: Array(11).fill(payload('').files[0]),
        })
      ).status,
      400,
    );
    assert.equal(f.calls(), 0);
  }));
