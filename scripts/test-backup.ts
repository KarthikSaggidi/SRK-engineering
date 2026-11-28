import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
async function main() {
  const name = `srk_restore_test_${randomBytes(6).toString('hex')}`;
  const root = await mkdtemp(path.join(tmpdir(), 'srk-backup-'));
  const source = path.join(root, 'uploads'),
    destination = path.join(root, 'restored');
  await mkdir(source);
  await writeFile(path.join(source, 'verification.txt'), 'Backup restore verification');
  const db = new PrismaClient();
  let restored: PrismaClient | undefined;
  try {
    await db.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const baseEnv = {
      ...process.env,
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_PATH: source,
      BACKUP_DIRECTORY: path.join(root, 'backups'),
    };
    if (spawnSync('bash', ['scripts/backup.sh'], { env: baseEnv, stdio: 'inherit' }).status !== 0)
      throw new Error('Backup failed');
    const backups = await readdir(baseEnv.BACKUP_DIRECTORY);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${name}`;
    const env = {
      ...baseEnv,
      DATABASE_URL: url.toString(),
      STORAGE_LOCAL_PATH: destination,
      RESTORE_CONFIRMED: 'yes',
    };
    if (
      spawnSync('bash', ['scripts/restore.sh', path.join(baseEnv.BACKUP_DIRECTORY, backups[0])], {
        env,
        stdio: ['ignore', 'ignore', 'pipe'],
      }).status !== 0
    )
      throw new Error('Restore failed');
    restored = new PrismaClient({ datasourceUrl: url.toString() });
    const original = await db.user.count(),
      copy = await restored.user.count();
    if (original !== copy) throw new Error('Restored database counts differ');
    if (
      (await readFile(path.join(destination, 'verification.txt'), 'utf8')) !==
      'Backup restore verification'
    )
      throw new Error('Uploaded-file restoration failed');
    console.log(
      'Database dump, checksum verification, isolated restore, row counts and private file restore passed.',
    );
  } finally {
    await restored?.$disconnect();
    await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
