import { describe, expect, test } from 'vitest';
import { conclusionProblems, evaluationProblems, type ControlConclusion, type RiskEvaluation, type RiskOverview } from '../src/index.ts';

describe('RSK-4: implemented and effective are separate conclusions with their own evidence', () => {
  const c = (over: Partial<ControlConclusion> = {}): ControlConclusion => ({ aspect: 'effective', result: 'yes', rationale: 'Shown', fileIds: [], ...over }), linked = { controls: 1, outputs: 1, tests: 1 };
  test('complete', () => expect(conclusionProblems(c(), linked)).toEqual([]));
  test('a design output shows that a control exists, not that it works', () => {
    expect(conclusionProblems(c(), { ...linked, tests: 0 }).join()).toMatch(/RSK-4/);
    expect(conclusionProblems(c({ aspect: 'implemented' }), { ...linked, tests: 0 })).toEqual([]);
    expect(conclusionProblems(c({ fileIds: ['f'] }), { ...linked, tests: 0 })).toEqual([]);
  });
  test('it needs a result, reasoning and one control', () => expect(conclusionProblems(c({ result: '', rationale: '' }), { ...linked, controls: 2 })).toHaveLength(3));
});

describe('overall residual risk', () => {
  const record = (n: string) => ({ itemId: n, key: n, hash: `hash ${n}`, revisionId: `rev ${n}` });
  const all = ['RP', 'HZ', 'FL', 'CC1', 'CC2'].map(record);
  const overview = (over: Partial<RiskOverview> = {}): RiskOverview => ({
    hazards: [{ itemId: 'HZ', key: 'HZ', applies: true, inForce: true }], lines: [{ key: 'FL', inForce: true, hazardItemId: 'HZ', controlItemIds: ['RC'], acceptable: true }], controls: [{ itemId: 'RC', key: 'RC' }, { itemId: 'RC2', key: 'unused' }],
    conclusions: (['implemented', 'effective'] as const).map((aspect, i) => ({ key: `CC${i + 1}`, controlItemId: 'RC', aspect, result: 'yes', inForce: true, sound: true })), plans: 1, toConsider: all, considered: all, ...over });
  const e: RiskEvaluation = { productItemId: 'p', result: 'acceptable', rationale: 'Benefits outweigh the remaining risks' };
  test('complete', () => expect(evaluationProblems(e, overview())).toEqual([]));
  test('RSK-2: every hazard has a safety line or does not apply', () => {
    expect(evaluationProblems(e, overview({ lines: [] })).join()).toMatch(/HZ has no safety line \(RSK-2\)/);
    expect(evaluationProblems(e, overview({ lines: [], hazards: [{ itemId: 'HZ', key: 'HZ', applies: false, inForce: true }] }))).toEqual([]);
    expect(evaluationProblems(e, overview({ hazards: [] })).join()).toMatch(/RSK-2/);
  });
  test('RSK-4: both conclusions are needed, positive and still valid', () => {
    const [a, b] = overview().conclusions as [RiskOverview['conclusions'][number], RiskOverview['conclusions'][number]];
    for (const conclusions of [[a], [a, { ...b, result: 'no' }], [a, { ...b, sound: false }], [a, { ...b, inForce: false }]]) expect(evaluationProblems(e, overview({ conclusions })).join()).toMatch(/RC has no valid conclusion that it is effective/);
  });
  test('RSK-6: only a person concludes, and on the current risks', () => {
    expect(evaluationProblems({ ...e, result: '' }, overview()).join()).toMatch(/RSK-6/);
    expect(evaluationProblems(e, overview({ considered: all.slice(1) })).join()).toMatch(/not made with the current RP/);
    // An unacceptable line does not decide the overall result.
    expect(evaluationProblems(e, overview({ lines: overview().lines.map((l) => ({ ...l, acceptable: false })) }))).toEqual([]);
  });
});
