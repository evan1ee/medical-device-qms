import { aspects, missing, type Aspect, type ControlConclusion, type RiskEvaluation } from './types.ts';

/** Links from a conclusion to its control and to the design outputs that show it, and from the overall evaluation to every risk record. */
export const CONCLUDES_ON = 'concludes_on', SHOWN_BY = 'shown_by', CONSIDERS = 'considers';

/** RSK-4. Whether the evidence is good enough stays a person's judgment; that there is some is checked. */
export function conclusionProblems(c: ControlConclusion, linked: { controls: number; outputs: number; tests: number }): string[] {
  const problems = missing(c.rationale, 'the reasoning');
  if (!c.result) problems.push('the conclusion is missing (RSK-4)');
  if (linked.controls !== 1) problems.push('it must be linked to exactly one risk control');
  const evidence = linked.tests + c.fileIds.length + (c.aspect === 'implemented' ? linked.outputs : 0);
  if (evidence === 0) problems.push(c.aspect === 'implemented' ? 'it needs a linked design output, approved test or evidence file (RSK-4)' : 'it needs an approved test or evidence file; a design output alone does not show an effect (RSK-4)');
  return problems;
}

type Pinned = { itemId: string; key: string; hash: string };
export type RiskOverview = {
  hazards: { itemId: string; key: string; applies: boolean; inForce: boolean }[];
  /** Safety lines only. */
  lines: { key: string; inForce: boolean; hazardItemId: string | null; controlItemIds: string[]; acceptable: boolean }[];
  controls: { itemId: string; key: string }[];
  /** `sound` means that nothing it rests on changed since it was made. */
  conclusions: { key: string; controlItemId: string; aspect: Aspect; result: string; inForce: boolean; sound: boolean }[];
  plans: number;
  toConsider: (Pinned & { revisionId: string })[];
  considered: Pinned[];
};

export const uncovered = (o: RiskOverview): string[] => o.hazards.filter((h) => h.applies && !o.lines.some((l) => l.inForce && l.hazardItemId === h.itemId)).map((h) => h.key);
/** Controls that a safety line relies on, without a sound positive conclusion on both aspects. */
export const openControls = (o: RiskOverview): { key: string; aspect: Aspect }[] => o.controls.filter((c) => o.lines.some((l) => l.controlItemIds.includes(c.itemId)))
  .flatMap((c) => aspects.filter((a) => !o.conclusions.some((x) => x.controlItemId === c.itemId && x.aspect === a && x.result === 'yes' && x.inForce && x.sound)).map((aspect) => ({ key: c.key, aspect })));
export const notConsidered = (o: RiskOverview): string[] => o.toConsider.filter((r) => !o.considered.some((c) => c.itemId === r.itemId && c.hash === r.hash)).map((r) => r.key);

/** RSK-2, RSK-4, RSK-6. The result is entered by a person and never suggested. */
export function evaluationProblems(e: RiskEvaluation, o: RiskOverview): string[] {
  const problems = missing(e.rationale, 'the reasoning');
  if (!e.result) problems.push('a person must enter the conclusion (RSK-6)');
  if (o.plans === 0) problems.push('the product has no released Risk Plan (RSK-1)');
  if (o.hazards.length === 0) problems.push('the product has no hazards listed (RSK-2)');
  for (const r of [...o.hazards, ...o.lines]) if (!r.inForce) problems.push(`${r.key} is neither released nor in this package`);
  for (const key of uncovered(o)) problems.push(`${key} has no safety line (RSK-2)`);
  for (const c of openControls(o)) problems.push(`${c.key} has no valid conclusion that it is ${c.aspect} (RSK-4)`);
  const open = notConsidered(o);
  if (open.length) problems.push(`it was not made with the current ${open.join(', ')}; consider all current risks again (RSK-6)`);
  return problems;
}
