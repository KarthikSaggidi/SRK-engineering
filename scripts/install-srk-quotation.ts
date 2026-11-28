import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { db } from '../src/lib/db';
import { installSrkQuotation } from '../src/services/srk-quotation-setup';
async function main() {
  await mkdir('.local', { recursive: true, mode: 0o700 });
  await writeFile(
    `.local/quotation-settings-backup-${Date.now()}.json`,
    JSON.stringify(
      {
        business: await db.setting.findUnique({ where: { key: 'business' } }),
        templates: await db.template.findMany({ where: { kind: 'QUOTATION' } }),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  const result = await installSrkQuotation({
    id: 'system-template-setup',
    name: 'Quotation template setup',
    role: 'SUPER_ADMIN',
    permissions: [],
  });
  console.log(
    'SRK reference quotation installed as default. Filled missing business fields:',
    result.filledFields.join(', ') || 'none',
  );
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
