import path from 'node:path';
import wwebjs from 'whatsapp-web.js';
const { Client, LocalAuth } = wwebjs;
// WhatsApp's current logged-out gateway renders a QR before loading the chat
// modules used by whatsapp-web.js. Show that authentic QR while the library
// waits for authentication; only its ready event enables chat/send operations.
class LiveClient extends Client {
  set pupBrowser(browser) {
    this.browserInstance = browser;
    // Keep the upstream lifecycle compatible with the patched Puppeteer API.
    if (browser && typeof browser.isConnected !== 'function')
      browser.isConnected = () => browser.connected;
  }
  get pupBrowser() {
    return this.browserInstance;
  }
  async initialize() {
    let reading = false;
    const timer = setInterval(async () => {
      if (reading || !this.pupPage || this.pupPage.isClosed()) return;
      reading = true;
      try {
        const canvas = await this.pupPage.$(
          'canvas[aria-label="Scan this QR code to link a device"]',
        );
        if (canvas) {
          const image = await canvas.screenshot({ type: 'png' });
          this.emit('qr_image', 'data:image/png;base64,' + Buffer.from(image).toString('base64'));
          await canvas.dispose();
        }
      } catch {
        /* Navigation or QR rotation can detach the canvas. */
      } finally {
        reading = false;
      }
    }, 2000);
    this.qrMonitor = timer;
    this.once('ready', () => clearInterval(timer));
    this.once('authenticated', () => clearInterval(timer));
    try {
      return await super.initialize();
    } finally {
      clearInterval(timer);
    }
  }
  async destroy() {
    clearInterval(this.qrMonitor);
    try {
      await super.destroy();
    } finally {
      // Puppeteer 25 exposes connected as a property; the upstream library's
      // optional isConnected() check otherwise skips closing the browser.
      if (this.pupBrowser?.connected) await this.pupBrowser.close();
      this.pupBrowser = null;
      this.pupPage = null;
    }
  }
}
export function createLiveClient(root, executablePath) {
  return new LiveClient({
    userAgent: false,
    authTimeoutMs: 300000,
    webVersionCache: { type: 'local', path: path.join(root, 'web-cache') },
    authStrategy: new LocalAuth({ dataPath: path.join(root, 'auth') }),
    puppeteer: {
      headless: true,
      executablePath: executablePath || undefined,
      args: [
        '--disable-dev-shm-usage',
        '--lang=en-US',
        ...(process.env.CHROMIUM_NO_SANDBOX === 'true' ? ['--no-sandbox'] : []),
      ],
    },
  });
}
