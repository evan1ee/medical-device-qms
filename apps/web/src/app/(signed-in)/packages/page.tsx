import Link from 'next/link';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { label } from '../../../lib/kinds.ts';
import type { Me, PackageSummary } from '../../../lib/types.ts';

export default async function Packages({ searchParams }: { searchParams: Promise<{ find?: string | string[]; status?: string | string[] }> }) {
  const [packages, me, query] = await Promise.all([get<PackageSummary[]>('packages'), get<Me>('me'), searchParams]);
  const find = String(query.find ?? '').trim(), status = String(query.status ?? ''), states = [...new Set(packages.map((p) => p.status))];
  const rows = packages.filter((p) => (!status || p.status === status) && `package ${p.number} ${p.title}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      <div className="top"><h1>Packages</h1>{me.workRoles.includes('contributor') && <Link className="button" href="/packages/new">New package</Link>}</div>
      {packages.length > 0 && (
        <form className="find" role="search">
          <input name="find" aria-label="Find a package" defaultValue={find} placeholder="Number or title…" />
          <select name="status" aria-label="Show status" defaultValue={status}><option value="">All statuses</option>{states.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <button className="quiet">Filter</button>
          {(find || status) && <Link href="/packages">Clear</Link>}
        </form>
      )}
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">{packages.length ? 'Nothing found.' : 'No packages yet. A package holds the drafts that are reviewed, signed and released together.'}</p> : (
          <table><thead><tr><th>Number</th><th>Title</th><th>Kind</th><th>Status</th></tr></thead>
            <tbody>{rows.map((p) => <tr key={p.id}><td><Link href={`/packages/${p.id}`}>Package {p.number}</Link></td><td>{p.title}</td><td>{label(p.kind)}{p.path && `, ${p.path}`}</td><td><Badge code={p.status} /></td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
