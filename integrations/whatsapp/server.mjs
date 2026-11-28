import path from 'node:path';
import { mkdir, chmod } from 'node:fs/promises';
import wwebjs from 'whatsapp-web.js';
import { createBridge } from './bridge.mjs';
import { createLiveClient } from './live-client.mjs';
const { MessageMedia } = wwebjs;
const root = path.resolve(process.env.WHATSAPP_SESSION_PATH ?? '.local/whatsapp');
await mkdir(root, { recursive: true, mode: 0o700 });
await chmod(root, 0o700);
const bridge = createBridge({
  token: process.env.WHATSAPP_BRIDGE_TOKEN,
  dataPath: path.join(root, 'dispatches'),
  createClient: () => createLiveClient(root, process.env.CHROMIUM_PATH),
  createMedia: (mime, data, name) => new MessageMedia(mime, data, name),
});
bridge.server.listen(
  Number(process.env.WHATSAPP_BRIDGE_PORT ?? 3010),
  process.env.WHATSAPP_BRIDGE_HOST ?? '127.0.0.1',
  () => console.log('SRK WhatsApp bridge is listening.'),
);
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    void bridge.close().finally(() => process.exit());
  });
