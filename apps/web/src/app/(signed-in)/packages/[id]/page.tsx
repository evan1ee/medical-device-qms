import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { HelpList } from '../../../../components/ai-work.tsx';
import { Badge, ContentView, Credentials, Reason } from '../../../../components/content.tsx';
import { SourceView } from '../../../../components/source.tsx';
import { get } from '../../../../lib/api.ts';
import { kindByType, kinds, label, time, titleOf } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { Help, History, Import, Listed, Me, PackageView, Person } from '../../../../lib/types.ts';
import { addDraft, addImport, addWithdrawal, cancelPackage, releasePackage, removeEntry, returnPackage, signPackage, submitPackage } from '../../../actions.ts';
import { Crumbs, Split, Steps, type Step } from '../../../../components/page.tsx';

export default async function PackagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [p, names, people, me, help] = await Promise.all([get<PackageView>(`packages/${id}`), lookups(), get<Person[]>('users'), get<Me>('me'), get<Help[]>(`packages/${id}/ai-help`)]);
  const hidden = { packageId: p.id }, person = (userId: string) => people.find((x) => x.id === userId)?.name ?? 'Unknown';
  const free = p.status === 'open' ? (await Promise.all(kinds.map((k) => get<Listed[]>(k.slug)))).flat().filter((r) => !r.item.heldByPackageId) : [];
  const title = (r: Listed) => { const c = (r.open ?? r.released)!.content; return `${r.item.key} ${titleOf(kindByType(r.item.type), c).slice(0, 80)}`; };
  // The approver list is no kind of record, so it is offered separately, and only where it can go.
  const roster = p.status === 'open' && p.kind === 'settings' ? await get<History>('approver-roster') : undefined;
  const rosterDraft = roster && !roster.item.heldByPackageId ? roster.revisions.find((r) => r.status === 'draft') : undefined;
  const drafts = free.filter((r) => r.open?.status === 'draft'), withdrawable = free.filter((r) => r.released && !r.open);
  const given = p.signatures.filter((s) => s.counts && s.meaning === 'approved').map((s) => s.approvalFunction);
  const mine = p.requiredApprovals.filter((f) => me.approvalFunctions.includes(f) && !given.includes(f));
  const imports = p.status === 'open' ? (await get<Import[]>('imports')).filter((i) => !i.undoneAt) : [];
  const active = !['released', 'cancelled'].includes(p.status), prepares = p.status === 'open' && me.workRoles.includes('contributor');

  const way = ['open', 'in_review', 'approved', 'released'], at = way.indexOf(p.status);
  const steps: Step[] = p.status === 'cancelled' ? [{ name: 'Cancelled', state: 'stopped' }] : way.map((s, i) => ({ name: s === 'open' ? 'In preparation' : label(s), state: i < at || p.status === 'released' ? 'done' : i === at ? 'current' : 'todo' }));
  return (
    <>
      <Crumbs trail={[['/packages', 'Packages']]} />
      <h1>Package {p.number}: {p.title} <Badge code={p.status} /></h1>
      <Steps steps={steps} />
      <Split side={<>
          {p.problems.length > 0 && <section className="problems"><h2>Before release</h2><ul>{p.problems.map((x) => <li key={x}>{x[0]!.toUpperCase() + x.slice(1)}</li>)}</ul></section>}
          {p.status === 'in_review' && (
            <section>
              <h2>Sign</h2>
              <p>Your signature covers exactly what Contents shows on this page, including PDFs. Enter your username and password again to sign.</p>
              <ActionForm key={p.signatures.length} action={signPackage} submit="Sign" hidden={{ ...hidden, manifestHash: p.manifestHash }}>
                <div className="field"><label htmlFor="meaning">Meaning</label><select id="meaning" name="meaning">
                  {mine.map((f) => <option key={f} value={`approved:${f}`}>Approved for {label(f)}</option>)}
                  <option value="reviewed">Reviewed, not an approval</option>
                  {p.authors.includes(me.id) && <option value="authored">Authored</option>}
                </select></div>
                <Credentials />
              </ActionForm>
            </section>
          )}
          {active && (
            <section>
              <h2>Next step</h2>
              {prepares && <ActionForm action={submitPackage} submit="Submit for review" hidden={hidden} />}
              {p.status === 'open' && !prepares && <p>A contributor submits it for review.</p>}
              {prepares && p.entries.some((e) => e.type === 'documents.document') && <p className="soft">The PDFs are made first, which can take a few seconds.</p>}
              {p.status === 'in_review' && <p>Waiting for approvals.</p>}
              {p.status === 'approved' && <><p>All approvals are complete. A Quality approver releases the package.</p><ActionForm action={releasePackage} submit="Release" confirm={{ title: 'Release this package?', text: 'Released revisions cannot be edited or deleted. Changing them later needs a Change Request.', yes: 'Yes, release it' }} hidden={hidden} /></>}
              {p.status !== 'open' && <details><summary>Return for more work</summary><ActionForm action={returnPackage} submit="Return package" quiet hidden={hidden}><Reason id="return-reason" /></ActionForm></details>}
              <details><summary>Cancel the package</summary><p className="soft">The drafts are kept and can go into another package.</p><ActionForm action={cancelPackage} submit="Cancel package" danger hidden={hidden}><Reason id="cancel-reason" /></ActionForm></details>
            </section>
          )}
      </>}>
        <section>
          <dl>
            <div><dt>Kind</dt><dd>{label(p.kind)}{p.path && `, ${p.path}`}</dd></div>
            <div><dt>Change Request</dt><dd>{p.changeRequestId ? <Link href={`/changes/${p.changeRequestId}`}>{p.changeRequestRef}</Link> : p.changeRequestRef ?? 'None'}</dd></div>
            <div><dt>Prepared by</dt><dd>{person(p.createdBy)}</dd></div>
            <div><dt>Authors of the content</dt><dd>{p.authors.map(person).join(', ') || 'None yet'}</dd></div>
            {p.workers && <div><dt>Worked on this change</dt><dd>{p.workers.map(person).join(', ')}. One approver must be someone else.</dd></div>}
            <div><dt>Approvals needed</dt><dd>{p.requiredApprovals.map(label).join(', ')}</dd></div>
          </dl>
        </section>
        <h2>Contents</h2>
        {p.entries.length === 0 && <p className="soft">Nothing added yet.</p>}
        {p.entries.map((e) => (
          <section key={e.itemId}>
            <div className="top">
              <h3><Link href={`/items/${e.itemId}`}>{e.key}</Link> {e.action === 'withdraw' ? `withdraw revision ${e.label}` : `revision ${e.label}`}{e.previous && `, replaces ${e.previous.label}`}</h3>
              {prepares && <ActionForm action={removeEntry} submit="Remove" quiet hidden={{ ...hidden, itemId: e.itemId }} />}
            </div>
            {e.reason && <p>Reason: {e.reason}</p>}
            <SourceView source={e.source} />
            {e.type === 'documents.document' && e.action === 'release' && !['open', 'cancelled'].includes(p.status) && <p><a href={`/pdfs/packages/${p.id}/documents/${e.revisionId}`} target="_blank">{p.status === 'released' ? 'Open the released PDF' : 'Open the PDF to be signed'}</a></p>}
            <ContentView type={e.type} content={e.content} facts={e.facts} previous={e.previous?.content} names={names} />
            <HelpList help={help.filter((h) => h.revisionId === e.revisionId)} />
            {e.links.length > 0 && <><p>Links</p><ul>{e.links.map((l) => <li key={l.id}><Link href={`/items/${l.upstreamItemId}`}>{l.upstreamKey}</Link> <Badge code={l.state} /> {l.rationale}</li>)}</ul></>}
            {e.evidence.length > 0 && <><p>Evidence</p><ul>{e.evidence.map((l) => <li key={l.id}><Link href={`/quality-records/${l.recordId}`}>{l.recordKey}</Link> <Badge code={l.state} /> {l.rationale}</li>)}</ul></>}
          </section>
        ))}
        {prepares && (
          <section>
            <h2>Add to this package</h2>
            {drafts.length === 0 && !rosterDraft ? <p className="soft">There are no drafts outside a package.</p> : (
              <ActionForm action={addDraft} submit="Add draft" hidden={hidden}><div className="field"><label htmlFor="revisionId">Draft to release</label><select id="revisionId" name="revisionId">{drafts.map((r) => <option key={r.open!.id} value={r.open!.id}>{title(r)}</option>)}{rosterDraft && <option value={rosterDraft.id}>{roster!.item.key} Approver list</option>}</select></div></ActionForm>
            )}
            {drafts.length > 0 && imports.length > 0 && <details><summary>Add all drafts of an import</summary><ActionForm action={addImport} submit="Add all" quiet hidden={hidden}><div className="field"><label htmlFor="importId">Import</label><select id="importId" name="importId">{imports.map((i) => <option key={i.id} value={i.id}>{i.key} {i.fileName}</option>)}</select></div></ActionForm></details>}
            {p.kind === 'change' && withdrawable.length > 0 && (
              <details><summary>Withdraw a released record</summary><ActionForm action={addWithdrawal} submit="Add withdrawal" quiet hidden={hidden}><div className="field"><label htmlFor="itemId">Record</label><select id="itemId" name="itemId">{withdrawable.map((r) => <option key={r.item.id} value={r.item.id}>{title(r)}</option>)}</select></div><Reason id="withdraw-reason" /></ActionForm></details>
            )}
          </section>
        )}
        <section>
          <h2>Signatures</h2>
          {p.status === 'released' && <p><a href={`/pdfs/packages/${p.id}/signatures`} target="_blank">Open the signature page</a></p>}
          {p.signatures.length === 0 ? <p className="soft">None yet.</p> : (
            <div className="scroll"><table><thead><tr><th>Time</th><th>Person</th><th>Meaning</th><th>Status</th></tr></thead>
              <tbody>{p.signatures.map((s) => <tr key={s.id}><td>{time(s.signedAt)}</td><td>{s.signerName}{s.actingForName && ` for ${s.actingForName}`}</td><td>{label(s.meaning)}{s.approvalFunction && `, ${s.approvalFunction}`}</td><td>{s.counts ? 'Counts' : 'No longer counts, the package changed'}</td></tr>)}</tbody></table></div>
          )}
        </section>
      </Split>
    </>
  );
}
