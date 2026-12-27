import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge } from '../../../../components/content.tsx';
import { appliesNames, versionText } from '../../../../components/markets.tsx';
import { Crumbs } from '../../../../components/page.tsx';
import { StatusBadge } from '../../../../components/status.tsx';
import { get } from '../../../../lib/api.ts';
import type { FileView, History } from '../../../../lib/types.ts';
import { saveMarketFile } from '../../../actions.ts';

const states = { open: ['Not decided', 'neutral'], shown: ['Shown', 'success'], not_applicable: ['Does not apply', 'success'], gap: ['Gap', 'warning'] } as const;
type Row = FileView['rows'][number];
const State = ({ row }: { row: Row }) => <StatusBadge code={row.state} tone={states[row.state][1]}>{states[row.state][0]}</StatusBadge>;

function Evidence({ row: { requirement: { code }, evidence } }: { row: Row }) {
  return evidence.map((e) => (e.choices.length ? (
    <div key={e.id} className="field"><label htmlFor={`${code}-${e.key}`}>{e.key}{e.problem && <>: {e.problem}</>}</label><select id={`${code}-${e.key}`} name={`evidence-${code}`} defaultValue={`${e.key}|${e.version}`}>
      <option value={`${e.key}|${e.version}`}>Keep {versionText(e)}, as it was read</option>{e.choices.map((c) => <option key={c.version} value={`${e.key}|${c.version}`}>I have read {versionText({ ...c, key: e.key })}, and it shows this</option>)}<option value="">Remove it</option>
    </select></div>
  ) : <label key={e.id} className="check"><input type="checkbox" name={`evidence-${code}`} value={`${e.key}|${e.version}`} defaultChecked /> {e.key}, {versionText(e)}{e.problem && <strong>: {e.problem}</strong>}</label>));
}

export default async function MarketFilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, v = await get<FileView>(`market-files/${id}`), product = await get<History>(`items/${v.productItemId}`), name = product.revisions[0]?.content.name;
  const draft = v.revision.status === 'draft', count = (s: Row['state']) => v.rows.filter((r) => r.state === s).length;
  const about = (r: Row) => <><p className="soft">{r.requirement.citation}. Usually shown by: {r.requirement.shows}</p>{r.changed && <p className="error">This requirement changed since the file was saved. Decide again.</p>}{r.problem && r.state === 'gap' && <p className="error">{r.problem[0]!.toUpperCase() + r.problem.slice(1)}</p>}</>;
  return (
    <>
      <Crumbs trail={[['/markets', 'Market readiness']]} />
      <div className="top"><h1>{v.item.key} {String(name)} for {v.market.name}</h1>{v.item.heldByPackageId && <Link href={`/packages/${v.item.heldByPackageId}`}>In a package</Link>}</div>
      <p>Revision {v.revision.label} <Badge code={v.revision.status} /> · {v.path ?? 'class and route not decided'} · <Link href={`/items/${v.item.id}`}>History and approval</Link></p>
      <p>{count('shown')} shown, {count('not_applicable')} do not apply, {count('gap')} with a gap, {count('open')} not decided.</p>
      {v.newRequirements && draft && <p className="error">The requirements of this market were revised. Saving takes over the new ones, and every requirement that changed needs a new decision.</p>}
      {!draft && <p className="soft">{v.revision.status === 'released' ? 'This revision is released. To change an answer, start a new revision under History and approval.' : 'This revision is being approved.'}</p>}
      {draft ? (
        <ActionForm key={v.revision.contentHash} action={saveMarketFile} submit="Save answers" keep hidden={{ revisionId: v.revision.id, basedOn: v.revision.contentHash }}>
          {v.rows.map((r) => { const { code, title, topic } = r.requirement, used = new Set(r.evidence.map((e) => e.key)), other = new Set(r.elsewhere.map((e) => e.key)), near = (v.nearby[topic] ?? []).filter((n) => !used.has(n.key) && !other.has(n.key)); return (
            <details key={code} className="card" open={r.state === 'gap'}>
              <summary>{code} {title} <State row={r} /></summary>
              {about(r)}<input type="hidden" name="code" value={code} />
              <div className="field"><label htmlFor={`applies-${code}`}>Does it apply?</label><select id={`applies-${code}`} name={`applies-${code}`} defaultValue={r.applies}>{Object.entries(appliesNames).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
              <div className="field"><label htmlFor={`note-${code}`}>How the evidence shows it, or why it does not apply</label><textarea id={`note-${code}`} name={`note-${code}`} rows={2} defaultValue={r.note} /></div>
              <fieldset><legend>Evidence</legend><Evidence row={r} />
                {r.elsewhere.map((e) => <label key={e.id} className="check"><input type="checkbox" name={`evidence-${code}`} value={`${e.key}|${e.version}`} /> {e.key}, {versionText(e)} <span className="soft">(answers this topic in another market)</span></label>)}
                {near.map((n) => <label key={n.key} className="check"><input type="checkbox" name={`evidence-${code}`} value={`${n.key}|${n.version}`} /> {n.key}, {versionText(n)} <span className="soft">{n.name.slice(0, 80)}</span></label>)}
              </fieldset>
              <div className="field"><label htmlFor={`add-${code}`}>Other records</label><input id={`add-${code}`} name={`add-${code}`} aria-describedby={`add-${code}-help`} /><small id={`add-${code}-help`}>Their numbers, such as DOC-004 or TR-012. The current revision counts, so read it first.</small></div>
            </details>); })}
        </ActionForm>
      ) : v.rows.map((r) => (
        <details key={r.requirement.code} className="card" open={r.state === 'gap'}><summary>{r.requirement.code} {r.requirement.title} <State row={r} /></summary>{about(r)}<p>{r.note}</p><ul>{r.evidence.map((e) => <li key={e.id}><Link href={e.kind === 'item' ? `/items/${e.id}` : `/quality-records/${e.id}`}>{e.key}</Link>, {versionText(e)}</li>)}</ul></details>))}
    </>
  );
}
