import Link from 'next/link';
import { StateBadge } from '../../../components/assignment.tsx';
import { AgentsOff } from '../../../components/ai-work.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { AssignmentSummary, Me } from '../../../lib/types.ts';

export default async function Assignments() {
  const [all, me] = await Promise.all([get<AssignmentSummary[]>('assignments'), get<Me>('me')]);
  return (
    <>
      <div className="top"><h1>Assignments</h1>{me.testInstallation && me.workRoles.includes('contributor') && <Link className="button" href="/assignments/new">New assignment</Link>}</div>
      {!me.testInstallation && <section><AgentsOff /></section>}
      <section className="scroll">
        {all.length === 0 ? <p className="soft">No assignments yet. Describe a change in your own words. An agent such as Claude then reads the records and procedures, asks what it does not know, and prepares the Change Request and drafts. People decide on everything it prepares.</p> : (
          <table><thead><tr><th>Number</th><th>What should be done</th><th>Requested by</th><th>Change</th><th>Status</th><th>Prepared</th></tr></thead>
            <tbody>{all.map((a) => <tr key={a.id}><td><Link href={`/assignments/${a.id}`}>{a.key}</Link></td><td>{a.objective.slice(0, 160)}</td><td>{a.requestedByName}, {time(a.requestedAt)}</td><td>{a.change ? <Link href={`/changes/${a.change.id}`}>{a.change.key}</Link> : '–'}</td><td><StateBadge code={a.status} />{a.openQuestions > 0 && a.status !== 'awaiting_input' && ' Has open questions'}</td><td>{a.prepared > 0 ? `${a.decided} of ${a.prepared} decided` : '–'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
