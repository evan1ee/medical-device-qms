import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { INestApplication } from '@nestjs/common';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, inject, test } from 'vitest';
import { firstSetup, workPermissions } from '@qms/access';
import { createApp, Services } from '@qms/api';
import { EvidenceFiles, FileChecks, FileIntake, recordNightlyRun } from '@qms/kernel';
import { holder, importFile } from '../../api/test/import-file.ts';
import { ChromePrinter } from '@qms/documents';
import { chromePath as executablePath, eicar, freePort, pdfPages, testDatabase, testScanner } from '@qms/testing';
import { openFromNav as nav, startWeb } from './web.ts';

const shots = process.env.SCREENSHOTS;
let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, web: ChildProcess, browser: Browser, base: string;
const errors: string[] = [], stored = new Map<string, Uint8Array>(), scanner = testScanner();
let control: string, checkFiles: () => Promise<unknown>, scanningOff: (off: boolean) => void, storeUnchecked: () => Promise<unknown>, nightly: (ok: boolean) => Promise<void>;

beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  const apiPort = await freePort(), store = { put: async (k: string, b: Uint8Array) => { stored.set(k, b); }, get: async (k: string) => stored.get(k)! }, services = new Services(db.app, store, scanner, new ChromePrinter({ path: executablePath, sandbox: false }), `http://127.0.0.1:${apiPort}/mcp`);
  checkFiles = () => new FileChecks(services.uow, store, scanner).run({ kind: 'system', name: 'Nightly file check' });
  nightly = (ok) => recordNightlyRun(services.uow, [{ job: 'seal', ok: true, message: 'Sealed' }, { job: 'backup', ok, message: ok ? 'Done' : 'storage does not answer' }]);
  scanningOff = (off) => { (services as { malwareScanning: boolean }).malwareScanning = !off; };
  storeUnchecked = async () => new EvidenceFiles(services.uow, store, new FileIntake(services.uow, 'off', workPermissions)).upload({ kind: 'user', name: 'Eva Engineer', id: (await services.accounts.list()).find((u) => u.name === 'Eva Engineer')!.id }, { name: 'unchecked.csv', description: 'Force curve', origin: 'Laboratory' }, Buffer.from('force;31'));
  await firstSetup(services.uow, services.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [
    { username: 'ada', fullName: 'Ada Author', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [] },
    { username: 'eva', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'quinn', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }] },
    { username: 'rosa', fullName: 'Rosa Regulatory', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'regulatory', capacity: 'approver' }] },
  ] });
  app = await createApp(services, false);
  await app.listen(apiPort, '127.0.0.1');
  ({ web, base } = await startWeb(apiPort, (text) => errors.push(text)));
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
});
afterEach(() => { errors.length = 0; });
afterAll(async () => { await browser?.close(); web?.kill(); await app?.close(); await db?.close(); });

const password = (name: string) => `${name}-own-password`;
async function signIn(name: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`); });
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
async function create(page: Page, list: string, one: string, fields: Record<string, string>, choose: Record<string, string> = {}): Promise<string> {
  await nav(page, list);
  await page.getByRole('main').getByRole('link', { name: `New ${one}` }).click();
  await page.getByRole('heading', { name: `New ${one}` }).waitFor();
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: false }).first().fill(value);
  for (const [label, text] of Object.entries(choose)) await page.getByLabel(label, { exact: false }).first().selectOption({ label: text });
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.waitForURL(/\/items\//);
  return (await page.getByRole('heading', { level: 1 }).innerText()).split(' ')[0]!;
}
let ada: Page, eva: Page, quinn: Page, rosa: Page | undefined, product: string;
async function sign(page: Page, url: string, name: string, meaning: string) {
  await page.goto(url);
  await page.getByLabel('Meaning').selectOption({ label: meaning });
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign', exact: true }).click();
  await page.locator('p[role=alert]').waitFor(); // SIG-3: a wrong password never signs.
  await page.getByLabel('Password').fill(password(name));
  await page.getByRole('button', { name: 'Sign', exact: true }).click();
  await page.getByRole('cell', { name: meaning.replace('Approved for ', 'Approved, ').toLowerCase().replace('approved', 'Approved') }).waitFor();
}
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };

test('a first design baseline is written, reviewed, signed and released through the screens', async () => {
  ada = await signIn('ada'); await ada.getByText('Test installation. Nothing here is an official record.').waitFor(); // CHG-14
  product = await create(ada, 'Products', 'product', { 'Name': 'Example holder' }, { 'European Union': 'Class I, own declaration', 'United States': 'Class II, 510(k)' });
  const need = await create(ada, 'User needs', 'user need', { 'Need': 'The holder must not fall off.', 'Source': 'Interview 3' }, { 'Product': `${product} Example holder` });
  const input = await create(ada, 'Design inputs', 'design input', { 'Requirement': 'The holder stays attached.', 'Acceptance criterion': 'Holding force', 'Lower limit': '25,0' }, { 'Product': `${product} Example holder` });
  // Finish the draft, then link it to its need.
  expect(await ada.getByLabel('Lower limit').inputValue()).toBe('25.0');
  await ada.getByLabel('Unit').fill('N');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.getByRole('button', { name: 'Working…' }).waitFor({ state: 'detached' });
  await ada.getByLabel('Link to').selectOption({ index: 1 });
  await ada.getByLabel('Why it is right').fill('Covers normal use');
  await ada.getByRole('button', { name: 'Add link' }).click();
  await ada.locator('.side').getByText('Matches a draft').waitFor();
  // The rail marks the area of this record, and the record is marked among those listed beside it.
  expect(await ada.getByRole('navigation', { name: 'Areas' }).locator('[aria-current]').innerText()).toBe('Design');
  await ada.getByRole('navigation', { name: 'Main' }).locator('a.row[aria-current="page"]', { hasText: input }).waitFor();
  await shot(ada, 'item');

  await nav(ada, 'Packages');
  await ada.getByRole('main').getByRole('link', { name: 'New package' }).click();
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
  await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByRole('heading', { level: 3, name: new RegExp(product) }).waitFor();
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.locator('p[role=alert]', { hasText: `${input} needs a signed design review` }).waitFor();
  const url = ada.url();
  [eva, quinn] = [await signIn('eva'), await signIn('quinn')];
  await review('First review', input);
  await ada.goto(url);
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  expect(await ada.locator('#meaning option').allInnerTexts()).toEqual(['Reviewed, not an approval', 'Authored']);

  await sign(eva, url, 'eva', 'Approved for Engineering');
  await shot(eva, 'signing');
  await sign(quinn, url, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await shot(quinn, 'released');

  await nav(quinn, 'Traceability');
  await quinn.getByRole('heading', { name: 'Traceability' }).waitFor(); // The page before also names the design input.
  await quinn.getByRole('main').getByRole('link', { name: input }).waitFor();
  expect(await quinn.locator('.badge.current').count()).toBe(1);
  await shot(quinn, 'trace');

  // On a narrow screen, the page behind the open menu cannot take the focus.
  await quinn.setViewportSize({ width: 390, height: 844 });
  const behind = () => quinn.locator('.page').evaluate((p) => p.matches('[inert]'));
  await quinn.getByRole('button', { name: 'Menu' }).click(); expect(await behind()).toBe(true);
  await quinn.keyboard.press('Escape'); expect(await behind()).toBe(false);
  await quinn.setViewportSize({ width: 1200, height: 900 });
  // While a page is slow to arrive, the clicked link says so and the page before stays.
  await nav(quinn, 'Overview'); await quinn.getByRole('heading', { name: 'Overview' }).waitFor();
  let arrive = () => {};
  const held = new Promise<void>((done) => { arrive = done; });
  await quinn.route('**/packages**', async (route) => { await held; await route.continue(); });
  await nav(quinn, 'Packages');
  await quinn.getByRole('navigation', { name: 'Main' }).locator('a[href="/packages"] .pending').waitFor({ state: 'attached' });
  expect(await quinn.getByRole('heading', { level: 1 }).innerText()).toBe('Overview');
  arrive(); await quinn.getByRole('heading', { name: 'Packages' }).waitFor();
  await quinn.locator('.hint.pending').waitFor({ state: 'detached' }); await quinn.unroute('**/packages**');
  // What was typed into a new record is not left behind without a question.
  await nav(quinn, 'Products'); await quinn.getByRole('main').getByRole('link', { name: 'New product' }).click(); await quinn.getByLabel('Name *').fill('Not saved');
  const asked = new Promise<string>((done) => quinn.once('dialog', (d) => { done(d.message()); void d.dismiss(); }));
  const toWork = () => quinn.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Work', exact: true }).click();
  await toWork(); expect(await asked).toContain('not saved'); expect(await quinn.getByLabel('Name *').inputValue()).toBe('Not saved');
  quinn.once('dialog', (d) => void d.accept()); await toWork(); await quinn.getByRole('heading', { name: 'Overview' }).waitFor();

  // A change to the released need waits until the design input that depends on it is checked.
  await classificationQuestions();
  const request = await acceptedChange('Clarify need', 'minor');
  await startRevision('User needs', need, 'Clarify need');
  await ada.getByLabel('Need').fill('The holder must not fall off or tilt.');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.getByRole('heading', { level: 1, name: /or tilt/ }).waitFor();
  await passGate1(request, need);
  await prepareRelease(request);
  await ada.getByText('Need (changed)').waitFor();
  await shot(ada, 'change');
  const change = ada.url();
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.locator('p[role=alert]', { hasText: `${input} depends on ${need}` }).waitFor();
  await ada.goto(`${base}/records/design-inputs`);
  await ada.getByRole('main').getByRole('link', { name: input }).click();
  await ada.getByText('Check this link').click();
  await ada.getByLabel('Why it is right').fill('The force limit also covers tilting');
  await ada.getByRole('button', { name: 'Confirm link' }).click();
  await ada.locator('.side').getByText('Matches a draft').waitFor();
  await ada.goto(change);
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  expect(errors).toEqual([]);
});

async function classificationQuestions() {
  await nav(ada, 'Change Requests'); await ada.getByRole('main').getByRole('link', { name: 'New Change Request' }).click(); await ada.getByText('Quality must first write and release').waitFor();
  const key = await create(ada, 'Classification questions', 'classification questions', { 'Is it only about settings?': 'Does it change only templates or settings?', 'Is it only wording?': 'Does it only correct spelling or layout?', 'What makes it major?': 'Could it affect safety?\nCould it affect sterility?' });
  await releaseSetting('Questions', key);
}
async function releaseSetting(title: string, key: string) {
  await nav(ada, 'Packages'); await ada.getByRole('main').getByRole('link', { name: 'New package' }).click();
  await ada.getByLabel('Title').fill(title); await ada.getByLabel('Kind').selectOption('settings'); await ada.getByRole('button', { name: 'Create package' }).click();
  await choose(ada, 'Draft to release', key); await ada.getByRole('button', { name: 'Add draft' }).click(); await ada.getByRole('heading', { level: 3, name: new RegExp(key) }).waitFor();
  await ada.getByRole('button', { name: 'Submit for review' }).click(); await ada.getByText('Waiting for approvals.').waitFor();
  await sign(quinn, ada.url(), 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click(); await quinn.locator('h1 .badge.released').waitFor();
}
type ChangePath = 'settings' | 'administrative' | 'minor' | 'major';
async function requestChange(title: string, path: ChangePath) {
  await nav(ada, 'Change Requests'); await ada.getByRole('main').getByRole('link', { name: 'New Change Request' }).click();
  await ada.getByLabel('Title').fill(title); await ada.getByLabel('What should change').fill('See the draft'); await ada.getByLabel('Why *').fill('Found in use');
  const answer = (question: string, yes: boolean) => ada.getByRole('group', { name: question }).getByLabel(yes ? 'Yes' : 'No', { exact: true }).check();
  await answer('only templates or settings', path === 'settings'); await answer('only correct spelling', path === 'administrative'); await answer('affect safety', path === 'major'); await answer('affect sterility', false);
  if (path === 'administrative') { await ada.getByLabel('Replay of this past change').fill('ECO-EXAMPLE'); await shot(ada, 'new-change-request'); }
  await ada.getByRole('button', { name: 'Submit' }).click();
  await ada.waitForURL(/\/changes\/[0-9a-f-]{36}/);
  return { url: ada.url() };
}
async function accept(url: string, path: ChangePath) {
  await quinn.goto(url); await quinn.getByLabel('Decision', { exact: true }).selectOption(`accepted:${path}`); await quinn.getByRole('button', { name: 'Record decision' }).click();
  await quinn.getByRole('cell', { name: `Accepted, ${path} path` }).waitFor();
}
async function signAndRelease(pack: string, major: boolean) {
  await sign(eva, pack, 'eva', 'Approved for Engineering'); if (major) await sign(eva, pack, 'eva', 'Approved for Risk'); await sign(quinn, pack, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click(); await quinn.locator('h1 .badge.released').waitFor();
}
/** The Regulatory Lead answers for each market of the product. */
async function forEveryMarket(page: Page, answer: string) {
  for (const authority of ['the notified body', 'the FDA']) {
    const market = page.locator('fieldset', { has: page.getByLabel(`Must ${authority} be told?`) });
    await market.getByLabel(`Must ${authority} be told?`).selectOption(answer); await market.getByLabel('Why *').fill('Same intended use');
  }
}
async function passGate1(url: string, record: string, major = false) {
  await ada.goto(url); await ada.getByRole('button', { name: 'Write the Change Plan' }).click(); await ada.waitForURL(/\/plan$/);
  const plan = ada.url(), first = !rosa;
  await ada.getByLabel('What will change, and how').fill('A clearer record'); await ada.getByLabel('Effect on risk').fill('None'); await ada.getByLabel('How it will be tested').fill('No test needed');
  if (major) { await ada.getByLabel('Action 1', { exact: true }).fill('Train assembly'); await ada.getByLabel('Owner of action 1').selectOption({ label: 'Eva Engineer' }); await ada.getByLabel('Due date of action 1').fill('2026-03-01'); }
  await choose(ada, 'Record', record); await ada.getByRole('textbox', { name: 'What will change, or why it is not affected', exact: true }).fill('New wording');
  await ada.getByRole('button', { name: 'Save plan' }).click();
  await ada.getByRole('heading', { name: /Affected records, \d+ not decided/ }).waitFor();
  if (first) await shot(ada, 'plan-undecided');
  for (const row of await ada.locator('tr.undecided').all()) { await row.getByRole('combobox').selectOption('stays'); await row.getByRole('textbox').fill('Its content stays right'); }
  await ada.getByRole('button', { name: 'Save plan' }).click();
  await ada.getByRole('heading', { name: 'Affected records', exact: true }).waitFor();
  expect(await ada.getByLabel(/^Must .* be told/).count()).toBe(0); // Ada is not the Regulatory Lead.
  await nav(ada, 'Overview'); await ada.locator('section', { hasText: 'Changes waiting for the Regulatory Lead' }).getByRole('link').waitFor();
  rosa ??= await signIn('rosa');
  await rosa.goto(plan); await forEveryMarket(rosa, 'not_needed'); await rosa.getByRole('button', { name: 'Record first view' }).click();
  await rosa.getByText('(Rosa Regulatory)').first().waitFor();
  if (first) await shot(rosa, 'plan-first-view');
  await ada.goto(plan); await ada.getByRole('button', { name: 'Prepare Gate 1' }).click(); await ada.waitForURL(/\/packages\//);
  await ada.getByRole('button', { name: 'Submit for review' }).click(); await ada.getByText('Waiting for approvals.').waitFor();
  if (first) await shot(ada, 'gate-1');
  await signAndRelease(ada.url(), major);
  await ada.goto(url); await ada.getByText('approved at Gate 1').waitFor();
}
async function acceptedChange(title: string, path: ChangePath) { const { url } = await requestChange(title, path); await accept(url, path); return url; }
async function startRevision(list: string, key: string, title: string) {
  await nav(ada, list); await ada.getByRole('main').getByRole('link', { name: key, exact: true }).click();
  await choose(ada, 'For which change', title); await ada.getByRole('button', { name: 'Start a new revision' }).click();
  await ada.getByText('Last saved by').waitFor();
}
async function prepareRelease(url: string, major = false) {
  await ada.goto(url); await ada.getByRole('main').getByRole('link', { name: 'Review the evidence and prepare the release' }).click();
  await ada.getByLabel('Why the evidence is enough').fill('No test needed, only wording'); await ada.getByLabel('Do the risk controls still work?').fill('Unchanged'); await ada.getByLabel('Is the residual risk acceptable?').fill('Unchanged');
  await ada.getByRole('button', { name: 'Save review' }).click(); await ada.getByRole('heading', { name: /Evidence Review ER-\d+/ }).waitFor();
  if (major) {
    const page = ada.url(); await ada.getByRole('button', { name: 'Prepare Gate 2' }).click(); await ada.waitForURL(/\/packages\//);
    await ada.getByRole('button', { name: 'Submit for review' }).click(); await ada.getByText('Waiting for approvals.').waitFor(); await shot(ada, 'gate-2');
    await signAndRelease(ada.url(), true); await ada.goto(page); await ada.locator('h2 .badge.released').waitFor();
  }
  await ada.getByLabel('Applies', { exact: true }).selectOption('lot'); await ada.getByLabel('Date, lot or condition').fill('L-100');
  for (const part of ['Parts in stock', 'Work in progress', 'Devices in the field']) { const group = ada.getByRole('group', { name: part }); await group.getByLabel('Effect').selectOption('none'); await group.getByLabel('Why, or what happens to them').fill('Same function'); }
  await ada.getByRole('button', { name: 'Save effectivity' }).click(); await ada.getByText('The Regulatory Lead has not decided on the notified body and the FDA (CHG-5)').waitFor();
  await shot(ada, 'release-open');
  await nav(rosa!, 'Overview'); await rosa!.getByRole('main').getByRole('link', { name: /^Final decision for/ }).click();
  await forEveryMarket(rosa!, 'none'); await rosa!.getByRole('button', { name: 'Record decision' }).click();
  await rosa!.getByText('(Rosa Regulatory)').first().waitFor(); await shot(rosa!, 'release-ready');
  await ada.reload(); await ada.getByRole('button', { name: 'Prepare the release package' }).click(); await ada.waitForURL(/\/packages\//);
}
async function packageFor(url: string) {
  await ada.goto(url); await ada.getByRole('button', { name: 'Create package' }).click(); await ada.waitForURL(/\/packages\//);
}
async function submit(page: Page, title: string, keys: string[]): Promise<string> {
  await nav(page, 'Packages');
  await page.getByRole('main').getByRole('link', { name: 'New package' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Create package' }).click();
  for (const key of keys) {
    const select = page.getByLabel('Draft to release');
    await select.selectOption((await select.locator('option', { hasText: key }).getAttribute('value'))!);
    await page.getByRole('button', { name: 'Add draft' }).click();
    await page.getByRole('heading', { level: 3, name: new RegExp(key) }).waitFor();
  }
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await page.getByText('Waiting for approvals.').waitFor();
  return page.url();
}

async function riskPlan(holder: string): Promise<string> {
  const levels = ['Low', 'Medium', 'High'].join('\n');
  const plan = await create(ada, 'Risk Plans', 'Risk Plan', { 'Scope': 'Example holder', 'Severity of harm': levels, 'Probability of the hazardous situation': levels, 'Probability that the situation leads to harm': levels, 'Resulting probability of harm': levels }, { 'Product': holder });
  const cells = (name: string) => ada.getByRole('group', { name }).getByRole('combobox');
  for (let i = 0; i < 9; i++) {
    const [row, column] = [Math.floor(i / 3), i % 3];
    await cells('How the two probabilities combine').nth(i).selectOption(String(Math.max(1, Math.min(row, column) + 1)));
    await cells('What is acceptable').nth(i).selectOption(row + column < 2 ? 'acceptable' : 'not_acceptable');
  }
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.getByRole('button', { name: 'Working…' }).waitFor({ state: 'detached' });
  await ada.reload();
  expect(await cells('What is acceptable').nth(8).inputValue()).toBe('not_acceptable');
  return plan;
}

test('a Risk Plan is released first, then a risk is rated on its scales, reduced and released', async () => {
  const holder = `${product} Example holder`, plan = await riskPlan(holder);
  await shot(ada, 'plan');
  const first = await submit(ada, 'Risk Plan', [plan]);
  await sign(eva, first, 'eva', 'Approved for Engineering'); await sign(eva, first, 'eva', 'Approved for Risk'); await sign(quinn, first, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();

  const hazard = await create(ada, 'Hazards', 'hazard', { 'Hazard': 'Falling device' }, { 'Product': holder });
  const fmea = await create(ada, 'FMEAs', 'FMEA', { 'Name': 'Holder design', 'Scope': 'Clip' }, { 'Product': holder });
  control = await create(ada, 'Risk controls', 'risk control', { 'Control': 'Second clip', 'Assessment of new hazards': 'Same material and shape' }, { 'Product': holder, 'New hazards': 'Introduces none' });
  const line = await create(ada, 'FMEA lines', 'FMEA line', { 'Function or step': 'Hold the device', 'Failure or use error': 'Clip breaks', 'Cause': 'Overload', 'Hazardous situation': 'Device falls on the patient', 'Harm': 'Bruise' }, { 'FMEA': `${fmea} Holder design` });
  for (const key of [plan, control]) {
    const select = ada.getByLabel('Link to');
    if (!(await select.isVisible())) await ada.getByText('Add a link').click();
    await select.selectOption((await select.locator('option', { hasText: key }).getAttribute('value'))!);
    await ada.locator('form', { has: select }).getByLabel('Why it is right').fill('Applies to this line');
    await ada.getByRole('button', { name: 'Add link' }).click();
    await ada.locator('.side').getByRole('link', { name: key, exact: true }).waitFor();
  }
  await ada.getByLabel('Hazard', { exact: true }).selectOption({ label: `${hazard} Falling device` });
  for (const [label, level] of [['Initial risk: severity of the harm', '2'], ['Initial risk: probability of the hazardous situation', '3'], ['Initial risk: probability that it leads to harm', '3'], ['Residual risk: severity of the harm', '2'], ['Residual risk: probability of the hazardous situation', '1'], ['Residual risk: probability that it leads to harm', '3']] as const) await ada.getByLabel(label).selectOption(level);
  await ada.getByLabel('Why the risk is not reduced further').fill('A stronger clip would press on the skin');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.locator('.fact', { hasText: 'Residual risk' }).getByText(/^Acceptable/).waitFor();
  expect(await ada.locator('.fact', { hasText: 'Initial risk' }).innerText()).toContain('Not acceptable');
  await shot(ada, 'line');
  const second = await submit(ada, 'Risk baseline', [hazard, fmea, control, line]);
  await sign(eva, second, 'eva', 'Approved for Engineering'); await sign(eva, second, 'eva', 'Approved for Risk'); await sign(quinn, second, 'quinn', 'Approved for Quality');
  await shot(quinn, 'risk-package');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await nav(quinn, 'FMEAs');
  await quinn.getByRole('main').getByRole('link', { name: fmea }).click();
  await quinn.getByRole('cell', { name: 'Acceptable', exact: true }).waitFor();
  expect(errors).toEqual([]);
});

const saved = (page: Page) => page.getByRole('button', { name: 'Working…' }).waitFor({ state: 'detached' });
async function save(page: Page) { await page.getByRole('button', { name: /^Save( draft)?$/ }).click(); await saved(page); expect(await page.locator('p[role=alert]').count()).toBe(0); }
async function choose(page: Page, label: string, text: string) { const select = page.getByLabel(label, { exact: true }); await select.selectOption((await select.locator('option', { hasText: text }).first().getAttribute('value'))!); }
async function link(page: Page, to: string) {
  if (!(await page.getByLabel('Link to').isVisible())) await page.getByText('Add a link').click();
  await choose(page, 'Link to', to);
  await page.locator('form', { has: page.getByLabel('Link to') }).getByLabel('Why it is right').fill('Belongs to it');
  await page.getByRole('button', { name: 'Add link' }).click();
  await page.locator('.side').getByRole('link', { name: to, exact: true }).first().waitFor();
}
async function signRecord(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByRole('main').getByRole('link', { name: 'Check and sign' }).click();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password').fill(password(name));
  await page.getByRole('button', { name: 'Sign', exact: true }).click();
  await page.waitForURL(url);
}
async function review(title: string, key: string): Promise<string> {
  await nav(ada, 'Design reviews');
  await ada.getByRole('main').getByRole('link', { name: 'New design review' }).click();
  await ada.getByLabel('Product').selectOption({ index: 1 });
  await ada.getByLabel('Title').fill(title); await ada.getByLabel('Date', { exact: true }).fill('2026-03-01'); await ada.getByLabel('Scope').fill(key); await ada.getByLabel('Decisions').fill('Go on, and add a radius to any clip');
  await ada.getByLabel(new RegExp(key)).first().check();
  await ada.getByLabel('Participant 1').selectOption({ label: 'Quinn Quality' });
  await ada.getByRole('button', { name: 'Create review' }).click();
  await ada.waitForURL(/quality-records/);
  await signRecord(quinn, ada.url(), 'quinn');
  await quinn.locator('h1 .badge.complete').waitFor();
  return ada.url();
}
async function release(title: string, keys: string[], functions = ['Engineering', 'Quality']) {
  const url = await submit(ada, title, keys);
  for (const f of functions) await (f === 'Quality' ? sign(quinn, url, 'quinn', 'Approved for Quality') : sign(eva, url, 'eva', `Approved for ${f}`));
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
}

test('a failed test, its deviation and retest lead to approved evidence, control conclusions and an overall evaluation', async () => {
  const holder = `${product} Example holder`;
  const output = await create(ada, 'Design outputs', 'design output', { 'Title': 'Clip drawing', 'Drawing or document number': 'D-1', 'Exact document revision': 'A', 'Location': 'Folder 1' }, { 'Product': holder });
  await link(ada, 'DI-001');
  const protocol = await create(ada, 'Protocols', 'protocol', { 'Title': 'Pull test', 'Method': 'Pull until it slips', 'Number of samples': '2', 'Why this number': 'Example only' }, { 'Product': holder });
  await link(ada, 'DI-001');
  // The drawing changes after its review, so the independent participant confirms the change.
  const reviewed = await review('Drawing review', output);
  await nav(ada, 'Design outputs'); await ada.getByRole('main').getByRole('link', { name: output }).click();
  await ada.getByLabel('Title').fill('Clip drawing with radius');
  await save(ada);
  await quinn.goto(reviewed);
  await quinn.getByText('Title (changed)').waitFor();
  await shot(quinn, 'confirm-change');
  await quinn.getByLabel('Which decision it carries out').fill('Adds the agreed radius');
  await quinn.getByRole('button', { name: 'Confirm change' }).click();
  await quinn.getByText(/Confirmed by Quinn Quality/).waitFor();
  await release('Protocol and drawing', [output, protocol]);

  await nav(ada, 'Stored files');
  await ada.getByLabel('File *', { exact: true }).setInputFiles({ name: 'Raw data.csv', mimeType: 'text/csv', buffer: Buffer.alloc(2_000_000, '1') }); // Above the default limit of a server action.
  await ada.getByLabel('What it is').fill('Force readings');
  await ada.getByLabel('Where it comes from').fill('Gauge 7');
  await ada.getByRole('button', { name: 'Upload' }).click();
  const [download] = await Promise.all([ada.waitForEvent('download'), ada.getByRole('main').getByRole('link', { name: 'Raw data.csv' }).click()]);
  expect(download.suggestedFilename()).toBe('Raw data.csv');

  await ada.getByLabel('File *', { exact: true }).setInputFiles({ name: 'Infected.txt', mimeType: 'text/plain', buffer: eicar });
  await ada.getByLabel('What it is').fill('Report'); await ada.getByLabel('Where it comes from').fill('Laboratory');
  await ada.getByRole('button', { name: 'Upload' }).click();
  await ada.locator('p[role=alert]', { hasText: 'malware' }).waitFor();
  expect(await ada.getByRole('cell', { name: 'Infected.txt' }).count()).toBe(0);

  const run = async (second: string, result: string) => {
    await nav(ada, 'Tests');
    await choose(ada, 'Protocol', protocol); await choose(ada, 'Tested item', output);
    await ada.getByRole('button', { name: 'Start test' }).click();
    await ada.waitForURL(/quality-records/);
    await ada.getByLabel('Date of the test').fill('2026-03-02');
    await ada.getByLabel('Samples', { exact: true }).fill('Lot 1');
    await ada.getByLabel('Equipment 1', { exact: true }).fill('Gauge 7'); await ada.getByLabel('Calibration due 1').fill('2026-12-31');
    await ada.getByLabel('Raw data.csv').first().check();
    for (const [i, value, r] of [[1, '30,5', 'pass'], [2, second, 'pass']] as const) { await ada.getByLabel(`Value of DI-001, sample ${i}`).fill(value); await ada.getByLabel(`Result of DI-001, sample ${i}`).selectOption(r); }
    if (result === 'fail') {
      await ada.getByRole('button', { name: 'Save', exact: true }).click();
      await ada.locator('p[role=alert]').waitFor(); // A pass outside the limit is refused, and the entries stay.
      await ada.getByLabel('Result of DI-001, sample 2').selectOption('fail');
    }
    await save(ada);
    await shot(ada, `test-${result}`);
    const url = ada.url();
    await signRecord(ada, url, 'ada');
    return { url, key: (await ada.getByRole('heading', { level: 1 }).innerText()).split(' ')[1]! };
  };
  const failed = await run('12', 'fail');
  await ada.getByText('Open a deviation').click();
  await ada.getByLabel('What happened').fill('Sample 2 slipped'); await ada.getByLabel('Cause and effect on the results').fill('Clamp was loose'); await ada.getByLabel('Decision').selectOption('retest');
  await ada.getByRole('button', { name: 'Open deviation' }).click();
  await ada.getByRole('heading', { level: 1, name: /Deviation DV/ }).waitFor();
  const deviation = ada.url();
  await signRecord(quinn, deviation, 'quinn');
  const passed = await run('31', 'pass');

  await nav(ada, 'Tests');
  await ada.getByText('Send tests for approval').click();
  await ada.getByLabel('Title').fill('Pull tests');
  for (const key of [failed.key, passed.key]) await ada.getByLabel(new RegExp(key)).check();
  await ada.getByRole('button', { name: 'Send for approval' }).click();
  await ada.waitForURL(/evidence-approvals/);
  const set = ada.url();
  await shot(ada, 'evidence-approval');
  for (const [page, name] of [[eva, 'eva'], [quinn, 'quinn']] as const) {
    await page.goto(set);
    await page.getByLabel('Username').fill(name); await page.getByLabel('Password').fill(password(name));
    await page.getByRole('button', { name: 'Sign', exact: true }).click();
    await page.getByLabel('Password').waitFor({ state: 'detached' });
  }
  await quinn.locator('h1 .badge.approved').waitFor();

  const conclusions: string[] = [];
  for (const about of ['The control is implemented', 'The control is effective']) {
    const key = await create(ada, 'Control conclusions', 'control conclusion', { 'Reasoning': 'Both samples held' }, { 'About': about, 'Conclusion': 'Yes' });
    await link(ada, control);
    expect(await ada.getByLabel('Approved test').locator('option').count()).toBe(2);
    await choose(ada, 'Approved test', passed.key);
    await ada.getByLabel('Why it supports this').fill('Shows the holding force');
    await ada.getByRole('button', { name: 'Add test' }).click();
    await ada.locator('section:not(#chain)').getByRole('link', { name: passed.key, exact: true }).waitFor();
    conclusions.push(key);
  }
  await shot(ada, 'conclusion');
  await release('Control conclusions', conclusions, ['Engineering', 'Risk', 'Quality']);

  const evaluation = await create(ada, 'Overall evaluations', 'overall evaluation', { 'Reasoning': 'Small remaining risk, clear benefit' }, { 'Product': holder, 'Overall residual risk': 'Acceptable' });
  await ada.getByLabel('How you considered them').fill('Read all records in the risk meeting');
  await ada.getByRole('button', { name: 'I have considered all current risks' }).click();
  await ada.locator('.fact', { hasText: 'Not considered yet' }).getByText('None').waitFor();
  await shot(ada, 'evaluation');
  await release('Overall evaluation', [evaluation], ['Engineering', 'Risk', 'Quality']);
  await nav(quinn, 'Traceability');
  await quinn.getByText('passed, approved').first().waitFor();
  await shot(quinn, 'trace-tests');

  // Later, the nightly check recognizes malware in the raw data that both tests rely on.
  scanner.known.set('1'.repeat(1_000_000), 'Test.Late');
  await checkFiles();
  await nav(quinn, 'Overview');
  await quinn.getByText(/relies on .*is blocked because malware/).first().waitFor();
  await shot(quinn, 'overview-blocked');
  await quinn.getByRole('main').getByRole('link', { name: 'EF-001 Raw data.csv' }).click();
  await quinn.getByRole('heading', { name: 'EF-001 Raw data.csv is blocked' }).waitFor();
  expect(await quinn.getByRole('main').getByRole('link', { name: 'Raw data.csv', exact: true }).count()).toBe(0);
  await quinn.getByRole('main').getByRole('link', { name: passed.key }).waitFor();
  await quinn.getByText('Lift the block', { exact: true }).first().click();
  await shot(quinn, 'file-blocked');
  await nav(ada, 'Stored files');
  await ada.getByText('Lift the block', { exact: true }).first().click();
  await ada.getByLabel('Reason', { exact: false }).first().fill('Looks fine');
  await ada.getByRole('button', { name: 'Lift the block' }).click();
  await ada.locator('p[role=alert]', { hasText: 'only a Quality approver' }).waitFor();
  await quinn.getByLabel('Reason', { exact: false }).first().fill('Ida from IT checked it on 2026-03-05: false alarm');
  await quinn.getByRole('button', { name: 'Lift the block' }).click();
  await quinn.getByRole('main').getByRole('link', { name: 'Raw data.csv', exact: true }).waitFor();
  await quinn.getByText('Lifted blocks').click();
  await quinn.getByText(/Lifted by Quinn Quality/).waitFor();
  expect(errors).toEqual([]);
});

test('one search finds records by number and by words, and every record shows its trace chain', async () => {
  const box = ada.getByRole('textbox', { name: 'Search all records' }), look = async (words: string) => { await box.fill(words); await box.press('Enter'); };
  await look('tr-001'); await ada.getByRole('heading', { level: 1, name: /Test TR-001/ }).waitFor();
  const chain = ada.locator('#chain'); await chain.getByRole('heading', { name: 'Trace chain' }).waitFor(); await shot(ada, 'chain-of-test');
  await chain.getByRole('link', { name: /^DO-/ }).first().click(); await ada.getByRole('heading', { level: 1, name: /^DO-/ }).waitFor();
  await chain.getByRole('row', { name: /Design output.*this record/ }).waitFor(); await chain.getByRole('link', { name: 'TR-001' }).first().waitFor(); await shot(ada, 'chain-of-output');
  await look('risk control'); await ada.getByRole('heading', { level: 1, name: 'Search' }).waitFor(); await nav(ada, 'Risk controls'); await ada.getByRole('main').getByRole('link', { name: /^RC-/ }).first().click(); await chain.waitFor(); await shot(ada, 'chain-of-control');
  await look('gauge'); await ada.getByRole('heading', { name: /\d+ found/ }).waitFor(); await ada.locator('mark').first().waitFor(); await shot(ada, 'search');
  await ada.getByLabel('Words or a number').fill('nothing-has-this'); await ada.getByRole('main').getByRole('button', { name: 'Search' }).click(); await ada.getByRole('heading', { name: 'Nothing found' }).waitFor();
  await ada.setViewportSize({ width: 390, height: 844 }); await ada.goto(`${base}/search?find=gauge`); await ada.getByRole('heading', { name: /found/ }).waitFor(); await shot(ada, 'search-phone');
  expect(await ada.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true); await ada.setViewportSize({ width: 1200, height: 900 });
  expect(errors).toEqual([]);
});

test('a design review with a blocking action holds back the reviewed drawing until the action is closed', async () => {
  const url = await acceptedChange('Drawing B', 'major');
  await startRevision('Design outputs', 'DO-001', 'Drawing B');
  await ada.getByLabel('Exact document revision').fill('B');
  await save(ada);
  await nav(ada, 'Design reviews');
  await ada.getByRole('main').getByRole('link', { name: 'New design review' }).click();
  await ada.getByLabel('Product').selectOption({ index: 1 });
  await ada.getByLabel('Title').fill('Clip review'); await ada.getByLabel('Date', { exact: true }).fill('2026-03-03'); await ada.getByLabel('Scope').fill('Drawing B'); await ada.getByLabel('Decisions').fill('Release after the action');
  await ada.getByLabel(/DO-001 B/).check();
  await ada.getByLabel('Participant 1').selectOption({ label: 'Ada Author' }); await ada.getByLabel('Participant 2').selectOption({ label: 'Quinn Quality' });
  await ada.getByLabel('Action 1', { exact: true }).fill('Add the radius'); await ada.getByLabel('Owner of action 1').selectOption({ label: 'Ada Author' }); await ada.getByLabel('Action 1 blocks release').selectOption('yes');
  await ada.getByRole('button', { name: 'Create review' }).click();
  await ada.waitForURL(/quality-records/);
  await shot(ada, 'review');
  const clip = ada.url();
  await signRecord(ada, clip, 'ada');
  await signRecord(quinn, clip, 'quinn');
  await quinn.locator('h1 .badge.complete').waitFor();

  await passGate1(url, 'DO-001', true);
  await prepareRelease(url, true);
  await ada.getByText(/open blocking action: Add the radius/).first().waitFor();
  const pack = ada.url();
  await nav(ada, 'Overview');
  await ada.getByText(/Add the radius \(Ada Author, blocks release\)/).waitFor();
  await shot(ada, 'overview');
  await eva.goto(clip);
  await eva.getByText('Close this action').click();
  await eva.getByLabel('What was done').fill('Radius added');
  await eva.getByRole('button', { name: 'Close action' }).click();
  await eva.getByText(/Closed by Eva Engineer/).waitFor();
  await ada.goto(pack);
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  await signAndRelease(pack, true);
  await nav(ada, 'Design outputs'); await ada.getByRole('main').getByRole('link', { name: 'DO-001', exact: true }).first().click();
  await ada.getByText('From a lot: L-100').waitFor(); await shot(ada, 'effectivity');

  // The change stays open until its follow-up action is done, and then Quality closes it.
  await nav(eva, 'Overview'); await eva.getByText('late, was due 2026-03-01').waitFor(); await shot(eva, 'overview-late');
  await quinn.goto(url); await quinn.getByText('stays open until every follow-up action is done').waitFor(); expect(await quinn.getByRole('button', { name: 'Close this change' }).count()).toBe(0);
  await quinn.getByText('Add an action').click(); await quinn.getByLabel('What must be done').fill('Use up old clips'); await quinn.getByLabel('Owner *').selectOption({ label: 'Ada Author' }); await quinn.getByLabel('Due *').fill('2030-01-31'); await quinn.getByRole('button', { name: 'Add action' }).click();
  await quinn.getByText('added outside the plan').waitFor(); await shot(quinn, 'follow-up');
  // An outsider without an account or a network opens the audit package from a folder.
  const makePackage = async (rows: number) => {
    await quinn.getByRole('button', { name: 'Make audit package' }).click(); await quinn.getByRole('main').getByRole('link', { name: 'Download' }).nth(rows - 1).waitFor({ timeout: 40_000 });
    const [download] = await Promise.all([quinn.waitForEvent('download'), quinn.getByRole('main').getByRole('link', { name: 'Download' }).first().click()]), zip = readFileSync(await download.path()), folder = mkdtempSync(join(tmpdir(), 'qms-audit-'));
    await quinn.getByText(createHash('sha256').update(zip).digest('hex')).waitFor();
    const files = unzipSync(zip); for (const [name, bytes] of Object.entries(files)) { mkdirSync(dirname(join(folder, name)), { recursive: true }); writeFileSync(join(folder, name), bytes); }
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, offline: true })).newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`file://${folder}/index.html`); await page.getByText('TEST, not an official record').waitFor();
    return { page, files, close: async () => { await page.context().close(); rmSync(folder, { recursive: true, force: true }); } };
  };
  const open = await makePackage(1); await shot(quinn, 'audit-package');
  expect(await open.page.locator('#facts').innerText()).toMatch(/2 follow-up actions still open/); await shot(open.page, 'audit-package-start');
  const pages = Object.entries(open.files).filter(([name]) => name.startsWith('signatures/')); expect(pages.length).toBe(3); for (const [, pdf] of pages) expect(pdfPages(pdf).join()).toContain('Signature page');
  await open.page.getByRole('link', { name: 'Audit trail' }).click(); await open.page.getByRole('cell', { name: 'package released' }).first().waitFor(); await shot(open.page, 'audit-package-trail'); await open.close();
  await eva.goto(url);
  for (const [i, what] of ['Four people trained', 'All used up'].entries()) { await eva.getByText('Record the outcome').first().click(); await eva.getByLabel('What was done').first().fill(what); await eva.getByRole('button', { name: 'Finish action' }).first().click(); await eva.getByText(what).waitFor(); expect(await eva.getByText('Record the outcome').count()).toBe(1 - i); }
  await eva.getByText('A Quality approver closes this change.').waitFor();
  await nav(quinn, 'Overview'); await quinn.locator('section', { hasText: 'Released changes that Quality can close' }).getByRole('link', { name: /Drawing B/ }).click();
  await quinn.getByLabel('Note').fill('Checked the training list'); await quinn.getByRole('button', { name: 'Close this change' }).click(); await quinn.getByRole('button', { name: 'Yes, close it' }).click(); await quinn.locator('h1 .badge.closed').waitFor();
  expect(await quinn.getByText('Add an action').count()).toBe(0);
  const closed = await makePackage(2); expect(await closed.page.locator('#facts').innerText()).toMatch(/The change is closed/); expect(await closed.page.locator('#actions').innerText()).toMatch(/All used up/); await closed.close(); await shot(quinn, 'closed');
  expect(errors).toEqual([]);
});

type Area = { focus(): void; setSelectionRange(start: number, end: number): void; value: string };
test('Quality approves a template, and a document is written with it, with lists, a record and a picture', async () => {
  await nav(ada, 'Templates');
  await ada.getByRole('main').getByRole('link', { name: 'New template' }).click();
  await ada.getByLabel('Name', { exact: false }).first().fill('Risk management report');
  await ada.getByRole('button', { name: 'Add heading' }).click();
  await ada.getByRole('group', { name: 'Part 1', exact: true }).getByLabel('Heading', { exact: true }).fill('Scope');
  await ada.getByRole('button', { name: 'Add place for text' }).click();
  await ada.getByRole('group', { name: 'Part 2', exact: true }).getByLabel('What authors write here').fill('Scope of the report');
  await ada.getByRole('button', { name: 'Add fixed wording' }).click();
  await ada.getByRole('group', { name: 'Part 3', exact: true }).getByLabel('Fixed wording', { exact: true }).fill('This report follows the **Risk Plan**.');
  await ada.getByRole('button', { name: 'Move part 3 up' }).click();
  for (const table of ['Criteria for risk acceptability', 'Hazards', 'Risks that affect safety', 'Risk controls', 'Implementation and effectiveness of the risk controls', 'Overall residual risk']) {
    await ada.getByRole('button', { name: 'Add table' }).click();
    expect(await ada.getByRole('group', { name: /^Part \d+$/ }).last().getByLabel('Table').evaluate((el) => { const s = el as unknown as { selectedIndex: number; options: { text: string }[] }; return s.options[s.selectedIndex]!.text; })).toBe(table);
  }
  const tableOptions = await ada.getByRole('group', { name: /^Part \d+$/ }).last().getByLabel('Table').locator('option').allInnerTexts();
  expect(tableOptions).toEqual(expect.arrayContaining(['Parts', 'Bills of materials', 'User needs', 'Design inputs', 'Design outputs', 'Design transfers', 'Verification and validation protocols', 'Test records', 'Traceability matrix']));
  await shot(ada, 'template');
  await ada.getByRole('button', { name: 'Create draft' }).click();
  await ada.waitForURL(/\/items\//);
  await nav(ada, 'Packages');
  await ada.getByRole('main').getByRole('link', { name: 'New package' }).click();
  await ada.getByLabel('Title').fill('Report template');
  await ada.getByLabel('Kind').selectOption('settings');
  await ada.getByRole('button', { name: 'Create package' }).click();
  const select = ada.getByLabel('Draft to release');
  await select.selectOption((await select.locator('option', { hasText: 'TPL-001' }).getAttribute('value'))!);
  await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByRole('heading', { level: 3, name: /TPL-001/ }).waitFor();
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  await sign(quinn, ada.url(), 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();

  await nav(ada, 'Stored files');
  const photo = await (async () => { const page = await browser.newPage({ viewport: { width: 300, height: 160 } }); await page.setContent('<body style="background:#2a7a94;margin:0"><div style="margin:40px;width:120px;height:80px;background:#e6a23c">'); const bytes = await page.screenshot({ type: 'jpeg' }); await page.close(); return bytes; })();
  await ada.getByLabel('File *', { exact: true }).setInputFiles({ name: 'Holder.jpg', mimeType: 'image/jpeg', buffer: photo });
  await ada.getByLabel('What it is').fill('Photo of the holder'); await ada.getByLabel('Where it comes from').fill('Workshop');
  await ada.getByRole('button', { name: 'Upload' }).click();
  const picture = (await ada.getByRole('row', { name: /Holder\.jpg/ }).innerText()).split(/\s/)[0]!;

  const key = await create(ada, 'Documents', 'document', { 'Title': 'Report of the holder', 'Existing number': 'RMR-7' }, { 'Product': `${product} Example holder`, 'Template': 'TPL-001, revision A: Risk management report' });
  expect(key).toBe('DOC-001');
  await ada.getByText('Not written yet: Scope of the report').waitFor();
  const area = ada.getByLabel('Scope of the report *', { exact: true });
  await area.fill('This covers [DI-001] and all parts.');
  await area.evaluate((el) => { const e = el as unknown as Area; e.focus(); e.setSelectionRange(29, 34); });
  await ada.getByRole('button', { name: 'Italic', exact: true }).click();
  expect(await area.inputValue()).toBe('This covers [DI-001] and all *parts*.');
  await area.fill(`${await area.inputValue()}\n- clamp\n- screw`);
  await area.evaluate((el) => { const e = el as unknown as Area; e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
  await ada.getByLabel('Insert a picture into Scope of the report').selectOption(picture);
  await area.fill((await area.inputValue()).replace('Caption', 'The holder from the front'));
  expect(await ada.locator('.reads').getByRole('link', { name: 'DI-001' }).getAttribute('target')).toBe('_blank'); // Unsaved text stays open.
  await save(ada);
  const view = ada.locator('.document');
  await view.getByRole('heading', { name: '1 Scope' }).waitFor();
  expect(await view.getByRole('listitem').allInnerTexts()).toEqual(['clamp', 'screw']);
  expect(await view.locator('em').innerText()).toBe('parts');
  expect(await view.locator('p strong').innerText()).toBe('Risk Plan');
  await view.getByRole('img', { name: 'The holder from the front' }).scrollIntoViewIfNeeded();
  await expect.poll(() => view.getByRole('img').evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth)).toBe(300);
  await shot(ada, 'document');
  await area.fill('See [DI-999].');
  await ada.getByRole('button', { name: 'Save draft' }).click();
  await ada.locator('p[role=alert]', { hasText: 'There is no record DI-999' }).waitFor();
  expect(await area.inputValue()).toBe('See [DI-999].'); // Nothing typed is lost.
  let warned = '';
  ada.once('dialog', (d) => { warned = d.message(); void d.accept(); }); // Leaving would lose what was typed.
  await view.getByRole('link', { name: 'DI-001' }).click();
  await ada.getByRole('heading', { level: 1, name: /^DI-001/ }).waitFor();
  expect(warned).toContain('not saved');
  await nav(ada, 'Documents');
  await ada.getByRole('cell', { name: 'RMR-7' }).waitFor();

  // A new template revision shows what changed, and the document takes it over without losing its text.
  const request = await acceptedChange('Report template, wording', 'settings');
  await startRevision('Templates', 'TPL-001', 'Report template, wording');
  await ada.getByRole('group', { name: 'Part 2', exact: true }).getByLabel('Fixed wording', { exact: true }).fill('This report follows the current **Risk Plan**.');
  await save(ada);
  await packageFor(request);
  await select.selectOption((await select.locator('option', { hasText: 'TPL-001' }).getAttribute('value'))!);
  await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByRole('heading', { level: 3, name: /TPL-001/ }).waitFor();
  expect([await ada.locator('del.line').count(), await ada.locator('ins.line').count()]).toEqual([1, 1]);
  await shot(ada, 'template-change');
  await ada.getByRole('button', { name: 'Submit for review' }).click();
  await ada.getByText('Waiting for approvals.').waitFor();
  await sign(quinn, ada.url(), 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await nav(ada, 'Documents');
  await ada.getByRole('main').getByRole('link', { name: 'DOC-001' }).click();
  await ada.getByLabel('Template', { exact: false }).first().selectOption({ label: 'Take over revision B' });
  await save(ada);
  await view.getByText('follows the current').waitFor();
  expect(await view.getByRole('listitem').allInnerTexts()).toEqual(['clamp', 'screw']);

  // The report shows every risk record, gets its PDF and is released.
  await view.getByRole('cell', { name: /HZ-001/ }).first().waitFor();
  const pdf = async (page: Page, name: string) => {
    const response = await page.request.get(base + (await page.getByRole('main').getByRole('link', { name }).getAttribute('href'))!), bytes = await response.body();
    expect([response.status(), response.headers()['content-type'], response.headers()['x-content-type-options']]).toEqual([200, 'application/pdf', 'nosniff']);
    if (shots) writeFileSync(join(shots, `${name.toLowerCase().replaceAll(/\W+/g, '-')}.pdf`), bytes);
    return pdfPages(bytes).join('\n').replace(/\s+/g, ' ');
  };
  expect(await pdf(ada, 'Open as PDF, marked as draft')).toContain('DRAFT, not released');
  const report = await submit(ada, 'Risk management report', ['DOC-001']);
  await quinn.goto(report);
  const toSign = await pdf(quinn, 'Open the PDF to be signed');
  for (const x of ['DOC-001, revision A', 'Existing number RMR-7', 'Example holder', 'DI-001 (revision', 'The holder from the front', 'HZ-001', 'FL-001', 'Not acceptable', control, 'RE-001']) expect(toSign).toContain(x);
  expect(toSign).not.toContain('DRAFT');
  await shot(quinn, 'document-package');
  await sign(eva, report, 'eva', 'Approved for Engineering'); await sign(eva, report, 'eva', 'Approved for Risk'); await sign(quinn, report, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await nav(ada, 'Documents');
  await ada.getByRole('main').getByRole('link', { name: 'DOC-001' }).click();
  expect(await pdf(ada, 'Open the released PDF')).toBe(toSign);
  const signatures = await pdf(ada, 'Open its signature page');
  for (const x of ['Eva Engineer', 'Approved for Risk', 'Quinn Quality', 'DOC-001']) expect(signatures).toContain(x);
  await shot(ada, 'document-released');

  // A new risk control makes the report outdated until someone decides that it needs no update.
  const added = await create(ada, 'Risk controls', 'risk control', { 'Control': 'Warning label', 'Assessment of new hazards': 'A label adds none' }, { 'Product': `${product} Example holder`, 'New hazards': 'Introduces none' });
  const change = await submit(ada, 'New risk control', [added]);
  await sign(eva, change, 'eva', 'Approved for Engineering'); await sign(eva, change, 'eva', 'Approved for Risk'); await sign(quinn, change, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();
  await nav(ada, 'Overview');
  await ada.getByText('1 record it shows has changed').waitFor();
  await nav(ada, 'Documents');
  await ada.locator('td .badge.outdated').waitFor();
  await ada.getByRole('main').getByRole('link', { name: 'DOC-001' }).click();
  await ada.getByRole('cell', { name: 'New', exact: true }).waitFor();
  await shot(ada, 'document-outdated');
  await ada.getByText('No update is needed', { exact: true }).click();
  await ada.getByLabel('Why no update is needed').fill('The label will be in the next planned report');
  await ada.getByRole('button', { name: 'Record decision' }).click();
  await ada.getByText('Ada Author decided on').waitFor();
  expect(await ada.locator('.badge.outdated').count()).toBe(0);
  expect(errors).toEqual([]);
});

test('a drawing keeps its CAD file beside it, and an expired certificate is listed', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'qms-cad-')), cad = join(folder, 'Bracket.step');
  try {
    writeFileSync(cad, Buffer.alloc(100 * 1024 * 1024, '7')); // The largest that is allowed.
    await nav(ada, 'Stored files');
    const upload = async (name: string, kind: string, file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]) => {
      await ada.getByLabel('Kind of file').selectOption(kind); await ada.getByLabel('File *', { exact: true }).setInputFiles(file);
      await ada.getByLabel('What it is').fill(name); await ada.getByLabel('Where it comes from').fill('Design'); await ada.getByRole('button', { name: 'Upload' }).click();
      await ada.getByRole('row', { name: new RegExp(name) }).waitFor({ timeout: 60_000 });
    };
    const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.7\n${name}\n%%EOF`) });
    await upload('Model of the bracket', 'cad', cad); await upload('Drawing of the bracket', 'other', pdf('Bracket.pdf')); await upload('Steel certificate', 'other', pdf('Steel.pdf'));
    await shot(ada, 'stored-files');

    const holder = `${product} Example holder`, output = await create(ada, 'Design outputs', 'design output', { 'Title': 'Bracket drawing', 'Drawing or document number': 'D-7', 'Exact document revision': 'A' }, { 'Product': holder });
    const chosen = ada.getByLabel('Drawing as a PDF'), statement = ada.getByLabel(/I confirm that this PDF/);
    const option = async (text: string) => (await chosen.locator('option', { hasText: text }).getAttribute('value'))!;
    await chosen.selectOption(await option('Bracket.pdf')); await ada.getByLabel(/Bracket\.step/).check(); await statement.check();
    await chosen.selectOption(await option('Steel.pdf')); expect(await statement.isChecked()).toBe(false); // It was about another PDF.
    await chosen.selectOption(await option('Bracket.pdf')); await statement.check();
    await save(ada);
    await shot(ada, 'drawing');
    const file = await create(ada, 'Controlled files', 'controlled file', { 'Title': 'Steel certificate', 'Issued by': 'Example supplier', 'Revision or date on the file': '2025-01', 'Valid until': '2025-12-31' });
    const select = ada.getByLabel('File', { exact: true });
    await select.selectOption((await select.locator('option', { hasText: 'Steel.pdf' }).getAttribute('value'))!);
    expect(await select.locator('option', { hasText: 'Bracket.step' }).count()).toBe(0);
    await save(ada);

    // DES-2 needs a design review for an output in a baseline, so only the certificate is released here.
    const report = await submit(ada, 'Certificate', [file]);
    await sign(eva, report, 'eva', 'Approved for Engineering');
    await eva.getByText('SHA-256').first().waitFor();
    await shot(eva, 'controlled-file-package');
    await sign(quinn, report, 'quinn', 'Approved for Quality');
    await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
    await quinn.locator('h1 .badge.released').waitFor();
    await nav(ada, 'Overview');
    await ada.getByText('was valid until 2025-12-31').waitFor();
    await shot(ada, 'overview-expired');
    expect(output).toMatch(/^DO-/); expect(errors).toEqual([]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('a request is raised above its answers, returned, and a correction with a changed number is stopped', async () => {
  const { url } = await requestChange('Correct a typo', 'administrative');
  await quinn.goto(url);
  expect(await quinn.locator('#decision option').allInnerTexts()).toEqual(['Accept: administrative path', 'Accept: minor path', 'Accept: major path', 'Reject', 'Merge into another request']);
  await shot(quinn, 'triage');
  await quinn.getByLabel('Decision', { exact: true }).selectOption('accepted:minor');
  await quinn.getByRole('button', { name: 'Record decision' }).click();
  await quinn.locator('p[role=alert]', { hasText: 'reason is required for a stricter path' }).waitFor();
  await quinn.getByLabel('Reason').fill('Looks like more'); await quinn.getByLabel('Safety case number, if urgent').fill('SC-2026-004'); await quinn.getByRole('button', { name: 'Record decision' }).click();
  await quinn.getByRole('cell', { name: 'Accepted, minor path, urgent: safety case SC-2026-004' }).waitFor();
  await quinn.locator('h1 .badge.urgent').waitFor(); await shot(quinn, 'urgent-change');
  await nav(quinn, 'Overview'); await quinn.getByRole('heading', { name: 'Urgent safety changes' }).waitFor(); await shot(quinn, 'urgent-overview');
  await ada.goto(url);
  await ada.getByText('Return to triage', { exact: true }).first().click();
  await ada.getByLabel('Reason *').fill('It is only a typo'); await ada.getByRole('button', { name: 'Return to triage' }).click();
  await ada.locator('h1 .badge.submitted').waitFor();
  await ada.getByText('Change this request').click();
  await ada.getByLabel('Why *').fill('Spelling'); await save(ada);
  // The mark stays until triage decides again, and can be taken off there.
  await quinn.goto(url); const safetyCase = quinn.getByLabel('Safety case number, if urgent');
  expect(await safetyCase.inputValue()).toBe('SC-2026-004'); await safetyCase.fill('');
  await quinn.getByLabel('Decision', { exact: true }).selectOption('accepted:administrative'); await quinn.getByRole('button', { name: 'Record decision' }).click();
  await quinn.getByRole('cell', { name: 'Accepted, administrative path' }).waitFor();
  expect(await quinn.locator('h1 .badge.urgent').count()).toBe(0);

  await startRevision('Design inputs', 'DI-001', 'Correct a typo');
  await ada.getByLabel('Lower limit').fill('26'); await save(ada);
  await ada.goto(url); await ada.getByRole('button', { name: 'Create package' }).click(); await ada.waitForURL(/\/packages\//);
  await choose(ada, 'Draft to release', 'DI-001'); await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByText('lower limit changed, so this is not an administrative change (CHG-7)').waitFor();
  await shot(ada, 'administrative-blocked');
  await ada.getByRole('main').getByRole('link', { name: /^CR-\d+$/ }).click();
  await ada.getByRole('heading', { name: /Correct a typo/ }).waitFor(); await shot(ada, 'change-request');
  await nav(ada, 'Change Requests'); await shot(ada, 'change-requests');
  await nav(ada, 'Change register'); await ada.getByRole('table', { name: /^Version changes of CR-/ }).first().waitFor(); await shot(ada, 'change-register');
  await nav(ada, 'Design changes'); await ada.getByRole('heading', { level: 1, name: 'Design changes' }).waitFor(); await ada.getByRole('main').getByRole('heading', { level: 2 }).first().waitFor(); await shot(ada, 'design-changes');
  expect(errors).toEqual([]);
});

test('an AI assistant drafts design inputs in a file handoff, and a person decides on each suggestion', async () => {
  await nav(ada, 'AI tasks'); await ada.getByRole('main').getByRole('link', { name: 'New AI task' }).click(); await ada.getByText('Quality must first write and release').waitFor();
  await releaseSetting('Task instructions', await create(ada, 'Task instructions', 'task instructions', { 'Instructions': 'Write one requirement per design input.' }));
  const need = await create(ada, 'User needs', 'user need', { 'Need': 'The holder can be opened with one hand.', 'Source': 'Interview 4' }, { 'Product': `${product} Example holder` });
  const own = await create(ada, 'Design inputs', 'design input', { 'Requirement': 'Opening is easy.' }, { 'Product': `${product} Example holder` });
  const secret = await create(ada, 'User needs', 'user need', { 'Need': 'An invented need', 'Source': 'Invented person' }, { 'Product': `${product} Example holder` });
  await ada.getByText('This record contains personal data').click(); await ada.getByRole('button', { name: 'Mark record' }).click(); await ada.getByText('It never goes to an AI tool.').waitFor();

  await nav(ada, 'AI tasks'); await ada.getByRole('main').getByRole('link', { name: 'New AI task' }).click();
  await ada.getByLabel('Product').selectOption({ label: `${product} Example holder` }); await ada.getByRole('button', { name: 'Continue' }).click();
  await ada.getByLabel('What the assistant should do').fill('Draft inputs for opening the holder'); await ada.getByLabel('Your notes').fill('Opening force about 15 N.\nNot measured yet.');
  const readable = ada.getByRole('group', { name: 'Records it may read' });
  expect(await readable.getByLabel(secret).isDisabled()).toBe(true);
  await readable.getByLabel(need).check(); await ada.getByRole('group', { name: 'Drafts it may suggest changes to' }).getByLabel(own).check();
  await shot(ada, 'new-ai-task');
  await ada.getByRole('button', { name: 'Prepare task' }).click();
  await ada.getByRole('heading', { name: 'Read this before you issue the task' }).waitFor();
  await ada.getByText('Not measured yet.').waitFor(); expect(await ada.getByText('An invented need').count()).toBe(0);
  await shot(ada, 'ai-task-ready');
  await ada.getByLabel('I read all of this').check(); await ada.getByRole('button', { name: 'Issue task' }).click();
  const url = await ada.getByRole('button', { name: 'Download task file' }).waitFor().then(() => ada.url());
  const [download] = await Promise.all([ada.waitForEvent('download'), ada.getByRole('button', { name: 'Download task file' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^AT-\d{3}\.json$/);
  const file = JSON.parse(readFileSync(await download.path(), 'utf8')) as { snapshotHash: string; context: { task: string; records: { id: string; hash: string }[] } };

  const empty = { otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }, about = ['upperLimit', 'unit'];
  const answer = {
    task: file.context.task, snapshotHash: file.snapshotHash, submissionKey: 'browser-test', agent: 'Example assistant', model: 'example-1', extraSources: ['Example standard, clause 4'], openQuestions: ['Which hand size applies?'],
    suggestions: [
      { kind: 'revised_item', target: own, baseHash: file.context.records.find((r) => r.id === own)!.hash, content: { ...empty, statement: 'The holder opens with one hand.' }, claims: [{ about: ['statement'], text: 'One hand is enough', source: need }], assumptions: [] },
      { kind: 'new_item', target: null, baseHash: null, content: { ...empty, statement: 'The opening force is limited.', upperLimit: '15', unit: 'N' }, claims: [{ about: ['statement'], text: 'Limited force', source: 'Example standard, clause 4' }, { about, text: 'About 15 N', source: 'notes' }, { about, text: 'Usual for such parts', source: null }], assumptions: ['The holder is dry'] },
      { kind: 'new_item', target: null, baseHash: null, content: { ...empty, statement: 'The holder is blue.' }, claims: [{ about: ['statement'], text: 'Common color', source: null }], assumptions: [] },
    ],
  };
  await ada.getByLabel('Answer of the assistant').fill(JSON.stringify({ ...answer, snapshotHash: 'v1:wrong' })); await ada.getByRole('button', { name: 'Check and save answer' }).click();
  await ada.getByRole('cell', { name: 'Its snapshot hash is not the one of this task' }).waitFor(); await shot(ada, 'ai-answer-refused');
  await ada.getByLabel('Answer of the assistant').fill(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``); await ada.getByRole('button', { name: 'Check and save answer' }).click();
  await ada.getByRole('heading', { name: 'Questions from the assistant' }).waitFor(); await shot(ada, 'ai-task-answered');
  await nav(ada, 'Overview'); await ada.getByText('AI suggestions waiting for a decision').waitFor(); await ada.goto(url);

  // The draft changes in the meantime, so the suggestion for it is outdated.
  await ada.getByRole('table').getByRole('link', { name: own }).click(); await ada.getByLabel('Acceptance criterion').fill('Opened by hand'); await save(ada); await ada.goto(url);
  await ada.getByText('Outdated').waitFor(); await ada.getByRole('main').getByRole('link', { name: 'Suggestion 1' }).click();
  await ada.getByRole('columnheader', { name: 'Now' }).waitFor(); expect(await ada.getByLabel('Acceptance criterion').inputValue()).toBe('Opened by hand'); await shot(ada, 'ai-suggestion-outdated');
  await ada.getByLabel('Why it still fits').fill('The criterion stays as it is'); await ada.getByRole('button', { name: 'Accept' }).click();
  await ada.getByRole('heading', { name: 'Suggestion 2 of 3' }).waitFor(); await shot(ada, 'ai-suggestion');
  await ada.getByLabel('Upper limit').fill('12'); await ada.getByLabel('I checked what the assistant stated').check(); await ada.getByRole('button', { name: 'Accept' }).click();
  await ada.getByRole('heading', { name: 'Suggestion 3 of 3' }).waitFor(); await ada.getByLabel('Reason *').fill('Nobody asked for a color'); await ada.getByRole('button', { name: 'Reject' }).click();
  await ada.getByRole('heading', { name: 'Another round' }).waitFor(); await ada.getByText('Accepted with changes').waitFor();
  await ada.getByRole('main').getByRole('link', { name: 'New task from this one' }).click(); await ada.getByLabel('Which hand size applies?').waitFor(); expect(await ada.getByRole('group', { name: 'Records it may read' }).getByLabel(need).isChecked()).toBe(true);

  // The next round goes over the direct connection. The key is shown once.
  await ada.getByRole('button', { name: 'Prepare task' }).click(); await ada.getByLabel('I read all of this').check(); await ada.getByRole('button', { name: 'Issue task' }).click();
  await ada.getByRole('button', { name: 'Make key' }).click(); const command = await ada.getByText('claude mcp add').innerText(); await shot(ada, 'ai-task-key');
  const [, address, key] = /(http\S+) --header "Authorization: Bearer (\S+)"/.exec(command)!, agent = new Client({ name: 'browser-test', version: '0' });
  await agent.connect(new StreamableHTTPClientTransport(new URL(address!), { authProvider: { token: async () => key! } }));
  const given = JSON.parse(((await agent.callTool({ name: 'get_task', arguments: {} })).content as { text: string }[])[0]!.text) as { task: string; snapshotHash: string };
  await ada.reload(); await ada.getByText('A key is in use until').waitFor(); expect(await ada.content()).not.toContain(key);
  await agent.callTool({ name: 'submit_proposal', arguments: { task: given.task, snapshotHash: given.snapshotHash, submissionKey: 'direct-round', agent: 'Example assistant', model: 'example-1', extraSources: [], suggestions: [], openQuestions: ['Is one hand still enough?'] } }); await agent.close();
  await ada.reload(); await ada.getByText('Sent directly by').waitFor(); await ada.getByText('Is one hand still enough?').waitFor(); await shot(ada, 'ai-task-direct');

  // Approvers see the help of the assistant and what was declared by hand.
  await ada.goto(url); await ada.getByRole('table').getByRole('link', { name: own }).click(); await ada.getByRole('heading', { level: 1, name: new RegExp(own) }).waitFor(); await ada.getByRole('main').getByRole('link', { name: /suggestion 1/ }).waitFor();
  await ada.getByText('Declare AI help').click(); await ada.getByLabel('Tool *').fill('Another assistant'); await ada.getByLabel('What it helped with').fill('Spelling'); await ada.getByRole('button', { name: 'Declare' }).click();
  await ada.getByText('Another assistant: Spelling').waitFor(); await shot(ada, 'ai-help');
  await nav(ada, 'Packages'); await ada.getByRole('main').getByRole('link', { name: 'New package' }).click(); await ada.getByLabel('Title').fill('With AI help'); await ada.getByRole('button', { name: 'Create package' }).click();
  await choose(ada, 'Draft to release', own); await ada.getByRole('button', { name: 'Add draft' }).click(); await ada.getByText('AI helped with this').waitFor(); await ada.getByText('Another assistant: Spelling').waitFor();
  expect(errors).toEqual([]);
});

test('a person assesses a change first, then an AI assistant names further records and the person decides on each', async () => {
  await releaseSetting('Impact instructions', await create(ada, 'Task instructions', 'task instructions', { 'Instructions': 'Look at interfaces too.' }, { 'Kind of task': 'Further impacts of a change' }));
  const input = (text: string) => create(ada, 'Design inputs', 'design input', { 'Requirement': text }, { 'Product': `${product} Example holder` });
  const range = await input('Accepts tubes up to 8 mm.'), jaw = await input('The jaw opens 9 mm.'), label = await input('The label is white.');
  const change = await acceptedChange('Thicker tubes', 'minor'); await ada.goto(change); await ada.getByRole('button', { name: 'Write the Change Plan' }).click(); await ada.waitForURL(/\/plan$/); const plan = ada.url();
  await ada.getByRole('main').getByRole('link', { name: 'Ask an AI assistant' }).click(); await ada.getByText('First write your own assessment').waitFor(); expect(await ada.getByRole('button', { name: 'Prepare task' }).count()).toBe(0); // AIW-5

  await ada.goto(plan); await ada.getByLabel('What will change, and how').fill('Accept tubes up to 10 mm'); await ada.getByLabel('Effect on risk').fill('A thicker tube could slip');
  await choose(ada, 'Record', range); await ada.getByRole('textbox', { name: 'What will change, or why it is not affected', exact: true }).fill('Upper limit 10 mm'); await ada.getByRole('button', { name: 'Save plan' }).click(); await ada.getByLabel(`Decision for ${range}`).waitFor();
  await ada.getByRole('main').getByRole('link', { name: 'Ask an AI assistant' }).click();
  const readable = ada.getByRole('group', { name: 'Records it may read and name' }); await readable.getByLabel(jaw).check(); await readable.getByLabel(label).check(); expect(await readable.getByLabel(range).count()).toBe(0);
  await shot(ada, 'new-impact-task'); await ada.getByRole('button', { name: 'Prepare task' }).click();
  await ada.getByText('Upper limit 10 mm').waitFor(); await shot(ada, 'impact-task-ready');
  await ada.getByLabel('I read all of this').check(); await ada.getByRole('button', { name: 'Issue task' }).click(); await ada.getByRole('button', { name: 'Download task file' }).waitFor(); const url = ada.url();
  const [download] = await Promise.all([ada.waitForEvent('download'), ada.getByRole('button', { name: 'Download task file' }).click()]);
  const file = JSON.parse(readFileSync(await download.path(), 'utf8')) as { snapshotHash: string; context: { task: string; firstAssessment: { plan: string }; records: { id: string; hash: string }[] } };
  const impact = (target: string, note: string) => ({ kind: 'possible_impact', target, baseHash: file.context.records.find((r) => r.id === target)!.hash, content: { decision: 'changes', note }, claims: [{ about: ['note'], text: 'Tubes get thicker', source: file.context.firstAssessment.plan }], assumptions: [] });
  await ada.getByLabel('Answer of the assistant').fill(JSON.stringify({ task: file.context.task, snapshotHash: file.snapshotHash, submissionKey: 'impact-test', agent: 'Example assistant', model: 'example-1', extraSources: [], openQuestions: ['Is there a drawing of the jaw?'], suggestions: [impact(jaw, 'It must open further'), impact(label, 'It may need the new size')] }));
  await ada.getByRole('button', { name: 'Check and save answer' }).click(); await ada.getByText('Is there a drawing of the jaw?').waitFor(); await shot(ada, 'impact-task-answered');

  await ada.getByRole('main').getByRole('link', { name: 'Suggestion 1' }).click(); await ada.getByRole('heading', { name: 'Take over into the Change Plan' }).waitFor(); await shot(ada, 'impact-suggestion');
  await ada.getByLabel('What will change, or why it is not affected').fill('It must open 11 mm'); await ada.getByRole('button', { name: 'Accept' }).click();
  await ada.getByRole('heading', { name: 'Suggestion 2 of 2' }).waitFor(); await ada.getByLabel('Decision', { exact: true }).selectOption('stays'); await ada.getByLabel('What will change, or why it is not affected').fill('It names no size'); await ada.getByRole('button', { name: 'Accept' }).click();
  await ada.getByRole('heading', { name: 'Another round' }).waitFor(); await ada.goto(url); await ada.getByRole('main').getByRole('link', { name: 'Suggestion 2' }).click(); await ada.getByRole('main').getByRole('link', { name: 'Change Plan CP-' }).waitFor(); await shot(ada, 'impact-decided');
  await ada.goto(plan); expect(await ada.getByLabel(`Explanation for ${jaw}`).inputValue()).toBe('It must open 11 mm'); expect(await ada.getByLabel(`Decision for ${label}`).inputValue()).toBe('stays');
  expect(await ada.getByLabel(`Explanation for ${range}`).inputValue()).toBe('Upper limit 10 mm'); await ada.getByText('suggestion 1').waitFor(); await ada.getByText('2 of 2 decided').waitFor(); await shot(ada, 'plan-with-ai-help');
  expect(errors).toEqual([]);
});

test('an AI assistant looks for gaps, and a person puts the real ones on a list until they are solved', async () => {
  await releaseSetting('Check instructions', await create(ada, 'Task instructions', 'task instructions', { 'Instructions': 'Look at needs first.' }, { 'Kind of task': 'Check traceability' }));
  const cup = `${await create(ada, 'Products', 'product', { 'Name': 'Cup holder' }, { 'European Union': 'Class I, own declaration' })} Cup holder`, need = await create(ada, 'User needs', 'user need', { 'Need': 'It can be cleaned.', 'Source': 'Interview 7' }, { 'Product': cup }), input = await create(ada, 'Design inputs', 'design input', { 'Requirement': 'It takes cups of 60 mm.' }, { 'Product': cup });
  await nav(ada, 'Traceability'); await ada.getByRole('heading', { name: 'Traceability', exact: true }).waitFor(); await ada.getByLabel('Product').selectOption({ label: cup }); await ada.getByRole('button', { name: 'Ask an AI assistant' }).click(); await ada.getByRole('heading', { name: 'New AI task: check traceability' }).waitFor();
  const chosen = ada.getByRole('group', { name: 'Records to check' }); expect(await chosen.getByLabel(need).isChecked()).toBe(true); expect(await chosen.getByLabel('DI-001').count()).toBe(0); await shot(ada, 'new-check');
  await ada.getByRole('button', { name: 'Prepare task' }).click(); await ada.getByText('It can change nothing.').waitFor(); await shot(ada, 'check-ready');
  await ada.getByLabel('I read all of this').check(); await ada.getByRole('button', { name: 'Issue task' }).click(); await ada.getByRole('button', { name: 'Download task file' }).waitFor(); const url = ada.url();
  const [download] = await Promise.all([ada.waitForEvent('download'), ada.getByRole('button', { name: 'Download task file' }).click()]);
  const file = JSON.parse(readFileSync(await download.path(), 'utf8')) as { snapshotHash: string; context: { task: string; records: { id: string; hash: string }[] } };
  const gap = (target: string, text: string, other = target) => ({ kind: 'possible_gap', target, baseHash: file.context.records.find((r) => r.id === target)!.hash, content: { gap: text }, claims: [{ about: ['gap'], text: 'No link names it', source: target }, { about: ['gap'], text: 'It is about something else', source: other }], assumptions: [] });
  await ada.getByLabel('Answer of the assistant').fill(JSON.stringify({ task: file.context.task, snapshotHash: file.snapshotHash, submissionKey: 'check-test', agent: 'Example assistant', model: 'example-1', extraSources: [], openQuestions: [], suggestions: [gap(need, 'No design input covers cleaning', input), gap(input, 'It has no source')] }));
  await ada.getByRole('button', { name: 'Check and save answer' }).click(); await ada.getByRole('main').getByRole('link', { name: 'Suggestion 1' }).click(); await ada.getByRole('heading', { name: 'It is a real gap' }).waitFor(); await shot(ada, 'gap-suggestion');
  await ada.getByLabel('Why it is a gap').fill('We forgot cleaning'); await ada.getByRole('button', { name: 'Put on the list' }).click();
  await ada.getByRole('heading', { name: 'Suggestion 2 of 2' }).waitFor(); await ada.getByLabel('Reason *').fill('The source follows with the first draft'); await ada.getByRole('button', { name: 'Reject' }).click();
  await ada.getByRole('heading', { name: 'Another round' }).waitFor(); await ada.getByText('Open gap').waitFor(); await shot(ada, 'check-decided');
  await nav(ada, 'Overview'); await ada.locator('section', { hasText: 'Open traceability gaps' }).getByRole('link', { name: need }).click();
  await ada.getByText('Why: We forgot cleaning').waitFor(); await ada.getByText('Mark as solved').first().click(); await shot(ada, 'gaps'); await ada.getByLabel('How it was solved').fill('Added a design input'); await ada.getByRole('button', { name: 'Mark as solved' }).click();
  await ada.getByText('Solved gaps (1)').click(); await ada.getByText('Added a design input').waitFor();
  await ada.goto(url); await ada.getByRole('main').getByRole('link', { name: 'New task from this one' }).click(); await ada.getByRole('button', { name: 'Prepare task' }).click(); await ada.getByText('no gap: The source follows with the first draft').waitFor(); // The solved gap would be reported again.
  expect(await ada.getByText('We forgot cleaning').count()).toBe(0);
  expect(errors).toEqual([]);
});

test('an IT Admin creates an account, resets its password, and deactivates and reactivates it', async () => {
  await ada.goto(base); await nav(ada, 'Accounts'); await ada.getByText('There is only one IT Admin.').waitFor();
  expect(await eva.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Accounts' }).count()).toBe(0);
  await ada.getByLabel('Full name').fill('Noa Newcomer'); await ada.getByLabel('Username').fill('noa'); await ada.getByRole('button', { name: 'Create account' }).click();
  const given = async () => { const notice = ada.locator('.notice', { hasText: 'shown only once' }); await notice.waitFor(); return notice.locator('pre').innerText(); };
  const first = await given(); expect(first).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/); await ada.getByRole('cell', { name: 'temporary password not changed' }).first().waitFor(); await shot(ada, 'accounts');

  const noa = await (await browser.newContext()).newPage(), fill = async (labels: Record<string, string>, button: string) => { for (const [label, value] of Object.entries(labels)) await noa.getByLabel(label, { exact: true }).fill(value); await noa.getByRole('button', { name: button }).click(); };
  const own = async (temporary: string, next: string) => { await noa.goto(`${base}/change-password`); await fill({ 'Username': 'noa', 'Current or temporary password': temporary, 'New password': next, 'New password again': next }, 'Change password'); await noa.getByText('Your password was changed').waitFor(); await fill({ 'Username': 'noa', 'Password': next }, 'Sign in'); await noa.getByRole('heading', { name: 'Overview' }).waitFor(); };
  await own(first, 'noa-own-password');

  await ada.getByRole('main').getByRole('link', { name: 'Noa Newcomer' }).click(); await ada.getByRole('heading', { name: 'Reset the password' }).waitFor();
  await ada.getByLabel('Reason').first().fill('Forgot it, asked in person'); await ada.getByRole('button', { name: 'Reset password' }).click(); const second = await given(); expect(second).not.toBe(first); await shot(ada, 'account');
  await noa.reload(); await noa.getByRole('heading', { name: 'Medical Device QMS' }).waitFor(); await own(second, 'noa-next-password');

  await ada.reload(); await ada.locator('#deactivation-reason').fill('Left the company'); await ada.getByRole('button', { name: 'Deactivate account' }).click(); await ada.getByRole('heading', { name: 'Reactivate' }).waitFor();
  await noa.reload(); await noa.getByRole('heading', { name: 'Medical Device QMS' }).waitFor();
  await ada.getByLabel('Reason').fill('Is back'); await ada.getByRole('button', { name: 'Reactivate account' }).click(); await ada.getByRole('heading', { name: 'Reset the password' }).waitFor(); await own(await given(), 'noa-third-password');
  await ada.reload(); expect(await ada.locator('tbody td:nth-child(3)').allInnerTexts()).toEqual(['Own password set', 'Reactivated', 'Deactivated', 'Own password set', 'Password reset', 'Own password set', 'Account created']); await ada.getByRole('cell', { name: 'Left the company' }).waitFor(); await noa.context().close();

  await nav(ada, 'Accounts'); await ada.getByLabel('Full name').fill('noa newcomer'); await ada.getByLabel('Username').fill('noa2'); await ada.getByRole('button', { name: 'Create account' }).click(); await ada.getByText('already has an account').waitFor();
  await ada.getByRole('main').getByRole('link', { name: 'Ada Author' }).click(); await ada.getByText('Another IT Admin must do everything else.').waitFor(); expect(await ada.getByRole('button', { name: /password|Deactivate/ }).count()).toBe(0);
  expect(errors).toEqual([]);
});

test('Quality makes someone a contributor on screen, and what they can start follows at once', async () => {
  await ada.goto(`${base}/accounts`); await ada.getByLabel('Full name').fill('Remy Reader'); await ada.getByLabel('Username').fill('remy'); await ada.getByRole('button', { name: 'Create account' }).click();
  const notice = ada.locator('.notice', { hasText: 'shown only once' }); await notice.waitFor(); const temporary = await notice.locator('pre').innerText(), remy = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); remy.setDefaultTimeout(10_000);
  const fill = async (labels: Record<string, string>, button: string) => { for (const [label, value] of Object.entries(labels)) await remy.getByLabel(label, { exact: true }).fill(value); await remy.getByRole('button', { name: button }).click(); };
  await remy.goto(`${base}/change-password`); await fill({ 'Username': 'remy', 'Current or temporary password': temporary, 'New password': password('remy'), 'New password again': password('remy') }, 'Change password'); await remy.getByText('Your password was changed').waitFor(); await fill({ 'Username': 'remy', 'Password': password('remy') }, 'Sign in');
  // Someone without a role sees what they can do, and finds only the Change Request to start.
  await remy.getByText('ask a Quality approver to give you that role').waitFor(); await shot(remy, 'overview-without-role');
  const starts = async (path: string) => { await remy.goto(`${base}/${path}`); await remy.getByRole('heading', { level: 1 }).waitFor(); return remy.getByRole('main').getByRole('link', { name: /^New / }).count(); };
  expect([await starts('changes'), await starts('records/user-needs'), await starts('packages'), await starts('reviews')]).toEqual([1, 0, 0, 0]);
  await remy.goto(`${base}/records/user-needs/new`); await remy.getByText('Only contributors prepare records.').waitFor(); await remy.getByLabel('Need').fill('Easy to clean'); await remy.getByLabel('Product').selectOption({ index: 1 }); await remy.getByRole('button', { name: 'Create draft' }).click(); await remy.getByText('only a contributor can do this').waitFor();
  await remy.goto(`${base}/tests`); await remy.getByText('Only testers record tests.').waitFor();

  await quinn.goto(`${base}/people`); await quinn.getByRole('row', { name: /Remy Reader/ }).getByRole('cell', { name: '–' }).first().waitFor();
  await quinn.getByLabel('Role to give').selectOption({ label: 'Remy Reader, contributor' }); await quinn.locator('#give-reason').fill('Trained, see TR-12'); await quinn.getByRole('button', { name: 'Give role' }).click();
  await quinn.getByRole('row', { name: /Remy Reader/ }).getByRole('cell', { name: 'Contributor' }).waitFor(); await shot(quinn, 'people-roles');
  expect(await starts('records/user-needs')).toBe(1); await remy.goto(`${base}/records/user-needs/new`); await remy.getByLabel('Need').fill('Easy to clean'); await remy.getByLabel('Product').selectOption({ index: 1 }); await remy.getByRole('button', { name: 'Create draft' }).click(); await remy.waitForURL(/\/items\//);

  await quinn.reload(); await quinn.getByText('End a role', { exact: true }).click(); await quinn.getByLabel('Role to end').selectOption({ label: 'Remy Reader, contributor' }); await quinn.locator('#end-reason').fill('Changed job'); await quinn.getByRole('button', { name: 'End role' }).click();
  await quinn.getByLabel('Role to give').locator('option', { hasText: 'Remy Reader, contributor' }).waitFor({ state: 'attached' }); expect(await starts('records/user-needs')).toBe(0); await remy.context().close();
  await ada.getByRole('main').getByRole('link', { name: 'Remy Reader' }).click(); await ada.getByRole('cell', { name: 'Made a contributor' }).waitFor(); await ada.getByRole('cell', { name: 'Trained, see TR-12' }).waitFor(); await ada.getByRole('cell', { name: 'Changed job' }).waitFor(); await shot(ada, 'account-roles');
});

test('a batch number is assigned, corrected and withdrawn', async () => {
  await nav(ada, 'Part numbers');
  await ada.locator('#new-type').selectOption({ label: 'Packaging' });
  await ada.locator('#new-description').fill('Example batch box');
  await ada.getByRole('button', { name: 'Assign number' }).click();
  const number = await ada.getByRole('heading', { name: /^40-\d{5}$/ }).innerText();
  await nav(ada, 'Batch numbers');
  await ada.getByLabel('Part number *').selectOption({ label: `${number} Example batch box` });
  await ada.getByLabel('Production date *').fill('2026-12-24');
  await ada.getByLabel('Quantity *').fill('250');
  await ada.getByRole('button', { name: 'Assign batch number' }).click();
  await ada.getByRole('heading', { name: '20261224-001' }).waitFor();
  await ada.getByLabel('Quantity *').fill('240');
  await ada.getByLabel('Reason for the correction').fill('Counted again');
  await ada.getByRole('button', { name: 'Save' }).click();
  await ada.getByRole('definition').filter({ hasText: /^240$/ }).waitFor();
  await nav(ada, 'Batch numbers');
  await ada.getByRole('row', { name: new RegExp(`20261224-001.*${number}.*240`) }).waitFor();
  await shot(ada, 'batch-numbers');
  await ada.getByRole('link', { name: '20261224-001' }).click();
  await ada.getByLabel('Reason *', { exact: true }).fill('Not produced');
  await ada.getByRole('button', { name: 'Withdraw batch' }).click();
  await ada.getByRole('button', { name: 'Reinstate batch' }).waitFor();
  await shot(ada, 'batch-number');
  expect(errors).toEqual([]);
});

test('Quality changes the approver list and sets a delegation on screen, and each person sees what waits for them', async () => {
  const change = await acceptedChange('A delegate for Quality', 'settings');
  await nav(ada, 'Approvers');
  await choose(ada, 'For which change', 'A delegate for Quality'); await ada.getByRole('button', { name: 'Start a new revision' }).click();
  await ada.getByLabel('Ada Author, Quality').selectOption('delegate');
  await ada.getByRole('button', { name: 'Save draft' }).click(); await ada.getByRole('button', { name: 'Working…' }).waitFor({ state: 'detached' });
  await shot(ada, 'approvers-draft');
  await packageFor(change);
  await choose(ada, 'Draft to release', 'Approver list'); await ada.getByRole('button', { name: 'Add draft' }).click();
  await ada.getByRole('heading', { level: 3, name: /APPROVERS/ }).waitFor();
  await ada.getByRole('button', { name: 'Submit for review' }).click(); await ada.getByText('Waiting for approvals.').waitFor();
  const url = ada.url();
  const waiting = async (page: Page) => { await page.goto(base); return page.locator('#mine').innerText(); };
  expect(await waiting(quinn)).toContain('Approve as Quality');
  expect(await waiting(ada)).not.toContain('A delegate for Quality'); // She wrote it, and is no approver.
  await quinn.locator('#mine').getByRole('link', { name: /^Package/ }).last().waitFor(); await shot(quinn, 'waiting-for-me');
  await sign(quinn, url, 'quinn', 'Approved for Quality');
  await quinn.getByRole('button', { name: 'Release' }).click(); await quinn.getByRole('button', { name: 'Yes, release it' }).click();
  await quinn.locator('h1 .badge.released').waitFor();

  await nav(quinn, 'Approvers');
  await quinn.getByLabel('Approver to stand in for').selectOption({ label: 'Quinn Quality, Quality' });
  await quinn.getByLabel('Delegate', { exact: true }).selectOption({ label: 'Ada Author (Quality)' });
  await quinn.getByLabel('Last day').fill(new Date().toISOString().slice(0, 10));
  await quinn.locator('#delegation-reason').fill('Away this afternoon');
  await quinn.getByRole('button', { name: 'Set delegation' }).click();
  const row = quinn.getByRole('row', { name: /Away this afternoon/ }); await row.waitFor(); await shot(quinn, 'approvers');
  await row.getByText('End', { exact: true }).click(); await row.getByLabel('Reason').fill('Back early'); await row.getByRole('button', { name: 'End delegation' }).click();
  await quinn.getByText('Nobody stands in for an approver now or later.').waitFor();
  expect(errors).toEqual([]);
});

test('an agent prepares a controlled document over MCP, and a person reviews and accepts it on screen', async () => {
  await nav(ada, 'Assignments');
  await ada.getByRole('main').getByRole('link', { name: 'New assignment' }).click();
  await ada.getByLabel('Product *').selectOption({ label: `${product} Example holder` });
  await ada.getByLabel('What should be done *').fill('Draft a baseline risk report document using TPL-001.');
  await ada.getByLabel('Your own first assessment *').fill('Expect one new baseline document draft.');
  await ada.getByLabel('My text contains no personal data.').check();
  await ada.getByRole('button', { name: 'Create assignment' }).click();
  await ada.waitForURL(/\/assignments\/[0-9a-f-]{36}$/);
  const assignmentUrl = ada.url();

  await ada.getByRole('button', { name: 'Make key' }).click();
  const command = await ada.getByText('claude mcp add').innerText();
  await ada.getByText('Connect another MCP client (such as Antigravity)').click();
  await ada.getByText('"serverUrl"').waitFor();
  const [, address, key] = /(http\S+) --header "Authorization: Bearer (\S+)"/.exec(command)!;
  const agent = new Client({ name: 'browser-doc-test', version: '0' });
  await agent.connect(new StreamableHTTPClientTransport(new URL(address!), { authProvider: { token: async () => key! } }));
  try {
    await agent.callTool({ name: 'get_project', arguments: {} });
    const tpl = JSON.parse(((await agent.callTool({ name: 'get_template', arguments: { template: 'TPL-001' } })).content as { text: string }[])[0]!.text) as { record: string };
    const made = await agent.callTool({
      name: 'prepare_document',
      arguments: {
        target: null,
        template: tpl.record,
        title: 'Agent baseline report',
        existingNumber: 'RMR-AI-1',
        sections: { 'Scope of the report': 'Covers **all** parts of [DI-001].' },
        claims: [
          { about: ['template', 'templateRevision'], text: 'Released template', source: tpl.record },
          { about: ['title', 'existingNumber', 'Scope of the report'], text: 'From request', source: 'objective' },
        ],
      },
    });
    expect(made.isError).not.toBe(true);
    await agent.callTool({ name: 'submit_for_review', arguments: { summary: 'Prepared baseline document.' } });
  } finally {
    await agent.close();
  }

  await ada.goto(assignmentUrl);
  await ada.getByRole('link', { name: 'Record 1' }).click();
  await ada.getByRole('heading', { name: /Document, prepared record 1/ }).waitFor();
  await ada.getByText('You can add pictures or preview the PDF in the draft afterwards.').waitFor();
  expect(await ada.getByRole('main').innerText()).not.toContain('section:');
  expect(await ada.getByLabel('Template', { exact: true }).isDisabled()).toBe(true);
  expect(await ada.getByLabel('Template revision', { exact: true }).isDisabled()).toBe(true);
  await shot(ada, 'assignment-prepared-document');

  await ada.getByRole('button', { name: 'Accept' }).click();
  await ada.waitForURL(assignmentUrl);
  await ada.getByRole('cell', { name: 'Accepted' }).waitFor();
  await ada.getByRole('link', { name: 'Record 1' }).click();
  await ada.getByRole('link', { name: 'the new record' }).click();
  await ada.getByRole('heading', { level: 1, name: /Agent baseline report/ }).waitFor();
  await ada.getByRole('link', { name: /prepared record 1/ }).waitFor();
  await ada.goto(assignmentUrl);
  await ada.getByRole('heading', { name: 'Put accepted drafts into a package' }).waitFor();
  await ada.getByRole('button', { name: 'Create baseline package' }).click();
  await ada.waitForURL(/\/packages\/[0-9a-f-]{36}$/);
  await ada.getByText('Agent baseline report').waitFor();
  expect(errors).toEqual([]);
});

test('while malware scanning is off, the screens say so and mark the files', async () => {
  scanningOff(true);
  try {
    await storeUnchecked(); await nav(ada, 'Stored files'); await ada.getByText('Malware scanning is off on this installation.').waitFor(); await ada.getByText('The file is not checked for malware').waitFor();
    const row = ada.getByRole('row', { name: /unchecked\.csv/ }); await row.getByText('Not checked for malware').waitFor(); await shot(ada, 'scanning-off');
  } finally { scanningOff(false); }
  await checkFiles(); await ada.reload(); await ada.getByText('Every file is checked for malware.').waitFor(); expect(await ada.getByText('Not checked for malware').count()).toBe(0);
  expect(errors).toEqual([]);
});

test('the overview warns until the nightly jobs have run and worked', async () => {
  const heading = ada.getByRole('heading', { name: 'Nightly backup and checks' });
  await ada.getByText('Unknown version, not built for an installation').waitFor();
  await nav(ada, 'Overview'); await ada.getByText('They have never run on this installation, so there is no backup.').waitFor();
  await nightly(false); await ada.reload(); await ada.getByText('Backup: storage does not answer').waitFor(); await ada.getByText('Failed in the last run').waitFor(); await shot(ada, 'nightly-failed');
  expect(await ada.getByText('Sealing the audit trail').count()).toBe(0);
  await nightly(true); await ada.reload(); await ada.getByRole('heading', { name: 'Packages in progress' }).waitFor(); expect(await heading.count()).toBe(0);
  expect(errors).toEqual([]);
});

test('a product shows what every market still needs, and evidence of one market is offered for the next', async () => {
  const company = await create(ada, 'Company', 'company', { 'Name': 'Example Devices', 'Address': 'Example Street 1' }); await releaseSetting('Company', company); await ada.reload(); await ada.locator('.user').getByText('Example Devices').waitFor();
  const lists: string[] = [], start = async (market: string) => {
    await nav(ada, 'Market readiness'); await ada.getByRole('heading', { name: 'Market readiness' }).waitFor(); await ada.getByRole('row', { name: new RegExp(`^${market}`) }).last().getByRole('button', { name: 'Start from the proposal' }).click(); await ada.waitForURL(/\/items\//);
    if (!lists.length) { const card = ada.locator('details', { hasText: 'EU-14' }); await card.locator('summary').click(); expect(await card.getByRole('checkbox', { name: 'Class III' }).isChecked()).toBe(true); expect(await card.getByRole('checkbox', { name: 'Class IIa' }).isChecked()).toBe(false); await shot(ada, 'market-requirements'); }
    await ada.getByLabel('Checked against').fill('Invented check for this test'); await save(ada);
    const key = (await ada.getByRole('heading', { level: 1 }).innerText()).split(' ')[0]!; await releaseSetting(`Requirements ${market}`, key); lists.push(key);
  };
  await start('European Union'); await start('United States');
  const mine = () => ada.locator('section', { has: ada.getByRole('heading', { level: 2, name: new RegExp(product) }) });
  await nav(ada, 'Market readiness'); await mine().getByRole('row', { name: /European Union/ }).getByRole('button', { name: 'Start the file' }).click(); await ada.waitForURL(/\/market-files\//);
  const line = (code: string) => ada.locator('details', { hasText: code }), open = (code: string) => line(code).locator('summary').click(), saveAnswers = async () => { await ada.getByRole('button', { name: 'Save answers' }).click(); await saved(ada); };
  await open('EU-01'); await line('EU-01').getByLabel('Does it apply?').selectOption('yes'); await line('EU-01').getByRole('checkbox', { name: new RegExp(product) }).check();
  await open('EU-10'); await line('EU-10').getByLabel('Does it apply?').selectOption('no'); await line('EU-10').getByLabel('How the evidence shows it').fill('The holder has no electrical parts');
  await open('EU-15'); await line('EU-15').getByLabel('Does it apply?').selectOption('yes'); await line('EU-15').getByLabel('Other records').fill('DOC-999'); await ada.getByRole('button', { name: 'Save answers' }).click(); await ada.locator('p[role=alert]', { hasText: 'there is no record DOC-999' }).waitFor();
  await line('EU-15').getByLabel('Other records').fill(''); await saveAnswers(); await ada.getByText('1 shown, 1 do not apply, 1 with a gap').waitFor(); await line('EU-15').getByText('It has no evidence (MKT-4)').waitFor(); await shot(ada, 'market-file');
  await nav(ada, 'Market readiness'); await mine().getByText(/^2 of \d+/).waitFor(); await mine().getByRole('row', { name: /United States/ }).getByRole('button', { name: 'Start the file' }).click(); await ada.waitForURL(/\/market-files\//);
  await open('US-01'); expect(await line('US-01').getByRole('checkbox', { name: new RegExp(product) }).isChecked()).toBe(true); expect(await line('US-01').getByLabel('Does it apply?').inputValue()).toBe('');
  await nav(ada, 'Market readiness'); await ada.getByRole('heading', { name: 'Market readiness' }).waitFor(); await shot(ada, 'markets');
  await mine().getByRole('link', { name: /^MF-/ }).first().click(); await ada.getByRole('link', { name: 'History and approval' }).click(); await ada.getByRole('cell', { name: 'The holder has no electrical parts' }).waitFor(); await shot(ada, 'market-file-record');
  expect(errors).toEqual([]);
});

test('nothing is readable after signing out', async () => {
  await nav(quinn, 'Packages');
  const url = quinn.url();
  await quinn.getByRole('button', { name: 'Sign out' }).click();
  await quinn.getByRole('button', { name: 'Sign in' }).waitFor();
  await quinn.goto(url);
  await quinn.waitForURL(/sign-in/);
  expect(errors).toEqual([]);
});

test('existing records are imported from Excel, and approvers see where each one comes from', async () => {
  const old = await create(ada, 'Products', 'product', { 'Name': 'Old holder' }, { 'European Union': 'Class I, own declaration' });
  const fmea = await create(ada, 'FMEAs', 'FMEA', { 'Name': 'Old FMEA', 'Scope': 'All' }, { 'Product': `${old} Old holder` });
  const send = async (bytes: Uint8Array) => {
    await ada.getByLabel('Excel file').setInputFiles({ name: 'old records.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
    await ada.getByLabel('Product *').selectOption({ label: `${old} Old holder` });
    await ada.getByRole('button', { name: 'Preview' }).click();
  };
  await nav(ada, 'Import');
  const [template] = await Promise.all([ada.waitForEvent('download'), ada.getByRole('main').getByRole('link', { name: 'Download template' }).click()]);
  expect(template.suggestedFilename()).toBe('qms-import-template.xlsx');
  await ada.getByLabel('Eva Engineer').check();
  await send(await importFile({ ...holder('Old FMEA'), 'Hazards': [] })); // An FMEA is named by its number, and the hazard is missing.
  await ada.locator('p[role=alert]', { hasText: 'Correct 2 errors and preview it again.' }).waitFor();
  expect(await ada.getByRole('button', { name: /^Import \d/ }).count()).toBe(0);
  await ada.getByRole('cell', { name: /H1 is not in the sheet "Hazards"/ }).waitFor();
  await shot(ada, 'import-errors');
  const rows = holder(fmea);
  Object.assign(rows['FMEA lines'][0]!, { oldSeverity: 'High', oldOccurrence: 'often' });
  await send(await importFile(rows));
  const preview = ada.getByRole('region', { name: 'Preview' });
  await preview.getByText('No errors. Nothing is stored yet.').waitFor();
  await preview.getByRole('row', { name: new RegExp(`${fmea} Old FMEA`) }).waitFor();
  await preview.getByText('Design inputs, row 2: REQ-7').click();
  await preview.getByText('Source: DHF-1, revision C, Table 1').filter({ visible: true }).waitFor();
  await preview.getByText('Show converted values').click();
  await shot(ada, 'import-preview');
  await ada.getByLabel('Quinn Quality').check(); // Any change needs a new preview.
  expect(await preview.count()).toBe(0);
  await ada.getByLabel('Quinn Quality').uncheck();
  await ada.getByRole('button', { name: 'Preview' }).click();
  await ada.getByRole('button', { name: 'Import 7 records' }).click();
  await ada.getByRole('heading', { name: /IMP-001 old records.xlsx/ }).waitFor();
  expect(await ada.getByRole('main').getByText('Eva Engineer').count()).toBe(1);
  await shot(ada, 'import');

  await nav(ada, 'Design inputs');
  await ada.getByLabel('Find').fill('req-7');
  await ada.getByRole('button', { name: 'Find' }).click();
  await ada.waitForURL(/find=req-7/);
  expect(await ada.getByRole('row').count()).toBe(2);
  await ada.getByRole('cell', { name: 'REQ-7' }).waitFor();

  await nav(ada, 'Packages');
  await ada.getByRole('main').getByRole('link', { name: 'New package' }).click();
  await ada.getByLabel('Title').fill('Old records');
  await ada.getByRole('button', { name: 'Create package' }).click();
  await ada.getByText('Add all drafts of an import').click();
  await ada.getByRole('button', { name: 'Add all' }).click();
  await ada.getByText('Compare with the original:').first().waitFor();
  expect(await ada.getByText('Compare with the original:').count()).toBe(7);
  await ada.getByText('severity "High", occurrence "often", detection "2", RPN "42"').waitFor();
  await ada.getByText('Old severity "High": unresolved').waitFor();
  await shot(ada, 'import-package');

  // The meaning of old text ratings is mapped, and counts once the Risk Owner has approved it.
  await quinn.goto(`${base}/sign-in`); // Signed out in the test before.
  await quinn.getByLabel('Username').fill('quinn');
  await quinn.getByLabel('Password').fill(password('quinn'));
  await quinn.getByRole('button', { name: 'Sign in' }).click();
  await quinn.getByRole('heading', { name: 'Overview' }).waitFor();
  const plan = await riskPlan(`${old} Old holder`);
  await release('Old holder Risk Plan', [old, plan], ['Engineering', 'Risk', 'Quality']);
  const mapping = await create(ada, 'Rating mappings', 'rating mapping', { 'Basis for the mapping': 'Old risk procedure, revision 3' }, { 'FMEA': `${fmea} Old FMEA` });
  await ada.getByLabel('Old severity "High"').selectOption({ label: '3. High' });
  await save(ada);
  await ada.locator('.fact', { hasText: 'Unresolved' }).getByText('Old occurrence "often", 1 line').waitFor();
  await ada.reload();
  expect(await ada.getByLabel('Old severity "High"').locator('option:checked').innerText()).toBe('3. High');
  await shot(ada, 'mapping');
  await release('Rating mapping', [fmea, mapping], ['Engineering', 'Risk', 'Quality']);
  await nav(ada, 'FMEA lines');
  await ada.getByRole('row', { name: /Hold the device/ }).last().getByRole('link').click();
  await ada.getByText('Old severity "High": corresponds to severity 3, High').waitFor();
  expect(await ada.getByLabel('Initial risk: severity of the harm').inputValue()).toBe('');
  await shot(ada, 'old-ratings');
  expect(errors).toEqual([]);
});
