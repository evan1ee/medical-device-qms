import { authorities, FIRST_MARKET, type MarketsNow } from './markets.ts';

/** One record of the change, exactly as it is judged and later released or withdrawn. */
export type Reviewed = { itemId: string; revisionId: string; key: string; label: string; hash: string; action: 'release' | 'withdraw' };
export type ReviewedTest = { recordId: string; key: string; hash: string; /** Why the result still counts, if the tested content was edited afterwards. */ note: string };
export type ReviewText = { results: string; controls: string; residualRisk: string };
/** What Gate 2 approves, or the combined gate of a minor change. */
export type Review = ReviewText & { changeRequestId: string; planRevisionId: string; records: Reviewed[]; tests: ReviewedTest[] };

export type TestNow = { recordId: string; key: string; hash: string; /** Why it cannot count. */ problems: string[]; /** Tested content that was edited since. */ edited: string[] };
export type State = { planRevisionId: string | null; records: Reviewed[]; missing: string[]; tests: TestNow[] };

const recordsOf = (list: Reviewed[]) => list.map((r) => `${r.action} ${r.revisionId} ${r.hash}`).sort().join();
const testsOf = (list: { recordId: string; hash: string }[]) => list.map((t) => `${t.recordId} ${t.hash}`).sort().join();
export const sameRecords = (a: Reviewed[], b: Reviewed[]): boolean => recordsOf(a) === recordsOf(b);

/** Readable reasons why the evidence cannot be approved. The same for Gate 2 and the combined minor gate (CHG-4, CHG-12). */
export function reviewProblems(r: Review, now: State): string[] {
  const problems: string[] = [];
  for (const [text, name] of [[r.results, 'why the evidence is enough'], [r.controls, 'whether the risk controls still work'], [r.residualRisk, 'whether the residual risk is acceptable']] as const) if (!text.trim()) problems.push(`the review does not say ${name}`);
  if (now.planRevisionId === null) problems.push('Gate 1 has not approved the plan as it is now (CHG-8)');
  problems.push(...now.missing);
  if (r.planRevisionId !== now.planRevisionId || !sameRecords(r.records, now.records) || testsOf(r.tests) !== testsOf(now.tests)) problems.push('a record, a test or the plan changed after this review was saved, so it must be reviewed again (CHG-12)');
  for (const t of now.tests) {
    problems.push(...t.problems.map((p) => `${t.key}: ${p} (CHG-12)`));
    if (t.edited.length && !r.tests.find((x) => x.recordId === t.recordId)?.note.trim()) problems.push(`${t.key} tested ${t.edited.join(' and ')} before the last edit; explain why the result still counts, or repeat the test (CHG-12)`);
  }
  return problems;
}

export const starts = ['', 'release', 'date', 'lot', 'condition'] as const;
/** From when the change applies. The value is a date such as 2027-01-31, a lot number or a condition. */
export type Start = { from: (typeof starts)[number]; value: string };
export const oldParts = ['stock', 'inWork', 'inField'] as const;
export const oldPartEffects = ['', 'none', 'affected'] as const;
/** What happens to parts made before the change. The note says why, or what to do with them. */
export type OldPart = { effect: (typeof oldPartEffects)[number]; note: string };
export type Effectivity = { start: Start } & Record<(typeof oldParts)[number], OldPart>;
export const reports = ['none', 'before', 'after'] as const;
/** Whether the authority of one market must be told, and whether the release waits for its answer. A report after the release becomes a follow-up action of the person who decided (CHG-13). */
export type MarketDecision = { market: string; report: (typeof reports)[number]; reason: string; answer: string; later: { actionId: string; dueOn: string } | null };
/** The final decisions of the Regulatory Lead. `seenHash` shows for which plan and records they were made. A decision from before several markets is about the notified body only. */
export type BodyDecision = { markets?: MarketDecision[]; needed?: boolean; reason?: string; answer?: string; userId: string; name: string; actingForName: string | null; seenHash: string };
export const decisionsOf = (b: BodyDecision): MarketDecision[] => b.markets ?? [{ market: FIRST_MARKET, report: b.needed ? 'before' : 'none', reason: b.reason!, answer: b.answer!, later: null }];
export type ReleaseDecision = Effectivity & { changeRequestId: string; bodyDecision: BodyDecision | null };

/** Refuses days that do not exist, such as 31 February. */
export const isDate = (v: string) => { const t = Date.parse(`${v}T00:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(v); };
const names = { stock: 'parts in stock', inWork: 'work in progress', inField: 'devices in the field' };

/** Readable reasons why nothing can be released under this decision yet (CHG-5). `seenHash` is the plan and records as they are now. */
export function decisionProblems(d: ReleaseDecision, seenHash: string, today: string, now: MarketsNow): string[] {
  const problems: string[] = [], { from, value } = d.start;
  if (!from) problems.push('it does not say from when the change applies (CHG-5)');
  else if (from !== 'release' && !value.trim()) problems.push(`the ${from} from which the change applies is missing (CHG-5)`);
  else if (from === 'date' && !isDate(value)) problems.push('the start is not a valid date (CHG-5)');
  else if (from === 'date' && value < today) problems.push('the start date is in the past, before the release (CHG-5)');
  for (const part of oldParts) if (!d[part].effect || !d[part].note.trim()) problems.push(`a decision with a reason for ${names[part]} is missing (CHG-5)`);
  const b = d.bodyDecision, made = b ? decisionsOf(b) : [], without = now.markets.filter((m) => !made.some((x) => x.market === m.code)), concerned = now.markets.filter((m) => !without.includes(m));
  problems.push(...now.problems);
  if (without.length) problems.push(`the Regulatory Lead has not decided on ${authorities(without)} (CHG-5)`);
  if (b && concerned.length && b.seenHash !== seenHash) problems.push(`the plan or a record changed after the decision on ${authorities(concerned)}, so the Regulatory Lead must decide again (CHG-5)`);
  for (const m of concerned) {
    const x = made.find((y) => y.market === m.code)!;
    if (x.report === 'before' && !x.answer.trim()) problems.push(`${m.authority} must be told, and its answer is not recorded yet (CHG-5)`);
    if (x.report === 'after' && !m.laterReport) problems.push(`${m.authority} must be told before the release, so the Regulatory Lead must decide again (CHG-5)`);
  }
  return problems;
}
