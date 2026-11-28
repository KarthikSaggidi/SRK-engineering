import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { hash } from 'bcryptjs';
import { db } from '../src/lib/db';
async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Development setup is disabled in production.');
  if (await db.user.count()) {
    console.log('Accounts already exist. Use admin:setup for additional administrators.');
    return;
  }
  const password = `Srk!${randomBytes(24).toString('base64url')}9`;
  const email = 'administrator@srk.local';
  await db.user.create({
    data: {
      name: 'Workspace administrator',
      email,
      passwordHash: await hash(password, 12),
      role: 'SUPER_ADMIN',
    },
  });
  await mkdir('.local', { recursive: true, mode: 0o700 });
  await writeFile(
    '.local/admin-credentials.txt',
    `Development-only administrator\nEmail: ${email}\nPassword: ${password}\n\nChange this password in Settings before using real business data.\n`,
    { mode: 0o600 },
  );
  console.log(
    'Local administrator created. Credentials are in .local/admin-credentials.txt (owner read/write only).',
  );
}
main().finally(() => db.$disconnect());
