import Link from 'next/link';
import { noUpdateNeeded } from '../app/actions.ts';
import { time } from '../lib/kinds.ts';
import type { Person, Updates } from '../lib/types.ts';
import { ActionForm } from './action-form.tsx';
import { Badge, Reason } from './content.tsx';

const words = { added: 'New', removed: 'No longer shown', changed: 'Changed' };

/** What changed in the records since a document was released, and what people decided about it. */
export function DocumentUpdates({ revisionId, label, updates: u, people, draft }: { revisionId: string; label: string; updates: Updates; people: Person[]; draft: string | undefined }) {
  if (u.changes.length === 0 && u.decisions.length === 0) return null;
  return (
    <section>
      <h2>Changes since revision {label} was released {u.outdated && <Badge code="outdated" />}</h2>
      {u.changes.length === 0 ? <p>The records are again as the document shows them.</p> : (
        <div className="scroll shown"><table><thead><tr><th>Where</th><th>Record</th><th>Change</th><th>In the document</th><th>Today</th></tr></thead>
          <tbody>{u.changes.flatMap((c, i) => (c.details.length ? c.details : [{ name: '', before: '', after: '' }]).map((d, n) => (
            <tr key={`${i}-${n}`}><td>{n === 0 && c.place}</td><td>{n === 0 && c.record && <Link href={`/numbers/${c.record}`}>{c.record}</Link>}</td><td>{d.name ? `${words[c.kind]}: ${d.name}` : words[c.kind]}</td><td>{d.before}</td><td>{d.after}</td></tr>)))}</tbody></table></div>
      )}
      {u.decisions.map((d, i) => <p key={d.id}>{people.find((p) => p.id === d.decidedBy)?.name} decided on {time(d.decidedAt)} that no update was needed: {d.reason}{i === 0 && u.outdated && <strong> The records changed again since then.</strong>}</p>)}
      {u.outdated && <>
        <p>Revision {label} stays valid until someone acts. {draft ? `Update it in draft ${draft}, or record why no update is needed.` : 'Start a new revision, or record why no update is needed.'}</p>
        <details><summary>No update is needed</summary>
          <p className="soft">This covers only the changes listed here. If the records change again, the document is marked again.</p>
          <ActionForm action={noUpdateNeeded} submit="Record decision" quiet hidden={{ revisionId, basedOn: u.basedOn }}><Reason id="no-update" text="Why no update is needed" /></ActionForm>
        </details>
      </>}
    </section>
  );
}
