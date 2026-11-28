import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { db } from '../src/lib/db';
import { installSrkForm22 } from '../src/services/srk-quotation-setup';
async function main() {
  await mkdir('.local', { recursive: true, mode: 0o700 });
  await writeFile(
    `.local/form22-template-backup-${Date.now()}.json`,
    JSON.stringify(await db.template.findMany({ where: { kind: 'FORM22' } }), null, 2),
    { mode: 0o600 },
  );
  const result = await installSrkForm22({
    id: 'system-template-setup',
    name: 'Form 22 A template setup',
    role: 'SUPER_ADMIN',
    permissions: [],
  });
  console.log(
    'Reference Form 22 A installed as default; no invoices or forms were created or issued.',
    result.templateId,
  );
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
