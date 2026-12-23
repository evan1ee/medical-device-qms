import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Effectivity, OldPart, ReleaseDecision, EvidenceReview } from '../lib/types.ts';

export const reviewTexts = [['results', 'Why the evidence is enough', 'Say so too if no test was needed.'], ['controls', 'Do the risk controls still work?', ''], ['residualRisk', 'Is the residual risk acceptable?', '']] as const;
export const startNames: Record<string, string> = { release: 'With the release', date: 'From a date', lot: 'From a lot', condition: 'From a condition' };
export const oldPartNames = [['stock', 'Parts in stock'], ['inWork', 'Work in progress'], ['inField', 'Devices in the field']] as const;
export const effectNames: Record<string, string> = { none: 'None affected', affected: 'Affected' };
const startText = ({ from, value }: Effectivity['start']) => (from === 'release' ? startNames.release! : from ? `${startNames[from]!}: ${value}` : '');
const partText = (p: OldPart) => (p.effect ? `${effectNames[p.effect]}. ${p.note}` : p.note);
const bodyText = (d: ReleaseDecision['bodyDecision']) => (d ? `${d.needed ? 'The notified body must be told' : 'The notified body need not be told'}. ${d.reason}${d.answer ? `\nIts answer: ${d.answer}` : ''}\n${d.name}${d.actingForName ? ` for ${d.actingForName}` : ''}` : '');

function Row({ title, now, before }: { title: string; now: string; before: string | undefined }) {
  const changed = before !== undefined && before !== now;
  return <div className={changed ? 'changed' : ''}><dt>{title}{changed && ' (changed)'}</dt><dd>{changed && <><del>{before}</del> → </>}{now || <em>empty</em>}</dd></div>;
}
const Wide = ({ title, children }: { title: string; children: ReactNode }) => <div className="wide"><dt>{title}</dt><dd>{children}</dd></div>;

/** The judgment on the evidence, as signers read it. */
export function ReviewContent({ review: r, previous }: { review: EvidenceReview; previous?: EvidenceReview | undefined }) {
  return (
    <dl>
      {reviewTexts.map(([name, title]) => <Row key={name} title={title} now={r[name]} before={previous?.[name]} />)}
      <Wide title="Records reviewed">{r.records.length ? <ul>{r.records.map((x) => <li key={x.itemId}><Link href={`/items/${x.itemId}`}>{x.key}</Link>, revision {x.label}{x.action === 'withdraw' && ', to be withdrawn'}</li>)}</ul> : <em>none</em>}</Wide>
      <Wide title="Tests made for this change">{r.tests.length ? <ul>{r.tests.map((t) => <li key={t.recordId}><Link href={`/quality-records/${t.recordId}`}>{t.key}</Link>{t.note && `: ${t.note}`}</li>)}</ul> : <em>none</em>}</Wide>
    </dl>
  );
}
export const EffectivityRows = ({ of: e, previous }: { of: Effectivity; previous?: Effectivity | undefined }) => <><Row title="Applies" now={startText(e.start)} before={previous && startText(previous.start)} />{oldPartNames.map(([name, title]) => <Row key={name} title={title} now={partText(e[name])} before={previous && partText(previous[name])} />)}</>;
export function DecisionContent({ decision: d, previous }: { decision: ReleaseDecision; previous?: ReleaseDecision | undefined }) {
  return <dl><EffectivityRows of={d} previous={previous} /><Row title="Notified body" now={bodyText(d.bodyDecision)} before={previous && bodyText(previous.bodyDecision)} /></dl>;
}
