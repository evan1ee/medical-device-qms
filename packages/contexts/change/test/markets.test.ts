import { describe, expect, test } from 'vitest';
import { authorities, decisionProblems, decisionsOf, onlyFirstMarket, viewsOf, type MarketDecision, type MarketsNow } from '@qms/change';

const eu = onlyFirstMarket.markets[0]!, us = { code: 'US', name: 'United States', authority: 'the FDA', laterReport: true }, both: MarketsNow = { markets: [eu, us], problems: [] };
const none = { effect: 'none' as const, note: 'None' }, person = { userId: 'u', name: 'Rosa', actingForName: null };
const decision = (markets: MarketDecision[]) => ({ changeRequestId: 'c', planRevisionId: 'p', start: { from: 'release' as const, value: '' }, stock: none, inWork: none, inField: none, bodyDecision: { ...person, seenHash: 'h', markets } });
const says = (market: string, over: Partial<MarketDecision> = {}): MarketDecision => ({ market, report: 'none', reason: 'No effect', answer: '', later: null, ...over });
const problems = (markets: MarketDecision[], now = both) => decisionProblems(decision(markets) as never, 'h', '2026-06-15', now);

describe('decisions for several markets', () => {
  test('MKT-2: every market needs a decision, and a market that is added later needs one too', () => {
    expect(problems([says('EU'), says('US')])).toEqual([]);
    expect(problems([says('EU')])).toEqual([expect.stringMatching(/has not decided on the FDA/)]); expect(problems([says('EU')], onlyFirstMarket)).toEqual([]);
    expect(problems([says('EU'), says('US')], { ...both, problems: ['PRD-001 names no market (MKT-2)'] })).toEqual([expect.stringMatching(/MKT-2/)]);
  });
  test('MKT-3: a release waits for an answer, but not for a report that may follow it', () => {
    expect(problems([says('EU', { report: 'before' }), says('US')])).toEqual([expect.stringMatching(/notified body/)]);
    expect(problems([says('EU', { report: 'before', answer: 'Agreed' }), says('US', { report: 'after', later: { actionId: 'a', dueOn: '2026-07-01' } })])).toEqual([]);
  });
  test('what was recorded before products named markets still reads as an answer for the EU', () => {
    expect(viewsOf({ ...person, planHash: 'h', view: 'needed', reason: 'New use' } as never)).toEqual([{ market: 'EU', view: 'needed', reason: 'New use' }]);
    expect(decisionsOf({ ...person, seenHash: 'h', needed: true, reason: 'New use', answer: 'Agreed' } as never)).toEqual([says('EU', { report: 'before', reason: 'New use', answer: 'Agreed' })]);
  });
  test('authorities read as a sentence', () => { expect(authorities(both.markets)).toBe('the notified body and the FDA'); });
});
