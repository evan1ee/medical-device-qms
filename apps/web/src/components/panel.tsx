import Link from 'next/link';
import { signOut } from '../app/actions.ts';
import { get } from '../lib/api.ts';
import { areaOfPath, areas, type Area, type Section } from '../lib/areas.ts';
import { kindByType, label, titleOf } from '../lib/kinds.ts';
import type { History, Listed, Me, PackageSummary, RecordView, RequestSummary } from '../lib/types.ts';
import { Icon } from './icons.tsx';
import { GoTo, Pending } from './shell.tsx';
import { StatusTile } from './status.tsx';

type Row = { href: string; tile: string; title: string; note: string; state: string; finished: boolean };
const SHOWN = 5;

async function rowsOf(lists: NonNullable<Section['lists']>): Promise<Row[]> {
  if (lists === 'changes') {
    return (await get<RequestSummary[]>('change-requests')).reverse().map((r) => {
      const state = r.closed ? 'closed' : r.released ? 'released' : r.status;
      return { href: `/changes/${r.id}`, tile: state, title: r.title, note: `${r.key} · ${label(state)}`, state, finished: ['closed', 'rejected', 'withdrawn', 'merged'].includes(state) };
    });
  }
  if (lists === 'packages') {
    return (await get<PackageSummary[]>('packages')).sort((a, b) => b.number - a.number).map((p) => (
      { href: `/packages/${p.id}`, tile: p.status, title: p.title, note: `Package ${p.number} · ${label(p.status)}`, state: p.status, finished: ['released', 'cancelled'].includes(p.status) }));
  }
  return (await get<Listed[]>(lists.slug)).map(({ item, open, released }) => {
    const shown = open ?? released, state = shown?.status ?? 'withdrawn';
    return { href: `/items/${item.id}`, tile: state, title: shown ? titleOf(lists, shown.content) : item.key, note: `${item.key} · ${label(state)} ${shown?.label ?? ''}`, state, finished: !open };
  });
}

/** The area of a single record depends on what kind it is, which its address does not say. */
async function areaOf(all: Area[], path: string): Promise<string> {
  const [, first, id] = path.split('/');
  if (first === 'items' && id) {
    const type = (await get<History>(`items/${id}`)).item.type, kind = kindByType(type);
    return all.find((a) => a.sections.some((s) => s.lists === kind && kind))?.name ?? 'Work';
  }
  if (first === 'quality-records' && id) return (await get<RecordView>(`records/${id}`)).record.type === 'design.review' ? 'Design' : 'Testing';
  return areaOfPath(all, path);
}

/** The rail of areas and, beside it, the pages and records of the area that is open. It is read again with every page, so states are current. */
export async function Panel({ path }: { path: string }) {
  const me = await get<Me>('me'), all = areas(me), name = await areaOf(all, path), open = all.find((a) => a.name === name)!;
  const sections = await Promise.all(open.sections.map(async (s) => ({ ...s, rows: s.lists ? await rowsOf(s.lists) : [] })));
  const here = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <>
      <div className="rail">
        <Link href="/" className="logo"><span aria-hidden="true">Q</span><span className="hidden">Medical Device QMS</span></Link>
        {open.create.length > 0 && (
          <details className="new" key={path}>
            <summary><Icon name="plus" />New</summary>
            <ul>{open.create.map(([href, text]) => <li key={href}><Link href={href}>{text}</Link></li>)}</ul>
          </details>
        )}
        <nav aria-label="Areas">
          {all.map((a) => <Link key={a.name} href={a.href} aria-current={a.name === name ? 'true' : undefined}><Icon name={a.icon} />{a.name}<Pending /></Link>)}
        </nav>
      </div>
      <div className="panel">
        <GoTo />
        <nav aria-label="Main">
          {sections.map((s) => {
            // What is still in work comes first. The record on screen is always listed.
            const sorted = [...s.rows.filter((r) => !r.finished), ...s.rows.filter((r) => r.finished)];
            const shown = sorted.filter((r, i) => i < SHOWN || r.href === path);
            return (
              <div key={s.href}>
                <div className="section">
                  <Link href={s.href} aria-current={here(s.href) ? 'page' : undefined}>{s.name}<Pending /></Link>
                  {s.lists && <span className="count" aria-hidden="true">{s.rows.length}</span>}
                </div>
                {shown.map((r) => (
                  <Link key={r.href} href={r.href} className="row" aria-current={r.href === path ? 'page' : undefined}>
                    <StatusTile code={r.state} />
                    <span><span className="title">{r.title}</span><span className="note">{r.note}</span></span>
                    <Pending />
                  </Link>
                ))}
                {s.rows.length > shown.length && <Link href={s.href} className="more">Show all {s.rows.length}</Link>}
              </div>
            );
          })}
        </nav>
        <form action={signOut} className="user">
          <div><span className="name">{me.name}</span><Link href="/change-password">Change password</Link></div>
          <button className="quiet">Sign out</button>
        </form>
      </div>
    </>
  );
}
