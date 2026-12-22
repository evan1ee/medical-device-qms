import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, label, titleOf } from '../../../../lib/kinds.ts';
import type { AgentTask, Listed, Revision } from '../../../../lib/types.ts';
import { createTask } from '../../../actions.ts';

/** First the product, then the records of that product. */
export default async function NewTask({ searchParams }: { searchParams: Promise<{ product?: string; from?: string }> }) {
  const { product, from } = await searchParams;
  const [instructions, products, earlier] = await Promise.all([get<Listed[]>('task-instructions'), get<Listed[]>('products'), from ? get<AgentTask>(`agent-tasks/${encodeURIComponent(from)}`) : null]);
  if (!instructions.some((i) => i.released)) return <><h1>New AI task</h1><section><p>Quality must first write and release the <Link href="/records/task-instructions">task instructions</Link>.</p></section></>;
  const chosen = products.find((p) => p.item.id === (earlier?.productItemId ?? product));
  if (!chosen) return (
    <>
      <h1>New AI task: draft design inputs</h1>
      <section><form><div className="field"><label htmlFor="product">Product</label><select id="product" name="product" required defaultValue=""><option value="">Choose…</option>{products.map((p) => <option key={p.item.id} value={p.item.id}>{p.item.key} {String((p.open ?? p.released)!.content.name)}</option>)}</select></div><button>Continue</button></form></section>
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
        <ActionForm action={createTask} submit="Prepare task" keep hidden={{ productItemId: chosen.item.id, continuesTaskId: earlier?.id ?? '' }}>
          <p>For {chosen.item.key} {String((chosen.open ?? chosen.released)!.content.name)}. You see everything the assistant will get before it leaves the system.</p>
          <div className="field"><label htmlFor="goal">What the assistant should do *</label><textarea id="goal" name="goal" rows={2} required defaultValue={earlier?.snapshot.goal} /></div>
          <div className="field"><label htmlFor="notes">Your notes</label><textarea id="notes" name="notes" rows={8} defaultValue={earlier?.snapshot.notes} aria-describedby="notes-help" /><small id="notes-help">Type or paste them. Leave out names, contact details and anything else about people.</small></div>
          {earlier && (earlier.proposal?.openQuestions.length ?? 0) > 0 && <fieldset><legend>Questions from {earlier.key}</legend>{earlier.proposal!.openQuestions.map((q, i) => <div key={i} className="field"><label htmlFor={`answer-${i}`}>{q}</label><input type="hidden" name="question" value={q} /><input id={`answer-${i}`} name="answer" /></div>)}<small>Leave a question empty if you have no answer yet.</small></fieldset>}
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
