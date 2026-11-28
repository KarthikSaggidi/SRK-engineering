import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { db } from '../src/lib/db';
import { installSrkInvoice } from '../src/services/srk-quotation-setup';
async function main() {
  await mkdir('.local', { recursive: true, mode: 0o700 });
  await writeFile(
    `.local/invoice-settings-backup-${Date.now()}.json`,
    JSON.stringify(
      {
        business: await db.setting.findUnique({ where: { key: 'business' } }),
        templates: await db.template.findMany({ where: { kind: 'INVOICE' } }),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  const result = await installSrkInvoice({
    id: 'system-template-setup',
    name: 'Invoice template setup',
    role: 'SUPER_ADMIN',
    permissions: [],
  });
  console.log(
    'SRK reference invoice installed as default. Filled missing business fields:',
    result.filledFields.join(', ') || 'none',
  );
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
