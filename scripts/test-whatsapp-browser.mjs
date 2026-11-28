import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createLiveClient } from '../integrations/whatsapp/live-client.mjs';
const root = await mkdtemp(path.join(tmpdir(), 'srk-wa-browser-'));
const client = createLiveClient(root, chromium.executablePath());
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Live QR handshake timed out.')), 45000);
    const success = () => {
      clearTimeout(timeout);
      console.log('Real WhatsApp Web pairing QR received. No account linked and no messages sent.');
      resolve();
    };
    client.once('qr', success);
    client.once('qr_image', success);
    client.initialize().catch((e) => {
      clearTimeout(timeout);
      reject(e);
    });
  });
} finally {
  await client.destroy().catch(() => {});
  await rm(root, { recursive: true, force: true });
}
