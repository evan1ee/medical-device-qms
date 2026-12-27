import { actionProblems, type FollowUpAction } from './closing.ts';
import { authorities, FIRST_MARKET, type MarketsNow } from './markets.ts';

/** One record the plan decides on, as the person saw it. */
export type Impact = { itemId: string; revisionId: string; key: string; label: string; changes: boolean; /** What will change, or why it is not affected. */ note: string };
export const firstViews = ['needed', 'not_needed', 'unclear'] as const;
/** The Regulatory Lead's first view on whether the authority of one market must be told. */
export type MarketView = { market: string; view: (typeof firstViews)[number]; reason: string };
/** `planHash` shows which plan the views were given for. A plan from before several markets has one view and reason of its own, on the notified body. */
export type FirstView = { views?: MarketView[]; view?: MarketView['view']; reason?: string; userId: string; name: string; actingForName: string | null; planHash: string };
export const viewsOf = (f: FirstView): MarketView[] => f.views ?? [{ market: FIRST_MARKET, view: f.view!, reason: f.reason! }];
/** What the plan answers: one decision at triage, and every request merged into it by then. */
export type Basis = { decisionId: number; requests: string[] };
/** The confirmed assessment of activities behind a plan. Its hash is part of what Gate 1 signs. */
export type AssessmentRef = { id: string; number: number; hash: string };
export type PlanText = { goal: string; risk: string; tests: string };
export type Plan = PlanText & { changeRequestId: string; basis: Basis; impacts: Impact[]; /** What must happen before the change can be closed. */ actions: FollowUpAction[]; firstView: FirstView | null; /** Left out if there is none, so that plans from before keep their hash. */ assessment?: AssessmentRef | null };

/** A current record next to one that will change. `because` reads like "depends on DI-012". */
export type Neighbor = { itemId: string; key: string; because: string };
export type Surroundings = { basis: Basis | null; neighbors: Neighbor[]; /** The revision to judge now, by item. None if it was withdrawn. */ current: Map<string, string>; /** Hash of the plan without the first view. */ planHash: string; /** The current confirmed assessment, or why there is none. Null if no procedure with rules is in force. */ assessment?: AssessmentRef | string | null; markets: MarketsNow };

export const sameBasis = (a: Basis, b: Basis | null): boolean => b !== null && a.decisionId === b.decisionId && a.requests.join() === b.requests.join();

/** Readable reasons why Gate 1 cannot approve this plan yet (CHG-9, CHG-10). */
export function planProblems(plan: Plan, now: Surroundings): string[] {
  const problems: string[] = [], decided = new Set(plan.impacts.map((i) => i.itemId)), open = new Map<string, string[]>();
  for (const [text, name] of [[plan.goal, 'what will change'], [plan.risk, 'the effect on risk'], [plan.tests, 'how it will be tested']] as const) if (!text.trim()) problems.push(`the plan does not say ${name}`);
  if (!sameBasis(plan.basis, now.basis)) problems.push('triage decided again, or another request was merged, after this plan was saved; read the request and save the plan again (CHG-9)');
  if (!plan.impacts.some((i) => i.changes)) problems.push('the plan names no record that will change (CHG-9)');
  for (const i of plan.impacts) {
    if (!i.note.trim()) problems.push(`${i.key} needs ${i.changes ? 'a description of what will change' : 'a reason why it is not affected'} (CHG-9)`);
    const current = now.current.get(i.itemId);
    if (!current) problems.push(`${i.key} was withdrawn; remove it from the plan`);
    else if (current !== i.revisionId) problems.push(`${i.key} has a newer revision than the one that was judged (CHG-9)`);
  }
  for (const n of now.neighbors) if (!decided.has(n.itemId)) open.set(n.key, [...(open.get(n.key) ?? []), n.because]);
  for (const [key, because] of open) problems.push(`${key} ${[...new Set(because)].join(' and ')}, so the plan must say whether it changes (CHG-9)`);
  problems.push(...plan.actions.flatMap(actionProblems));
  if (typeof now.assessment === 'string') problems.push(`${now.assessment} (CHG-16)`);
  else if (now.assessment && plan.assessment?.hash !== now.assessment.hash) problems.push('the plan does not contain the confirmed assessment of activities; confirm it again (CHG-16)');
  problems.push(...now.markets.problems);
  const given = plan.firstView ? viewsOf(plan.firstView).map((v) => v.market) : [], without = now.markets.markets.filter((m) => !given.includes(m.code));
  if (without.length) problems.push(`the Regulatory Lead has not given a first view on ${authorities(without)} (CHG-10)`);
  else if (plan.firstView && plan.firstView.planHash !== now.planHash) problems.push('the plan changed after the Regulatory Lead gave their first view, so they must confirm it (CHG-10)');
  return problems;
}
