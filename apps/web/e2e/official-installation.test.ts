import type { ChildProcess } from 'node:child_process';
import type { INestApplication } from '@nestjs/common';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { createApp, Services } from '@qms/api';
import { chromePath as executablePath, freePort, testDatabase } from '@qms/testing';
import { startWeb } from './web.ts';

const errors: string[] = [];
let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, web: ChildProcess, browser: Browser, base: string;
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  const apiPort = await freePort(), s = new Services(db.app);
  const person = (username: string, fullName: string, ...f: ('engineering' | 'quality' | 'risk' | 'regulatory')[]) => ({ username, fullName, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: false, users: [person('ada', 'Ada Author'), person('eva', 'Eva Engineer', 'engineering', 'risk', 'regulatory'), person('quinn', 'Quinn Quality', 'quality')] });
  await s.accounts.changePassword('ada', 'temporary-password', 'ada-own-password');
  app = await createApp(s, false); await app.listen(apiPort, '127.0.0.1');
  ({ web, base } = await startWeb(apiPort, (text) => errors.push(text)));
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
});
afterAll(async () => { await browser?.close(); web?.kill(); await app?.close(); await db?.close(); });

test('AIW-9: an installation for official records offers no way to start agent work and says why', async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(10_000); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/sign-in`); await page.getByLabel('Username').fill('ada'); await page.getByLabel('Password').fill('ada-own-password'); await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Overview' }).waitFor();
  expect(await page.getByText('Test installation').count()).toBe(0);
  for (const path of ['assignments', 'assignments/new', 'ai-tasks', 'ai-tasks/new', 'trace']) {
    await page.goto(`${base}/${path}`); await page.getByText('Agents work only on a test installation').waitFor();
    for (const name of ['New assignment', 'New AI task', 'Create assignment', 'Ask an AI assistant']) expect(await page.getByRole('button', { name }).or(page.getByRole('link', { name })).count(), `${path}: ${name}`).toBe(0);
  }
  expect(errors).toEqual([]);
});
