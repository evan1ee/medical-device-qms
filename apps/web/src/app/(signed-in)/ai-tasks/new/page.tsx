import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, kinds, label, settings, taskTitle, titleOf } from '../../../../lib/kinds.ts';
import type { AgentTask, Listed, PlanView, Revision } from '../../../../lib/types.ts';
import { createTask } from '../../../actions.ts';

/** First the product, then the records of that product. */
export default async function NewTask({ searchParams }: { searchParams: Promise<{ product?: string; from?: string; change?: string }> }) {
  const { product, from, change } = await searchParams;
  const [instructions, products, earlier] = await Promise.all([get<Listed[]>('task-instructions'), get<Listed[]>('products'), from ? get<AgentTask>(`agent-tasks/${encodeURIComponent(from)}`) : null]);
  const changeRequestId = earlier?.changeRequestId ?? change, type = changeRequestId ? 'propose_change_impacts' : 'draft_design_inputs';
  if (!instructions.some((i) => i.released?.content.taskType === type)) return <><h1>New AI task</h1><section><p>Quality must first write and release the <Link href="/records/task-instructions">task instructions</Link> for “{taskTitle(type)}”.</p></section></>;
  if (changeRequestId) return <NewImpactTask changeRequestId={changeRequestId} earlier={earlier} />;
  const chosen = products.find((p) => p.item.id === (earlier?.productItemId ?? product));
  if (!chosen) return (
    <>
      <h1>New AI task: draft design inputs</h1>
      <section><form><div className="field"><label htmlFor="product">Product</label><select id="product" name="product" required defaultValue=""><option value="">Choose…</option>{products.map((p) => <option key={p.item.id} value={p.item.id}>{p.item.key} {String((p.open ?? p.released)!.content.name)}</option>)}</select></div><button>Continue</button></form></section>
      <p className="soft">To ask for further impacts of a change, start from its Change Plan.</p>
    </>
  );
  const slugs = ['user-needs', 'risk-controls', 'design-inputs'], [marked, ...lists] = await Promise.all([get<string[]>('personal-data'), ...slugs.map((s) => get<Listed[]>(s))]);
  const before = new Set(earlier?.records.map((r) => r.itemId)), revisable = new Set(earlier?.snapshot.mayRevise);
  const mine = lists.map((l) => l.filter((x) => (x.open ?? x.released)!.content.productItemId === chosen.item.id));
  const option = (name: string, slug: string, x: Listed, r: Revision, checked: boolean) => {
    const personal = marked.includes(x.item.id);
    return <label key={r.id}><input type="checkbox" name={name} value={r.id} defaultChecked={checked && !personal} disabled={personal} /> {x.item.key}, revision {r.label} ({label(r.status).toLowerCase()}): {titleOf(kindBySlug(slug), r.content).slice(0, 100)}{personal && ' (contains personal data)'}</label>;
  };
  const drafts = mine[2]!.filter((x) => x.open?.status === 'draft');
  return (
    <>
      <h1>New AI task: draft design inputs</h1>
      {earlier && <p>Another round of <Link href={`/ai-tasks/${earlier.id}`}>{earlier.key}</Link>. Records are taken as they are now.</p>}
      <section>
        <ActionForm action={createTask} submit="Prepare task" keep hidden={{ type, productItemId: chosen.item.id, continuesTaskId: earlier?.id ?? '' }}>
          <p>For {chosen.item.key} {String((chosen.open ?? chosen.released)!.content.name)}. You see everything the assistant will get before it leaves the system.</p>
          <Common earlier={earlier} />
          <fieldset>
            <legend>Records it may read</legend>
            {mine.every((l) => l.length === 0) ? <small>This product has no user needs, risk controls or design inputs yet.</small> : <div className="choices">{mine.flatMap((l, i) => l.flatMap((x) => [x.released, x.open].filter((r) => r !== null).map((r) => option('read', slugs[i]!, x, r, before.has(x.item.id) && r === (x.open ?? x.released) && !revisable.has(x.item.key)))))}</div>}
          </fieldset>
          {drafts.length > 0 && <fieldset><legend>Drafts it may suggest changes to</legend><div className="choices">{drafts.map((x) => option('revise', 'design-inputs', x, x.open!, revisable.has(x.item.key)))}</div><small>It can always suggest new design inputs.</small></fieldset>}
        </ActionForm>
      </section>
    </>
  );
}

function Common({ earlier, goal = '' }: { earlier: AgentTask | null; goal?: string }) {
  return (
    <>
        <div className="field"><label htmlFor="goal">What the assistant should do *</label><textarea id="goal" name="goal" rows={2} required defaultValue={earlier?.snapshot.goal ?? goal} /></div>
        <div className="field"><label htmlFor="notes">Your notes</label><textarea id="notes" name="notes" rows={8} defaultValue={earlier?.snapshot.notes} aria-describedby="notes-help" /><small id="notes-help">Type or paste them. Leave out names, contact details and anything else about people.</small></div>
        {earlier && (earlier.proposal?.openQuestions.length ?? 0) > 0 && <fieldset><legend>Questions from {earlier.key}</legend>{earlier.proposal!.openQuestions.map((q, i) => <div key={i} className="field"><label htmlFor={`answer-${i}`}>{q}</label><input type="hidden" name="question" value={q} /><input id={`answer-${i}`} name="answer" /></div>)}<small>Leave a question empty if you have no answer yet.</small></fieldset>}
    </>
  );
}

/** Starts from the person's own Change Plan (AIW-5). */
async function NewImpactTask({ changeRequestId, earlier }: { changeRequestId: string; earlier: AgentTask | null }) {
  const usable = kinds.filter((k) => !settings.includes(k.slug) && k.slug !== 'rating-mappings');
  const [{ plan: p }, marked, ...lists] = await Promise.all([get<{ plan: PlanView | null }>(`change-requests/${encodeURIComponent(changeRequestId)}/plan`), get<string[]>('personal-data'), ...usable.map((k) => get<Listed[]>(k.slug))]), back = <Link href={`/changes/${changeRequestId}/plan`}>Change Plan</Link>;
  if (p?.revision.status !== 'draft') return <><h1>New AI task: further impacts of a change</h1><section><p>This change has no Change Plan in work.</p></section></>;
  const c = p.content, ready = c.goal.trim() && c.risk.trim() && c.impacts.some((i) => i.note.trim()), decided = new Set(c.impacts.map((i) => i.itemId)), next = new Set(p.rows.map((r) => r.itemId)), before = earlier && new Set(earlier.records.map((r) => r.itemId));
  if (!ready) return <><h1>New AI task: further impacts of a change</h1><section><p>First write your own assessment in the {back}: what will change, the effect on risk, and your decision about at least one record. The assistant then looks for what is missing.</p></section></>;
  // Only records of the products that the change touches. A record without a product is shown, because the system cannot tell.
  const all = lists.flat(), fmeas = new Map(all.filter((x) => x.item.type === 'risk.fmea').map((x) => [x.item.id, String((x.released ?? x.open)!.content.productItemId)]));
  const productOf = (x: Listed) => { const v = (x.released ?? x.open)!.content; return x.item.type === 'product.product' ? x.item.id : v.productItemId ? String(v.productItemId) : v.fmeaItemId ? fmeas.get(String(v.fmeaItemId)) : undefined; };
  const touched = new Set(all.filter((x) => next.has(x.item.id)).map(productOf));
  return (
    <>
      <h1>New AI task: further impacts of a change</h1>
      {earlier && <p>Another round of <Link href={`/ai-tasks/${earlier.id}`}>{earlier.key}</Link>. The plan and the records are taken as they are now.</p>}
      <section>
        <ActionForm action={createTask} submit="Prepare task" keep hidden={{ type: 'propose_change_impacts', changeRequestId, continuesTaskId: earlier?.id ?? '' }}>
          <p>The assistant gets your {back} {p.item.key} with its {c.impacts.length} {c.impacts.length === 1 ? 'decision' : 'decisions'} and the Change Request. It looks for records that may also be affected. It cannot say that a record is not affected. You see everything it will get before it leaves the system.</p>
          <Common earlier={earlier} goal="Find records that this change may also affect" />
          <fieldset>
            <legend>Records it may read and name</legend>
            <small>Records you already decided on are always included. The ones next to them are ticked. Add others you are unsure about.</small>
            {usable.map((k, i) => { const shown = lists[i]!.filter((x) => { const of = productOf(x); return !decided.has(x.item.id) && (next.has(x.item.id) || of === undefined || touched.has(of)); }); return shown.length > 0 && (
              <div key={k.slug} className="after"><strong>{k.many}</strong><div className="choices">{shown.map((x) => { const r = (x.released ?? x.open)!, personal = marked.includes(x.item.id); return <label key={r.id}><input type="checkbox" name="read" value={r.id} defaultChecked={!personal && (before ? before.has(x.item.id) : next.has(x.item.id))} disabled={personal} /> {x.item.key}, revision {r.label} ({label(r.status).toLowerCase()}): {titleOf(k, r.content).slice(0, 100)}{personal && ' (contains personal data)'}</label>; })}</div></div>); })}
          </fieldset>
        </ActionForm>
      </section>
    </>
  );
}
