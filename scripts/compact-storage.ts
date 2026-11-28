import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { compactStorage } from '../src/services/storage-maintenance';
import { db } from '../src/lib/db';

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => !['--apply', '--dry-run'].includes(arg)) || args.length > 1)
    throw new Error('Usage: npm run storage:compact -- [--dry-run|--apply]');
  const apply = args.includes('--apply');
  if (apply) {
    // Never change an existing stored representation without a restorable backup.
    const backup = spawnSync('bash', ['scripts/backup.sh'], { env: process.env, stdio: 'inherit' });
    if (backup.status !== 0) throw new Error('Backup failed; storage was not changed.');
  }
  console.log(JSON.stringify(await compactStorage(apply), null, 2));
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
