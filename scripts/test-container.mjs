import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
const suffix = randomBytes(5).toString('hex');
const network = `srk-smoke-${suffix}`,
  database = `srk-db-${suffix}`,
  application = `srk-app-${suffix}`;
const temp = await mkdtemp(path.join(tmpdir(), 'srk-container-'));
const password = randomBytes(24).toString('hex');
function docker(args, { quiet = false } = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(quiet ? 'Docker smoke operation failed' : r.stderr);
  return r.stdout.trim();
}
try {
  await writeFile(
    path.join(temp, 'database.env'),
    `POSTGRES_DB=srk_smoke\nPOSTGRES_USER=postgres\nPOSTGRES_PASSWORD=${randomBytes(24).toString('hex')}\nSRK_RUNTIME_PASSWORD=${password}\n`,
    { mode: 0o600 },
  );
  await writeFile(
    path.join(temp, 'application.env'),
    `DATABASE_URL=postgresql://srk:${password}@${database}:5432/srk_smoke\nAUTH_SECRET=${randomBytes(32).toString('hex')}\nAPP_URL=https://billing.example.test\nNEXTAUTH_URL=https://billing.example.test\nAUTH_URL=https://billing.example.test\nFORM22_ISSUANCE_ENABLED=false\n`,
    { mode: 0o600 },
  );
  docker(['network', 'create', network]);
  docker([
    'run',
    '-d',
    '--rm',
    '--name',
    database,
    '--network',
    network,
    '--env-file',
    path.join(temp, 'database.env'),
    '-v',
    `${path.resolve('deploy/postgres-init.sh')}:/docker-entrypoint-initdb.d/01-srk.sh:ro`,
    'postgres:17-bookworm',
  ]);
  let ready = false;
  for (let i = 0; i < 60; i++) {
    const result = spawnSync('docker', [
      'exec',
      database,
      'pg_isready',
      '-h',
      '127.0.0.1',
      '-U',
      'postgres',
      '-d',
      'srk_smoke',
    ]);
    if (result.status === 0) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error('Smoke PostgreSQL failed to become ready');
  docker([
    'run',
    '-d',
    '--rm',
    '--name',
    application,
    '--network',
    network,
    '--env-file',
    path.join(temp, 'application.env'),
    '-p',
    '127.0.0.1:3101:3000',
    'srk-document-desk:local',
  ]);
  ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      const response = await fetch('http://localhost:3101/api/health');
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready)
    throw new Error(
      'Production container health failed: ' + docker(['logs', '--tail', '30', application]),
    );
  const uid = docker(['exec', application, 'id', '-u']);
  if (uid === '0') throw new Error('Container unexpectedly runs as root');
  const result = docker(
    [
      'exec',
      application,
      './node_modules/.bin/tsx',
      '-e',
      `(async()=>{const {PrismaClient}=require('@prisma/client');const db=new PrismaClient();if(await db.template.count()<5)throw new Error('Base templates missing');if(await db.user.count()!==0)throw new Error('Unexpected production users');if((await db.$queryRawUnsafe('SELECT rolsuper FROM pg_roles WHERE rolname = current_user'))[0].rolsuper)throw new Error('Runtime database role must not be a superuser');await db.$disconnect();const {generatePDF}=require('./src/lib/pdf');const {defaultTemplate}=require('./src/config/defaults');const {htmlDocument}=require('./src/lib/renderer');const config=defaultTemplate('INVOICE');const pdf=await generatePDF(htmlDocument('<article class="document-paper">Container PDF verification</article>',config),config);if(pdf.subarray(0,4).toString()!=='%PDF')throw new Error('Invalid PDF');console.log('Production migrations, seed, non-root runtime, non-superuser database access, database health and shared PDF service passed.');})().catch(()=>process.exit(1))`,
    ],
    { quiet: true },
  );
  console.log(result);
} finally {
  spawnSync('docker', ['rm', '-fv', application, database], { stdio: 'ignore' });
  spawnSync('docker', ['network', 'rm', network], { stdio: 'ignore' });
  await rm(temp, { recursive: true, force: true });
}
