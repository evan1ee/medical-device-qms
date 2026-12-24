import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge, Reason } from '../../../components/content.tsx';
import { capacityNames, placeOf, rosterFunctions, RosterView } from '../../../components/roster.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { Delegation, History, ItemChange, Me, Person, RequestSummary, RosterEntry } from '../../../lib/types.ts';
import { endDelegation, revise, saveRoster, setDelegation } from '../../actions.ts';

export default async function Approvers() {
  const [{ item, revisions }, delegations, people, me, requests] = await Promise.all([get<History>('approver-roster'), get<Delegation[]>('delegations'), get<Person[]>('users'), get<Me>('me'), get<RequestSummary[]>('change-requests')]);
  const change = await get<ItemChange>(`items/${item.id}/change`);
  const released = revisions.find((r) => r.status === 'released'), open = revisions.find((r) => ['draft', 'in_review'].includes(r.status));
  const inForce = (released?.content ?? []) as unknown as RosterEntry[], draft = open?.status === 'draft' ? (open.content as unknown as RosterEntry[]) : undefined;
  const usable = requests.filter((r) => r.status === 'accepted' && !r.released && r.path === 'settings');
  const listed = people.filter((p) => p.active || draft?.some((e) => e.userId === p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? 'Unknown', title = Object.fromEntries(rosterFunctions);

  const now = new Date().toISOString(), today = now.slice(0, 10);
  const running = delegations.filter((d) => !d.revokedAt && d.endsAt > now), past = delegations.filter((d) => !running.includes(d));
  const quality = me.approvalFunctions.includes('quality');
  const represented = inForce.filter((e) => e.capacity === 'approver' && (quality || e.userId === me.id));
  const qualified = [...new Set(inForce.map((e) => e.userId))].sort((a, b) => name(a).localeCompare(name(b)));
  const rows = (list: Delegation[], manage: boolean) => (
    <div className="scroll">
      <table>
        <thead><tr><th>For</th><th>Who</th><th>Stands in</th><th>From</th><th>Until</th><th>Reason</th>{manage && <th>End</th>}</tr></thead>
        <tbody>{list.map((d) => <tr key={d.id}><td>{title[d.approvalFunction]}</td><td>{d.fromName}</td><td>{d.toName}</td><td>{time(d.startsAt)}</td><td>{time(d.revokedAt ?? d.endsAt)}</td><td>{d.reason}</td>
          {manage && <td>{(quality || d.fromUserId === me.id) && <details><summary>End</summary><ActionForm action={endDelegation} submit="End delegation" danger hidden={{ delegationId: d.id }}><Reason id={`end-${d.id}`} /></ActionForm></details>}</td>}</tr>)}</tbody>
      </table>
    </div>
  );

  return (
    <>
      <h1>Approvers</h1>
      <section>
        <h2>Who approves</h2>
        {released ? <p className="soft">Revision {released.label} is in force. <Link href={`/items/${item.id}#history`}>History and audit trail</Link></p> : null}
        <RosterView entries={inForce} />
      </section>

      {open ? (
        <section>
          <h2>Revision {open.label} <Badge code={open.status} /></h2>
          {draft ? (
            <>
              <p className="soft">A draft. It counts once a Quality approver who did not write it has signed it and it is released.</p>
              <ActionForm key={open.contentHash} action={saveRoster} submit="Save draft" keep hidden={{ revisionId: open.id, basedOn: open.contentHash }}>
                <div className="scroll">
                  <table>
                    <thead><tr><th>Person</th>{rosterFunctions.map(([f, heading]) => <th key={f}>{heading}</th>)}</tr></thead>
                    <tbody>{listed.map((p) => <tr key={p.id}><td>{p.name}</td>{rosterFunctions.map(([f, heading]) => <td key={f}>
                      <select name={`place:${p.id}:${f}`} defaultValue={placeOf(draft, p.id, f) ?? ''} aria-label={`${p.name}, ${heading}`}><option value="">–</option>{Object.entries(capacityNames).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
                    </td>)}</tr>)}</tbody>
                  </table>
                </div>
                <div className="field"><label htmlFor="roster-reason">Why it changes</label><input id="roster-reason" name="reason" /></div>
              </ActionForm>
              <p>{item.heldByPackageId ? <Link href={`/packages/${item.heldByPackageId}`}>Open the package of this draft</Link> : change.holder ? <>Next, create a package on <Link href={`/changes/${change.holder.id}`}>{change.holder.key}</Link> and add this draft to it.</> : 'No change holds this draft any more.'}</p>
            </>
          ) : (
            <>
              <RosterView entries={open.content as unknown as RosterEntry[]} previous={inForce} />
              {item.heldByPackageId && <p><Link href={`/packages/${item.heldByPackageId}`}>Open the package to sign or release it</Link></p>}
            </>
          )}
        </section>
      ) : (
        <section>
          <h2>Change the list</h2>
          {usable.length === 0 ? <p className="soft">A change of approver starts with an accepted <Link href="/changes/new">Change Request</Link> on the settings path.</p> : (
            <ActionForm action={revise} submit="Start a new revision" quiet hidden={{ itemId: item.id }}>
              <div className="field"><label htmlFor="changeRequestId">For which change</label><select id="changeRequestId" name="changeRequestId" required defaultValue={usable.length === 1 ? usable[0]!.id : ''}><option value="">Choose…</option>{usable.map((r) => <option key={r.id} value={r.id}>{r.key} {r.title}</option>)}</select></div>
            </ActionForm>
          )}
        </section>
      )}

      <section>
        <h2>Delegations</h2>
        {running.length === 0 ? <p className="soft">Nobody stands in for an approver now or later.</p> : rows(running, true)}
        {past.length > 0 && <details><summary>Ended delegations</summary>{rows(past, false)}</details>}
      </section>

      {represented.length > 0 && (
        <section>
          <h2>Set a delegation</h2>
          <p className="soft">The delegate must be in the list for the same function. One delegation lasts at most 30 days. Days are counted in UTC.</p>
          <ActionForm action={setDelegation} submit="Set delegation">
            <div className="field"><label htmlFor="place">Approver to stand in for</label><select id="place" name="place" required>{represented.map((e) => <option key={`${e.approvalFunction}|${e.userId}`} value={`${e.approvalFunction}|${e.userId}`}>{name(e.userId)}, {title[e.approvalFunction]}</option>)}</select></div>
            <div className="field"><label htmlFor="toUserId">Delegate</label><select id="toUserId" name="toUserId" required defaultValue=""><option value="">Choose…</option>{qualified.map((id) => <option key={id} value={id}>{name(id)} ({rosterFunctions.filter(([f]) => placeOf(inForce, id, f)).map(([, t]) => t).join(', ')})</option>)}</select></div>
            <div className="row-fields">
              <div className="field"><label htmlFor="from">First day</label><input id="from" name="from" type="date" required min={today} defaultValue={today} /></div>
              <div className="field"><label htmlFor="until">Last day</label><input id="until" name="until" type="date" required min={today} /></div>
            </div>
            <Reason id="delegation-reason" />
          </ActionForm>
        </section>
      )}
    </>
  );
}
