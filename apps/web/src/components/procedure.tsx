import type { ActivityRule, Procedure, RuleTest } from '../lib/types.ts';

type Kinds = { value: string; text: string }[];
/** A rule as a sentence. */
export function whenText(a: ActivityRule, questions: Procedure['questions'], kinds: Kinds): string {
  const names = (t: string[]) => t.map((k) => kinds.find((x) => x.value === k)?.text ?? k).join(' or ').toLowerCase();
  const one = (t: RuleTest) => (t.type === 'always' ? 'always' : t.type === 'yes' ? `if "${questions.find((q) => q.id === t.question)?.text ?? '?'}" is answered yes` : t.type === 'changes' ? `if a ${names(t.kinds)} changes` : `if a ${names(t.kinds)} is linked to a changed record`);
  return `${a.when.tests.map(one).join(a.when.match === 'any' ? ', or ' : ', and ') || 'not stated'}${a.personDecides ? '. A person decides' : ''}`;
}

/** The parts of a procedure, with what changed since the released revision. */
export function ProcedureView({ now, before, kinds }: { now: Procedure; before?: Procedure | undefined; kinds: Kinds }) {
  const mark = <T,>(list: T[] | undefined, x: T, same: (a: T) => boolean) => { if (!list) return null; const old = list.find(same); return !old ? <strong> (new)</strong> : JSON.stringify(old) !== JSON.stringify(x) ? <strong> (changed)</strong> : null; };
  const title = (p: Procedure, id: string) => p.activities.find((x) => x.id === id)?.title ?? '?';
  const facts = (p: Procedure, a: ActivityRule): [string, string][] => [['Applies', whenText(a, p.questions, kinds)], ['Section', a.section], ['Responsible', a.role], ['Evidence', a.evidence], ['Approvals', a.approvals || 'none named'], ['Finished when', a.completion], ['After', a.dependsOn.map((d) => title(p, d)).join(', ')]];
  const gone = before ? [...before.sections.filter((s) => !now.sections.some((x) => x.number === s.number)).map((s) => `Section ${s.number} ${s.title}`), ...before.questions.filter((q) => !now.questions.some((x) => x.id === q.id)).map((q) => `Question "${q.text}"`), ...before.activities.filter((a) => !now.activities.some((x) => x.id === a.id)).map((a) => `Activity "${a.title}"`)] : [];
  return (
    <div className="written">
      {gone.length > 0 && <p className="error">Removed: {gone.join('; ')}</p>}
      {now.sections.map((s, i) => { const old = before?.sections.find((x) => x.number === s.number); return <div key={i}><h4>{s.number} {s.title}{mark(before?.sections, s, (x) => x.number === s.number)}</h4><div className="exact">{old && old.text !== s.text && <del className="line">{old.text}</del>}{s.text}</div></div>; })}
      {now.questions.length > 0 && <><h4>Questions it asks about a change</h4><ul>{now.questions.map((q) => { const old = before?.questions.find((x) => x.id === q.id); return <li key={q.id}>{old && old.text !== q.text && <><del>{old.text}</del> → </>}{q.text}{mark(before?.questions, q, (x) => x.id === q.id)}</li>; })}</ul></>}
      {now.activities.length > 0 && <><h4>Activities it asks for</h4>{now.activities.map((a) => { const old = before?.activities.find((x) => x.id === a.id), was = old && new Map(facts(before!, old)); return (
        <div key={a.id} className="card"><b>{a.title}{mark(before?.activities, a, (x) => x.id === a.id)}</b><dl>{facts(now, a).filter(([, v]) => v).map(([name, value]) => { const v = was?.get(name); return <div key={name} className={v !== undefined && v !== value ? 'changed' : ''}><dt>{name}</dt><dd>{v !== undefined && v !== value && <><del>{v || 'empty'}</del> → </>}{value}</dd></div>; })}</dl></div>); })}</>}
    </div>
  );
}
