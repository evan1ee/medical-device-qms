// Starts a throwaway S3-compatible server with object lock (Versity S3 Gateway).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { S3Client } from '@aws-sdk/client-s3';
import { freePort } from './postgres.ts';

export async function startObjectStore() {
  const dir = mkdtempSync(join(tmpdir(), 'qms-spike-s3-')), port = await freePort();
  for (const d of ['data', 'versions', 'meta']) mkdirSync(join(dir, d));
  const child = spawn(process.env.VERSITYGW ?? 'versitygw', ['--port', `127.0.0.1:${port}`, '--access', 'root', '--secret', 'rootsecret',
    'posix', '--versioning-dir', join(dir, 'versions'), '--sidecar', join(dir, 'meta'), join(dir, 'data')], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
  const failed = new Promise<never>((_, no) => { child.once('error', no); child.once('exit', (c) => no(new Error(`versitygw exited ${c}: ${log}`))); });
  failed.catch(() => {});
  const up = (async () => {
    for (let i = 0; i < 100; i++) {
      try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
    }
    throw new Error(`object store did not start: ${log}`);
  })();
  await Promise.race([up, failed]);
  const s3 = new S3Client({ endpoint: `http://127.0.0.1:${port}`, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: 'root', secretAccessKey: 'rootsecret' } });
  return { s3, stop: async () => { s3.destroy(); child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); } };
}
