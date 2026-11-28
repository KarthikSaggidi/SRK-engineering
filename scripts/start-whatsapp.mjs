import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const child = spawn(process.execPath, ['integrations/whatsapp/server.mjs'], {
  env: { ...process.env, CHROMIUM_PATH: process.env.CHROMIUM_PATH || chromium.executablePath() },
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 1));
