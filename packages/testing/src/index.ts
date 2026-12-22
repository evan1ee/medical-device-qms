import { execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { freePort } from './free-port.ts';

/** Starts a temporary PostgreSQL 17 on this machine. */
export async function startPostgres(): Promise<{ url: string; stop(): void }> {
  const require = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  const bin = join(dirname(require.resolve(`@embedded-postgres/${platform}-${process.arch}`)), '../native/bin');
  if (!existsSync(bin)) throw new Error(`PostgreSQL binaries not found in ${bin}`);
  // PostgreSQL refuses to run as root, so use the "postgres" account in that case.
  const root = process.getuid?.() === 0;
  const id = (flag: string) => Number(execFileSync('id', [flag, 'postgres']).toString());
  const as = root ? { uid: id('-u'), gid: id('-g') } : {};
  const dir = mkdtempSync(join(tmpdir(), 'qms-pg-'));
  if (as.uid !== undefined) chownSync(dir, as.uid, as.gid);
  const data = join(dir, 'data'), port = await freePort();
  const run = (cmd: string, args: string[]) => execFileSync(join(bin, cmd), args, { ...as, cwd: dir, stdio: 'ignore' });
  run('initdb', ['-D', data, '-U', 'owner', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
  run('pg_ctl', ['-D', data, '-w', '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -h 127.0.0.1 -c fsync=off -c max_connections=200`, 'start']);
  return { url: `postgres://owner@127.0.0.1:${port}/postgres`, stop() { run('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']); rmSync(dir, { recursive: true, force: true }); } };
}

export async function applyMigrations(url: string, folder: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: url });
  try { await migrate(drizzle(pool), { migrationsFolder: folder }); } finally { await pool.end(); }
}

/** A fresh, migrated database for one test file, with one pool per database role. */
export async function testDatabase(serverUrl: string) {
  const name = `t_${crypto.randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`create database ${name} template qms_template`);
  await admin.end();
  const pools: pg.Pool[] = [];
  const pool = (user: string) => {
    const url = new URL(serverUrl); url.username = user; url.pathname = `/${name}`;
    const p = new pg.Pool({ connectionString: url.href, max: 12 });
    p.on('error', () => {});
    pools.push(p);
    return p;
  };
  return { owner: pool('owner'), app: pool('qms_app_login'), sealer: pool('qms_sealer_login'), close: async () => { await Promise.all(pools.map((p) => p.end())); } };
}
export * from './free-port.ts';
export * from './object-store.ts';
export * from './scanner.ts';
export { samplePng } from './picture.ts';
export * from './pdf.ts';
export * from './clamd.ts';
