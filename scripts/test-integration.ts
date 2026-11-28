import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
const base = new URL(process.env.DATABASE_URL ?? '');
const schema = `srk_test_${randomBytes(8).toString('hex')}`;
base.searchParams.set('schema', schema);
const url = base.toString();
const admin = new PrismaClient();
const env = { ...process.env, DATABASE_URL: url, FORM22_ISSUANCE_ENABLED: 'false' };
async function main() {
  try {
    const migration = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env, stdio: 'inherit' });
    if (migration.status !== 0) throw new Error('Test schema migration failed');
    const tests = spawnSync('npx', ['vitest', 'run', 'tests/integration'], {
      env,
      stdio: 'inherit',
    });
    process.exitCode = tests.status ?? 1;
  } finally {
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
