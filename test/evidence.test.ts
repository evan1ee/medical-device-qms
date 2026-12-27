import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { workPermissions, WorkRoles } from '@qms/access';
import { Design, DesignReviews, type DesignInput, type ReviewEntries } from '@qms/design';
import { EvidenceFiles, FileBlocks, FileChecks, FileIntake, type Actor, type FileStore, type Scanning, type Tx } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { RiskManagement, type FmeaLine } from '@qms/risk';
import { eicar, testScanner } from '@qms/testing';
import { Verification, type DeviationEntries, type Entry, type TestEntries } from '@qms/verification';
import { examplePlan } from '../packages/contexts/risk/test/example-plan.ts';
import { createWorld, type World } from './support.ts';

let w: World, product: ProductDefinition, design: Design, verification: Verification, risk: RiskManagement, reviews: DesignReviews;
let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  w = await createWorld();
  product = new ProductDefinition(w.items); design = new Design(w.items, w.trace); risk = new RiskManagement(w.items, w.trace, w.evidence); reviews = new DesignReviews(w.items, w.records, w.packages, w.approvers);
  verification = new Verification({ items: w.items, trace: w.trace, records: w.records, evidence: w.evidence, policy: w.approvers, requirements: (db, type, id) => design.requirement(db, type, id), mayTest: async () => notYet });
});
beforeEach(async () => { s = await setup(); });
afterAll(() => w?.db.close());

const run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = w.who.author) => w.uow.run(actor, work);
const read: World['uow']['read'] = (work) => w.uow.read(work);
const link = (type: string, from: string, to: string) => run((tx) => w.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'checked' }));
const latest = (recordId: string) => read((db) => w.records.latest(db, recordId));
const sign = async (recordId: string, actor: Actor) => { const v = await latest(recordId); await run((tx) => w.records.sign(tx, { versionId: v.id, contentHash: v.contentHash, confirmation: 'x' }), actor); };

/** What the Change context answers. Its own rule is tested in change.test.ts. */
let notYet: string | null = null;
async function setup() {
  const p = await run((tx) => product.products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] })), productItemId = p.itemId;
  const need: DesignInput = { productItemId, statement: 'Stays attached', otherSource: 'Standard', acceptanceCriterion: 'Holding force', lowerLimit: '25', upperLimit: null, unit: 'N' };
  const input = await run((tx) => design.inputs.create(tx, need));
  const output = await run((tx) => design.outputs.create(tx, { productItemId, partItemId: null, title: 'Clip', documentNumber: 'D-1', documentRevision: 'A', documentLocation: 'Folder' }));
  const r = await run((tx) => reviews.create(tx, { productItemId, title: 'First review', heldOn: '2026-03-01', scope: 'All', reviewedRevisionIds: [input.revisionId, output.revisionId], participants: [{ userId: w.who.eng.id, role: '' }], guests: '', decisions: 'Go on', actions: [], fileIds: [] }));
  await sign(r.recordId, w.who.eng);
  await w.releaseAll(await w.pack([p.revisionId, input.revisionId, output.revisionId]));
  const protocol = await run((tx) => verification.protocols.create(tx, { productItemId, title: 'Pull test', purpose: 'verification', method: 'Pull', sampleSize: 2, sampleRationale: 'Example' }));
  const checks = await link('checks', protocol.revisionId, input.revisionId);
  await w.releaseAll(await w.pack([protocol.revisionId]));
  return { productItemId, need, input, output, protocol, checks };
}
const entries = (values: Partial<Entry>[] = [{}, {}], over: Partial<TestEntries> = {}): TestEntries => ({
  testedOn: '2026-03-02', samples: 'Lot 1, samples 1 and 2', equipment: [{ name: 'Gauge 7', calibrationDue: '2026-12-31', note: '' }], notes: '', fileIds: [],
  results: values.map((v, i) => ({ sample: String(i + 1), entries: [{ value: '30', observation: '', result: 'pass', ...v }] })), ...over });
const start = (tester: Actor = w.who.author) => run((tx) => verification.startTest(tx, { protocolItemId: s.protocol.itemId, outputRevisionId: s.output.revisionId }), tester);
const record = async (recordId: string, e: TestEntries, tester: Actor = w.who.author, reason?: string) => { const v = await latest(recordId); await run((tx) => verification.recordTest(tx, v.id, e, v.contentHash, reason), tester); };
const fail: Partial<Entry>[] = [{}, { value: '12', result: 'fail' }];
async function finished(e = entries(), tester: Actor = w.who.author) { const t = await start(tester); await record(t.recordId, e, tester); await sign(t.recordId, tester); return t; }
const submit = (...recordIds: string[]) => run((tx) => w.evidence.submit(tx, { title: 'Tests', recordIds }));
const approve = async (setId: string, actor: Actor, approvalFunction: string) => { const { manifestHash } = await read((db) => w.evidence.set(db, setId)); await run((tx) => w.evidence.approve(tx, { setId, manifestHash, approvalFunction, confirmation: 'x' }), actor); };
const approveAll = async (...recordIds: string[]) => { const id = await submit(...recordIds); await approve(id, w.who.eng, 'engineering'); await approve(id, w.who.qual, 'quality'); return id; };
const isApproved = (id: string) => read((db) => w.evidence.approved(db, id));
const deviation = async (testId: string, over: Partial<DeviationEntries> = {}) => run((tx) => verification.openDeviation(tx, { testId, description: 'Clip broke', assessment: 'Wrong setup', disposition: 'retest', fileIds: [], ...over }));

describe('tests', () => {
  test('TST-1: a test starts only from a released protocol that fits the current requirement', async () => {
    const draft = await run((tx) => verification.protocols.create(tx, { productItemId: s.productItemId, title: 'Other', purpose: 'verification', method: 'x', sampleSize: 1, sampleRationale: 'x' }));
    await expect(run((tx) => verification.startTest(tx, { protocolItemId: draft.itemId, outputRevisionId: s.output.revisionId }))).rejects.toMatchObject({ rule: 'TST-1' });
    // A protocol assessed in advance against a draft requirement tests exactly that draft.
    const next = await w.revise(s.input.itemId);
    await w.assess(s.checks, next);
    const t = await start();
    expect((await read((db) => w.records.history(db, t.recordId))).versions[0]!.content).toMatchObject({ checks: [{ revisionId: next }] });
  });
  test('TST-1: a protocol outdated by a released requirement cannot be used', async () => {
    const next = await w.revise(s.input.itemId);
    await run(async (tx) => design.inputs.edit(tx, next, { ...s.need, lowerLimit: '28' }, (await w.items.revision(tx.db, next)).contentHash));
    await w.assess(s.checks, next);
    await run(async (tx) => design.inputs.edit(tx, next, { ...s.need, lowerLimit: '29' }, (await w.items.revision(tx.db, next)).contentHash));
    await expect(start()).rejects.toMatchObject({ rule: 'TST-1' });
  });
  test('TST-2: the test keeps the exact protocol, requirement, item, equipment and files', async () => {
    const t = await finished(), content = (await read((db) => w.records.history(db, t.recordId))).versions[0]!.content;
    expect(content).toMatchObject({ protocolRevisionId: s.protocol.revisionId, outputRevisionId: s.output.revisionId, checks: [{ key: s.input.key, lower: '25', unit: 'N' }], equipment: [{ name: 'Gauge 7' }], fileIds: [] });
    await expect(record((await start()).recordId, entries(undefined, { fileIds: [randomUUID()] }))).rejects.toThrow(/does not exist/);
    const other = await start();
    await expect(sign(other.recordId, w.who.author)).rejects.toThrow(/result is missing/);
  });
  test('CHG-8: no test starts while the change waits for Gate 1', async () => {
    notYet = 'DO-001 waits for Gate 1';
    try { await expect(start()).rejects.toMatchObject({ rule: 'CHG-8', message: notYet }); } finally { notYet = null; }
  });
  test('CHG-9: the impact search finds the protocol that was used to test an item, although they are not linked', async () => {
    const near = async () => (await read((db) => w.trace.neighbors(db, s.output.itemId))).map((n) => [n.item.id, n.relation]);
    expect(await near()).not.toContainEqual([s.protocol.itemId, 'was used to test']);
    await start();
    expect(await near()).toContainEqual([s.protocol.itemId, 'was used to test']);
    expect((await near()).map(([id]) => id)).not.toContain(s.productItemId);
  });
  test('TST-4: a pass outside the limit cannot be recorded', async () => {
    await expect(record((await start()).recordId, entries([{ value: '24.99' }, {}]))).rejects.toMatchObject({ rule: 'TST-4' });
  });
  test('only the tester records, signs and corrects a test', async () => {
    const t = await start();
    await expect(record(t.recordId, entries(), w.who.writer)).rejects.toMatchObject({ kind: 'forbidden' });
    await record(t.recordId, entries());
    await expect(sign(t.recordId, w.who.writer)).rejects.toMatchObject({ kind: 'forbidden' });
    await sign(t.recordId, w.who.author);
    await expect(run((tx) => w.records.correct(tx, t.recordId, 'typo'), w.who.writer)).rejects.toMatchObject({ kind: 'forbidden' });
  });
});

describe('TST-3: a failure stays visible until a closed deviation and a retest resolve it', () => {
  test('IND-9: whoever wrote in a test or its deviation worked on what was tested', async () => {
    const t = await start(w.who.third); await record(t.recordId, entries(fail), w.who.third); await sign(t.recordId, w.who.third);
    expect(await read((db) => w.evidence.workersOn(db, [s.output.revisionId]))).toEqual([w.who.third.id]);
    await run((tx) => verification.openDeviation(tx, { testId: t.recordId, description: 'Clip broke', assessment: 'Wrong setup', disposition: 'retest', fileIds: [] }), w.who.writer);
    expect((await read((db) => w.evidence.workersOn(db, [s.output.revisionId]))).sort()).toEqual([w.who.third.id, w.who.writer.id].sort());
  });
  test('ACC-7: somebody who is no longer a tester neither signs nor corrects their test', async () => {
    const roles = new WorkRoles(w.approvers), t = await start(w.who.third), signed = await finished(entries(), w.who.third); await record(t.recordId, entries(), w.who.third);
    await run((tx) => roles.end(tx, w.who.third.id, 'tester', 'test'), w.who.qual);
    try {
      await expect(sign(t.recordId, w.who.third)).rejects.toMatchObject({ rule: 'ACC-7', kind: 'forbidden' }); await expect(record(t.recordId, entries(fail), w.who.third)).rejects.toMatchObject({ rule: 'ACC-7' }); await expect(start(w.who.third)).rejects.toMatchObject({ rule: 'ACC-7' });
      await expect(run((tx) => w.records.correct(tx, signed.recordId, 'typo'), w.who.third)).rejects.toMatchObject({ rule: 'ACC-7' });
    } finally { await run((tx) => roles.give(tx, w.who.third.id, 'tester', 'test'), w.who.qual); }
    await sign(t.recordId, w.who.third);
  });
  test('changing a recorded failure before signing needs a reason, and approvers see it', async () => {
    const t = await start();
    await record(t.recordId, entries(fail));
    await expect(record(t.recordId, entries())).rejects.toMatchObject({ rule: 'TST-3' });
    await expect(run((tx) => w.records.cancel(tx, t.recordId, 'not needed'))).rejects.toMatchObject({ rule: 'TST-3' });
    await record(t.recordId, entries(), w.who.author, 'Read the wrong line');
    expect((await read((db) => w.records.history(db, t.recordId))).versions[0]!.content).toMatchObject({ changedFailures: [expect.stringMatching(/fail changed to pass\. Reason: Read the wrong line/)] });
  });
  test('a signed failure cannot be corrected into a pass', async () => {
    const t = await finished(entries(fail));
    await run((tx) => w.records.correct(tx, t.recordId, 'typo'));
    await expect(record(t.recordId, entries(), w.who.author, 'typo')).rejects.toMatchObject({ rule: 'TST-3' });
  });
  test('the whole path: failure, deviation, independent closure, retest', async () => {
    const t = await finished(entries(fail), w.who.qual); // The Quality approver ran this test.
    await expect(submit(t.recordId)).rejects.toThrow(/needs a closed deviation \(TST-3\)/);
    await expect(start()).rejects.toMatchObject({ rule: 'TST-3' });
    const d = await deviation(t.recordId);
    await expect(start()).rejects.toMatchObject({ rule: 'TST-3' });
    await expect(sign(d.recordId, w.who.qual)).rejects.toMatchObject({ rule: 'TST-3' });
    await expect(sign(d.recordId, w.who.eng)).rejects.toThrow(/only a Quality approver/);
    await run((tx) => w.approvers.delegate(tx, { approvalFunction: 'quality', fromUserId: w.who.qual.id, toUserId: w.who.third.id, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 60_000), reason: 'absent' }), w.who.qual);
    await sign(d.recordId, w.who.third);
    expect((await read((db) => w.records.history(db, d.recordId))).versions[0]!.signatures[0]).toMatchObject({ meaning: 'closed', actingForName: w.who.qual.name });
    const again = await finished();
    expect((await read((db) => w.records.history(db, again.recordId))).versions[0]!.content).toMatchObject({ retestOfId: t.recordId });
    await expect(run((tx) => verification.openDeviation(tx, { testId: d.recordId, description: 'x', assessment: 'x', disposition: 'retest', fileIds: [] }))).rejects.toThrow(/not a test/);
  });
  test('CHG-12: a change finds every test made with its records, failures and retests alike, and content edited since', async () => {
    const of = async (id: string) => (await read((db) => w.evidence.madeWith(db, [s.output.revisionId]))).find((t) => t.recordId === id);
    const t = await finished(entries(fail)); expect(await of(t.recordId)).toMatchObject({ approved: false, limits: ['it failed'], replaced: false, madeWith: [{ revisionId: s.output.revisionId }] });
    const d = await deviation(t.recordId); await sign(d.recordId, w.who.qual); await approveAll(t.recordId);
    expect(await of(t.recordId)).toMatchObject({ approved: true, limits: ['it failed'], replaced: false }); // Approving the record does not make the failure go away.
    const open = await start(); expect((await of(t.recordId))!.replaced).toBe(false); await record(open.recordId, entries()); await sign(open.recordId, w.who.author);
    expect((await of(t.recordId))!.replaced).toBe(true); expect(await of(open.recordId)).toMatchObject({ approved: false, limits: [] });
    expect((await read((db) => w.evidence.madeWith(db, [s.protocol.revisionId]))).map((x) => x.recordId)).toEqual(expect.arrayContaining([t.recordId, open.recordId]));
    expect(await read((db) => w.evidence.madeWith(db, [randomUUID()]))).toEqual([]);
  });
  test('a failed test cannot support a conclusion, even when its record is approved', async () => {
    const t = await finished(entries(fail)); const d = await deviation(t.recordId); await sign(d.recordId, w.who.qual);
    await approveAll(t.recordId);
    const c = await run((tx) => risk.createConclusion(tx, { aspect: 'effective', result: 'yes', rationale: 'x', fileIds: [] }));
    await expect(run(async (tx) => w.evidence.rely(tx, { dependentRevisionId: c.revisionId, recordId: t.recordId, evidenceHash: await w.evidence.evidenceHash(tx.db, t.recordId), rationale: 'x' }))).rejects.toMatchObject({ rule: 'TST-3' });
  });
});

test('equipment out of calibration needs a deviation before approval', async () => {
  const t = await finished(entries(undefined, { equipment: [{ name: 'Gauge 7', calibrationDue: '2026-03-01', note: '' }] }));
  await expect(submit(t.recordId)).rejects.toThrow(/calibration/);
  await sign((await deviation(t.recordId, { disposition: 'results_valid', assessment: 'Checked afterwards, within tolerance' })).recordId, w.who.qual);
  await approveAll(t.recordId);
  expect(await isApproved(t.recordId)).toBe(true);
});

describe('approval of evidence', () => {
  test('IND-3: a tester approves only next to someone who did not run the test; IND-4: never alone', async () => {
    const own = await finished(entries(), w.who.eng), id = await submit(own.recordId);
    await approve(id, w.who.eng, 'engineering');
    expect(await isApproved(own.recordId)).toBe(false);
    await approve(id, w.who.qual, 'quality');
    expect(await isApproved(own.recordId)).toBe(true);
    const both = [await finished(entries(), w.who.eng), await finished(entries(), w.who.qual)], set = await submit(...both.map((t) => t.recordId));
    await approve(set, w.who.eng, 'engineering');
    await expect(approve(set, w.who.qual, 'quality')).rejects.toThrow(/IND-3/);
  });
  test('SIG-1, SIG-2: the signature covers what was shown, and a change while waiting stops it', async () => {
    const t = await finished(), id = await submit(t.recordId);
    await expect(run((tx) => w.evidence.approve(tx, { setId: id, manifestHash: 'v1:other', approvalFunction: 'quality', confirmation: 'x' }), w.who.qual)).rejects.toMatchObject({ rule: 'SIG-1' });
    await run((tx) => w.records.correct(tx, t.recordId, 'typo'));
    await expect(approve(id, w.who.qual, 'quality')).rejects.toMatchObject({ rule: 'SIG-2' });
    await run((tx) => w.evidence.returnSet(tx, id, 'corrected'));
    await sign(t.recordId, w.who.author);
    await approveAll(t.recordId);
  });
  test('the database refuses approval by one person and changes to signed records', async () => {
    const t = await finished(), id = await submit(t.recordId);
    await approve(id, w.who.qual, 'quality');
    await expect(w.db.owner.query(`update kernel.evidence_sets set status = 'approved' where id = $1`, [id])).rejects.toThrow(/IND-4/);
    await expect(w.db.owner.query(`update verification.tests set notes = 'x' where version_id = $1`, [t.versionId])).rejects.toThrow(/REL-5/);
    await expect(w.db.owner.query(`delete from kernel.records where id = $1`, [t.recordId])).rejects.toThrow(/REL-5/);
    const open = await start();
    await expect(w.db.owner.query(`update kernel.record_versions set status = 'complete', completed_at = now() where id = $1`, [open.versionId])).rejects.toThrow(/SIG-1/);
    await expect(w.db.app.query(`update verification.tests set notes = 'x' where version_id = $1`, [open.versionId])).rejects.toThrow(/AUD-1/);
  });
});

describe('risk conclusions', () => {
  const productRisk = async () => {
    const plan = await run((tx) => risk.createPlan(tx, examplePlan(s.productItemId)));
    await w.releaseAll(await w.pack([plan.revisionId]));
    const hazard = await run((tx) => risk.hazards.create(tx, { productItemId: s.productItemId, name: 'Falling', description: '', applicability: 'applies', rationale: '' }));
    const fmea = await run((tx) => risk.fmeas.create(tx, { productItemId: s.productItemId, name: 'Holder', type: 'design', scope: 'Clip' }));
    const control = await run((tx) => risk.controls.create(tx, { productItemId: s.productItemId, description: 'Second clip', type: 'design', newHazards: 'none', newHazardsAssessment: 'Same material' }));
    const content: FmeaLine = { fmeaItemId: fmea.itemId, hazardItemId: hazard.itemId, functionOrStep: 'Hold', triggerType: 'failure', trigger: 'Breaks', cause: 'Overload', hazardousSituation: 'Falls', harm: 'Bruise', classification: 'safety', classificationRationale: '', initialSeverity: 4, initialSituation: 4, initialHarm: 4, residualSeverity: 4, residualSituation: 1, residualHarm: 2, furtherReduction: 'No', benefitRisk: '' };
    const line = await run((tx) => risk.lines.create(tx, content));
    await link('evaluated_under', line.revisionId, plan.revisionId); await link('reduced_by', line.revisionId, control.revisionId);
    await w.releaseAll(await w.pack([hazard.revisionId, fmea.revisionId, control.revisionId, line.revisionId]));
    return { plan, hazard, fmea, control, line };
  };
  const rely = (revisionId: string, recordId: string) => run(async (tx) => w.evidence.rely(tx, { dependentRevisionId: revisionId, recordId, evidenceHash: await w.evidence.evidenceHash(tx.db, recordId), rationale: 'Shows the force' }));
  const conclude = async (aspect: 'implemented' | 'effective', control: string, testId: string) => {
    const c = await run((tx) => risk.createConclusion(tx, { aspect, result: 'yes', rationale: 'Shown', fileIds: [] }));
    await link('concludes_on', c.revisionId, control); await rely(c.revisionId, testId);
    return c;
  };

  test('RSK-2, RSK-4, RSK-6: the overall evaluation waits for proven controls and for a person', async () => {
    const r = await productRisk(), t = await finished();
    const evaluation = await run((tx) => risk.createEvaluation(tx, { productItemId: s.productItemId, result: '', rationale: '' }));
    const problems = async () => (await read((db) => risk.evaluations.releaseProblems(db, evaluation.revisionId))).join('; ');
    expect(await problems()).toMatch(/RSK-6.*no valid conclusion that it is implemented.*effective/s);
    await expect(conclude('effective', r.control.revisionId, t.recordId)).rejects.toThrow(/not approved as evidence/);
    await approveAll(t.recordId);
    const drafts = await run((tx) => tx.db.execute<{ id: string }>(`select r.id from kernel.item_revisions r join kernel.items i on i.id = r.item_id where i.type = 'risk.control_conclusion' and r.status = 'draft'` as never));
    for (const d of drafts.rows) await run((tx) => w.items.discard(tx, d.id, 'test'));
    const both = [await conclude('implemented', r.control.revisionId, t.recordId), await conclude('effective', r.control.revisionId, t.recordId)];
    const twice = await conclude('effective', r.control.revisionId, t.recordId);
    expect((await read((db) => risk.conclusions.releaseProblems(db, twice.revisionId))).join()).toMatch(/already concludes/);
    await run((tx) => w.items.discard(tx, twice.revisionId, 'test'));
    const pack = await w.pack(both.map((c) => c.revisionId));
    expect((await w.view(pack)).requiredApprovals).toEqual(['engineering', 'quality', 'risk']);
    await w.releaseAll(pack);

    await run(async (tx) => risk.evaluations.edit(tx, evaluation.revisionId, { productItemId: s.productItemId, result: 'acceptable', rationale: 'Benefits outweigh' }, (await w.items.revision(tx.db, evaluation.revisionId)).contentHash));
    expect(await problems()).toMatch(/consider all current risks again/);
    expect(await run((tx) => risk.consider(tx, evaluation.revisionId, 'Read them all'))).toBe(5);
    expect(await problems()).toBe('');
    await w.releaseAll(await w.pack([evaluation.revisionId]));

    // A later change to a line cannot be released before the evaluation is looked at again (TRC-5).
    const next = await w.revise(r.line.itemId);
    await run(async (tx) => { const c = await risk.lines.load(tx.db, next); await risk.lines.edit(tx, next, { ...c, harm: 'Cut' }, (await w.items.revision(tx.db, next)).contentHash); });
    await expect(w.submit(await w.pack([next], 'change', { path: 'minor', changeRequestRef: 'CR-1' }))).rejects.toThrow(/RE-\d+ depends on .* \(TRC-5\)/);
  });

  test('RSK-8: after the overall evaluation, new hazards and safety lines are released only with an updated one', async () => {
    const r = await productRisk(), t = await finished();
    await approveAll(t.recordId);
    await w.releaseAll(await w.pack([(await conclude('implemented', r.control.revisionId, t.recordId)).revisionId, (await conclude('effective', r.control.revisionId, t.recordId)).revisionId]));
    const evaluation = await run((tx) => risk.createEvaluation(tx, { productItemId: s.productItemId, result: 'acceptable', rationale: 'Benefits outweigh' }));
    await run((tx) => risk.consider(tx, evaluation.revisionId, 'Read them all'));
    await w.releaseAll(await w.pack([evaluation.revisionId]));

    const hazard = await run((tx) => risk.hazards.create(tx, { productItemId: s.productItemId, name: 'Heat', description: '', applicability: 'not_applicable', rationale: 'No energy source' }));
    const old = await read((db) => risk.lines.load(db, r.line.revisionId)), line = await run((tx) => risk.lines.create(tx, { ...old, trigger: 'Slips' }));
    for (const id of [hazard.revisionId, line.revisionId]) expect((await w.view(await w.pack([id]))).problems.join()).toMatch(/RSK-8/);
    await run(async (tx) => { for (const i of [hazard, line]) await w.packages.cancel(tx, (await w.items.item(tx.db, i.itemId)).heldByPackageId!, 'test'); await w.items.discard(tx, line.revisionId, 'test'); });

    const next = await w.revise(evaluation.itemId), pack = await w.pack([hazard.revisionId, next], 'change', { path: 'minor', changeRequestRef: 'CR-1' });
    expect((await w.view(pack)).problems.join()).toMatch(/consider all current risks again/);
    await run((tx) => risk.consider(tx, next, 'Read the new hazard too'));
    await w.releaseAll(pack);
    expect(await w.status(hazard.revisionId)).toBe('released');
  });
  test('RSK-6: a considered hazard can be withdrawn together with an updated evaluation', async () => {
    const r = await productRisk(), t = await finished();
    await approveAll(t.recordId);
    await w.releaseAll(await w.pack([(await conclude('implemented', r.control.revisionId, t.recordId)).revisionId, (await conclude('effective', r.control.revisionId, t.recordId)).revisionId]));
    const spare = await run((tx) => risk.hazards.create(tx, { productItemId: s.productItemId, name: 'Heat', description: '', applicability: 'not_applicable', rationale: 'No energy source' }));
    const evaluation = await run((tx) => risk.createEvaluation(tx, { productItemId: s.productItemId, result: 'acceptable', rationale: 'Benefits outweigh' })), first = await w.pack([spare.revisionId, evaluation.revisionId]);
    await run((tx) => risk.consider(tx, evaluation.revisionId, 'Read them all'));
    await w.releaseAll(first);
    const next = await w.revise(evaluation.itemId), pack = await w.pack([next], 'change', { path: 'major', changeRequestRef: 'CR-1' });
    await run((tx) => w.packages.addWithdrawal(tx, pack, spare.itemId, 'Not a hazard of this product'));
    await run((tx) => risk.consider(tx, next, 'Read the remaining ones'));
    expect((await w.view(pack)).problems.filter((p) => !p.includes('approval is missing'))).toEqual([]);
    await w.releaseAll(pack);
    expect(await w.status(spare.revisionId)).toBe('withdrawn');
  });
  test('REL-5: a correction keeps the original and makes the conclusions that rely on it suspect', async () => {
    const r = await productRisk(), t = await finished();
    await approveAll(t.recordId);
    const c = await conclude('effective', r.control.revisionId, t.recordId);
    const state = async () => (await read((db) => w.evidence.links(db, { dependentRevisionIds: [c.revisionId] })))[0]!;
    expect((await state()).state).toBe('current');
    await expect(run((tx) => w.records.correct(tx, t.recordId, ' '))).rejects.toMatchObject({ rule: 'REL-5' });
    await run((tx) => w.records.correct(tx, t.recordId, 'Wrong lot number'));
    await record(t.recordId, entries(undefined, { samples: 'Lot 2' }));
    await sign(t.recordId, w.who.author);
    expect(await state()).toMatchObject({ state: 'suspect' });
    await expect(w.submit(await w.pack([c.revisionId]))).rejects.toThrow(/REL-5/);
    const versions = (await read((db) => w.records.history(db, t.recordId))).versions;
    expect(versions.map((v) => (v.content as { samples: string }).samples)).toEqual(['Lot 2', 'Lot 1, samples 1 and 2']);
    await approveAll(t.recordId);
    expect(await state()).toMatchObject({ state: 'suspect', reasons: ['it changed after it was last assessed'] });
    await run(async (tx) => w.evidence.assess(tx, { linkId: (await w.evidence.links(tx.db, { dependentRevisionIds: [c.revisionId] }))[0]!.id, evidenceHash: await w.evidence.evidenceHash(tx.db, t.recordId), rationale: 'Same result' }));
    expect((await state()).state).toBe('current');
    // A later deviation or failure also counts, although the test itself did not change.
    const d = await deviation(t.recordId, { disposition: 'results_valid' });
    expect(await state()).toMatchObject({ state: 'suspect' });
    await sign(d.recordId, w.who.qual);
    expect(await isApproved(t.recordId)).toBe(false);
  });
  test('REL-5: a later failure of the same test makes the conclusion suspect', async () => {
    const r = await productRisk(), t = await finished();
    await approveAll(t.recordId);
    const c = await conclude('effective', r.control.revisionId, t.recordId);
    await finished(entries(fail));
    expect((await read((db) => w.evidence.links(db, { dependentRevisionIds: [c.revisionId] })))[0]).toMatchObject({ state: 'suspect', reasons: [expect.stringMatching(/failed later/)] });
  });
});

describe('design reviews', () => {
  const review = (participants: Actor[], reviewed: string[], over: Partial<ReviewEntries> = {}): ReviewEntries => ({
    productItemId: s.productItemId, title: 'Review 1', heldOn: '2026-03-02', scope: 'Clip', reviewedRevisionIds: reviewed, participants: participants.map((p) => ({ userId: (p as { id: string }).id, role: 'Reviewer' })), guests: '', decisions: 'Go on', actions: [], fileIds: [], ...over });
  const create = (e: ReviewEntries) => run((tx) => reviews.create(tx, e));

  test('every participant signs, and one of them wrote none of the reviewed records', async () => {
    const alone = await create(review([w.who.author], [s.input.revisionId]));
    await expect(sign(alone.recordId, w.who.author)).rejects.toThrow(/must not have written/);
    const r = await create(review([w.who.author, w.who.eng], [s.input.revisionId]));
    await expect(sign(r.recordId, w.who.qual)).rejects.toMatchObject({ kind: 'forbidden' });
    await sign(r.recordId, w.who.author);
    expect((await latest(r.recordId)).status).toBe('open');
    // An edit after the first signature stops it from counting (SIG-2).
    const v = await latest(r.recordId);
    await run((tx) => reviews.edit(tx, v.id, review([w.who.author, w.who.eng], [s.input.revisionId], { decisions: 'Changed' }), v.contentHash));
    await sign(r.recordId, w.who.eng);
    expect((await latest(r.recordId)).status).toBe('open');
    await sign(r.recordId, w.who.author);
    expect((await latest(r.recordId)).status).toBe('complete');
  });
  test('only open blocking actions hold back the reviewed records', async () => {
    const next = await w.revise(s.output.itemId), action = (blocking: boolean) => ({ id: null, text: blocking ? 'Add radius' : 'Tidy title', ownerId: w.who.author.id, dueOn: null, blocking });
    const e = review([w.who.eng], [next], { actions: [action(true), action(false)] }), r = await create(e);
    await sign(r.recordId, w.who.eng);
    const id = await w.pack([next], 'change', { path: 'minor', changeRequestRef: 'CR-1' });
    await expect(w.submit(id)).rejects.toThrow(/open blocking action: Add radius/);
    // An unsigned correction cannot remove the block.
    await run((tx) => w.records.correct(tx, r.recordId, 'typo'));
    const v = await latest(r.recordId);
    await run((tx) => reviews.edit(tx, v.id, { ...e, actions: [] }, v.contentHash));
    await expect(w.submit(id)).rejects.toThrow(/open blocking action/);
    const [blocking] = (await read((db) => reviews.actions(db))).filter((a) => a.reviewId === r.recordId && a.blocking);
    const close = (id: string, actor: Actor) => run((tx) => reviews.closeAction(tx, r.recordId, id, 'Radius added'), actor);
    await expect(close(blocking!.id, w.who.author)).rejects.toThrow(/owner cannot/);
    await expect(close(blocking!.id, w.who.writer)).rejects.toThrow(/only an Engineering or Quality approver/);
    await close(blocking!.id, w.who.eng);
    expect((await w.view(id)).problems.join()).not.toMatch(/blocking/);
  });
  test('DES-2: a baseline or major change releases only reviewed design content', async () => {
    const next = await w.revise(s.output.itemId), edit = (title: string) => run(async (tx) => design.outputs.edit(tx, next, { ...(await design.outputs.load(tx.db, next)), title }, (await w.items.revision(tx.db, next)).contentHash));
    const minor = await w.pack([next], 'change', { path: 'minor', changeRequestRef: 'CR-1' });
    expect((await w.view(minor)).problems.join()).not.toMatch(/DES-2/);
    await run((tx) => w.packages.cancel(tx, minor, 'test'));
    const major = await w.pack([next], 'change', { path: 'major', changeRequestRef: 'CR-1' }), problems = async () => (await w.view(major)).problems.join();
    expect(await problems()).toMatch(/needs a signed design review \(DES-2\)/); // The review of revision A does not count for B.
    const r = await create(review([w.who.author, w.who.eng], [next]));
    await sign(r.recordId, w.who.author);
    expect(await problems()).toMatch(/needs a signed design review/);
    await sign(r.recordId, w.who.eng);
    expect(await problems()).not.toMatch(/DES-2/);

    await edit('Clip with radius');
    expect(await problems()).toMatch(/changed after design review/);
    const confirm = async (actor: Actor, contentHash?: string) => { const hash = contentHash ?? (await read((db) => w.items.revision(db, next))).contentHash; await run((tx) => reviews.confirmChange(tx, { reviewId: r.recordId, revisionId: next, contentHash: hash, rationale: 'Adds the agreed radius' }), actor); };
    await expect(confirm(w.who.author)).rejects.toMatchObject({ rule: 'DES-2', kind: 'forbidden' });
    await expect(confirm(w.who.qual)).rejects.toMatchObject({ rule: 'DES-2', kind: 'forbidden' });
    await expect(confirm(w.who.eng, 'v1:old')).rejects.toMatchObject({ rule: 'DES-2' });
    await confirm(w.who.eng);
    expect(await problems()).not.toMatch(/DES-2/);
    expect((await read((db) => reviews.reviewed(db, r.recordId)))[0]).toMatchObject({ content: { title: 'Clip' }, currentContent: { title: 'Clip with radius' } });
    await expect(w.db.owner.query('delete from design.review_confirmations')).rejects.toThrow(/permanent/);
    await edit('Another idea');
    expect(await problems()).toMatch(/changed after design review/); // A confirmation covers one exact content.
  });
  test('a correction keeps the content that was reviewed', async () => {
    const next = await w.revise(s.output.itemId), e = review([w.who.eng], [next]), r = await create(e), hash = async () => ((await read((db) => w.records.history(db, r.recordId))).versions[0]!.content as { reviewed: { hash: string }[] }).reviewed[0]!.hash;
    await sign(r.recordId, w.who.eng);
    const before = await hash();
    await run(async (tx) => { const c = await design.outputs.load(tx.db, next); await design.outputs.edit(tx, next, { ...c, title: 'New clip' }, (await w.items.revision(tx.db, next)).contentHash); });
    await run((tx) => w.records.correct(tx, r.recordId, 'typo'));
    const v = await latest(r.recordId);
    await run((tx) => reviews.edit(tx, v.id, { ...e, guests: 'A visitor' }, v.contentHash));
    expect(await hash()).toBe(before);
  });
});

function fileSystem() {
  const disk = new Map<string, Uint8Array>(), store: FileStore = { put: async (k, b) => { disk.set(k, b); }, get: async (k) => { const b = disk.get(k); if (!b) throw new Error('missing'); return b; } }, scanner = testScanner();
  const files = new EvidenceFiles(w.uow, store, new FileIntake(w.uow, scanner, workPermissions)), checks = new FileChecks(w.uow, store, scanner), blocks = new FileBlocks(w.items, w.records, w.approvers);
  const meta = { name: 'report.pdf', description: 'Sterilization report', origin: 'Test laboratory' };
  let n = 0;
  return {
    disk, store, scanner, files, meta,
    upload: (text = `original ${++n} ${randomUUID()}`) => files.upload(w.who.author, meta, Buffer.from(text)),
    night: () => checks.run({ kind: 'system', name: 'Nightly file check' }),
    overview: () => read((db) => blocks.overview(db)),
    /** The scanner learns to recognize something in this one file, and the nightly check runs. */
    async infect(fileId: string, finding = 'Test.Late') { scanner.known.set(Buffer.from(disk.get(fileId)!).toString(), finding); return checks.run({ kind: 'system', name: 'Nightly file check' }); },
    blockOf: async (fileId: string) => (await read((db) => blocks.overview(db))).blocks.find((b) => b.file.id === fileId && !b.lifted)!,
    lift: (blockId: string, actor: Actor = w.who.qual, reason = 'IT checked it on 2026-03-05: false alarm') => run((tx) => blocks.lift(tx, blockId, reason), actor),
  };
}
// Files that other tests stored elsewhere are not in this storage.
const forgetFiles = () => w.db.owner.query("set session_replication_role = replica; delete from kernel.unchecked_files; delete from kernel.file_blocks; delete from kernel.file_checks; delete from kernel.evidence_files; set session_replication_role = origin");

describe('evidence files', () => {
  test('an original is kept unchanged, and a damaged copy is never handed out', async () => {
    const { disk, files, meta } = fileSystem(), bytes = Buffer.from('original');
    const f = await files.upload(w.who.author, meta, bytes);
    expect(Buffer.from((await files.download(f.id)).bytes).toString()).toBe('original');
    disk.set(f.id, Buffer.from('changed'));
    await expect(files.download(f.id)).rejects.toThrow(/no longer matches/);
    await expect(w.db.owner.query(`update kernel.evidence_files set sha256 = 'x' where id = $1`, [f.id])).rejects.toThrow(/permanent/);
    const next = await files.upload(w.who.author, { ...meta, replacesFileId: f.id, replacementReason: 'Signed copy' }, bytes);
    expect((await read((db) => files.file(db, next.id))).replacesFileId).toBe(f.id);
    await expect(files.upload(w.who.author, { ...meta, replacesFileId: f.id }, bytes)).rejects.toThrow(/reason/);
    await expect(files.upload(w.who.author, meta, new Uint8Array())).rejects.toThrow(/empty/);
  });
  test('without storage, uploads are refused with a clear message', async () => {
    const { meta, scanner } = fileSystem();
    await expect(new EvidenceFiles(w.uow, undefined, new FileIntake(w.uow, scanner, workPermissions)).upload(w.who.author, meta, Buffer.from('x'))).rejects.toThrow(/not set up/);
  });
});

describe('malware', () => {
  beforeEach(async () => { await forgetFiles(); });
  test('FIL-1: without a working scanner, no file is stored', async () => {
    const f = fileSystem();
    f.scanner.down = true;
    await expect(f.upload()).rejects.toMatchObject({ rule: 'FIL-1', message: expect.stringContaining('tell IT') });
    await expect(new EvidenceFiles(w.uow, f.store, new FileIntake(w.uow, undefined, workPermissions)).upload(w.who.author, f.meta, Buffer.from('x'))).rejects.toMatchObject({ rule: 'FIL-1' });
    expect(f.disk.size).toBe(0);
  });
  test('FIL-1: while scanning is off, files are stored with a mark that only a later check ends', async () => {
    const f = fileSystem(), off = new EvidenceFiles(w.uow, f.store, new FileIntake(w.uow, 'off', workPermissions)), upload = (text: string) => off.upload(w.who.author, f.meta, Buffer.from(text));
    const marks = async () => (await read((db) => f.files.list(db))).filter((x) => x.unchecked).map((x) => x.key), checked = await f.upload();
    const fine = await upload('fine'), bad = await upload(eicar.toString()), damaged = await upload('whole');
    expect(await marks()).toEqual([fine.key, bad.key, damaged.key]);
    expect((await off.download(bad.id)).file).toMatchObject({ unchecked: true });
    const { rows } = await w.db.owner.query("select after->'malwareChecked' as checked from kernel.audit_entries where action = 'evidence file uploaded' and object_id = any($1) order by id", [[checked.id, fine.id]]);
    expect(rows).toEqual([{ checked: true }, { checked: false }]);

    // It can be used as evidence.
    const t = await start(); await record(t.recordId, entries(undefined, { fileIds: [fine.id] })); await sign(t.recordId, w.who.author);

    // Without a scanner, the nightly check still finds changed files, but ends no mark.
    f.disk.set(damaged.id, Buffer.from('changed'));
    const night = (scanner: Scanning) => new FileChecks(w.uow, f.store, scanner).run({ kind: 'system', name: 'Nightly file check' });
    expect(await night('off')).toMatchObject({ files: 4, clean: 3, scanned: false, newlyBlocked: [], problems: [expect.stringMatching(`${damaged.key}: .*recorded hash`)] });
    expect(await marks()).toHaveLength(3);
    f.scanner.down = true; await night(f.scanner); expect(await marks()).toHaveLength(3); f.scanner.down = false;

    // Once scanning is on, a clear result ends the mark: clean or blocked.
    expect(await night(f.scanner)).toMatchObject({ clean: 2, scanned: true, newlyBlocked: [bad.key] });
    expect(await marks()).toEqual([damaged.key]);
    await expect(f.files.download(bad.id)).rejects.toMatchObject({ rule: 'FIL-3' });
    for (const q of ['delete from kernel.unchecked_files', 'update kernel.unchecked_files set checked_at = null, signatures = null where checked_at is not null', "update kernel.unchecked_files set checked_at = now(), signatures = 'x' where checked_at is not null"]) await expect(w.db.owner.query(q)).rejects.toThrow(/FIL-1/);
  });
  test('FIL-2: a file with malware is not stored, and the attempt is recorded', async () => {
    const f = fileSystem();
    await expect(f.files.upload(w.who.author, f.meta, eicar)).rejects.toMatchObject({ rule: 'FIL-2', message: expect.stringContaining('Test.EICAR') });
    expect([f.disk.size, (await read((db) => f.files.list(db))).length]).toEqual([0, 0]);
    const { rows } = await w.db.owner.query("select actor_id, after from kernel.audit_entries where action = 'file with malware refused' order by id desc limit 1");
    expect(rows[0]).toMatchObject({ actor_id: w.who.author.id, after: { name: 'report.pdf', use: 'evidence', finding: 'Test.EICAR', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) } });
  });

  test('the nightly check blocks what is recognized later, leaves the file unchanged and reports what it could not check', async () => {
    const f = fileSystem(), good = await f.upload(), bad = await f.upload(), gone = await f.upload(), damaged = await f.upload(), before = f.disk.get(bad.id);
    f.disk.delete(gone.id); f.disk.set(damaged.id, Buffer.from('changed'));
    expect(await f.infect(bad.id)).toMatchObject({ files: 4, clean: 1, newlyBlocked: [bad.key], problems: [expect.stringMatching(`${gone.key}: .*read from storage`), expect.stringMatching(`${damaged.key}: .*recorded hash`)] });
    expect(f.disk.get(bad.id)).toBe(before);
    await expect(f.files.download(bad.id)).rejects.toMatchObject({ rule: 'FIL-3' });
    expect((await f.files.download(good.id)).file.key).toBe(good.key);
    expect((await f.night()).newlyBlocked).toEqual([]); // Reported once.
    expect(await f.overview()).toMatchObject({ overdue: false, lastCheck: { files: 4 }, blocks: [{ file: { key: bad.key }, finding: 'Test.Late', lifted: null }] });
  });
  test('a scanner that stops working ends the check and blocks nothing', async () => {
    const f = fileSystem();
    for (let i = 0; i < 5; i++) await f.upload();
    expect((await f.overview()).overdue).toBe(true); // No check has run yet.
    f.scanner.down = true;
    const r = await f.night();
    expect(r).toMatchObject({ files: 5, clean: 0, newlyBlocked: [] });
    expect(r.problems).toHaveLength(4);
  });

  test('FIL-3: a blocked file stops signing, evidence approval and conclusions until the block is lifted', async () => {
    const f = fileSystem(), file = await f.upload(), t = await start();
    await record(t.recordId, entries(undefined, { fileIds: [file.id] }));
    await f.infect(file.id);
    await expect(sign(t.recordId, w.who.author)).rejects.toThrow(/FIL-3/);
    await f.lift((await f.blockOf(file.id)).id);
    await sign(t.recordId, w.who.author);

    await f.infect(file.id, 'Test.Second');
    await expect(submit(t.recordId)).rejects.toThrow(/FIL-3/);
    await f.lift((await f.blockOf(file.id)).id);
    const set = await submit(t.recordId);
    await f.infect(file.id, 'Test.Third');
    await expect(approve(set, w.who.eng, 'engineering')).rejects.toMatchObject({ rule: 'FIL-3' });
    await f.lift((await f.blockOf(file.id)).id);
    await approve(set, w.who.eng, 'engineering'); await approve(set, w.who.qual, 'quality');

    const c = await run((tx) => risk.createConclusion(tx, { aspect: 'effective', result: 'yes', rationale: 'Shown', fileIds: [] }));
    const rely = () => run(async (tx) => w.evidence.rely(tx, { dependentRevisionId: c.revisionId, recordId: t.recordId, evidenceHash: await w.evidence.evidenceHash(tx.db, t.recordId), rationale: 'Shows it' }));
    await f.infect(file.id, 'Test.Fourth');
    await expect(rely()).rejects.toMatchObject({ rule: 'FIL-3' });
    await f.lift((await f.blockOf(file.id)).id);
    await rely();
    const suspect = async () => (await read((db) => w.evidence.suspect(db))).filter((l) => l.dependentKey === c.key);
    expect(await suspect()).toEqual([]);
    await f.infect(file.id, 'Test.Fifth');
    expect(await suspect()).toMatchObject([{ dependentKey: c.key, reasons: [expect.stringContaining(file.key)] }]);
    expect((await f.blockOf(file.id)).usedBy).toMatchObject([{ kind: 'record', id: t.recordId, status: 'complete' }]);
    expect(await isApproved(t.recordId)).toBe(true); // What was approved stays approved.
  });
  test('SIG-1: the manifest lists the evidence of a record in one order, however it was linked', async () => {
    const first = await finished(), second = await finished();
    await approveAll(first.recordId, second.recordId);
    const c = await run((tx) => risk.createConclusion(tx, { aspect: 'effective', result: 'yes', rationale: 'Shown', fileIds: [] }));
    for (const t of [second, first]) await run(async (tx) => w.evidence.rely(tx, { dependentRevisionId: c.revisionId, recordId: t.recordId, evidenceHash: await w.evidence.evidenceHash(tx.db, t.recordId), rationale: 'Shows it' }));
    const id = await w.pack([c.revisionId]), { manifest } = await read((db) => w.packages.manifest(db, id));
    expect((manifest as { entries: { evidence: { recordKey: string }[] }[] }).entries[0]!.evidence.map((e) => e.recordKey)).toEqual([first.key, second.key]);
  });

  test('FIL-3: a blocked file stops package approval and release; released records stay valid and are listed', async () => {
    const f = fileSystem(), file = await f.upload(), control = await run((tx) => risk.controls.create(tx, { productItemId: s.productItemId, description: 'Second clip', type: 'design', newHazards: 'none', newHazardsAssessment: 'Same material' }));
    const c = await run((tx) => risk.createConclusion(tx, { aspect: 'effective', result: 'yes', rationale: 'Shown', fileIds: [file.id] }));
    await link('concludes_on', c.revisionId, control.revisionId);
    const p = await w.pack([control.revisionId, c.revisionId]), hash = async () => (await read((db) => w.packages.manifest(db, p))).hash;
    const sign = async (actor: Actor, approvalFunction: string) => { const manifestHash = await hash(); await run((tx) => w.packages.sign(tx, { packageId: p, manifestHash, meaning: 'approved', approvalFunction, confirmation: 'x' }), actor); };
    await f.infect(file.id);
    await expect(run((tx) => w.packages.submit(tx, p))).rejects.toThrow(/FIL-3/);
    await f.lift((await f.blockOf(file.id)).id);
    await run((tx) => w.packages.submit(tx, p));
    await f.infect(file.id, 'Test.Second');
    await expect(sign(w.who.eng, 'risk')).rejects.toMatchObject({ rule: 'FIL-3' });
    await f.lift((await f.blockOf(file.id)).id);
    for (const approvalFunction of (await read((db) => w.packages.view(db, p))).requiredApprovals) await sign(approvalFunction === 'quality' ? w.who.qual : w.who.eng, approvalFunction);
    await f.infect(file.id, 'Test.Third');
    await expect(run((tx) => w.packages.release(tx, p), w.who.qual)).rejects.toThrow(/FIL-3/);
    await f.lift((await f.blockOf(file.id)).id);
    await run((tx) => w.packages.release(tx, p), w.who.qual);
    await f.infect(file.id, 'Test.Fourth');
    expect((await f.blockOf(file.id)).usedBy).toMatchObject([{ kind: 'item', id: c.itemId, key: c.key, label: 'A', status: 'released' }]);
  });

  test('FIL-4: only a Quality approver lifts a block, with a reason, and only for that finding', async () => {
    const f = fileSystem(), file = await f.upload(), other = await f.upload();
    await f.infect(file.id); await f.infect(other.id);
    const { id } = await f.blockOf(file.id);
    for (const actor of [w.who.admin, w.who.author, w.who.eng]) await expect(f.lift(id, actor)).rejects.toMatchObject({ kind: 'forbidden', rule: 'FIL-4' });
    await expect(f.lift(id, w.who.qual, ' ')).rejects.toMatchObject({ rule: 'FIL-4' });
    await f.lift(id);
    await expect(f.lift(id)).rejects.toThrow(/already lifted/);
    expect((await f.files.download(file.id)).file.key).toBe(file.key);
    await expect(f.files.download(other.id)).rejects.toMatchObject({ rule: 'FIL-3' });
    expect((await f.night()).newlyBlocked).toEqual([]);
    expect((await f.infect(file.id, 'Test.Different')).newlyBlocked).toEqual([file.key]);
    await expect(f.files.download(file.id)).rejects.toMatchObject({ rule: 'FIL-3' });
    const { rows } = await w.db.owner.query("select actor_id, reason from kernel.audit_entries where action = 'file block lifted' order by id desc limit 1");
    expect(rows[0]).toEqual({ actor_id: w.who.qual.id, reason: 'IT checked it on 2026-03-05: false alarm' });
  });
  test('FIL-4: the database keeps every block and every check', async () => {
    const f = fileSystem(), file = await f.upload();
    await f.infect(file.id);
    const { id } = await f.blockOf(file.id);
    for (const [change, error] of [['delete from kernel.file_blocks', /never deleted/], [`update kernel.file_blocks set finding = 'x' where id = '${id}'`, /only be lifted/], [`update kernel.file_blocks set lifted_at = now() where id = '${id}'`, /file_blocks_lifted/], ['delete from kernel.file_checks', /permanent/]] as const) await expect(w.db.owner.query(change)).rejects.toThrow(error);
    await f.lift(id);
    await expect(w.db.owner.query(`update kernel.file_blocks set lifted_by = null, lifted_at = null, lift_reason = null where id = '${id}'`)).rejects.toThrow(/only be lifted/);
    await expect(w.db.app.query(`insert into kernel.file_blocks (id, evidence_file_id, finding, signatures) values (gen_random_uuid(), '${file.id}', 'x', 'x')`)).rejects.toThrow(/AUD-1/);
  });
});
