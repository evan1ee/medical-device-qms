import Link from 'next/link';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { label } from '../../../lib/kinds.ts';
import type { PackageSummary } from '../../../lib/types.ts';

export default async function Packages() {
  const packages = await get<PackageSummary[]>('packages');
  return (
    <>
      <div className="top"><h1>Packages</h1><Link className="button" href="/packages/new">New package</Link></div>
      <section className="scroll">
        {packages.length === 0 ? <p className="soft">No packages yet. A package holds the drafts that are reviewed, signed and released together.</p> : (
          <table><thead><tr><th>Number</th><th>Title</th><th>Kind</th><th>Status</th></tr></thead>
            <tbody>{packages.map((p) => <tr key={p.id}><td><Link href={`/packages/${p.id}`}>Package {p.number}</Link></td><td>{p.title}</td><td>{label(p.kind)}{p.path && `, ${p.path}`}</td><td><Badge code={p.status} /></td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
