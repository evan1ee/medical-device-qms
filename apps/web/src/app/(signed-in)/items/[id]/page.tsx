import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge, ContentView, Fields, Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, kindByType, label, time } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { AuditEntry, History, Link as TraceLink, Listed } from '../../../../lib/types.ts';
import { addLink, assessLink, discard, removeLink, revise, saveDraft } from '../../../actions.ts';

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ item, revisions }, links, audit, names] = await Promise.all([get<History>(`items/${id}`), get<{ upstream: TraceLink[]; downstream: TraceLink[] }>(`items/${id}/links`), get<AuditEntry[]>(`audit/item/${id}`), lookups()]);
  const kind = kindByType(item.type);
  const open = revisions.find((r) => ['draft', 'in_review'].includes(r.status)), released = revisions.find((r) => r.status === 'released');
  const current = open ?? released ?? revisions[0]!, draft = open?.status === 'draft' ? open : undefined;
  const upstreamKind = kind?.link ? kindBySlug(kind.link.to) : undefined;
  const candidates = draft && upstreamKind ? await get<Listed[]>(upstreamKind.slug) : [];
  const saved = audit.findLast((a) => ['item created', 'draft opened', 'draft edited'].includes(a.action));
  const linksOf = (revisionId?: string) => links.upstream.filter((l) => l.dependentRevisionId === revisionId);

  return (
    <>
      <div className="top">
        <h1>{item.key} {kind ? String(current.content[kind.title] ?? '') : ''}</h1>
        {item.heldByPackageId && <Link href={`/packages/${item.heldByPackageId}`}>In a package</Link>}
      </div>

      {open && (
        <section>
          <h2>Revision {open.label} <Badge code={open.status} /></h2>
          {draft && saved && <p className="soft" role="status">Last saved by {saved.actorName}, {time(saved.at)}</p>}
          {draft && kind ? (
            // The key reloads the form when the stored draft changes, so an old form never overwrites a colleague's edit.
            <ActionForm key={draft.contentHash} action={saveDraft} submit="Save draft" keep hidden={{ kind: kind.slug, revisionId: draft.id, basedOn: draft.contentHash }}><Fields kind={kind} content={draft.content} names={names} /></ActionForm>
          ) : <ContentView type={item.type} content={open.content} previous={released?.content} names={names} />}
          {draft && !item.heldByPackageId && <details><summary>Discard this draft</summary><ActionForm action={discard} submit="Discard draft" quiet hidden={{ revisionId: draft.id }}><Reason id="discard-reason" /></ActionForm></details>}
        </section>
      )}
      {released && (
        <section>
          <h2>Revision {released.label} <Badge code="released" /></h2>
          <ContentView type={item.type} content={released.content} names={names} />
          {!open && !item.heldByPackageId && <div className="after"><ActionForm action={revise} submit="Start a new revision" quiet hidden={{ itemId: item.id }} /></div>}
        </section>
      )}

      {kind?.link && [open, released].filter((r) => r !== undefined).map((r) => (
        <section key={r.id}>
          <h2>{upstreamKind!.many} for revision {r.label}</h2>
          {linksOf(r.id).length === 0 && <p className="soft">None linked.</p>}
          {linksOf(r.id).map((l) => (
            <div key={l.id} className="field">
              <span><Link href={`/items/${l.upstreamItemId}`}>{l.upstreamKey}</Link> <Badge code={l.state} /> {l.rationale}</span>
              {r.status !== 'in_review' && (
                <details open={l.state === 'suspect'}>
                  <summary>Check this link</summary>
                  <p className="soft">Read {l.upstreamKey} first. Then record why {item.key} is right for it, or change {item.key}.</p>
                  <ActionForm action={assessLink} submit="Confirm link" quiet hidden={{ linkId: l.id }}>
                    <div className="field"><label htmlFor={`upstream-${l.id}`}>Checked against</label><select id={`upstream-${l.id}`} name="upstream">
                      {l.upstreamOpen && <option value={`${l.upstreamOpen.revisionId}|${l.upstreamOpen.hash}`}>The open draft</option>}
                      {l.upstreamReleased && <option value={`${l.upstreamReleased.revisionId}|${l.upstreamReleased.hash}`}>The released revision</option>}
                    </select></div>
                    <Reason id={`rationale-${l.id}`} name="rationale" text="Why it is right" />
                  </ActionForm>
                </details>
              )}
              {r.status === 'draft' && <details><summary>Remove this link</summary><ActionForm action={removeLink} submit="Remove link" quiet hidden={{ linkId: l.id }}><Reason id={`remove-${l.id}`} /></ActionForm></details>}
            </div>
          ))}
          {r === draft && (
            <details open={linksOf(r.id).length === 0}>
              <summary>Add a link</summary>
              <ActionForm action={addLink} submit="Add link" hidden={{ type: kind.link!.type, revisionId: r.id }}>
                <div className="field"><label htmlFor="upstream">{kind.link!.label}</label><select id="upstream" name="upstream" required>
                  <option value="">Choose…</option>
                  {candidates.flatMap((c) => [c.released, c.open].flatMap((u) => (u ? [<option key={u.id} value={`${u.id}|${u.contentHash}`}>{c.item.key} {u.label} ({label(u.status).toLowerCase()}): {String(u.content[upstreamKind!.title]).slice(0, 80)}</option>] : [])))}
                </select></div>
                <Reason id="rationale" name="rationale" text="Why it is right" />
              </ActionForm>
            </details>
          )}
        </section>
      ))}

      {links.downstream.length > 0 && <section><h2>Used by</h2><ul>{links.downstream.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> <Badge code={l.state} /></li>)}</ul></section>}

      <section>
        <h2>History</h2>
        {revisions.filter((r) => r !== open && r !== released).map((r) => <details key={r.id}><summary>Revision {r.label}: {label(r.status).toLowerCase()}</summary><ContentView type={item.type} content={r.content} names={names} /></details>)}
        <details>
          <summary>Audit trail ({audit.length})</summary>
          <div className="scroll"><table><thead><tr><th>Time</th><th>Person</th><th>Action</th><th>Reason</th></tr></thead><tbody>{audit.map((a) => <tr key={a.id}><td>{time(a.at)}</td><td>{a.actorName}</td><td>{label(a.action)}</td><td>{a.reason}</td></tr>)}</tbody></table></div>
        </details>
      </section>
    </>
  );
}
