import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge } from '../../../components/content.tsx';
import { TypeChoice } from '../../../components/part-number.tsx';
import { Split } from '../../../components/page.tsx';
import { get } from '../../../lib/api.ts';
import { numberTypeNames, type PartNumber } from '../../../lib/types.ts';
import { addNumbers, assignNumber } from '../../actions.ts';

export default async function PartNumbers({ searchParams }: { searchParams: Promise<{ find?: string; type?: string }> }) {
  const { find = '', type = '' } = await searchParams, all = await get<PartNumber[]>('part-numbers'), wanted = find.trim().toLowerCase();
  const shown = all.filter((n) => (!type || n.type === type) && (!wanted || `${n.number} ${n.description}`.toLowerCase().includes(wanted)));
  return (
    <>
      <h1>Part numbers</h1>
      <p className="soft">Every part number of the company. A number is given once and never used again.</p>
      <Split side={<>
        <section>
          <h2>Assign a new number</h2>
          <ActionForm action={assignNumber} submit="Assign number">
            <TypeChoice id="new-type" />
            <div className="field"><label htmlFor="new-description">Description *</label><input id="new-description" name="description" required maxLength={500} /></div>
          </ActionForm>
        </section>
        <section>
          <h2>Add existing numbers</h2>
          <ActionForm action={addNumbers} submit="Add numbers">
            <div className="field">
              <label htmlFor="rows">Numbers, one per line *</label>
              <textarea id="rows" name="rows" rows={6} required aria-describedby="rows-help" />
              <small id="rows-help">Number, type and description, separated by a tab or a semicolon. Rows copied from a spreadsheet have tabs. Type: {Object.values(numberTypeNames).join(', ')}. If one line has a mistake, nothing is added.</small>
            </div>
          </ActionForm>
        </section>
      </>}>
        <form className="find" role="search" action="/part-numbers">
          <input name="find" aria-label="Search part numbers" defaultValue={find} placeholder="Number or description…" />
          <select name="type" aria-label="Filter by type" defaultValue={type}><option value="">All types</option>{Object.entries(numberTypeNames).map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>
          <button className="quiet">Show</button>
          {(find || type) && <Link href="/part-numbers">Clear</Link>}
        </form>
        <p className="soft" role="status">{shown.length} of {all.length} numbers</p>
        <section className="scroll">
          {shown.length === 0 ? <p className="soft">{all.length ? 'Nothing found.' : 'No part numbers yet.'}</p> : (
            <table><thead><tr><th>Number</th><th>Type</th><th>Description</th><th>Part records</th></tr></thead>
              <tbody>{shown.map((n) => <tr key={n.id}><td><Link href={`/part-numbers/${n.id}`}>{n.number}</Link>{n.withdrawnReason && <> <Badge code="withdrawn" /></>}</td><td>{numberTypeNames[n.type]}</td><td>{n.description}</td><td>{n.usedBy.map((u) => <span key={u.itemId}><Link href={`/items/${u.itemId}`}>{u.key}</Link> </span>)}</td></tr>)}</tbody></table>
          )}
        </section>
      </Split>
    </>
  );
}
