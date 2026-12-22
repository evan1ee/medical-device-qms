import { describe, expect, test } from 'vitest';
import { controlProblems, evaluate, fitTables, hazardProblems, lineProblems, planProblems, type FmeaLine, type RiskControl } from '../src/index.ts';
import { examplePlan } from './example-plan.ts';

const plan = examplePlan('p');
const line = (over: Partial<FmeaLine> = {}): FmeaLine => ({
  fmeaItemId: 'f', hazardItemId: 'h', functionOrStep: 'Hold', triggerType: 'failure', trigger: 'Clip breaks', cause: 'Overload', hazardousSituation: 'Device falls on patient', harm: 'Bruise', classification: 'safety', classificationRationale: '',
  initialSeverity: 4, initialSituation: 4, initialHarm: 4, residualSeverity: 4, residualSituation: 1, residualHarm: 2, furtherReduction: 'A thicker clip would hurt the skin', benefitRisk: '', ...over,
});

describe('evaluation', () => {
  test('both probabilities combine through the plan, then severity decides', () => {
    expect(evaluate(plan, { severity: 4, situation: 4, harm: 4 })).toEqual({ probability: 4, result: 'not_acceptable' });
    expect(evaluate(plan, { severity: 4, situation: 1, harm: 2 })).toEqual({ probability: 1, result: 'acceptable' });
  });
  test('ratings outside the scales, or missing, give no result', () => {
    for (const r of [{ severity: 6, situation: 1, harm: 1 }, { severity: 0, situation: 1, harm: 1 }, { severity: 1, situation: null, harm: 1 }, { severity: 1.5, situation: 1, harm: 1 }]) expect(evaluate(plan, r)).toBeNull();
  });
  test('RSK-3: detection and RPN have no influence on acceptability', () => {
    const rating = { severity: 4, situation: 4, harm: 4 };
    expect(evaluate(plan, { ...rating, detection: 1, rpn: 1 } as typeof rating)).toEqual(evaluate(plan, { ...rating, detection: 10, rpn: 1000 } as typeof rating));
    expect(Object.keys(line()).filter((k) => /detect|rpn|occurrence/i.test(k))).toEqual([]);
  });
});

describe('Risk Plan', () => {
  test('a complete plan has no problems', () => expect(planProblems(plan)).toEqual([]));
  test.each<[string, object, RegExp]>([
    ['undecided cells', { acceptability: plan.acceptability.with(3, '') }, /acceptability table is not complete/],
    ['probability that falls', { combination: plan.combination.with(24, 1) }, /probability table contradicts/],
    ['higher risk acceptable, lower not', { acceptability: plan.acceptability.with(0, 'not_acceptable') }, /acceptability table contradicts/],
    ['one level only', { severityLevels: ['Low'] }, /severity scale/],
  ])('%s', (_, over, expected) => expect(planProblems({ ...plan, ...over }).join()).toMatch(expected));
  test('changing the number of levels clears only the affected table', () => {
    const changed = fitTables({ ...plan, severityLevels: plan.severityLevels.slice(1) });
    expect(changed.combination).toEqual(plan.combination);
    expect(new Set(changed.acceptability)).toEqual(new Set(['']));
    expect(changed.acceptability).toHaveLength(20);
  });
});

describe('FMEA line', () => {
  test('a complete safety line has no problems', () => expect(lineProblems(line(), plan, 1)).toEqual([]));
  test.each<[string, Partial<FmeaLine>, number, RegExp]>([
    ['RSK-7: no reason against further reduction', { furtherReduction: '' }, 1, /RSK-7/],
    ['RSK-7: also when the risk is acceptable from the start', { initialSituation: 1, initialHarm: 1, residualHarm: 1, furtherReduction: ' ' }, 0, /RSK-7/],
    ['lower risk without a control', {}, 0, /no control is linked/],
    ['unacceptable residual risk without benefit-risk text', { residualSituation: 4, residualHarm: 4 }, 1, /benefit-risk/],
    ['no hazard', { hazardItemId: null }, 1, /names its hazard/],
    ['failure without cause', { cause: '' }, 1, /cause is missing/],
    ['quality only without reason', { classification: 'quality_only' }, 0, /quality only/],
    ['missing rating', { residualHarm: null }, 1, /residual risk is not rated/],
  ])('%s', (_, over, controls, expected) => { const p = lineProblems(line(over), plan, controls); expect(p).toHaveLength(1); expect(p[0]).toMatch(expected); });
  test('unacceptable residual risk with benefit-risk text is allowed', () => expect(lineProblems(line({ residualSituation: 4, residualHarm: 4, benefitRisk: 'Without the device treatment is impossible' }), plan, 1)).toEqual([]));
  test('harm in normal use needs no failure or cause', () => expect(lineProblems(line({ triggerType: 'normal_use', trigger: '', cause: '' }), plan, 1)).toEqual([]));
  test('RSK-1: a safety line without a plan is not evaluated', () => expect(lineProblems(line(), null, 1).join()).toMatch(/RSK-1/));
});

test.each<[Partial<RiskControl>, boolean]>([[{ newHazards: '' }, false], [{ newHazards: 'none' }, false], [{ newHazards: 'found' }, false], [{ newHazards: 'none', newHazardsAssessment: 'Same material' }, true]])('RSK-5: a control is assessed for new hazards %#', (over, ok) => {
  const problems = controlProblems({ productItemId: 'p', description: 'Second clip', type: 'design', newHazards: '', newHazardsAssessment: '', ...over });
  expect(problems.length === 0).toBe(ok);
  if (!ok) expect(problems[0]).toMatch(/RSK-5/);
});

test('a hazard that does not apply needs a reason and no FMEA line', () => {
  const h = { productItemId: 'p', name: 'Electric shock', description: '', applicability: 'not_applicable' as const, rationale: '' };
  expect(hazardProblems(h, ['FL-001'])).toHaveLength(2);
  expect(hazardProblems({ ...h, rationale: 'No electrical parts' }, [])).toEqual([]);
});
