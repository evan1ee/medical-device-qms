import Link from 'next/link';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import type { Deviation, ListedRecord } from '../../../lib/types.ts';

export default async function Deviations() {
  const rows = await get<ListedRecord<Deviation>[]>('deviations');
  return (
    <>
      <h1>Deviations</h1>
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">None. A deviation is opened on the page of its test.</p> : (
          <table><thead><tr><th>Number</th><th>Test</th><th>What happened</th><th>Status</th></tr></thead>
            <tbody>{rows.map(({ record, latest }) => <tr key={record.id}><td><Link href={`/quality-records/${record.id}`}>{record.key}</Link></td><td><Link href={`/quality-records/${latest.content.testId}`}>{latest.facts.find((f) => f.label === 'Test')?.value}</Link></td><td>{latest.content.description}</td><td>{record.cancelledAt ? <Badge code="cancelled" /> : latest.status === 'complete' ? 'Closed' : 'Open'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
