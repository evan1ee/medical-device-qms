/** The content of one record as an agent sees it. Numbers are exact decimals written as text. Blank means unknown. */
export type Fields = { [field: string]: string | null };
export type Answer = { question: string; answer: string };
export type SnapshotRecord = { id: string; kind: string; revision: string; status: string; hash: string; content: Fields };
/** Everything the agent gets, and nothing else. Its hash proves what was sent (AIW-3). */
export type Snapshot = {
  /** Version of the proposal format. */
  format: 1;
  task: string; type: string; goal: string; notes: string; answers: Answer[];
  instructions: { id: string; revision: string; text: string };
  product: string; records: SnapshotRecord[];
  /** The drafts it may suggest changes to. New records are always allowed. */
  mayRevise: string[];
};

/** `source` is a record in the snapshot, "notes", "answers", or a declared extra source. Null means that there is none. */
export type Claim = { about: string[]; text: string; source: string | null };
export type Suggestion = { kind: 'new_item' | 'revised_item'; target: string | null; baseHash: string | null; content: Fields; claims: Claim[]; assumptions: string[] };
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
/** The records of the snapshot that a suggestion changes or relies on. */
export const recordsUsed = (s: Suggestion, snapshot: Snapshot): string[] => [...new Set([s.target, ...s.claims.map((c) => c.source)])].filter((id): id is string => recordIn(snapshot, id) !== undefined);

/** Everything wrong with a proposal of valid form. One problem refuses the whole proposal, so the agent can correct it. */
export function proposalProblems(p: Proposal, snapshot: Snapshot, snapshotHash: string): ProposalProblem[] {
  const problems: ProposalProblem[] = [], add = (suggestion: number | null, message: string) => problems.push({ suggestion, message });
  if (p.task !== snapshot.task) add(null, `it answers task ${p.task}, not ${snapshot.task}`);
  if (p.snapshotHash !== snapshotHash) add(null, 'its snapshot hash is not the one of this task');
  if (p.suggestions.length === 0 && p.openQuestions.length === 0) add(null, 'it contains neither suggestions nor questions');
  const own = new Set([...snapshot.records.map((r) => r.id), ...(blank(snapshot.notes) ? [] : [NOTES]), ...(snapshot.answers.length ? [ANSWERS] : [])]);
  for (const source of p.extraSources) if (own.has(source)) add(null, `"${source}" is part of the task, so it is no extra source`);
  const known = new Set([...own, ...p.extraSources]), targets = new Set<string>();
  p.suggestions.forEach((s, i) => {
    const n = i + 1, base = recordIn(snapshot, s.target);
    if (s.kind === 'new_item') {
      if (s.target !== null || s.baseHash !== null) add(n, 'a new record has neither a target nor a base hash');
    } else if (!base || !snapshot.mayRevise.includes(base.id)) add(n, `this task does not allow changes to ${s.target ?? 'an unnamed record'}`);
    else {
      if (s.baseHash !== base.hash) add(n, `its base hash is not the one of ${base.id}`);
      if (targets.has(base.id)) add(n, `${base.id} already has a suggestion; put all its changes into one`);
      targets.add(base.id);
      if (changedFields(s, base.content).length === 0) add(n, `it changes nothing in ${base.id}`);
    }
    for (const c of s.claims) if (c.source !== null && !known.has(c.source)) add(n, `"${c.source}" is neither in the task nor a declared extra source`);
    if (s.kind === 'revised_item' && !(base && snapshot.mayRevise.includes(base.id))) return; // Nothing to compare it with.
    const covered = new Set(s.claims.flatMap((c) => c.about));
    for (const f of changedFields(s, s.kind === 'revised_item' ? base!.content : undefined)) if (!covered.has(f)) add(n, `no claim says what ${f} is based on`);
  });
  return problems;
}
