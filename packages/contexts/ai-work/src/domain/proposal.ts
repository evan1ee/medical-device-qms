/** The content of one record as an agent sees it. Numbers are exact decimals written as text. Blank means unknown. */
export type Fields = { [field: string]: string | null };
export type Answer = { question: string; answer: string };
export type SnapshotRecord = { id: string; kind: string; revision: string; status: string; hash: string; content: Fields };
/** What a person decided about a change before the agent saw anything (AIW-5). The plan itself is one of the records. */
export type FirstAssessment = { plan: string; requests: { id: string; title: string; description: string; reason: string }[]; decided: { record: string; decision: 'changes' | 'stays'; note: string }[] };
/** Reads "<from> <relation> <to>". A record that is not in the task is named only by its kind. */
export type RecordLink = { from: string; relation: string; to: string; state?: string; rationale?: string };
/** What people already decided about gaps of this product, so that an agent does not report them again. */
export type KnownGap = { records: string[]; gap: string; decision: 'open gap' | 'no gap'; reason: string };
/** Everything the agent gets, and nothing else. Its hash proves what was sent (AIW-3). */
export type Snapshot = {
  /** Version of the proposal format. */
  format: 1;
  task: string; type: string; goal: string; notes: string; answers: Answer[];
  instructions: { id: string; revision: string; text: string };
  /** Empty if the task is about a change instead. */
  product: string | null; records: SnapshotRecord[];
  /** The records it may make suggestions about. New records are allowed when drafting. */
  mayRevise: string[];
  /** Only for the impacts of a change. */
  firstAssessment?: FirstAssessment;
  /** For impacts and for a check of traceability. */
  links?: RecordLink[];
  /** Only for a check of traceability. */
  knownGaps?: KnownGap[];
};

/** `source` is a record in the snapshot, "notes", "answers", or a declared extra source. Null means that there is none. */
export type Claim = { about: string[]; text: string; source: string | null };
export type Suggestion = { kind: 'new_item' | 'revised_item' | 'possible_impact' | 'possible_gap'; target: string | null; baseHash: string | null; content: Fields; claims: Claim[]; assumptions: string[] };
export type Proposal = {
  task: string; snapshotHash: string; submissionKey: string;
  /** Declared by the agent. The system cannot check it. */
  agent: string; model: string; extraSources: string[];
  suggestions: Suggestion[]; openQuestions: string[];
};
export type ProposalProblem = { suggestion: number | null; message: string };

export const NOTES = 'notes', ANSWERS = 'answers';
const blank = (value: string | null | undefined) => value === null || value === undefined || value.trim() === '';
const same = (a: string | null | undefined, b: string | null | undefined) => (blank(a) && blank(b)) || a === b;
const recordIn = (snapshot: Snapshot, id: string | null) => snapshot.records.find((r) => r.id === id);

/** The fields a suggestion would change. For a new record, these are the ones it fills. */
export const changedFields = (s: Suggestion, base: Fields | undefined): string[] => Object.keys(s.content).filter((f) => !same(s.content[f], base?.[f]));
/** What acceptance would write: only the suggested changes, on top of the draft as it is now. */
export const resulting = (s: Suggestion, base: Fields | undefined, now: Fields | undefined): Fields => (now ? { ...now, ...Object.fromEntries(changedFields(s, base).map((f) => [f, s.content[f]!])) } : s.content);
export const sameFields = (a: Fields, b: Fields): boolean => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((f) => same(a[f], b[f]));
export const isUnsourced = (s: Suggestion): boolean => s.claims.some((c) => c.source === null);
/** What the person already decided about a record of a change. */
export const decidedAbout = (snapshot: Snapshot, id: string | null): Fields | undefined => { const d = snapshot.firstAssessment?.decided.find((x) => x.record === id); return d && { decision: d.decision, note: d.note }; };
/** Why the agent cannot have the task yet: the person has not made their own first assessment (AIW-5). */
export function assessmentProblem(plan: Fields | undefined, a: FirstAssessment | undefined): string | null {
  if (!a || !plan) return 'start the Change Plan first';
  const missing = [...(blank(plan.goal) ? ['what will change'] : []), ...(blank(plan.risk) ? ['the effect on risk'] : []), ...(a.decided.some((d) => !blank(d.note)) ? [] : ['a decision about at least one record, with an explanation'])];
  return missing.length ? `first write your own assessment in ${a.plan}: ${missing.join(', ')}` : null;
}
/** The records of the snapshot that a suggestion changes or relies on. An impact always relies on the plan. */
export const recordsUsed = (s: Suggestion, snapshot: Snapshot): string[] => [...new Set([s.target, snapshot.firstAssessment?.plan ?? null, ...s.claims.map((c) => c.source)])].filter((id): id is string => recordIn(snapshot, id) !== undefined);

const kindsIn = (snapshot: Snapshot): Suggestion['kind'][] => (snapshot.firstAssessment ? ['possible_impact'] : snapshot.knownGaps ? ['possible_gap'] : ['new_item', 'revised_item']);
/** The given records whose links are no longer as the agent read them. A link is not part of a record, so its hash does not show this. */
export function changedLinks(before: RecordLink[], now: RecordLink[], records: string[]): string[] {
  const of = (links: RecordLink[], id: string) => links.filter((l) => l.from === id || l.to === id).map((l) => JSON.stringify([l.from, l.relation, l.to, l.state ?? '', l.rationale ?? ''])).sort().join();
  return records.filter((id) => of(before, id) !== of(now, id));
}
/** Everything wrong with a proposal of valid form. One problem refuses the whole proposal, so the agent can correct it. */
export function proposalProblems(p: Proposal, snapshot: Snapshot, snapshotHash: string): ProposalProblem[] {
  const problems: ProposalProblem[] = [], add = (suggestion: number | null, message: string) => problems.push({ suggestion, message });
  if (p.task !== snapshot.task) add(null, `it answers task ${p.task}, not ${snapshot.task}`);
  if (p.snapshotHash !== snapshotHash) add(null, 'its snapshot hash is not the one of this task');
  // A check may find nothing. Refusing that would push the agent to invent a gap.
  if (!snapshot.knownGaps && p.suggestions.length === 0 && p.openQuestions.length === 0) add(null, 'it contains neither suggestions nor questions');
  const own = new Set([...snapshot.records.map((r) => r.id), ...(blank(snapshot.notes) ? [] : [NOTES]), ...(snapshot.answers.length ? [ANSWERS] : [])]);
  for (const source of p.extraSources) if (own.has(source)) add(null, `"${source}" is part of the task, so it is no extra source`);
  const known = new Set([...own, ...p.extraSources]), targets = new Set<string>();
  p.suggestions.forEach((s, i) => {
    const n = i + 1, base = recordIn(snapshot, s.target);
    if (!kindsIn(snapshot).includes(s.kind)) { add(n, `this kind of task has no suggestion of the kind ${s.kind}`); return; }
    if (s.kind === 'new_item') {
      if (s.target !== null || s.baseHash !== null) add(n, 'a new record has neither a target nor a base hash');
    } else if (!base || !snapshot.mayRevise.includes(base.id)) add(n, s.kind !== 'revised_item' ? `this task does not ask about ${s.target ?? 'an unnamed record'}; name records outside it in openQuestions` : `this task does not allow changes to ${s.target ?? 'an unnamed record'}`);
    else {
      if (s.baseHash !== base.hash) add(n, `its base hash is not the one of ${base.id}`);
      if (s.kind !== 'possible_gap' && targets.has(base.id)) add(n, `${base.id} already has a suggestion; put all its changes into one`);
      targets.add(base.id);
      if (s.kind === 'revised_item' && changedFields(s, base.content).length === 0) add(n, `it changes nothing in ${base.id}`);
    }
    for (const c of s.claims) if (c.source !== null && !known.has(c.source)) add(n, `"${c.source}" is neither in the task nor a declared extra source`);
    if (s.kind !== 'new_item' && !(base && snapshot.mayRevise.includes(base.id))) return; // Nothing to compare it with.
    const covered = new Set(s.claims.flatMap((c) => c.about));
    if (s.kind === 'possible_gap') { if (!covered.has('gap')) add(n, 'no claim says why this is a gap'); return; }
    if (s.kind === 'possible_impact') { if (!covered.has('note')) add(n, 'no claim says why the record may be affected'); return; }
    for (const f of changedFields(s, s.kind === 'revised_item' ? base!.content : undefined)) if (!covered.has(f)) add(n, `no claim says what ${f} is based on`);
  });
  return problems;
}
