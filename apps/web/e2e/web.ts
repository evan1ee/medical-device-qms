import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { freePort } from '@qms/testing';

/** Starts the built screens against an API. What they write to their error output goes to `onError`. */
export async function startWeb(apiPort: number, onError: (text: string) => void): Promise<{ web: ChildProcess; base: string }> {
  const port = await freePort(), root = join(import.meta.dirname, '..');
  if (!existsSync(join(root, '.next/BUILD_ID'))) throw new Error('run "npm run build" first');
  const web = spawn(process.execPath, [join(root, '../../node_modules/next/dist/bin/next'), 'start', '-H', 'localhost', '-p', String(port)], { cwd: root, env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', API_URL: `http://127.0.0.1:${apiPort}` }, stdio: ['ignore', 'ignore', 'pipe'] });
  web.stderr!.on('data', (d) => onError(String(d)));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) { try { await fetch(`${base}/sign-in`); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  return { web, base };
}
