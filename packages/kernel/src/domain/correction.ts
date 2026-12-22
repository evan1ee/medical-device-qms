import { contentHash, type Json } from './hash.ts';

/** Record numbers, numbers with their sign, and signs that compare. In a requirement they carry the meaning. */
const figures = (value: Json | undefined): string => (JSON.stringify(value ?? null).match(/[A-Z]{1,5}-\d+|(?:(?<![\w)])[-−+])?\d+(?:[.,]\d+)*|[<>≤≥±]/g) ?? []).join(' ');
const readable = (field: string): string => field.replace(/ItemId$|Id$|Ids$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/**
 * CHG-7: what differs between two revisions beyond wording. `wording` names the fields that are plain text. Everything else,
 * including any field that nobody listed, must stay the same. Whether the wording keeps its meaning is the approver's judgment.
 */
export function correctionProblems(before: Json, after: Json, wording: readonly string[]): string[] {
  const fields = (v: Json): Record<string, Json> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : { content: v }), a = fields(before), b = fields(after), problems: string[] = [];
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (contentHash(a[f] ?? null) === contentHash(b[f] ?? null)) continue;
    if (!wording.includes(f)) problems.push(`${readable(f)} changed`);
    else if (figures(a[f]) !== figures(b[f])) problems.push(`a number or comparison in ${readable(f)} changed`);
  }
  return problems;
}
