// Starts a throwaway PostgreSQL 17 cluster for one test file.
import { execFileSync } from 'node:child_process';
import { chownSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

const bin = join(import.meta.dirname, '../node_modules/@embedded-postgres/linux-x64/native/bin');

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer().once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

export async function startPostgres() {
  // PostgreSQL refuses to run as root, so switch to the "postgres" user if needed.
  const isRoot = process.getuid?.() === 0;
  const id = (flag: string) => Number(execFileSync('id', [flag, 'postgres']).toString());
  const as = isRoot ? { uid: id('-u'), gid: id('-g') } : {};
  const dir = mkdtempSync(join(tmpdir(), 'qms-spike-pg-'));
  if (isRoot) chownSync(dir, as.uid!, as.gid!);
  const data = join(dir, 'data');
  const port = await freePort();
  const run = (cmd: string, args: string[]) => execFileSync(join(bin, cmd), args, { ...as, cwd: dir, stdio: 'ignore' });
  run('initdb', ['-D', data, '-U', 'admin', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
  run('pg_ctl', ['-D', data, '-w', '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -h 127.0.0.1`, 'start']);
  const pools: pg.Pool[] = [];
  return {
    pool(user: string) {
      const p = new pg.Pool({ host: '127.0.0.1', port, user, database: 'postgres', max: 20 });
      p.on('error', () => {});
      pools.push(p);
      return p;
    },
    async stop() {
      await Promise.all(pools.map((p) => p.end()));
      run('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
