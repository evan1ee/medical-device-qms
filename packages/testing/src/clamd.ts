// Starts a real ClamAV with the settings in deploy/clamav and only the EICAR test signature.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from './free-port.ts';

const conf = join(import.meta.dirname, '../../../deploy/clamav/clamd.conf');

/** `change` alters the settings, to show what happens when one is wrong. */
export async function startClamd(change: (settings: string) => string = (s) => s) {
  const dir = mkdtempSync(join(tmpdir(), 'qms-clamd-')), inner = await freePort();
  writeFileSync(join(dir, 'test.ndb'), `Test.EICAR:0:*:${Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE').toString('hex')}\n`);
  writeFileSync(join(dir, 'clamd.conf'), change(readFileSync(conf, 'utf8')).replace(/^User .*/m, '').replace(/^DatabaseDirectory .*/m, `DatabaseDirectory ${dir}`).replace(/^TCPSocket .*/m, `TCPSocket ${inner}`));
  const child = spawn(process.env.CLAMD ?? 'clamd', ['-c', join(dir, 'clamd.conf')], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
  let ended: string | undefined; child.once('error', (e) => (ended = String(e))); child.once('exit', (c) => (ended ??= `exit ${c}`));
  for (let i = 0; !(await answers(inner)); i++) {
    if (ended || i > 200) { child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); throw new Error(`clamd did not start (${ended ?? 'timeout'}): ${log}`); }
    await new Promise((r) => setTimeout(r, 50));
  }
  // Only ClamAV's makers can sign a dated signature database, so this relay adds today's date to the version. Everything else goes to the real scanner.
  const relay = createServer((client) => {
    client.on('error', () => {}).once('data', (first: Buffer) => {
      if (first.toString('latin1').startsWith('zVERSION')) { client.end(`ClamAV test/1/${new Date().toString().slice(0, 24)}\0`); return; }
      const server = connect(inner, '127.0.0.1'); server.on('error', () => client.destroy()); server.write(first); client.pipe(server); server.pipe(client);
    });
  });
  const port = await new Promise<number>((resolve) => relay.listen(0, '127.0.0.1', () => resolve((relay.address() as { port: number }).port)));
  return { host: '127.0.0.1', port, direct: { host: '127.0.0.1', port: inner }, stop: () => { relay.close(); child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); } };
}
const answers = (port: number) => new Promise<boolean>((resolve) => { const s = connect(port, '127.0.0.1', () => { s.destroy(); resolve(true); }); s.on('error', () => resolve(false)); });
