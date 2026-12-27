import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { freePort } from '@qms/testing';

const areas: Record<string, string[]> = {
  Product: ['Products', 'Parts', 'BOMs', 'Part numbers'], Design: ['User needs', 'Design inputs', 'Design outputs', 'Design transfers', 'Design reviews'],
  Risk: ['Risk Plans', 'Hazards', 'FMEAs', 'Rating mappings', 'FMEA lines', 'Risk controls', 'Control conclusions', 'Overall evaluations'],
  Testing: ['Protocols', 'Tests', 'Deviations'], Documents: ['Documents', 'Controlled files', 'Templates', 'Procedures', 'Stored files'],
  Markets: ['Market readiness', 'Market requirements'],
  AI: ['Assignments', 'AI tasks', 'Task instructions'], Admin: ['Classification questions', 'Company', 'Import', 'Approvers', 'Accounts'],
};
/** Opens a page through the navigation, as a person does: its area in the rail first, unless it is already open, then its entry beside the rail. */
export async function openFromNav(page: Page, name: string): Promise<void> {
  const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }), area = Object.keys(areas).find((a) => areas[a]!.includes(name)) ?? 'Work';
  if (await link.isVisible()) return link.click();
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: area, exact: true }).click();
  const href = await link.getAttribute('href');
  await link.click();
  // The area's first page was in between. It must be gone before the caller looks for anything.
  await page.waitForURL((url) => url.pathname === href);
}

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
