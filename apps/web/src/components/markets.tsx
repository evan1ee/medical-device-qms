import Link from 'next/link';
import { get } from '../lib/api.ts';
import type { MarketAnswer, MarketFile, MarketProfile, MarketRequirements, Requirement } from '../lib/types.ts';

export const appliesNames = { '': 'Not decided', yes: 'Applies', no: 'Does not apply' } as const;
export const versionText = (e: { key: string; label: string }) => (/^\d+$/.test(e.label) ? `version ${e.label}` : e.label ? `revision ${e.label}` : 'as it is now');
/** A path is named "class, route", such as "Class I, sterile, notified body". */
const named = (paths: MarketProfile['paths']) => { const split = (name: string) => { const at = name.lastIndexOf(', '); return [name.slice(0, at), name.slice(at + 2)] as const; }; return { classes: new Map(paths.map((p) => [p.deviceClass, split(p.name)[0]])), routes: new Map(paths.map((p) => [p.route, split(p.name)[1]])) }; };
const pathsOf = async (market: string) => named((await get<MarketProfile[]>('markets')).find((m) => m.code === market)?.paths ?? []);

/** The answers of one file beside the requirements they answer. The file names only their codes. */
export async function MarketFileView({ file, previous }: { file: MarketFile; previous?: MarketFile | undefined }) {
  const [list, markets] = await Promise.all([get<MarketRequirements>(`market-requirements/revisions/${file.requirementsRevisionId}`), get<MarketProfile[]>('markets')]);
  const read = (a: MarketAnswer | undefined) => (a ? [appliesNames[a.applies], a.note, a.evidence.map((e) => `${e.key}, ${versionText(e)}`).join('\n')] : ['', '', '']);
  return (
    <>
      <p>{markets.find((m) => m.code === file.market)?.name ?? file.market}. {file.lines.length} requirements.</p>
      <div className="scroll"><table><thead><tr><th>Requirement</th><th>Applies</th><th>Explanation</th><th>Evidence</th></tr></thead><tbody>
        {file.lines.map((a) => { const r = list.lines.find((l) => l.code === a.code), now = read(a), old = previous && read(previous.lines.find((l) => l.code === a.code)); return (
          <tr key={a.code}><td className="wrap"><strong>{a.code}</strong> {r?.title}<br /><small>{r?.citation}</small></td>{now.map((text, i) => <td key={i} className="lines">{old && old[i] !== text && <><del>{old[i] || 'empty'}</del> → </>}{text || '–'}</td>)}</tr>); })}
      </tbody></table></div>
    </>
  );
}

export async function RequirementsView({ content, previous }: { content: MarketRequirements; previous?: MarketRequirements | undefined }) {
  const known = await pathsOf(content.market), limits = (r: Requirement) => [r.classes.map((c) => known.classes.get(c) ?? c).join('; '), r.routes.map((c) => known.routes.get(c) ?? c).join('; ')].filter(Boolean).join('\n') || 'All';
  const same = (r: Requirement) => { const old = previous?.lines.find((l) => l.code === r.code); return !previous || (old && JSON.stringify(old) === JSON.stringify(r)); }, gone = previous?.lines.filter((l) => !content.lines.some((r) => r.code === l.code)) ?? [];
  return (
    <>
      <div className="scroll"><table><thead><tr><th>Code</th><th>What is required</th><th>Source in the law</th><th>What usually shows it</th><th>For</th></tr></thead><tbody>
        {content.lines.map((r) => <tr key={r.code}><td>{r.code}{!same(r) && <strong> (changed)</strong>}</td><td>{r.title}</td><td>{r.citation}</td><td>{r.shows}</td><td className="lines">{limits(r)}</td></tr>)}
      </tbody></table></div>
      {gone.length > 0 && <p>No longer in the list: {gone.map((l) => `${l.code} ${l.title}`).join(', ')}</p>}
    </>
  );
}

/** Every requirement as a card, because a person reads each one beside the law. An empty one is dropped. */
export async function RequirementsFields({ content }: { content: MarketRequirements }) {
  const [topics, known] = await Promise.all([get<Record<string, string>>('requirement-topics'), pathsOf(content.market)]), empty: Requirement = { code: '', title: '', citation: '', topic: 'general', shows: '', classes: [], routes: [] };
  const only = (legend: string, name: string, choices: Map<string, string>, chosen: string[]) => <fieldset><legend>{legend}</legend><div className="choices">{[...choices].map(([code, text]) => <label key={code}><input type="checkbox" name={name} value={code} defaultChecked={chosen.includes(code)} /> {text}</label>)}</div></fieldset>;
  return (
    <fieldset>
      <legend>Requirements</legend>
      <p className="soft">Open a requirement to change it. The topic connects it with those of other markets, so the same evidence can answer both. To remove one, empty all its texts.</p>
      {[...content.lines, empty, empty, empty].map((r, i) => { const id = (name: string) => `req-${name}-${i}`; return (
        <details key={i} className="card">
          <summary>{r.code ? `${r.code} ${r.title}` : 'Add a requirement'}{r.citation && <><br /><small>{r.citation}</small></>}</summary>
          <div className="field"><label htmlFor={id('code')}>Code</label><input id={id('code')} name="reqCode" defaultValue={r.code} /></div>
          <div className="field"><label htmlFor={id('title')}>What is required</label><textarea id={id('title')} name="reqTitle" rows={2} defaultValue={r.title} /></div>
          <div className="field"><label htmlFor={id('citation')}>Source in the law</label><textarea id={id('citation')} name="reqCitation" rows={2} defaultValue={r.citation} /></div>
          <div className="field"><label htmlFor={id('shows')}>What usually shows it</label><textarea id={id('shows')} name="reqShows" rows={2} defaultValue={r.shows} /></div>
          <div className="field"><label htmlFor={id('topic')}>Topic</label><select id={id('topic')} name="reqTopic" defaultValue={r.topic}>{Object.entries(topics).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
          {only('Only for these classes. Choose none if it holds for all', `reqClasses-${i}`, known.classes, r.classes)}{only('Only for these routes. Choose none if it holds for all', `reqRoutes-${i}`, known.routes, r.routes)}
        </details>); })}
    </fieldset>
  );
}

export const FileLink = ({ itemId }: { itemId: string }) => <p><Link className="button" href={`/market-files/${itemId}`}>Answer the requirements</Link></p>;
