import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { INestApplication } from '@nestjs/common';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, inject, test } from 'vitest';
import { createApp, Services } from '@qms/api';
import { ChromePrinter } from '@qms/documents';
import { chromePath as executablePath, freePort, pdfPages, testDatabase } from '@qms/testing';
import { assignmentTrial, q } from '../../api/test/assignment-trial.ts';
import { startWeb } from './web.ts';

const shots = process.env.SCREENSHOTS, errors: string[] = [], stored = new Map<string, Uint8Array>();
let db: Awaited<ReturnType<typeof testDatabase>>, app: INestApplication, web: ChildProcess, browser: Browser, base: string, t: Awaited<ReturnType<typeof assignmentTrial>>;
beforeAll(async () => {
  db = await testDatabase(inject('postgresUrl'));
  const apiPort = await freePort(), s = new Services(db.app, { put: async (k, b) => { stored.set(k, b); }, get: async (k) => stored.get(k)! }, undefined, new ChromePrinter({ path: executablePath, sandbox: false }), `http://127.0.0.1:${apiPort}/mcp`);
  t = await assignmentTrial(s, db.owner);
  for (const name of ['eva', 'quinn']) await s.accounts.changePassword(name, 'temporary-password', `${name}-own-password`);
  app = await createApp(s, false); await app.listen(apiPort, '127.0.0.1');
  ({ web, base } = await startWeb(apiPort, (text) => errors.push(text)));
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
});
afterAll(async () => { await browser?.close(); web?.kill(); await app?.close(); await db?.close(); });
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }); };
async function signIn(name: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); page.setDefaultTimeout(10_000); pages.push(page);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`); });
  await page.goto(`${base}/sign-in`); await page.getByLabel('Username').fill(name); await page.getByLabel('Password').fill(`${name}-own-password`); await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Overview' }).waitFor();
  return page;
}
/** What a page shows when a step did not work, so that a failure in CI can be understood. */
const pages: Page[] = [];
afterEach(async ({ task }) => { if (task.result?.state === 'fail') for (const p of pages) console.error(p.url(), (await p.locator('main').innerText().catch(() => '')).slice(0, 3000), errors); pages.length = 0; errors.length = 0; });
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click(), press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

test('a person hands a change to an agent, answers it, checks what it prepared and confirms the required activities', async () => {
  const ada = await signIn('ada');
  await nav(ada, 'Assignments'); await ada.getByRole('link', { name: 'New assignment' }).click();
  await ada.getByLabel('Product *').selectOption({ index: 1 }); await ada.getByLabel('What should be done').fill("Change Part A's drawing tolerance from ±0.10 mm to ±0.05 mm."); await ada.getByLabel('Your own first assessment').fill('The drawing and its requirement change. The tube may be harder to insert.'); await ada.getByLabel('My text contains no personal data').check(); await shot(ada, 'new-assignment');
  await press(ada, 'Create assignment'); await ada.getByRole('heading', { name: /Assignment AW-001/ }).waitFor(); const url = ada.url();
  await press(ada, 'Make key'); const [, address, key] = /(http\S+) --header "Authorization: Bearer (\S+)"/.exec(await ada.getByText('claude mcp add').innerText())!; await shot(ada, 'assignment-key');

  const c = new Client({ name: 'browser-test', version: '0' }); await c.connect(new StreamableHTTPClientTransport(new URL(address!), { authProvider: { token: async () => key! } }));
  const use = async (name: string, args: Record<string, unknown> = {}) => { const r = await c.callTool({ name, arguments: args }), body = JSON.parse((r.content as { text: string }[])[0]!.text) as Record<string, unknown>; expect(r.isError ?? false, JSON.stringify(body)).toBe(false); return body; }, from = (about: string[], source: string | null) => ({ about, text: 'Taken from there', source });
  await use('get_project'); await use('get_part', { part: 'PRT-001' }); await use('get_procedure', { procedure: 'QSP-07' });
  await use('create_change_request', { title: 'Tighter slot in Part A', description: 'Slot tolerance of Part A from ±0.10 mm to ±0.05 mm', reason: 'Asked for in the assignment', classification: { settings: 'no', administrative: 'no', major: ['not_sure', 'no'] }, classificationReason: 'Whether it affects safety is open.', affected: [{ record: 'DO-001', changes: true, note: 'Tolerance on the drawing' }, { record: 'DI-001', changes: true, note: 'Limits' }] });
  await use('assess_change', { answers: [{ procedureRevision: t.qsp.revisionId, question: q.use, answer: 'no', reason: 'Only a tolerance' }] }); await use('ask_question', { question: 'What is the next revision of drawing D-100?', reason: 'The design office gives it' });

  await nav(ada, 'Overview'); await ada.getByText('the agent asks something').waitFor(); await ada.goto(url); await ada.getByLabel('What is the next revision').fill('C'); await ada.getByLabel('It contains no personal data').check(); await shot(ada, 'assignment-question'); await press(ada, 'Answer question 1'); await ada.getByText('Answered questions').waitFor();
  await use('prepare_design_input', { target: 'DI-001', statement: 'The slot of Part A is 10.00 mm wide with a tolerance of ±0.05 mm.', otherSource: '', acceptanceCriterion: 'Measured slot width of every sample', lowerLimit: '9.95', upperLimit: '10.05', unit: 'mm', claims: [from(['statement', 'lowerLimit', 'upperLimit'], 'objective')] });
  await use('prepare_design_output', { target: 'DO-001', part: 'PRT-001', title: 'Drawing of Part A', documentNumber: 'D-100', documentRevision: 'C', documentLocation: 'Example drawing store', claims: [from(['documentRevision'], 'answer 1')] });
  await use('create_design_change', { goal: 'Tolerance of the slot from ±0.10 mm to ±0.05 mm', risk: 'RC-001 depends on the slot. A person should judge the force to insert the tube.', tests: 'Measure again', claims: [from(['goal'], 'objective'), from(['risk'], null), from(['tests'], 'DI-001')] });
  await use('submit_for_review', { summary: 'The Change Request, DI-001, D-100 and the Change Plan are prepared.' }); await c.close();

  // The person corrects the request and submits it. Nothing was submitted before.
  await ada.reload(); await ada.getByText('Ready for review', { exact: true }).waitFor(); await shot(ada, 'assignment-review'); await ada.getByRole('link', { name: /^CR-\d+$/ }).first().click(); await ada.getByRole('heading', { name: 'Check and submit' }).waitFor(); const change = ada.url();
  expect(await ada.getByLabel('What changes in DO-001').inputValue()).toBe('Tolerance on the drawing'); await ada.getByLabel('Why *').fill('Tubes slipped in a trial'); for (const question of ['Does it change only settings', 'Does it change only wording', 'Could it affect safety', 'Does it change the intended use']) { const no = ada.getByRole('group', { name: question }).getByLabel('No', { exact: true }); expect(await no.isChecked()).toBe(false); await no.check(); } await ada.getByLabel('Responsible').selectOption({ label: 'Ada Author' }); await ada.getByLabel('Planned completion').fill('2027-03-01'); await shot(ada, 'change-prepared');
  await press(ada, 'Submit'); await ada.getByText('A Quality approver other than you decides').waitFor(); await ada.getByText('2027-03-01').first().waitFor();
  const quinn = await signIn('quinn'); await quinn.goto(change); await quinn.getByLabel('Decision', { exact: true }).selectOption({ label: 'Accept: minor path' }); await press(quinn, 'Record decision'); await quinn.getByText('In progress').first().waitFor();

  // Each prepared record is decided on its own, and the person may change it.
  await ada.goto(url); await ada.getByRole('link', { name: 'Record 1' }).click(); await ada.getByRole('heading', { name: 'Accept into a draft' }).waitFor(); await shot(ada, 'prepared-record'); await ada.getByLabel('Acceptance criterion').fill('Slot width of every sample, measured at 23 °C'); await press(ada, 'Accept');
  await ada.getByRole('heading', { name: 'Design output DO-001, prepared record 2' }).waitFor(); await press(ada, 'Accept'); await ada.getByRole('heading', { name: /Change Plan, prepared record 3/ }).waitFor(); await ada.getByLabel('I checked what the agent stated').check(); await press(ada, 'Accept');
  await ada.getByRole('button', { name: 'Finish review' }).click(); await ada.getByText('Review finished', { exact: true }).first().waitFor(); await ada.getByText('Accepted with changes').waitFor();
  await ada.getByRole('link', { name: 'DI-001' }).first().click(); await ada.getByRole('link', { name: 'AW-001, prepared record 1' }).waitFor(); await shot(ada, 'prepared-record-help');

  // The activities follow from the released procedure. A person answers, decides and confirms.
  await ada.goto(change); await ada.getByRole('link', { name: 'Assessment from the procedures' }).click(); await ada.getByText('a suggestion that a person must check').waitFor(); await ada.getByText('Before it can be confirmed').waitFor(); await shot(ada, 'assessment');
  for (const [question, answer] of [['Does the change affect how the part fits', 'Yes'], ['Is a new or changed manufacturing', 'No'], ['Could the change affect the intended use', 'No']] as const) { const group = ada.getByRole('group', { name: question }); await group.getByLabel(answer, { exact: true }).check(); await group.getByLabel('Reason for').fill('Read the drawing'); }
  await press(ada, 'Save answers'); await ada.getByText('Not answered').first().waitFor({ state: 'detached' });
  await ada.getByLabel('Does it apply?').selectOption('yes'); await ada.getByLabel('Reason *').last().fill('Always done here'); await press(ada, 'Record decision'); await press(ada, 'Confirm assessment'); await ada.getByText('Version 1 confirmed by Ada Author').waitFor(); await shot(ada, 'assessment-confirmed');

  await ada.goto(change); await press(ada, 'Make draft PDF'); const link = ada.getByRole('link', { name: 'Change record' }); await link.waitFor(); await shot(ada, 'change-with-drafts');
  const pdf = await ada.request.get(`${base}${await link.getAttribute('href')}`), pages = (await pdfPages(new Uint8Array(await pdf.body()))).join('\n'); expect(pages).toContain('DRAFT, not approved'); expect(pages).toContain('Tighter slot in Part A');
  expect(errors).toEqual([]);
});

test('Quality writes a procedure with its rules, and an engineer writes a BOM and a design transfer', async () => {
  const quinn = await signIn('quinn'), add = async (page: Page, list: string, one: string) => { await nav(page, list); await page.getByRole('link', { name: `New ${one}` }).click(); };
  await add(quinn, 'Procedures', 'procedure'); await quinn.getByLabel('Number *').fill('QSP-09'); await quinn.getByLabel('Title *').fill('Labels'); await quinn.getByLabel('Purpose and scope').fill('How labels change'); await press(quinn, 'Create draft'); await quinn.waitForURL(/\/items\//);
  await press(quinn, 'Add section'); await quinn.getByLabel('Section number').fill('3'); await quinn.getByLabel('Section title').fill('Check'); await quinn.getByLabel('Section text').fill('Check the label if its text changes.');
  // Reordering with a keyboard keeps the focus on the button, so it can be pressed again.
  await press(quinn, 'Add section'); const up = quinn.getByRole('button', { name: 'Move section 2 up' }); await up.press('Enter'); expect(await up.evaluate((b) => b.matches(':focus'))).toBe(true); await press(quinn, 'Remove section 1');
  await press(quinn, 'Add question'); await quinn.getByLabel('Question text').fill('Does the text of the label change?'); await press(quinn, 'Add activity'); await quinn.getByLabel('What must be done').fill('Check the label'); await quinn.getByLabel('Section that asks for it').selectOption('3');
  await quinn.getByLabel('Rule 1 of activity 1', { exact: true }).selectOption('yes'); await press(quinn, 'Add rule'); await quinn.getByLabel('Rule 2 of activity 1', { exact: true }).selectOption('changes'); await quinn.getByRole('group', { name: 'Kinds for rule 2 of activity 1' }).getByLabel('Design output').check();
  for (const [label, value] of [['Responsible role', 'Quality'], ['Evidence it needs', 'Signed check'], ['Finished when', 'The label is right']] as const) await quinn.getByLabel(label).fill(value);
  await shot(quinn, 'procedure-editor'); await press(quinn, 'Save draft'); await quinn.getByText('Audit trail (2)').waitFor(); expect(await quinn.getByLabel('What must be done').inputValue()).toBe('Check the label'); expect(await quinn.getByLabel('Question for rule 1 of activity 1').inputValue()).toMatch(/^[0-9a-f-]{36}$/);
  expect(await quinn.getByRole('group', { name: 'Kinds for rule 2 of activity 1' }).getByLabel('Design output').isChecked()).toBe(true);
  await nav(quinn, 'Procedures'); await quinn.getByRole('link', { name: 'QP-001' }).click(); await quinn.getByText('Assess and repeat verification').first().waitFor(); await quinn.getByText('if a design input or design output changes').first().waitFor(); await shot(quinn, 'procedure');

  const eva = await signIn('eva');
  await add(eva, 'BOMs', 'BOM'); await eva.getByLabel('Product *').selectOption({ index: 1 }); await eva.getByLabel('Name *').fill('Spare parts'); await eva.getByLabel('Part 1', { exact: true }).selectOption({ label: 'PRT-002 B-200' }); await eva.getByLabel('Quantity 1').fill('2,5'); await eva.getByLabel('Unit 1').fill('pcs'); await press(eva, 'Create draft'); await eva.waitForURL(/\/items\//); expect(await eva.getByLabel('Quantity 1').inputValue()).toBe('2.5'); await shot(eva, 'bom');
  await add(eva, 'Design transfers', 'design transfer'); await eva.getByLabel('Product *').selectOption({ index: 1 }); await eva.getByLabel('Title *').fill('Part B'); await eva.getByLabel('Readiness').fill('Process checked'); await press(eva, 'Create draft'); await eva.waitForURL(/\/items\//); await eva.getByRole('heading', { name: /^DT-001/ }).waitFor();
  expect(errors).toEqual([]);
});
