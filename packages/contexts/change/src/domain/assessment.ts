/**
 * The Change Impact Engine. It applies the rules of released procedures to the facts of a change, and nothing else.
 * The same facts and rules always give the same result. What is not known never counts as "not applicable" (CHG-15).
 */
export type RuleTest = { type: 'always' } | { type: 'changes'; kinds: string[] } | { type: 'next_to'; kinds: string[] } | { type: 'yes'; question: string };
export type ActivityRule = { id: string; title: string; when: { match: 'any' | 'all'; tests: RuleTest[] }; personDecides: boolean; role: string; evidence: string; approvals: string; completion: string; section: string; dependsOn: string[] };
/** One released revision of a procedure. */
export type Rules = { itemId: string; revisionId: string; key: string; label: string; hash: string; number: string; title: string; questions: { id: string; text: string }[]; activities: ActivityRule[] };
export type ProcedureRef = Pick<Rules, 'itemId' | 'revisionId' | 'key' | 'label' | 'hash' | 'number' | 'title'>;

export const factAnswers = ['yes', 'no', 'not_sure'] as const;
/** An answer counts only for the revision of the procedure that asked. */
export type FactAnswer = { procedureRevisionId: string; question: string; answer: (typeof factAnswers)[number]; reason: string; /** An agent only suggests. */ by: 'person' | 'agent'; name: string };
/** A record that the change changes, as it was assessed. */
export type ScopeRecord = { itemId: string; revisionId: string; key: string; label: string; type: string };
export type NextRecord = { itemId: string; key: string; type: string; because: string };
/** A person's decision about one activity. `seen` identifies what they saw, so it ends when that changes. */
export type ActivityDecision = { activity: string; applies: boolean; reason: string; userId: string; name: string; seen: string };

export const states = ['required', 'not_applicable', 'pending', 'person'] as const;
/** `pending`: information is missing. `person`: only a person can decide. */
export type ActivityState = (typeof states)[number];
export type Activity = {
  id: string; title: string; state: ActivityState; justification: string; source: { procedure: string; number: string; title: string; revision: string; revisionId: string; section: string };
  role: string; evidence: string; approvals: string; completion: string; dependsOn: string[]; decision: Pick<ActivityDecision, 'applies' | 'reason' | 'name'> | null;
};
export type Facts = { scope: ScopeRecord[]; next: NextRecord[]; procedures: Rules[]; answers: FactAnswer[]; decisions: ActivityDecision[] };

type Truth = 'true' | 'false' | 'unknown' | 'person';
type Found = { truth: Truth; why: string };
export const activityId = (procedureItemId: string, rule: string) => `${procedureItemId}/${rule}`;

function judge(t: RuleTest, p: Rules, f: Facts, kindName: (type: string) => string): Found {
  if (t.type === 'always') return { truth: 'true', why: 'it applies to every change' };
  if (t.type === 'yes') {
    const question = p.questions.find((q) => q.id === t.question)?.text ?? 'an unknown question', a = f.answers.find((x) => x.procedureRevisionId === p.revisionId && x.question === t.question);
    if (!a) return { truth: 'unknown', why: `nobody has answered "${question}"` };
    const said = `"${question}" was answered ${a.answer.replace('_', ' ')} by ${a.name}${a.reason ? `: ${a.reason}` : ''}`;
    if (a.answer === 'yes') return { truth: 'true', why: said };
    return a.answer === 'no' && a.by === 'person' ? { truth: 'false', why: said } : { truth: 'person', why: a.answer === 'no' ? `${said}. A person must confirm a no from an agent` : said };
  }
  const names = t.kinds.map((k) => kindName(k).toLowerCase()).join(' or ');
  if (!f.scope.length) return { truth: 'unknown', why: 'it is not known yet which records change' };
  if (t.type === 'changes') {
    const hit = f.scope.filter((s) => t.kinds.includes(s.type));
    return hit.length ? { truth: 'true', why: `${hit.map((s) => s.key).join(', ')} ${hit.length === 1 ? 'changes' : 'change'}` } : { truth: 'false', why: `no ${names} changes` };
  }
  const near = f.next.filter((n) => t.kinds.includes(n.type)), also = f.scope.filter((s) => t.kinds.includes(s.type));
  if (near.length || also.length) return { truth: 'true', why: [...new Set([...also.map((s) => `${s.key} changes`), ...near.map((n) => `${n.key} ${n.because}`)])].join('; ') };
  return { truth: 'person', why: `no ${names} is linked to a changed record. A missing link does not show that none is affected` };
}

/** One result per activity of every procedure in force. A person's decision can settle what is open or add work, but never remove what a rule requires. */
export function assess(f: Facts, kindName: (type: string) => string, seenOf: (a: Omit<Activity, 'decision'>) => string): Activity[] {
  return f.procedures.flatMap((p) => p.activities.map((rule): Activity => {
    const all = rule.when.tests.map((t) => judge(t, p, f, kindName)), has = (x: Truth) => all.some((a) => a.truth === x), any = rule.when.match === 'any';
    const settled: Truth = any ? 'true' : 'false', other: Truth = any ? 'false' : 'true';
    const truth: Truth = has(settled) ? settled : has('unknown') ? 'unknown' : has('person') ? 'person' : other;
    const why = all.filter((a) => a.truth === truth).map((a) => a.why).join('; ') || 'its procedure does not say when it applies';
    const state: ActivityState = !all.length ? 'person' : truth === 'unknown' ? 'pending' : truth === 'false' ? 'not_applicable' : truth === 'person' || rule.personDecides ? 'person' : 'required';
    const base = {
      id: activityId(p.itemId, rule.id), title: rule.title, state, justification: `${why[0]!.toUpperCase()}${why.slice(1)}.${truth === 'true' && rule.personDecides ? ' The procedure leaves the decision to a person.' : ''}`,
      source: { procedure: p.key, number: p.number, title: p.title, revision: p.label, revisionId: p.revisionId, section: rule.section },
      role: rule.role, evidence: rule.evidence, approvals: rule.approvals, completion: rule.completion, dependsOn: rule.dependsOn.map((d) => activityId(p.itemId, d)),
    };
    const d = f.decisions.find((x) => x.activity === base.id && x.seen === seenOf(base));
    if (!d || state === 'required' || state === 'pending') return { ...base, decision: null };
    return { ...base, state: d.applies ? 'required' : 'not_applicable', decision: { applies: d.applies, reason: d.reason, name: d.name } };
  }));
}

/** Why a person cannot confirm this assessment yet. */
export function confirmationProblems(scope: ScopeRecord[], activities: Activity[]): string[] {
  return [
    ...(scope.length ? [] : ['name the records that change first (CHG-15)']),
    ...activities.filter((a) => a.state === 'pending').map((a) => `"${a.title}" is still pending, because information is missing (CHG-15)`),
    ...activities.filter((a) => a.state === 'person').map((a) => `"${a.title}" needs a decision by a person (CHG-15)`),
  ];
}
/** The questions that some activity depends on and that have no answer yet for this revision. */
export const openQuestions = (f: Pick<Facts, 'procedures' | 'answers'>) => f.procedures.flatMap((p) => p.questions.filter((q) => !f.answers.some((a) => a.procedureRevisionId === p.revisionId && a.question === q.id)).map((q) => ({ procedureRevisionId: p.revisionId, procedure: p.key, number: p.number, question: q.id, text: q.text })));
export type Outcome = { activity: string; text: string; evidence: string[]; byName: string; at: Date };
/** Required activities that have no outcome yet (CHG-17). */
export const unfinished = (activities: Activity[], outcomes: Pick<Outcome, 'activity'>[]): Activity[] => activities.filter((a) => a.state === 'required' && !outcomes.some((o) => o.activity === a.id));
