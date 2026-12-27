import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import type { Hit } from '../../../lib/types.ts';

const pages: Record<Hit['at'], (id: string) => string> = {
  item: (id) => `/items/${id}`, record: (id) => `/quality-records/${id}`, change: (id) => `/changes/${id}`, package: (id) => `/packages/${id}`, evidence: (id) => `/evidence-approvals/${id}`,
  file: (id) => `/evidence#file-${id}`, part_number: (id) => `/part-numbers/${id}`, batch: (id) => `/batches/${id}`,
};

function Marked({ text, find }: { text: string; find: string }) {
  const words = find.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  // Split with a group puts the matches at the odd places.
  return <>{text.split(new RegExp(`(${words.join('|')})`, 'giu')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

/** With `jump`, from the box in the side panel, an exact number opens its record at once. */
export default async function Search({ searchParams }: { searchParams: Promise<{ find?: string | string[]; jump?: string }> }) {
  const { find: asked, jump } = await searchParams, find = (Array.isArray(asked) ? asked[0] : asked)?.normalize('NFKC').trim().slice(0, 200) ?? '';
  const { total, hits } = find.length > 1 ? await get<{ total: number; hits: Hit[] }>(`search?find=${encodeURIComponent(find)}`) : { total: 0, hits: [] };
  const exact = hits.filter((h) => h.exact);
  if (jump && exact.length === 1) redirect(pages[exact[0]!.at](exact[0]!.id));
  return (
    <>
      <h1>Search</h1>
      <form action="/search" role="search"><div className="field"><label htmlFor="find">Words or a number</label><input id="find" name="find" type="search" defaultValue={find} minLength={2} maxLength={200} required aria-describedby="find-help" /><small id="find-help">Finds records that hold all of these words. It reads the draft and the released revision, not earlier ones.</small></div><button>Search</button></form>
      {find.length === 1 && <p>Enter at least two characters.</p>}
      {find.length > 1 && (
        <section className="after">
          <h2>{total === 0 ? 'Nothing found' : `${total} found`}</h2>
          {total === 0 && <p className="soft">Try fewer or shorter words. Text inside stored files is not searched.</p>}
          {total > hits.length && <p className="soft">These are the first {hits.length}. Add a word to narrow it down.</p>}
          {hits.length > 0 && <div className="scroll"><table><thead><tr><th>Number</th><th>Kind</th><th>Title and where it was found</th><th>Status</th></tr></thead><tbody>{hits.map((h) => (
            <tr key={`${h.at}-${h.id}`}><td style={{ whiteSpace: 'nowrap' }}><Link href={pages[h.at](h.id)}>{h.key}</Link></td><td>{h.kind}</td>
              <td className="wrap"><Marked text={h.title} find={find} />{h.place && <><br /><small className="soft">{h.place.field}: <Marked text={h.place.text} find={find} /></small></>}</td>
              <td>{h.status && <Badge code={h.status} />}{h.revision && <><br /><small className="soft">Revision {h.revision}</small></>}</td></tr>))}</tbody></table></div>}
        </section>
      )}
    </>
  );
}
