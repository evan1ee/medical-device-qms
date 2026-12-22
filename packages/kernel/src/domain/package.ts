import { ensure } from './errors.ts';
import type { RecordMeaning } from './record.ts';

export type RevisionStatus = 'draft' | 'in_review' | 'released' | 'superseded' | 'withdrawn' | 'discarded';
export type PackageStatus = 'open' | 'in_review' | 'approved' | 'released' | 'cancelled';
export type PackageKind = 'baseline' | 'administrative' | 'settings' | 'change';
export type ChangePath = 'minor' | 'major';
export type EntryAction = 'release' | 'withdraw';
/** Meanings used on a package. */
export type PackageMeaning = 'authored' | 'reviewed' | 'approved';
export type Meaning = PackageMeaning | RecordMeaning;

const transitions: Record<PackageStatus, PackageStatus[]> = {
  open: ['in_review', 'cancelled'],
  in_review: ['open', 'approved', 'cancelled'],
  approved: ['open', 'released', 'cancelled'],
  released: [],
  cancelled: [],
};

export function ensurePackageMove(from: PackageStatus, to: PackageStatus): void {
  ensure(transitions[from].includes(to), `a package that is ${from.replace('_', ' ')} cannot become ${to.replace('_', ' ')}`);
}

/** Revision numbers are shown as letters: 1 = A, 26 = Z, 27 = AA. */
export function revisionLabel(n: number): string {
  let label = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
  return label;
}

export type PackageEntryFacts = { key: string; action: EntryAction; previouslyReleased: boolean; approvalClass: string };

/** Rules on what a package may contain, by kind. Returns readable problems. */
export function packageContentProblems(kind: PackageKind, changeRequestRef: string | null, entries: PackageEntryFacts[]): string[] {
  const problems: string[] = [];
  if (entries.length === 0) problems.push('the package is empty');
  for (const e of entries) {
    const changesReleased = e.previouslyReleased || e.action === 'withdraw';
    if (kind === 'baseline' && changesReleased) problems.push(`${e.key} was released before, so it cannot be in a baseline (CHG-1)`);
    if (kind === 'administrative' && (!e.previouslyReleased || e.action === 'withdraw')) problems.push(`${e.key} is not a correction of released content`);
    if ((kind === 'settings') !== (e.approvalClass === 'settings')) problems.push(`${e.key} does not belong in a package of kind ${kind}`);
    if (changesReleased && !changeRequestRef) problems.push(`${e.key} was released before, so a Change Request reference is required (CHG-1)`);
  }
  if ((kind === 'change' || kind === 'administrative') && !changeRequestRef) problems.push('a Change Request reference is required (CHG-1)');
  return [...new Set(problems)];
}
