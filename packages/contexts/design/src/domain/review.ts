type Stored = string | number | boolean | null | Stored[] | { [field: string]: Stored };
/** `content` is a copy of what was reviewed, so later changes can be compared with it. */
export type Reviewed = { itemId: string; revisionId: string; key: string; label: string; hash: string; content: Stored };
export type Participant = { userId: string; role: string };
export type ReviewAction = { id: string; text: string; ownerId: string; dueOn: string | null; blocking: boolean };
export type Review = {
  productItemId: string; title: string; heldOn: string | null; scope: string; reviewed: Reviewed[]; participants: Participant[]; guests: string; decisions: string; actions: ReviewAction[]; fileIds: string[];
};
const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);

/** `authors` wrote any revision of the reviewed records. */
export function reviewProblems(r: Review, authors: string[], today: string): string[] {
  const problems = [...missing(r.title, 'the title'), ...missing(r.scope, 'the scope'), ...missing(r.decisions, 'the decisions')];
  if (!r.heldOn) problems.push('the date is missing');
  else if (r.heldOn > today) problems.push('the date is in the future');
  if (r.reviewed.length === 0) problems.push('it must name the records that were reviewed');
  if (r.participants.length === 0) problems.push('the participants are missing');
  else if (independent(r, authors).length === 0) problems.push('at least one participant must not have written any of the reviewed records');
  return problems;
}
export const independent = (r: Review, authors: string[]): Participant[] => r.participants.filter((p) => !authors.includes(p.userId));
export const complete = (r: Review, signers: string[]): boolean => r.participants.every((p) => signers.includes(p.userId));
