import 'dotenv/config';
import { db, json } from '../src/lib/db';
import { defaultTemplate, defaultGeneral, defaultBusiness } from '../src/config/defaults';
import { kinds } from '../src/types/domain';
async function main() {
  for (const key of ['general', 'business'])
    await db.setting.upsert({
      where: { key },
      create: { key, value: json(key === 'general' ? defaultGeneral : defaultBusiness) },
      update: {},
    });
  for (const kind of kinds) {
    const id = `default-${kind.toLowerCase()}`;
    const config = defaultTemplate(kind);
    await db.template.upsert({
      where: { id },
      create: {
        id,
        name:
          kind === 'FORM22'
            ? 'Vehicle information · Unverified draft'
            : `${kind.replace('_', ' ')} · Standard`,
        kind,
        status: kind === 'FORM22' ? 'DRAFT' : 'PUBLISHED',
        isDefault: kind !== 'FORM22',
        config: json(config),
        versions: { create: { version: 1, config: json(config) } },
      },
      update: {},
    });
  }
  console.log(
    'Base configuration and templates installed. No credentials or financial records created.',
  );
}
main().finally(() => db.$disconnect());
