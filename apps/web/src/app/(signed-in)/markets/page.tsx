import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import type { Listed, MarketProfile, Readiness } from '../../../lib/types.ts';
import { startMarketFile, startRequirements } from '../../actions.ts';

export default async function Markets() {
  const [products, markets, lists] = await Promise.all([get<Readiness[]>('market-readiness'), get<MarketProfile[]>('markets'), get<Listed[]>('market-requirements')]);
  const listOf = (code: string) => lists.find((l) => (l.open ?? l.released)?.content.market === code);
  return (
    <>
      <h1>Market readiness</h1>
      <p className="soft">What each market asks for, and what already shows that a product meets it. Evidence that answers a topic for one market is offered for the others.</p>
      {products.length === 0 && <section><p>No products yet. <Link href="/records/products/new">Create the first one</Link> and choose its markets.</p></section>}
      {products.map((p) => (
        <section key={p.itemId}>
          <h2><Link href={`/items/${p.itemId}`}>{p.key}</Link> {p.name}</h2>
          {p.markets.length === 0 ? <p className="error">It does not say which markets it is meant for. Choose them on the product.</p> : (
            <div className="scroll"><table><thead><tr><th>Market</th><th>Class and route</th><th>Answered</th><th>Needs work</th><th>File</th></tr></thead><tbody>
              {p.markets.map((m) => { const { open, shown, gap, not_applicable: no } = m.counts, all = open + shown + gap + no; return (
                <tr key={m.market}>
                  <td>{m.name}</td><td>{m.path ?? 'Not decided'}</td>
                  <td>{all > 0 ? <>{shown + no} of {all}<br /><small>{shown} shown, {no} do not apply</small></> : '–'}</td>
                  <td>{all === 0 ? '–' : open + gap === 0 ? <Badge code="complete" /> : <>{open + gap}<br /><small>{open} not decided, {gap} with a gap</small></>}</td>
                  <td>{m.file ? <><Link href={`/market-files/${m.file.itemId}`}>{m.file.key}</Link>, revision {m.file.label} <Badge code={m.file.status} /></>
                    : m.requirements ? <ActionForm action={startMarketFile} submit="Start the file" quiet hidden={{ productItemId: p.itemId, market: m.market }} /> : <span className="soft">Waits for the requirements below</span>}</td>
                </tr>); })}
            </tbody></table></div>
          )}
        </section>
      ))}
      <section>
        <h2>Requirements of each market</h2>
        <p className="soft">A list starts with a proposal. It is not legal advice: your Regulatory Lead compares it with the law in force, completes it, and says so before it is released.</p>
        <div className="scroll"><table><thead><tr><th>Market</th><th>Law</th><th>Requirements</th></tr></thead><tbody>
          {markets.map((m) => { const l = listOf(m.code), shown = l?.open ?? l?.released; return (
            <tr key={m.code}><td>{m.name}</td><td>{m.law}</td><td>{l && shown ? <><Link href={`/items/${l.item.id}`}>{l.item.key}</Link>, revision {shown.label} <Badge code={shown.status} /></> : <ActionForm action={startRequirements} submit="Start from the proposal" quiet hidden={{ market: m.code }} />}</td></tr>); })}
        </tbody></table></div>
      </section>
    </>
  );
}
