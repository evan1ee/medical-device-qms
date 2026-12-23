import Link from 'next/link';
import { pathNames, progressOf } from '../../../components/change-request.tsx';
import { Badge } from '../../../components/content.tsx';
import { DeadlineIndicator } from '../../../components/status.tsx';
import { get } from '../../../lib/api.ts';
import { label, time } from '../../../lib/kinds.ts';
import type { Person, RequestSummary } from '../../../lib/types.ts';

const stateOf = (r: RequestSummary) => (r.closed ? 'closed' : r.released ? 'released' : r.status);

export default async function Changes({ searchParams }: { searchParams: Promise<{ find?: string | string[]; status?: string | string[] }> }) {
  const [requests, people, query] = await Promise.all([get<RequestSummary[]>('change-requests'), get<Person[]>('users'), searchParams]);
  const find = String(query.find ?? '').trim(), status = String(query.status ?? ''), states = [...new Set(requests.map(stateOf))];
  const rows = requests.filter((r) => (!status || stateOf(r) === status) && `${r.key} ${r.title}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <div className="top"><h1>Change Requests</h1><Link className="button" href="/changes/new">New Change Request</Link></div>
      {requests.length > 0 && (
        <form className="find" role="search">
          <input name="find" aria-label="Find a Change Request" defaultValue={find} placeholder="Number or title…" />
          <select name="status" aria-label="Show status" defaultValue={status}><option value="">All statuses</option>{states.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <button className="quiet">Filter</button>
          {(find || status) && <Link href="/changes">Clear</Link>}
        </form>
      )}
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">{requests.length ? 'Nothing found.' : 'No Change Requests yet. Every change of something already released starts with one.'}</p> : (
          <table><thead><tr><th>Number</th><th>Title</th><th>Status</th><th>Progress</th><th>Path</th><th>Submitted</th><th>Planned completion</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td><Link href={`/changes/${r.id}`}>{r.key}</Link></td><td className="wrap">{r.title}{r.replayOf && <> <Badge code="replay" /></>}</td><td><Badge code={stateOf(r)} /></td><td>{progressOf(r)}</td><td>{r.path ? pathNames[r.path] : '–'}</td><td>{r.submittedBy ? <>{people.find((p) => p.id === r.submittedBy)?.name}, {time(r.submittedAt)}</> : 'Not submitted'}</td><td>{r.plannedOn ? <DeadlineIndicator on={r.plannedOn} done={r.released || ['rejected', 'withdrawn', 'merged'].includes(r.status)} /> : '–'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
