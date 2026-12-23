'use client';
import { useRef, useState } from 'react';
import type { ActivityRule, Procedure, RuleTest } from '../lib/types.ts';

type Kinds = { value: string; text: string }[];
const testNames: Record<RuleTest['type'], string> = { always: 'Always', changes: 'A record of this kind changes', next_to: 'A record of this kind is linked to a changed one', yes: 'This question is answered yes' };

/** Kept outside the editor: a component made inside it would be a new one on every change, and its buttons would lose the focus. */
const Tools = ({ name, first, up, remove }: { name: string; first: boolean; up: () => void; remove: () => void }) => <div className="tools"><button type="button" className="quiet" disabled={first} aria-label={`Move ${name} up`} onClick={up}>Up</button><button type="button" className="quiet" aria-label={`Remove ${name}`} onClick={remove}>Remove</button></div>;

/** Sections, questions and activities in one editor, because activities name the other two. New ones get their identifier from the API. */
export function ProcedureEditor({ stored, kinds }: { stored: Procedure; kinds: Kinds }) {
  const [p, setP] = useState<Procedure>({ sections: stored.sections ?? [], questions: stored.questions ?? [], activities: stored.activities ?? [] }), next = useRef(1);
  const id = () => `new-${next.current++}`;
  const set = <K extends keyof Procedure>(list: K, i: number, change: Partial<Procedure[K][number]>) => setP((all) => ({ ...all, [list]: all[list].map((x, n) => (n === i ? { ...x, ...change } : x)) }));
  const remove = (list: keyof Procedure, i: number) => setP((all) => ({ ...all, [list]: (all[list] as unknown[]).filter((_, n) => n !== i) }));
  const move = (list: keyof Procedure, i: number) => setP((all) => { const to = [...all[list]] as unknown[], [x] = to.splice(i, 1); to.splice(i - 1, 0, x); return { ...all, [list]: to }; });
  const reorder = (list: keyof Procedure, i: number) => ({ first: i === 0, up: () => move(list, i), remove: () => remove(list, i) });
  const newTest = (type: RuleTest['type']): RuleTest => (type === 'always' ? { type } : type === 'yes' ? { type, question: p.questions[0]?.id ?? '' } : { type, kinds: [] });
  return (
    <>
      {(['sections', 'questions', 'activities'] as const).map((n) => <input key={n} type="hidden" name={n} value={JSON.stringify(p[n])} />)}
      <fieldset>
        <legend>Sections</legend><p className="soft">Copy the wording of the approved procedure. Assistants search and quote it by section.</p>
        {p.sections.map((s, i) => { const name = `section ${i + 1}`; return (
          <div key={i} className="card" role="group" aria-label={`Section ${i + 1}`}><div className="top"><b>Section {i + 1}</b><Tools name={name} {...reorder('sections', i)} /></div>
            <div className="field"><label htmlFor={`s-${i}-number`}>Section number</label><input id={`s-${i}-number`} value={s.number} onChange={(e) => set('sections', i, { number: e.target.value })} /></div>
            <div className="field"><label htmlFor={`s-${i}-title`}>Section title</label><input id={`s-${i}-title`} value={s.title} onChange={(e) => set('sections', i, { title: e.target.value })} /></div>
            <div className="field"><label htmlFor={`s-${i}-text`}>Section text</label><textarea id={`s-${i}-text`} rows={4} value={s.text} onChange={(e) => set('sections', i, { text: e.target.value })} /></div></div>); })}
        <button type="button" className="quiet" onClick={() => setP((a) => ({ ...a, sections: [...a.sections, { number: '', title: '', text: '' }] }))}>Add section</button>
      </fieldset>
      <fieldset>
        <legend>Questions about a change</legend><p className="soft">Only for facts that the records cannot show, such as whether the part still fits. Each needs a yes or no. A yes can make an activity apply.</p>
        {p.questions.map((q, i) => <div key={q.id} className="card"><div className="top"><b>Question {i + 1}</b><Tools name={`question ${i + 1}`} {...reorder('questions', i)} /></div><div className="field"><label htmlFor={`q-${i}`}>Question text</label><input id={`q-${i}`} value={q.text} onChange={(e) => set('questions', i, { text: e.target.value })} /></div></div>)}
        <button type="button" className="quiet" onClick={() => setP((a) => ({ ...a, questions: [...a.questions, { id: id(), text: '' }] }))}>Add question</button>
      </fieldset>
      <fieldset>
        <legend>Activities</legend><p className="soft">What this procedure asks for, and when. The system applies these rules to every design change. Leave this empty for a work instruction without such rules.</p>
        {p.activities.map((a, i) => { const f = (field: string) => `a-${i}-${field}`, tests = (change: (t: RuleTest[]) => RuleTest[]) => set('activities', i, { when: { ...a.when, tests: change(a.when.tests) } }), others = p.activities.filter((x) => x.id !== a.id); return (
          <div key={a.id} className="card" role="group" aria-label={`Activity ${i + 1}`}><div className="top"><b>Activity {i + 1}</b><Tools name={`activity ${i + 1}`} {...reorder('activities', i)} /></div>
            <div className="field"><label htmlFor={f('title')}>What must be done</label><input id={f('title')} value={a.title} onChange={(e) => set('activities', i, { title: e.target.value })} /></div>
            <div className="field"><label htmlFor={f('section')}>Section that asks for it</label><select id={f('section')} value={a.section} onChange={(e) => set('activities', i, { section: e.target.value })}><option value="">Choose…</option>{p.sections.map((s, n) => <option key={n} value={s.number}>{s.number} {s.title}</option>)}</select></div>
            <fieldset><legend>It applies if</legend>
              {a.when.tests.length > 1 && <select aria-label={`How the rules of activity ${i + 1} combine`} value={a.when.match} onChange={(e) => set('activities', i, { when: { ...a.when, match: e.target.value as ActivityRule['when']['match'] } })}><option value="any">at least one of these is true</option><option value="all">all of these are true</option></select>}
              {a.when.tests.map((t, n) => { const of = (x: string) => `${x} ${n + 1} of activity ${i + 1}`, put = (x: RuleTest) => tests((all) => all.map((y, m) => (m === n ? x : y))); return (
                <div key={n} className="after"><select aria-label={of('Rule')} value={t.type} onChange={(e) => put(newTest(e.target.value as RuleTest['type']))}>{Object.entries(testNames).map(([v, text]) => <option key={v} value={v} disabled={v === 'yes' && !p.questions.length}>{text}</option>)}</select>
                  {t.type === 'yes' && <select aria-label={of('Question for rule')} value={t.question} onChange={(e) => put({ type: 'yes', question: e.target.value })}>{p.questions.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}</select>}
                  {(t.type === 'changes' || t.type === 'next_to') && <div className="choices" role="group" aria-label={of('Kinds for rule')}>{kinds.map((k) => <label key={k.value}><input type="checkbox" checked={t.kinds.includes(k.value)} onChange={(e) => put({ type: t.type, kinds: e.target.checked ? [...t.kinds, k.value] : t.kinds.filter((x) => x !== k.value) })} /> {k.text}</label>)}</div>}
                  <button type="button" className="quiet" aria-label={of('Remove rule')} onClick={() => tests((all) => all.filter((_, m) => m !== n))}>Remove rule</button></div>); })}
              <div className="after"><button type="button" className="quiet" onClick={() => tests((all) => [...all, { type: 'always' }])}>Add rule</button></div>
            </fieldset>
            <label className="check"><input type="checkbox" checked={a.personDecides} onChange={(e) => set('activities', i, { personDecides: e.target.checked })} /> A person always decides whether it applies</label>
            {([['role', 'Responsible role'], ['evidence', 'Evidence it needs'], ['approvals', 'Approvals'], ['completion', 'Finished when']] as const).map(([field, text]) => <div key={field} className="field"><label htmlFor={f(field)}>{text}</label><input id={f(field)} value={a[field]} onChange={(e) => set('activities', i, { [field]: e.target.value })} /></div>)}
            {others.length > 0 && <fieldset><legend>Finish these first</legend><div className="choices">{others.map((o) => <label key={o.id}><input type="checkbox" checked={a.dependsOn.includes(o.id)} onChange={(e) => set('activities', i, { dependsOn: e.target.checked ? [...a.dependsOn, o.id] : a.dependsOn.filter((x) => x !== o.id) })} /> {o.title || 'without a title'}</label>)}</div></fieldset>}
          </div>); })}
        <button type="button" className="quiet" onClick={() => setP((all) => ({ ...all, activities: [...all.activities, { id: id(), title: '', section: '', when: { match: 'any', tests: [{ type: 'always' }] }, personDecides: false, role: '', evidence: '', approvals: '', completion: '', dependsOn: [] }] }))}>Add activity</button>
      </fieldset>
    </>
  );
}
