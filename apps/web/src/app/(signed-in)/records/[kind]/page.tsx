import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, lower, startedElsewhere, titleOf } from '../../../../lib/kinds.ts';
import type { Listed, Me, Outdated } from '../../../../lib/types.ts';
import { RiskBadge } from '../../../../components/status.tsx';

export default async function Records({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<{ find?: string | string[] }> }) {
  const kind = kindBySlug((await params).kind);
  if (!kind) notFound();
  const find = String((await searchParams).find ?? '').trim(), all = await get<Listed[]>(kind.slug), imported = all.some((r) => r.oldNumber !== null);
  const me = await get<Me>('me'), outdated = new Set(kind.type === 'documents.document' ? (await get<Outdated[]>('documents/outdated')).map((d) => d.itemId) : []);
  const risk = kind.type === 'risk.fmea_line';
  const verdict = (r: Listed, name: string) => { const f = (r.open ?? r.released)!.facts.find((x) => x.label === name); return f ? <RiskBadge verdict={f.value.split('\n')[0]!} /> : '–'; };
  const title = (r: Listed) => titleOf(kind, (r.open ?? r.released)!.content);
  const rows = all.filter((r) => [r.item.key, r.oldNumber ?? '', title(r)].some((t) => t.toLowerCase().includes(find.toLowerCase())));
  return (
    <>
      <div className="top"><h1>{kind.many}</h1>{startedElsewhere[kind.slug] ? <Link className="button" href={startedElsewhere[kind.slug]!}>Market readiness</Link> : me.workRoles.includes('contributor') && <Link className="button" href={`/records/${kind.slug}/new`}>New {lower(kind.one)}</Link>}</div>
      {all.length > 0 && <form className="find" role="search"><label htmlFor="find" className="hidden">Find</label><input id="find" name="find" defaultValue={find} placeholder={imported ? 'Number, old number or text…' : 'Number or text…'} /><button className="quiet">Find</button>{find && <Link href={`/records/${kind.slug}`}>Clear</Link>}</form>}
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">{find ? 'Nothing found.' : `No ${lower(kind.many)} yet.`}</p> : (
          <table>
            <thead><tr><th>Number</th>{imported && <th>Old number</th>}<th>{kind.fields.find((f) => f.name === kind.title)!.label}</th>{risk && <><th>Initial risk</th><th>Residual risk</th></>}<th>Released</th><th>Draft</th></tr></thead>
            <tbody>{rows.map((r) => { const { item, released, open } = r; return (
              <tr key={item.id}>
                <td><Link href={`/items/${item.id}`}>{item.key}</Link></td>{imported && <td>{r.oldNumber}</td>}<td>{title(r)}</td>{risk && <><td>{verdict(r, 'Initial risk')}</td><td>{verdict(r, 'Residual risk')}</td></>}
                <td>{released ? <>Revision {released.label}{outdated.has(item.id) && <> <Badge code="outdated" /></>}</> : '–'}</td><td>{open ? <>Revision {open.label} <Badge code={open.status} /></> : '–'}</td>
              </tr>); })}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
