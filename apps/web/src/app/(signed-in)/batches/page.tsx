import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge } from '../../../components/content.tsx';
import { Split } from '../../../components/page.tsx';
import { get } from '../../../lib/api.ts';
import type { Batch, PartNumber } from '../../../lib/types.ts';
import { assignBatch } from '../../actions.ts';

export default async function Batches({ searchParams }: { searchParams: Promise<{ find?: string }> }) {
  const { find = '' } = await searchParams, wanted = find.trim().toLowerCase();
  const [all, numbers] = await Promise.all([get<Batch[]>('batches'), get<PartNumber[]>('part-numbers')]);
  const usable = numbers.filter((n) => !n.withdrawnReason), today = new Date().toISOString().slice(0, 10);
  const shown = all.filter((b) => !wanted || `${b.number} ${b.partNumber} ${b.description}`.toLowerCase().includes(wanted));
  return (
    <>
      <h1>Batch numbers</h1>
      <p className="soft">Every production batch. A batch number is the day of production and a counter, and is never used again.</p>
      <Split side={
        <section>
          <h2>Assign a batch number</h2>
          {usable.length === 0 ? <p>A batch needs a part number. <Link href="/part-numbers">Assign one first</Link>.</p> : (
            <ActionForm action={assignBatch} submit="Assign batch number">
              <div className="field"><label htmlFor="partNumberId">Part number *</label><select id="partNumberId" name="partNumberId" required defaultValue=""><option value="">Choose…</option>{usable.map((n) => <option key={n.id} value={n.id}>{n.number} {n.description}</option>)}</select></div>
              <div className="field"><label htmlFor="producedOn">Production date *</label><input id="producedOn" name="producedOn" type="date" required defaultValue={today} /></div>
              <div className="field"><label htmlFor="quantity">Quantity *</label><input id="quantity" name="quantity" type="number" required min={1} max={1000000000} step={1} /></div>
            </ActionForm>
          )}
        </section>
      }>
        <form className="find" role="search" action="/batches">
          <input name="find" aria-label="Search batch numbers" defaultValue={find} placeholder="Batch, part number or description…" />
          <button className="quiet">Show</button>
          {find && <Link href="/batches">Clear</Link>}
        </form>
        <p className="soft" role="status">{shown.length} of {all.length} batches</p>
        <section className="scroll">
          {shown.length === 0 ? <p className="soft">{all.length ? 'Nothing found.' : 'No batches yet.'}</p> : (
            <table><thead><tr><th>Batch number</th><th>Part number</th><th>Description</th><th>Produced</th><th>Quantity</th><th>Recorded by</th></tr></thead>
              <tbody>{shown.map((b) => <tr key={b.id}><td><Link href={`/batches/${b.id}`}>{b.number}</Link>{b.withdrawnReason && <> <Badge code="withdrawn" /></>}</td><td className="nowrap"><Link href={`/part-numbers/${b.partNumberId}`}>{b.partNumber}</Link></td><td>{b.description}</td><td className="nowrap">{b.producedOn}</td><td>{b.quantity}</td><td>{b.addedByName}</td></tr>)}</tbody></table>
          )}
        </section>
      </Split>
    </>
  );
}
