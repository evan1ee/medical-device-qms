import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, lower, titleOf } from '../../../../lib/kinds.ts';
import type { Listed } from '../../../../lib/types.ts';

export default async function Records({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindBySlug((await params).kind);
  if (!kind) notFound();
  const rows = await get<Listed[]>(kind.slug);
  return (
    <>
      <div className="top"><h1>{kind.many}</h1><Link className="button" href={`/records/${kind.slug}/new`}>New {lower(kind.one)}</Link></div>
      <section className="scroll">
        {rows.length === 0 ? <p className="soft">No {lower(kind.many)} yet.</p> : (
          <table>
            <thead><tr><th>Number</th><th>{kind.fields.find((f) => f.name === kind.title)!.label}</th><th>Released</th><th>Draft</th></tr></thead>
            <tbody>{rows.map(({ item, released, open }) => (
              <tr key={item.id}>
                <td><Link href={`/items/${item.id}`}>{item.key}</Link></td><td>{titleOf(kind, (open ?? released)!.content)}</td>
                <td>{released ? `Revision ${released.label}` : '–'}</td><td>{open ? <>Revision {open.label} <Badge code={open.status} /></> : '–'}</td>
              </tr>))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
