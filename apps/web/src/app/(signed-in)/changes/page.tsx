import Link from 'next/link';
import { pathNames, planStates } from '../../../components/change-request.tsx';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { Person, RequestSummary } from '../../../lib/types.ts';

export default async function Changes() {
  const [requests, people] = await Promise.all([get<RequestSummary[]>('change-requests'), get<Person[]>('users')]);
  return (
    <>
      <div className="top"><h1>Change Requests</h1><Link className="button" href="/changes/new">New Change Request</Link></div>
      <section className="scroll">
        {requests.length === 0 ? <p className="soft">No Change Requests yet. Every change of something already released starts with one.</p> : (
          <table><thead><tr><th>Number</th><th>Title</th><th>Path</th><th>Submitted</th><th>Status</th><th>Progress</th></tr></thead>
            <tbody>{requests.map((r) => <tr key={r.id}><td><Link href={`/changes/${r.id}`}>{r.key}</Link></td><td>{r.title}</td><td>{r.path ? pathNames[r.path] : '–'}</td><td>{people.find((p) => p.id === r.submittedBy)?.name}, {time(r.submittedAt)}</td><td><Badge code={r.status} /></td><td>{r.plan ? planStates[r.plan] : r.released ? 'Released' : '–'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
