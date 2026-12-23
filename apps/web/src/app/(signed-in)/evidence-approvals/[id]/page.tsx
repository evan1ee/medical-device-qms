import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge, Credentials, Reason } from '../../../../components/content.tsx';
import { Signatures, VersionView } from '../../../../components/records.tsx';
import { get } from '../../../../lib/api.ts';
import { label, recordName } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { EvidenceSetView, Me, Person } from '../../../../lib/types.ts';
import { approveEvidence, returnEvidence } from '../../../actions.ts';
import { Crumbs } from '../../../../components/page.tsx';

export default async function EvidenceApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [set, names, people, me] = await Promise.all([get<EvidenceSetView>(`evidence-approvals/${id}`), lookups(), get<Person[]>('users'), get<Me>('me')]);
  const given = set.signatures.map((s) => s.approvalFunction), mine = set.requiredApprovals.filter((f) => me.approvalFunctions.includes(f) && !given.includes(f));
  const changed = set.entries.filter((e) => !e.unchanged).map((e) => e.record.key), active = set.status === 'in_review';
  return (
    <>
      <Crumbs trail={[['/tests', 'Tests']]} />
      <h1>{set.key}: {set.title} <Badge code={set.status} /></h1>
      {set.returnReason && <section className="problems">Returned: {set.returnReason}</section>}
      {changed.length > 0 && <section className="problems">{changed.join(', ')} changed after this was sent{active ? '. Return it and send it again.' : ', so this approval no longer counts for it.'}</section>}
      <section>
        <dl><div><dt>Tested by</dt><dd>{set.performers.map((p) => people.find((x) => x.id === p)?.name).join(', ')}</dd></div><div><dt>Approvals needed</dt><dd>{set.requiredApprovals.map(label).join(', ')}</dd></div></dl>
        <Signatures all={set.signatures} />
      </section>
      {set.entries.map((e) => (
        <section key={e.record.id}>
          <h2><Link href={`/quality-records/${e.record.id}`}>{recordName(e.record.type)} {e.record.key}</Link></h2>
          <VersionView type={e.record.type} version={e.version} names={names} people={people} />
          {e.related.map((r) => <div key={r.record.id} className="after"><h3><Link href={`/quality-records/${r.record.id}`}>{recordName(r.record.type)} {r.record.key}</Link> <Badge code={r.version.status} /></h3><VersionView type={r.record.type} version={r.version} names={names} people={people} /></div>)}
        </section>
      ))}
      {active && mine.length > 0 && changed.length === 0 && (
        <section>
          <h2>Approve</h2>
          <p>Your signature covers exactly the records shown above, as evidence. A failed test stays failed. Enter your username and password again to sign.</p>
          <ActionForm key={set.signatures.length} action={approveEvidence} submit="Sign" hidden={{ setId: id, manifestHash: set.manifestHash }}>
            <div className="field"><label htmlFor="approvalFunction">Approve for</label><select id="approvalFunction" name="approvalFunction">{mine.map((f) => <option key={f} value={f}>{label(f)}</option>)}</select></div>
            <Credentials />
          </ActionForm>
        </section>
      )}
      {active && <section><details><summary>Return these tests</summary><ActionForm action={returnEvidence} submit="Return" quiet hidden={{ setId: id }}><Reason id="return-reason" /></ActionForm></details></section>}
    </>
  );
}
