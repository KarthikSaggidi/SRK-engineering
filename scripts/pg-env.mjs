import { spawnSync } from 'node:child_process';
const [command, ...args] = process.argv.slice(2);
if (!['pg_dump', 'pg_restore'].includes(command)) throw new Error('Unsupported PostgreSQL utility');
const url = new URL(process.env.DATABASE_URL ?? '');
if (!['postgres:', 'postgresql:'].includes(url.protocol))
  throw new Error('DATABASE_URL must be a PostgreSQL URL');
const env = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || '5432',
  PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
};
if (url.searchParams.has('sslmode')) env.PGSSLMODE = url.searchParams.get('sslmode');
const result = spawnSync(
  command,
  args.map((arg) => (arg === '--dbname=__FROM_ENV__' ? `--dbname=${env.PGDATABASE}` : arg)),
  { env, stdio: 'inherit' },
);
process.exitCode = result.status ?? 1;
