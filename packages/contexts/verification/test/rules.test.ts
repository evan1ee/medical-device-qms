import { describe, expect, test } from 'vitest';
import { deviationProblems, failuresUndone, needs, outcome, passProblems, testProblems, unexplained, type Check, type Deviation, type Entry, type Test } from '../src/index.ts';

const check: Check = { itemId: 'i', key: 'DI-001', revisionId: 'r', hash: 'h', statement: 'Holds', criterion: 'Force', lower: '25.0', upper: '40', unit: 'N' };
const entry = (over: Partial<Entry> = {}): Entry => ({ value: '30', observation: '', result: 'pass', ...over });
const run = (entries: Entry[], over: Partial<Test> = {}): Test => ({
  protocolItemId: 'p', protocolRevisionId: 'pr', protocolLabel: 'PT-001 A', checks: [check], outputItemId: 'o', outputRevisionId: 'or', outputLabel: 'DO-001 A', outputHash: 'h', retestOfId: null, testerId: 'u', changedFailures: [],
  testedOn: '2026-03-02', samples: 'Lot 1', equipment: [{ name: 'Force gauge 7', calibrationDue: '2026-12-31', note: '' }], notes: '', fileIds: [], results: entries.map((e, i) => ({ sample: String(i + 1), entries: [e] })), ...over });

describe('TST-4: a pass outside its limit is refused', () => {
  test.each<[string | null, boolean]>([['24.9', false], ['25', true], ['25.00', true], ['40.0', true], ['40.01', false], ['-30', false], [null, false]])('value %s', (value, ok) => expect(passProblems(run([entry({ value })]), [check]).length === 0).toBe(ok));
  test('a failure may have any value, and a check without limits needs none', () => {
    expect(passProblems(run([entry({ value: '3', result: 'fail' })]), [check])).toEqual([]);
    expect(passProblems(run([entry({ value: null })]), [{ ...check, lower: null, upper: null }])).toEqual([]);
  });
});
test('one failed sample fails the test, and a missing one leaves it incomplete', () => {
  expect(outcome(run([entry(), entry({ result: 'fail' })]))).toBe('failed');
  expect(outcome(run([entry(), entry({ result: 'not_tested' })]))).toBe('incomplete');
  expect(outcome(run([entry(), entry()]))).toBe('passed');
});
describe('TST-2: a test is signed only when its record is complete', () => {
  test('a complete test', () => expect(testProblems(run([entry()]), '2026-03-02')).toEqual([]));
  test.each<[string, Partial<Test>, RegExp]>([
    ['no date', { testedOn: null }, /date is missing/], ['a future date', { testedOn: '2026-03-03' }, /future/], ['no samples', { samples: '' }, /samples/], ['no equipment', { equipment: [] }, /equipment/],
    ['no calibration date or reason', { equipment: [{ name: 'Gauge', calibrationDue: null, note: '' }] }, /calibration due date/],
  ])('%s', (_, over, expected) => expect(testProblems(run([entry()], over), '2026-03-02').join()).toMatch(expected));
});
test('expired calibration needs a deviation; calibration ending on the test day does not', () => {
  const due = (calibrationDue: string) => needs(run([entry()], { equipment: [{ name: 'Gauge', calibrationDue, note: '' }] }));
  expect(due('2026-03-01')).toEqual(['calibration']);
  expect(due('2026-03-02')).toEqual([]);
});
describe('TST-3: failures', () => {
  test('undoing one is noticed', () => {
    const before = run([entry({ result: 'fail' })]);
    expect(failuresUndone(before, run([entry()]))).toHaveLength(1);
    expect(failuresUndone(before, run([entry({ value: '1', result: 'fail' })]))).toEqual([]);
  });
  test('a deviation cannot declare a failed test valid', () => {
    const d: Deviation = { testId: 't', covers: ['failed'], description: 'Broke', assessment: 'Weak clip', disposition: 'results_valid', fileIds: [] };
    expect(deviationProblems(d).join()).toMatch(/TST-3/);
    expect(deviationProblems({ ...d, disposition: 'retest' })).toEqual([]);
    expect(deviationProblems({ ...d, covers: ['calibration'] })).toEqual([]);
    expect(unexplained(run([entry({ result: 'fail' })]), [{ ...d, covers: ['calibration'] }])).toEqual(['failed']);
  });
});
