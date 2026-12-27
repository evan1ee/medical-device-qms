import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ProductDefinition } from '@qms/product';
import { RiskManagement, type FmeaLine, type RiskPlan } from '@qms/risk';
import { examplePlan } from '../packages/contexts/risk/test/example-plan.ts';
import { createWorld, type World } from './support.ts';

let w: World, risk: RiskManagement, product: ProductDefinition;
beforeAll(async () => { w = await createWorld(); product = new ProductDefinition(w.items); risk = new RiskManagement(w.items, w.trace, w.evidence); });
afterAll(() => w?.db.close());
const cr = { path: 'major', changeRequestRef: 'CR-1' } as const;
const run = <T>(work: Parameters<typeof w.uow.run<T>>[1]) => w.uow.run(w.who.author, work);
const link = (type: string, from: string, to: string) => run((tx) => w.trace.link(tx, { type, dependentRevisionId: from, upstreamRevisionId: to, rationale: 'rated on these scales' }));
const problems = (revisionId: string, kind: 'lines' | 'plans' | 'hazards') => w.uow.read((db) => risk[kind].releaseProblems(db, revisionId));

/** A product with its own plan, hazard, FMEA and control. */
async function setup(releasePlan = true) {
  const p = await run((tx) => product.products.create(tx, { name: 'Holder', description: '', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  const plan = await run((tx) => risk.createPlan(tx, examplePlan(p.itemId)));
  if (releasePlan) await w.releaseAll(await w.pack([p.revisionId, plan.revisionId]));
  const hazard = await run((tx) => risk.hazards.create(tx, { productItemId: p.itemId, name: 'Falling device', description: '', applicability: 'applies', rationale: '' }));
  const fmea = await run((tx) => risk.fmeas.create(tx, { productItemId: p.itemId, name: 'Holder', type: 'design', scope: 'Clip' }));
  const control = await run((tx) => risk.controls.create(tx, { productItemId: p.itemId, description: 'Second clip', type: 'design', newHazards: 'none', newHazardsAssessment: 'Same material' }));
  const content = (over: Partial<FmeaLine> = {}): FmeaLine => ({
    fmeaItemId: fmea.itemId, hazardItemId: hazard.itemId, functionOrStep: 'Hold', triggerType: 'failure', trigger: 'Clip breaks', cause: 'Overload', hazardousSituation: 'Device falls', harm: 'Bruise', classification: 'safety', classificationRationale: '',
    initialSeverity: 4, initialSituation: 4, initialHarm: 4, residualSeverity: 4, residualSituation: 1, residualHarm: 2, furtherReduction: 'Thicker clip hurts the skin', benefitRisk: '', ...over });
  const line = async (over: Partial<FmeaLine> = {}) => {
    const l = await run((tx) => risk.lines.create(tx, content(over)));
    const planLink = await link('evaluated_under', l.revisionId, plan.revisionId); await link('reduced_by', l.revisionId, control.revisionId);
    return { ...l, planLink };
  };
  return { product: p, plan, hazard, fmea, control, line, content };
}
const edit = async (revisionId: string, change: (p: RiskPlan) => RiskPlan) => run(async (tx) => risk.plans.edit(tx, revisionId, change(await risk.plans.load(tx.db, revisionId)), (await w.items.revision(tx.db, revisionId)).contentHash));
/** Stricter criteria: severity 4 is acceptable at no probability. */
const stricter = (p: RiskPlan): RiskPlan => ({ ...p, acceptability: p.acceptability.map((a, i) => (i >= 15 ? 'not_acceptable' : a)) });

test('a complete risk baseline needs the Risk Owner and shows its results to the signer', async () => {
  const s = await setup(), l = await s.line();
  const id = await w.pack([s.hazard.revisionId, s.fmea.revisionId, s.control.revisionId, l.revisionId]);
  const view = await w.view(id);
  expect(view.requiredApprovals).toEqual(['engineering', 'quality', 'risk']);
  expect(view.entries.find((e) => e.key === l.key)!.facts).toEqual([
    { label: 'Initial risk', value: 'Not acceptable\nSeverity 4: Severity 4\nHazardous situation 4: Situation 4\nLeads to harm 4: Harm 4\nProbability of harm 4: Probability 4' },
    { label: 'Residual risk', value: 'Acceptable\nSeverity 4: Severity 4\nHazardous situation 1: Situation 1\nLeads to harm 2: Harm 2\nProbability of harm 1: Probability 1' }]);
  await w.releaseAll(id);
  expect((await w.links(l.revisionId)).map((x) => x.state)).toEqual(['current', 'current']);
});

describe('RSK-1: risks are evaluated under a released Risk Plan', () => {
  test('a first plan cannot be released together with its lines', async () => {
    const s = await setup(false), l = await s.line();
    const id = await w.pack([s.product.revisionId, s.plan.revisionId, s.hazard.revisionId, s.fmea.revisionId, s.control.revisionId, l.revisionId]);
    await expect(w.submit(id)).rejects.toThrow(/not evaluated under a released revision of RP-\d+ \(RSK-1\)/);
  });
  test('a line without a plan, or with the plan of another product, is refused', async () => {
    const s = await setup(), other = await setup();
    const none = await run((tx) => risk.lines.create(tx, s.content()));
    expect((await problems(none.revisionId, 'lines')).join()).toMatch(/not been evaluated under a Risk Plan \(RSK-1\)/);
    await link('evaluated_under', none.revisionId, other.plan.revisionId);
    expect((await problems(none.revisionId, 'lines')).join()).toMatch(/belongs to another product \(RSK-1\)/);
  });
  test('a product has one plan', async () => {
    const s = await setup();
    await expect(run((tx) => risk.createPlan(tx, examplePlan(s.product.itemId)))).rejects.toThrow(/already has a Risk Plan/);
  });
  test('changed criteria and the lines rated again under them are released together', async () => {
    const s = await setup(), l = await s.line(), steady = await s.line({ initialSeverity: 1, residualSeverity: 1 });
    await w.releaseAll(await w.pack([s.hazard.revisionId, s.fmea.revisionId, s.control.revisionId, l.revisionId, steady.revisionId]));
    const next = await w.revise(s.plan.itemId);
    await edit(next, stricter);
    const id = await w.pack([next], 'change', cr);
    await w.assess(l.planLink, next); await w.assess(steady.planLink, next);
    // A confirmation alone is not enough where the result changes.
    await expect(w.submit(id)).rejects.toThrow(new RegExp(`${l.key} must be rated again`));
    expect(await problems(next, 'plans')).toHaveLength(1);

    const lineNext = await w.revise(l.itemId);
    await run((tx) => w.packages.addDraft(tx, id, lineNext));
    await expect(w.submit(id)).rejects.toThrow(/benefit-risk justification/);
    await run(async (tx) => risk.lines.edit(tx, lineNext, s.content({ benefitRisk: 'Treatment is impossible without it' }), (await w.items.revision(tx.db, lineNext)).contentHash));
    await w.releaseAll(id);
    expect((await w.links(lineNext)).every((x) => x.state === 'current')).toBe(true);
  });
  test('a line cannot rest on a plan draft outside its package', async () => {
    const s = await setup(), l = await s.line(), next = await w.revise(s.plan.itemId);
    await w.assess(l.planLink, next);
    expect((await problems(l.revisionId, 'lines')).join()).toMatch(/RSK-1/);
  });
});

test('RSK-5: a control that was not assessed for new hazards cannot be released', async () => {
  const s = await setup(), c = await run((tx) => risk.controls.create(tx, { productItemId: s.product.itemId, description: 'Warning label', type: 'information', newHazards: '', newHazardsAssessment: '' }));
  await expect(w.submit(await w.pack([c.revisionId]))).rejects.toThrow(/RSK-5/);
});

test('a line needs its control released too', async () => {
  const s = await setup(), l = await s.line();
  await expect(w.submit(await w.pack([s.hazard.revisionId, s.fmea.revisionId, l.revisionId]))).rejects.toThrow(/its control RC-\d+ is neither released nor in this package/);
});

test('a hazard in use cannot be marked as not applicable', async () => {
  const s = await setup(), l = await s.line();
  await run(async (tx) => risk.hazards.edit(tx, s.hazard.revisionId, { productItemId: s.product.itemId, name: 'Falling device', description: '', applicability: 'not_applicable', rationale: 'x' }, (await w.items.revision(tx.db, s.hazard.revisionId)).contentHash));
  expect((await problems(s.hazard.revisionId, 'hazards')).join()).toContain(l.key);
});

test('REL-1: the database protects released risk content', async () => {
  const s = await setup();
  await expect(w.db.owner.query(`update risk.risk_plans set acceptability = '{}' where revision_id = $1`, [s.plan.revisionId])).rejects.toThrow(/REL-1/);
});
