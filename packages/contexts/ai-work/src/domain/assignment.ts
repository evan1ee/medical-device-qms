import { changedFields, sameFields, type Claim, type Fields } from './proposal.ts';

/** Sources in an assignment that are not records. Answers and notes are numbered, such as "answer 2" and "note 1". */
export const OBJECTIVE = 'objective', FIRST_ASSESSMENT = 'first assessment';
export type PreparedInput = { kind: string; target: string | null; content: Fields; claims: Claim[]; assumptions: string[]; replaces: number | null };

/** Everything wrong with a prepared record. `known` holds what the agent has read in this assignment. */
export function preparedProblems(p: PreparedInput, base: Fields | null, known: Set<string>): string[] {
  const problems: string[] = [], changed = changedFields({ content: p.content } as Parameters<typeof changedFields>[0], base ?? undefined), covered = new Set(p.claims.flatMap((c) => c.about));
  if (!changed.length) problems.push(base ? `it changes nothing in ${p.target}` : 'it is empty');
  for (const f of changed) if (!covered.has(f)) problems.push(`no claim says what ${f} is based on`);
  for (const c of p.claims) if (c.source !== null && !known.has(c.source)) problems.push(`"${c.source}" was not read in this assignment, so it cannot be a source; read it first, or set the source to null`);
  return problems;
}
/** What acceptance would write: only what the agent changed, on top of the record as it is now. */
export const preparedResult = (content: Fields, base: Fields | null, now: Fields | undefined): Fields => (base && now ? { ...now, ...Object.fromEntries(Object.keys(content).filter((f) => !sameFields({ [f]: content[f]! }, { [f]: base[f] ?? null })).map((f) => [f, content[f]!])) } : content);
