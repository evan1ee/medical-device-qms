import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup } from '@qms/access';
import { createApp, Services } from '@qms/api';
import { freePort, testDatabase } from '@qms/testing';

// CHROME_PATH, or the browser of the development container, or an installed Chrome.
const container = '/opt/pw-browsers/chromium', executablePath = process.env.CHROME_PATH ?? (existsSync(container) ? container : undefined);
const shots = process.env.SCREENSHOTS;
let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, web: ChildProcess, browser: Browser, base: string;
const errors: string[] = [];

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  const services = new Services(db.app);
  await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', users: [
    { username: 'ada', fullName: 'Ada Author', temporaryPassword: 'temporary-password', systemAdministrator: true, functions: [] },
    { username: 'eva', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'quinn', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', functions: [{ approvalFunction: 'quality', capacity: 'approver' }] },
  ] });
  app = await createApp(services, false);
  await app.listen(0, '127.0.0.1');
  const port = await freePort(), root = join(import.meta.dirname, '..');
  if (!existsSync(join(root, '.next/BUILD_ID'))) throw new Error('run "npm run build" first');
  web = spawn(process.execPath, [join(root, '../../node_modules/next/dist/bin/next'), 'start', '-H', 'localhost', '-p', String(port)], { cwd: root, env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', API_URL: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}` }, stdio: ['ignore', 'ignore', 'pipe'] });
  web.stderr!.on('data', (d) => errors.push(String(d)));
  base = `http://localhost:${port}`;
  for (let i = 0; ; i++) { try { await fetch(`${base}/sign-in`); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
});
afterAll(async () => { await browser?.close(); web?.kill(); await app?.close(); await db?.close(); });

const password = (name: string) => `${name}-own-password`;
async function signIn(name: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}/change-password`);
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Current or temporary password').fill('temporary-password');
  await page.getByLabel('New password', { exact: true }).fill(password(name));
  await page.getByLabel('New password again').fill(password(name));
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('Your password was changed').waitFor();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('p[role=alert]').waitFor();
  expect(await page.getByLabel('Username').inputValue()).toBe(name); // A refusal keeps what was typed.
  await page.getByLabel('Password').fill(password(name));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Overview' }).waitFor();
  return page;
}
const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
async function create(page: Page, list: string, one: string, fields: Record<string, string>, choose: Record<string, string> = {}): Promise<string> {
  await nav(page, list);
  await page.getByRole('link', { name: `New ${one}` }).click();
  await page.getByRole('heading', { name: `New ${one}` }).waitFor();
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: false }).first().fill(value);
  for (const [label, text] of Object.entries(choose)) await page.getByLabel(label).selectOption({ label: text });
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForURL(/\/items\//);
  return (await page.getByRole('heading', { level: 1 }).innerText()).split(' ')[0]!;
}
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };

test('a first design baseline is written, reviewed, signed and released through the screens', async () => {
  const ada = await signIn('ada');
  const product = await create(ada, 'Products', 'product', { 'Name': 'Example holder' });
  const need = await create(ada, 'User needs', 'user need', { 'Need': 'The holder must not fall off.', 'Source': 'Interview 3' }, { 'Product': `${product} Example holder` });
  const input = await create(ada, 'Design inputs', 'design input', { 'Requirement': 'The holder stays attached.', 'Acceptance criterion': 'Holding force', 'Lower limit': '25,0' }, { 'Product': `${product} Example holder` });
  // Finish the draft, then link it to its need.
  expect(await ada.getByLabel('Lower limit').inputValue()).toBe('25.0');
  await ada.getByLabel('Unit').fill('N');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.getByRole('button', { name: 'Working…' }).waitFor({ state: 'detached' });
  await ada.getByLabel('User need', { exact: true }).selectOption({ index: 1 });
  await ada.getByLabel('Why it is right').fill('Covers normal use');
  await ada.getByRole('button', { name: 'Add link' }).click();
  await ada.getByText('Matches a draft').waitFor();
  await shot(ada, 'item');

  await nav(ada, 'Packages');
  await ada.getByRole('link', { name: 'New package' }).click();
  await ada.getByLabel('Title').fill('First baseline');
  await ada.getByRole('button', { name: 'Create package' }).click();
  await ada.getByRole('heading', { name: /Package \d+: First baseline/ }).waitFor();
  for (const key of [need, input]) {
    const option = ada.getByLabel('Draft to release').locator('option', { hasText: key });
    await ada.getByLabel('Draft to release').selectOption((await option.getAttribute('value'))!);
    await ada.getByRole('button', { name: 'Add draft' }).click();
    await ada.getByRole('heading', { level: 3, name: new RegExp(key) }).waitFor();
  }
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.locator('p[role=alert]', { hasText: 'neither released nor in this package' }).waitFor();
  await ada.getByRole('button', { name: 'Add draft' }).click(); // The product is the only draft left.
  await ada.getByRole('heading', { level: 3, name: new RegExp(product) }).waitFor();
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  const url = ada.url();
  expect(await ada.locator('#meaning option').allInnerTexts()).toEqual(['Reviewed, not an approval', 'Authored']); // Ada is no approver.

  const sign = async (page: Page, name: string, meaning: string) => {
    await page.goto(url);
    await page.getByLabel('Meaning').selectOption({ label: meaning });
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Sign', exact: true }).click();
    await page.locator('p[role=alert]').waitFor(); // SIG-3: a wrong password never signs.
    await page.getByLabel('Password').fill(password(name));
    await page.getByRole('button', { name: 'Sign', exact: true }).click();
    await page.getByRole('cell', { name: meaning.replace('Approved for ', 'Approved, ').toLowerCase().replace('approved', 'Approved') }).waitFor();
  };
  const eva = await signIn('eva'), quinn = await signIn('quinn');
  await sign(eva, 'eva', 'Approved for Engineering');
  await shot(eva, 'signing');
  await sign(quinn, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await shot(quinn, 'released');

  await nav(quinn, 'Traceability');
  await quinn.getByRole('link', { name: input }).waitFor();
  expect(await quinn.locator('.badge.current').count()).toBe(1);
  await shot(quinn, 'trace');

  // A change to the released need waits until the design input that depends on it is checked.
  await ada.goto(`${base}/records/user-needs`);
  await ada.getByRole('link', { name: need }).click();
  await ada.getByRole('button', { name: 'Start a new revision' }).click();
  await ada.getByLabel('Need').fill('The holder must not fall off or tilt.');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.getByRole('heading', { level: 1, name: /or tilt/ }).waitFor();
  await nav(ada, 'Packages');
  await ada.getByRole('link', { name: 'New package' }).click();
  await ada.getByLabel('Title').fill('Clarify need');
  await ada.getByLabel('Kind').selectOption('change:minor');
  await ada.getByLabel('Change Request reference').fill('CR-1');
  await ada.getByRole('button', { name: 'Create package' }).click();
  await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByText('Need (changed)').waitFor();
  await shot(ada, 'change');
  const change = ada.url();
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.locator('p[role=alert]', { hasText: `${input} depends on ${need}` }).waitFor();
  await ada.goto(`${base}/records/design-inputs`);
  await ada.getByRole('link', { name: input }).click();
  await ada.getByText('Check this link').click();
  await ada.getByLabel('Why it is right').fill('The force limit also covers tilting');
  await ada.getByRole('button', { name: 'Confirm link' }).click();
  await ada.getByText('Matches a draft').waitFor();
  await ada.goto(change);
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();

  await quinn.getByRole('button', { name: 'Sign out' }).click();
  await quinn.getByRole('button', { name: 'Sign in' }).waitFor();
  await quinn.goto(url);
  await quinn.waitForURL(/sign-in/); // Nothing is readable after signing out.
  expect(errors).toEqual([]);
});
