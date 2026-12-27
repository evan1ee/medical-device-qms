import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { ChromePrinter } from '@qms/documents';
import { isTestInstallation, lastNightlyRun, pendingMigrations, UnitOfWork, type Scanning } from '@qms/kernel';

type Check = { what: string; found: string; ok: boolean };
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0]!;
const migrations = fileURLToPath(new URL('../../../db/migrations', import.meta.url));

/** What tests elsewhere cannot show: that this installation is the tested version and is set up as intended. It changes nothing. */
export async function checkInstallation(addresses: { app: string; sealer: string; backup: string }, scanning: () => Scanning | undefined, env = process.env): Promise<Check[]> {
  const checks: Check[] = [];
  const check = async (what: string, work: () => Promise<[string, boolean?]> | [string, boolean?]) => { try { const [found, ok = true] = await work(); checks.push({ what, found, ok }); } catch (error) { checks.push({ what, found: reason(error), ok: false }); } };
  const connect = <T>(address: string, work: (pool: pg.Pool) => Promise<T>) => { const pool = new pg.Pool({ connectionString: address }); return work(pool).finally(() => pool.end()); };
  const app = <T>(work: (pool: pg.Pool) => Promise<T>) => connect(addresses.app, work);

  await check('Version (commit)', () => [env.QMS_COMMIT || 'unknown', /^[0-9a-f]{40}$/.test(env.QMS_COMMIT ?? '')]);
  await check('Node.js', () => [process.version]);
  await check('Chromium', () => [execFileSync(env.CHROME_PATH ?? 'google-chrome', ['--version'], { encoding: 'utf8' }).trim()]);
  await check('pg_dump', () => [execFileSync(env.PG_TOOLS ? `${env.PG_TOOLS}/pg_dump` : 'pg_dump', ['--version'], { encoding: 'utf8' }).trim()]);
  await check('PostgreSQL', () => app(async (pool) => { const { server_version: v } = (await pool.query('show server_version')).rows[0]; return [v, v.startsWith('17.')]; }));
  await check('Connections to the database', () => {
    const open = Object.entries(addresses).filter(([, a]) => { const u = new URL(a); return !['localhost', '127.0.0.1'].includes(u.hostname) && u.searchParams.get('sslmode') !== 'verify-full'; }).map(([name]) => name);
    return open.length ? [`not encrypted with a checked certificate: ${open.join(', ')}`, false] : ['encrypted with a checked certificate, or on this machine'];
  });
  await check('Tables', () => connect(addresses.backup, async (pool) => { const pending = await pendingMigrations(pool, migrations); return pending ? [`${pending} migrations of this version are missing or differ`, false] : ['match this version']; }));
  await check('Rights of the database accounts', async () => {
    const wrong: string[] = [];
    for (const [name, address] of Object.entries(addresses)) await connect(address, async (pool) => {
      const { rows: [r] } = await pool.query(`select r.rolsuper or r.rolcreaterole or r.rolcreatedb as powerful, has_table_privilege('kernel.audit_entries', 'update, delete, truncate') as history,
        pg_get_userbyid(c.relowner) = current_user as owner, has_table_privilege('kernel.items', 'insert') as writes from pg_roles r, pg_class c where r.rolname = current_user and c.oid = 'kernel.audit_entries'::regclass`);
      if (r.powerful || r.owner) wrong.push(`${name} has the rights of an owner`);
      if (r.history) wrong.push(`${name} can change the audit trail`);
      if (r.writes !== (name === 'app')) wrong.push(`${name} ${r.writes ? 'can write records' : 'cannot write records'}`);
    });
    return wrong.length ? [wrong.join('; '), false] : ['each account can do only its own work'];
  });
  await check('Making a PDF', async () => { const pdf = await new ChromePrinter({ path: env.CHROME_PATH, sandbox: env.CHROME_SANDBOX !== 'off' }).print({ title: 'Check', body: '<h1>Check</h1>', header: '<span></span>', footer: '<span></span>' }); return ['works', Buffer.from(pdf.slice(0, 5)).toString() === '%PDF-']; });
  await check('Kind of installation', () => app(async (pool) => [(await new UnitOfWork(pool).read(isTestInstallation)) ? 'test installation, nothing is an official record' : 'for official records']));
  await check('Key for app codes', () => app(async (pool) => { const set = Boolean(env.APP_CODE_KEY); return [set ? 'set' : 'not set, so nobody can set up an app for sign-in codes', set || (await new UnitOfWork(pool).read(isTestInstallation))]; }));
  await check('Malware scanning', () => { const s = scanning(); return s === 'off' ? ['off: files are stored unchecked and marked'] : s ? ['on'] : ['no scanner is set up, so no file is accepted', false]; });
  await check('Seal, checks and backup', () => app(async (pool) => {
    const { lastRun, overdue } = await new UnitOfWork(pool).read(lastNightlyRun), failed = lastRun?.jobs.filter((j) => !j.ok).map((j) => j.job) ?? [];
    return [!lastRun ? 'have never run' : `last run ${lastRun.finishedAt.toISOString()}, ${failed.length ? `failed: ${failed.join(', ')}` : 'all worked'}`, !overdue && !failed.length];
  }));
  return checks;
}
