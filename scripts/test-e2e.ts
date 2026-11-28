import 'dotenv/config';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import { whatsappFixture } from './whatsapp-fixture.mjs';
const schema = `srk_test_e2e_${randomBytes(8).toString('hex')}`;
const url = new URL(process.env.DATABASE_URL ?? '');
url.searchParams.set('schema', schema);
const base = 'http://localhost:3100';
const password = `Test!${randomBytes(18).toString('hex')}9`;
const env = {
  ...process.env,
  DATABASE_URL: url.toString(),
  APP_URL: base,
  NEXTAUTH_URL: base,
  AUTH_URL: base,
  FORM22_ISSUANCE_ENABLED: 'false',
  E2E_BASE_URL: base,
  E2E_PASSWORD: password,
  E2E_EMAIL: 'qa@example.test',
};
const admin = new PrismaClient();
const testDB = new PrismaClient({ datasourceUrl: url.toString() });
async function main() {
  let server: ReturnType<typeof spawn> | undefined;
  const storage = await mkdtemp(path.join(tmpdir(), 'srk-e2e-storage-'));
  Object.assign(env, { STORAGE_LOCAL_PATH: storage, STORAGE_PROVIDER: 'local' });
  const token = randomBytes(32).toString('hex');
  const bridge = whatsappFixture(token, path.join(storage, 'whatsapp-dispatches'));
  await new Promise<void>((resolve) => bridge.server.listen(0, '127.0.0.1', resolve));
  const address = bridge.server.address();
  if (!address || typeof address === 'string') throw new Error('Test bridge did not start');
  Object.assign(env, {
    WHATSAPP_BRIDGE_URL: `http://127.0.0.1:${address.port}`,
    WHATSAPP_BRIDGE_TOKEN: token,
  });
  try {
    if (spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env, stdio: 'inherit' }).status !== 0)
      throw new Error('Migrations failed');
    if (spawnSync('npx', ['tsx', 'prisma/seed.ts'], { env, stdio: 'inherit' }).status !== 0)
      throw new Error('Seed failed');
    await testDB.user.create({
      data: {
        email: env.E2E_EMAIL,
        name: 'QA Administrator',
        role: 'SUPER_ADMIN',
        passwordHash: await hash(password, 12),
      },
    });
    await testDB.setting.update({
      where: { key: 'business' },
      data: {
        value: {
          name: 'QA Business',
          legalName: 'QA Business',
          billingAddress: 'Hyderabad, Telangana',
          state: 'Telangana',
          gstin: '36ABCDE1234F1Z5',
        },
      },
    });
    server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '--port', '3100'],
      { env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    server.stdout?.on('data', (chunk) => process.stdout.write(chunk));
    server.stderr?.on('data', (chunk) => process.stderr.write(chunk));
    let ready = false;
    for (let i = 0; i < 120; i++) {
      try {
        const r = await fetch(`${base}/api/health`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error('Production server did not become healthy');
    const code = await new Promise<number>((resolve) => {
      const tests = spawn('npx', ['playwright', 'test', ...process.argv.slice(2)], {
        env,
        stdio: 'inherit',
      });
      tests.on('exit', (c) => resolve(c ?? 1));
    });
    process.exitCode = code;
  } finally {
    server?.kill('SIGTERM');
    await bridge.close();
    await testDB.$disconnect();
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
    await rm(storage, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
