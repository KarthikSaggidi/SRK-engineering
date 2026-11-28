// Used only by the isolated acceptance-test runner. Never connects to WhatsApp.
import { EventEmitter } from 'node:events';
import { createBridge } from '../integrations/whatsapp/bridge.mjs';
export function whatsappFixture(token, dataPath) {
  const conversations = new Map();
  let counter = 0,
    timer;
  const incoming = {
    id: { _serialized: 'fixture-incoming' },
    body: 'Hello from the test customer',
    timestamp: Math.floor(Date.now() / 1000),
    fromMe: false,
    hasMedia: false,
    ack: 2,
  };
  conversations.set('919876543210@c.us', [incoming]);
  class Client extends EventEmitter {
    info = { wid: { user: '919000000000' } };
    async initialize() {
      this.emit('qr', 'TEST-ONLY-PAIRING-CODE');
      timer = setTimeout(() => this.emit('ready'), 7500);
    }
    async destroy() {
      clearTimeout(timer);
    }
    async logout() {
      clearTimeout(timer);
      this.emit('disconnected');
    }
    async getNumberId(phone) {
      return { _serialized: phone + '@c.us' };
    }
    async getChats() {
      return [...conversations.keys()].map((id) => ({
        id: { _serialized: id },
        name: 'Test customer',
        timestamp: 1,
        unreadCount: 0,
      }));
    }
    async getChatById(id) {
      return { fetchMessages: async () => (conversations.get(id) ?? []).slice(-50) };
    }
    async sendMessage(id, content) {
      const media = typeof content === 'object';
      const message = {
        id: { _serialized: 'fixture-sent-' + ++counter },
        body: media ? content.name : content,
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000),
        hasMedia: media,
        ack: 2,
        downloadMedia: async () => ({
          mimetype: content.mime,
          data: content.data,
          filename: content.name,
        }),
      };
      conversations.set(id, [...(conversations.get(id) ?? []), message]);
      return message;
    }
  }
  return createBridge({
    token,
    dataPath,
    createClient: () => new Client(),
    createMedia: (mime, data, name) => ({ mime, data, name }),
  });
}
