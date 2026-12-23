import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

/** PostgreSQL's own programs take the connection from the environment, because other users of the machine can see arguments. */
function connection(address: string): Record<string, string> {
  const url = new URL(address), of = (name: string) => url.searchParams.get(name) ?? '';
  return {
    PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1),
    ...(of('sslmode') ? { PGSSLMODE: of('sslmode') } : {}), ...(of('sslrootcert') ? { PGSSLROOTCERT: of('sslrootcert') } : {}),
  };
}

/** `PG_TOOLS` is the folder of pg_dump and pg_restore, if they are not in the usual place. They must not be older than the database. */
async function run(program: 'pg_dump' | 'pg_restore', address: string, args: string[], file: { from: string } | { to: string }): Promise<void> {
  const child = spawn(process.env.PG_TOOLS ? `${process.env.PG_TOOLS}/${program}` : program, args, { env: { PATH: process.env.PATH, ...connection(address) }, stdio: ['pipe', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (d) => (errors += d));
  const ended = new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`${program} failed: ${errors.trim().slice(0, 1500)}`))));
  });
  // If the program fails, its own message says more than the broken stream.
  const moved = 'to' in file ? (child.stdin.end(), pipeline(child.stdout, createWriteStream(file.to, { mode: 0o600 }))) : (child.stdout.resume(), pipeline(createReadStream(file.from), child.stdin));
  const [first, second] = await Promise.allSettled([ended, moved]);
  if (first.status === 'rejected') throw first.reason;
  if (second.status === 'rejected') throw second.reason;
}

export const dump = (address: string, schemas: string[], to: string) => run('pg_dump', address, ['--format=custom', '--no-owner', ...schemas.map((s) => `--schema="${s}"`)], { to });
/** Everything or nothing. */
export const load = (address: string, from: string) => run('pg_restore', address, ['--dbname', new URL(address).pathname.slice(1), '--no-owner', '--exit-on-error', '--single-transaction'], { from });
