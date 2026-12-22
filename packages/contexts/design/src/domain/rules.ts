export type UserNeed = { productItemId: string; statement: string; source: string };
/** Limits are exact decimals written as text, for example "25.0". */
export type DesignInput = { productItemId: string; statement: string; otherSource: string; acceptanceCriterion: string; lowerLimit: string | null; upperLimit: string | null; unit: string };
export type DesignOutput = { productItemId: string; partItemId: string | null; title: string; documentNumber: string; documentRevision: string; documentLocation: string };

/** Links from a design input to its user needs or risk controls, and from a design output to the inputs it fulfills. */
export const DERIVED_FROM = 'derived_from', FULFILLS = 'fulfills';

const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);

export const needProblems = (n: UserNeed): string[] => [...missing(n.statement, 'the statement'), ...missing(n.source, 'the source')];

/** DES-1. Whether a criterion is truly measurable stays the reviewer's judgment. */
export function inputProblems(i: DesignInput, linkedSources: number): string[] {
  const problems = missing(i.statement, 'the statement');
  if (linkedSources === 0 && !i.otherSource.trim()) problems.push('it needs a linked user need, a linked risk control or another source (DES-1)');
  if (!i.acceptanceCriterion.trim()) problems.push('the acceptance criterion is missing (DES-1)');
  const hasLimit = i.lowerLimit !== null || i.upperLimit !== null;
  if (hasLimit && !i.unit.trim()) problems.push('a limit needs a unit (DES-1)');
  if (i.lowerLimit !== null && i.upperLimit !== null && Number(i.lowerLimit) > Number(i.upperLimit)) problems.push('the lower limit is above the upper limit (DES-1)');
  return problems;
}

export const outputProblems = (o: DesignOutput): string[] => [
  ...missing(o.title, 'the title'), ...missing(o.documentNumber, 'the drawing or document number'),
  ...missing(o.documentRevision, 'the exact document revision'), ...missing(o.documentLocation, 'the document location'),
];
