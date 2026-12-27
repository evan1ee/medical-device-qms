import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { createApp, Services } from '@qms/api';
import { appCode, chromePath as executablePath, freePort, testDatabase } from '@qms/testing';
import { startWeb } from './web.ts';

const errors: string[] = [];
let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, web: ChildProcess, browser: Browser, base: string;
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  const apiPort = await freePort(), s = new Services(db.app, undefined, undefined, undefined, undefined, randomBytes(32));
  const person = (username: string, fullName: string, ...f: ('engineering' | 'quality' | 'risk' | 'regulatory')[]) => ({ username, fullName, temporaryPassword: 'temporary-password', setUpKey: `key-of-${username}`, systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: false, users: [person('ada', 'Ada Author'), person('eva', 'Eva Engineer', 'engineering', 'risk', 'regulatory'), person('quinn', 'Quinn Quality', 'quality')] });
  app = await createApp(s, false); await app.listen(apiPort, '127.0.0.1');
  ({ web, base } = await startWeb(apiPort, (text) => errors.push(text)));
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
});
afterAll(async () => { await browser?.close(); web?.kill(); await app?.close(); await db?.close(); });

const shot = async (page: Page, name: string) => { if (process.env.SCREENSHOTS) await page.screenshot({ path: join(process.env.SCREENSHOTS, `${name}.png`), fullPage: true }); };
const fill = async (page: Page, labels: Record<string, string>, button: string) => { for (const [label, value] of Object.entries(labels)) await page.getByLabel(label, { exact: true }).fill(value); await page.getByRole('button', { name: button, exact: true }).click(); };
const open = async () => { const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); page.setDefaultTimeout(10_000); page.on('pageerror', (e) => errors.push(e.message)); return page; };
/** Reads the secret as a person would who types it into the app, and signs in with a code. */
async function setUpApp(page: Page, name: string, key: string): Promise<string> {
  await page.goto(`${base}/sign-in`); await page.getByRole('link', { name: 'Set up the app' }).click(); await page.getByRole('heading', { name: 'Set up the app' }).waitFor();
  await fill(page, { Username: name, Password: `${name}-own-password`, 'Key from Quality': key }, 'Continue');
  await page.getByRole('img', { name: 'Picture for the app' }).waitFor(); await shot(page, `app-setup-${name}`); await page.getByText('Type it in instead').click();
  const secret = (await page.locator('pre').innerText()).replace(/\s/g, ''); expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await fill(page, { 'Code that the app shows now': '000000' }, 'Confirm'); await page.getByText('This code does not fit').waitFor();
  await fill(page, { 'Code that the app shows now': appCode(secret) }, 'Confirm'); await page.getByText('Your app is set up').waitFor();
  await fill(page, { Username: name, Password: `${name}-own-password`, 'Code from your app': appCode(secret) }, 'Sign in'); await page.getByRole('heading', { name: 'Overview' }).waitFor();
  return secret;
}

let ada: Page;
test('ACC-3: people set up an app before their first sign-in, and Quality gives the keys', async () => {
  ada = await open(); const quinn = await open(), eva = await open();
  for (const [page, name] of [[ada, 'ada'], [quinn, 'quinn'], [eva, 'eva']] as const) { await page.goto(`${base}/change-password`); await fill(page, { Username: name, 'Current or temporary password': 'temporary-password', 'New password': 'Password2026!', 'New password again': 'Password2026!' }, 'Change password'); await page.getByText('easy to guess').waitFor(); await fill(page, { 'New password': `${name}-own-password`, 'New password again': `${name}-own-password` }, 'Change password'); await page.getByText('Your password was changed').waitFor(); }
  await fill(ada, { Username: 'ada', Password: 'ada-own-password' }, 'Sign in'); await ada.getByText('First set up the app').waitFor(); await shot(ada, 'sign-in-refused');
  await setUpApp(ada, 'ada', 'key-of-ada'); await setUpApp(quinn, 'quinn', 'key-of-quinn');

  expect(await ada.getByRole('link', { name: 'People', exact: true }).count()).toBe(0); await ada.goto(`${base}/accounts`); await ada.getByText('No app for sign-in codes yet').waitFor(); await shot(ada, 'accounts-official');
  await quinn.goto(`${base}/people`); await quinn.getByText('Only Quinn Quality can give keys.').waitFor(); expect(await quinn.getByLabel('Person').locator('option').allInnerTexts()).toEqual(['Choose…', 'Ada Author', 'Eva Engineer']);
  await quinn.getByLabel('Person').selectOption({ label: 'Eva Engineer' }); await quinn.locator('#key-reason').fill('New colleague'); await quinn.getByRole('button', { name: 'Make key' }).click(); const notice = quinn.locator('.notice', { hasText: 'This key is shown only once' }); await notice.waitFor(); await shot(quinn, 'people');
  await setUpApp(eva, 'eva', await notice.locator('pre').innerText());
  await fill(quinn, { Note: 'All known' }, 'Confirm the list'); await quinn.getByText('Nothing has changed since').waitFor(); await quinn.goto(`${base}/people`); await quinn.getByText('“All known”').waitFor();
  expect(errors).toEqual([]);
});

test('AIW-9: an installation for official records offers no way to start agent work and says why', async () => {
  const page = ada;
  expect(await page.getByText('Test installation').count()).toBe(0);
  for (const path of ['assignments', 'assignments/new', 'ai-tasks', 'ai-tasks/new', 'trace']) {
    await page.goto(`${base}/${path}`); await page.getByText('Agents work only on a test installation').waitFor();
    for (const name of ['New assignment', 'New AI task', 'Create assignment', 'Ask an AI assistant']) expect(await page.getByRole('button', { name }).or(page.getByRole('link', { name })).count(), `${path}: ${name}`).toBe(0);
  }
  expect(errors).toEqual([]);
});
