import type { Check, Deviation, Entry, Need, Protocol, Test, TestEntries } from './types.ts';

/** Links from a protocol to the design inputs and user needs it checks. */
export const CHECKS = 'checks';
const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);

export function protocolProblems(p: Protocol, checks: number): string[] {
  const problems = [...missing(p.title, 'the title'), ...missing(p.method, 'the method'), ...missing(p.sampleRationale, 'the reason for the number of samples')];
  if (!p.sampleSize) problems.push('the number of samples is missing');
  if (checks === 0) problems.push('it must check at least one design input or user need');
  return problems;
}

const outside = (value: string, c: Check) => (c.lower !== null && Number(value) < Number(c.lower)) || (c.upper !== null && Number(value) > Number(c.upper));
const each = (t: TestEntries, checks: Check[], look: (e: Entry, c: Check, where: string) => string | false): string[] =>
  t.results.flatMap((s) => s.entries.flatMap((e, i) => { const c = checks[i]!, found = look(e, c, `sample ${s.sample}, ${c.key}`); return found ? [found] : []; }));

/** TST-4. The tester decides, but a pass outside a limit, or without the value that proves it, is refused. */
export const passProblems = (t: TestEntries, checks: Check[]): string[] => each(t, checks, (e, c, where) => {
  if (e.result !== 'pass' || (c.lower === null && c.upper === null)) return false;
  if (e.value === null) return `${where}: a pass needs the measured value`;
  return outside(e.value, c) && `${where}: ${e.value} ${c.unit} is outside the limit, so it cannot pass`;
});

/** The entries that were recorded as failed and no longer are. */
export const failuresUndone = (before: Test, after: TestEntries): string[] => before.results.flatMap((s, y) => s.entries.flatMap((e, x) => {
  const now = after.results[y]?.entries[x]?.result ?? '';
  return e.result === 'fail' && now !== 'fail' ? [`sample ${s.sample}, ${before.checks[x]!.key}: fail changed to ${now.replace('_', ' ') || 'empty'}`] : [];
}));

export type Outcome = 'passed' | 'failed' | 'incomplete';
/** One failure fails the test (TST-3). */
export function outcome(t: Pick<Test, 'results'>): Outcome {
  const all = t.results.flatMap((s) => s.entries.map((e) => e.result));
  if (all.includes('fail')) return 'failed';
  return all.length > 0 && all.every((r) => r === 'pass') ? 'passed' : 'incomplete';
}

/** What a deviation must explain before the test can be approved. */
export function needs(t: Test): Need[] {
  const result = outcome(t), found: Need[] = result === 'passed' ? [] : [result];
  if (t.testedOn && t.equipment.some((e) => e.calibrationDue !== null && e.calibrationDue < t.testedOn!)) found.push('calibration');
  return found;
}

/** TST-2: what must be recorded before the tester signs. */
export function testProblems(t: Test, today: string): string[] {
  const problems = [...missing(t.samples, 'the identification of the samples'), ...passProblems(t, t.checks)];
  if (!t.testedOn) problems.push('the test date is missing');
  else if (t.testedOn > today) problems.push('the test date is in the future');
  if (t.equipment.length === 0) problems.push('the equipment is missing; for an inspection by eye, say so');
  for (const e of t.equipment) if (e.calibrationDue === null && !e.note.trim()) problems.push(`${e.name}: enter the calibration due date, or why none is needed`);
  problems.push(...each(t, t.checks, (e, _, where) => {
    if (!e.result) return `${where}: the result is missing`;
    return e.result === 'not_tested' && !e.observation.trim() && `${where}: say why it was not tested`;
  }));
  return problems;
}

/** A failed or incomplete test cannot be explained away: it needs a retest or a design change (TST-3). */
export function deviationProblems(d: Deviation): string[] {
  const problems = [...missing(d.description, 'the description'), ...missing(d.assessment, 'the assessment')];
  if (!d.disposition) problems.push('the decision is missing');
  else if (d.disposition === 'results_valid' && (d.covers.includes('failed') || d.covers.includes('incomplete'))) problems.push('a failed or incomplete test needs a retest or a design change (TST-3)');
  return problems;
}
/** Needs that no closed deviation explains. */
export const unexplained = (t: Test, closed: Deviation[]): Need[] => needs(t).filter((n) => !closed.some((d) => d.covers.includes(n)));

const reasons: Record<Need, string> = { failed: 'it failed', incomplete: 'it is incomplete', calibration: 'the calibration of its equipment had expired' };
export const needText = (n: Need) => reasons[n];
