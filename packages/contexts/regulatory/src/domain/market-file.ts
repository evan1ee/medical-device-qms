import { applicable, type Chosen, type Requirement } from './requirements.ts';

/** A record that shows a requirement, exactly as a person read it: one revision of an item, or one state of an approved record. */
export type Evidence = { kind: 'item' | 'record'; id: string; key: string; version: string; label: string };
export type Applies = '' | 'yes' | 'no';
export type Answer = { code: string; applies: Applies; /** Why it does not apply, or how the evidence shows it. */ note: string; evidence: Evidence[] };
/** What shows that one product meets the requirements of one market. */
export type MarketFile = { productItemId: string; market: string; requirementsRevisionId: string; lines: Answer[] };

/** What a piece of evidence is worth now. `outdated` says that a person must read it again. */
export type EvidenceNow = { evidence: Evidence; state: 'current' | 'not_released' | 'outdated'; /** Empty while it is current. */ problem: string };
export type Around = {
  /** The released requirements of the market, or those released together with the file. */ requirements: { revisionId: string; lines: Requirement[] } | null;
  /** Class and route of the product for this market. */ chosen: Chosen | null; marketName: string;
  now: (e: Evidence) => EvidenceNow;
};
export type LineState = 'open' | 'shown' | 'not_applicable' | 'gap';

/** Why one requirement is not answered yet. Without a problem it is shown, or does not apply. */
export function answerProblem(r: Requirement, a: Answer | undefined, now: Around['now']): string | null {
  if (!a?.applies) return 'nobody has decided whether it applies (MKT-4)';
  if (a.applies === 'no') return a.note.trim() ? null : 'a reason why it does not apply is missing (MKT-4)';
  if (!a.evidence.length) return 'it has no evidence (MKT-4)';
  const open = a.evidence.map(now).filter((e) => e.state !== 'current');
  return open.length ? open.map((e) => e.problem).join(', ') : null;
}
export const stateOf = (r: Requirement, a: Answer | undefined, now: Around['now']): LineState => (!a?.applies ? 'open' : answerProblem(r, a, now) ? 'gap' : a.applies === 'yes' ? 'shown' : 'not_applicable');

/** Readable reasons why a market file cannot be released yet. */
export function fileProblems(f: MarketFile, now: Around): string[] {
  if (!now.requirements) return [`the requirements for ${now.marketName} are not released yet (MKT-4)`];
  if (!now.chosen) return [`the product is not meant for ${now.marketName} (MKT-1)`];
  if (!now.chosen.route) return [`the class and route of the product for ${now.marketName} are not decided (MKT-1)`];
  if (now.requirements.revisionId !== f.requirementsRevisionId) return [`the requirements for ${now.marketName} were revised after this file was saved; take over the new ones (MKT-4)`];
  return applicable(now.requirements.lines, now.chosen).flatMap((r) => { const p = answerProblem(r, f.lines.find((l) => l.code === r.code), now.now); return p ? [`${r.code} ${r.title}: ${p}`] : []; });
}
