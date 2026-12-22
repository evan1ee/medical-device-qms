import Link from 'next/link';
import { Badge } from '../../components/content.tsx';
import { get } from '../../lib/api.ts';
import type { Link as TraceLink, PackageSummary } from '../../lib/types.ts';

export default async function Overview() {
  const [packages, suspect] = await Promise.all([get<PackageSummary[]>('packages'), get<TraceLink[]>('links/suspect')]);
  const active = packages.filter((p) => !['released', 'cancelled'].includes(p.status));
  return (
    <>
      <h1>Overview</h1>
      <section>
        <h2>Packages in progress</h2>
        {active.length === 0 ? <p className="soft">None. Start one under <Link href="/packages">Packages</Link>.</p> : <ul>{active.map((p) => <li key={p.id}><Link href={`/packages/${p.id}`}>Package {p.number}: {p.title}</Link> <Badge code={p.status} /></li>)}</ul>}
      </section>
      <section>
        <h2>Links that need a check</h2>
        {suspect.length === 0 ? <p className="soft">None.</p> : <ul>{suspect.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> depends on {l.upstreamKey}, which has changed</li>)}</ul>}
      </section>
    </>
  );
}
