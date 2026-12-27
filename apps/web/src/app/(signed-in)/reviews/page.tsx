import Link from 'next/link';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import type { ListedRecord, Me, Review } from '../../../lib/types.ts';

export default async function Reviews() {
  const [rows, me] = await Promise.all([get<ListedRecord<Review>[]>('design-reviews'), get<Me>('me')]);
  return (
    <>
      <div className="top"><h1>Design reviews</h1>{me.workRoles.includes('contributor') && <Link className="button" href="/reviews/new">New design review</Link>}</div>
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">No design reviews yet.</p> : (
          <table><thead><tr><th>Number</th><th>Title</th><th>Date</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ record, latest }) => <tr key={record.id}><td><Link href={`/quality-records/${record.id}`}>{record.key}</Link></td><td>{latest.content.title}</td><td>{latest.content.heldOn}</td><td><Badge code={record.cancelledAt ? 'cancelled' : latest.status} /></td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
