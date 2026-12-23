import { expect, test } from 'vitest';
import { rules, type Rule } from '../rules.ts';
import { assess, page, type FileResult } from './evidence.ts';

const two: Rule[] = [{ id: 'AAA-1', group: 'First', text: 'One' }, { id: 'AAA-10', group: 'First', text: 'Ten <b>' }];
const file = (status: string, ...tests: [string, string][]): FileResult => ({ name: '/r/a.test.ts', status, assertionResults: tests.map(([fullName, s]) => ({ fullName, status: s })) });
const good: [string, string][] = [['AAA-1: works', 'passed'], ['AAA-10: works', 'passed']];

test('evidence is clean only if every rule has a passed test, and an ID is not mistaken for a longer one', () => {
  const e = assess(two, [file('passed', ...good)], '/r');
  expect(e.problems).toEqual([]);
  expect(e.rules.map((r) => r.tests.map((t) => t.title))).toEqual([['AAA-1: works'], ['AAA-10: works']]);
  expect(assess(two, [file('passed', good[1]!)], '/r').problems).toEqual(['AAA-1 has no test that passed.']);
  expect(assess(two, [], '/r').problems).toContain('No test was run.');
});
test('a failed or skipped test, or a file that broke before its tests, cannot be overlooked', () => {
  const failed = assess(two, [file('failed', ...good, ['AAA-1: fails', 'failed'])], '/r');
  expect(failed.problems).toEqual(['Failed: AAA-1: fails (a.test.ts)']); expect(failed.rules[0]!.result).toBe('failed');
  expect(assess(two, [file('passed', ...good, ['other', 'skipped'])], '/r').problems).toEqual(['Not run: other (a.test.ts)']);
  expect(assess(two, [file('passed', ...good), file('failed')], '/r').problems).toEqual(['a.test.ts could not be run completely.']);
  expect(page(failed, [])).toContain('Not usable for a release: 1 problem');
});
test('trials with a real AI assistant may be missing, but are named', () => {
  const e = assess(two, [file('passed', ...good), { ...file('passed', ['drafting', 'skipped']), name: '/r/apps/api/test/claude-trial.test.ts' }], '/r');
  expect(e.problems).toEqual([]); expect(page(e, [['Version', '<x>']])).toMatch(/Tests not run[^]*drafting/);
  expect(page(e, [['Version', '<x>']])).toContain('&lt;x&gt;'); expect(page(e, [])).toContain('Ten &lt;b&gt;');
});
test('the rules are read from the documents, with their text', () => {
  const all = rules();
  expect(new Set(all.map((r) => r.id)).size).toBe(all.length);
  expect(all.find((r) => r.id === 'AUD-2')).toMatchObject({ group: 'Audit', text: expect.stringContaining('cannot change') });
});
