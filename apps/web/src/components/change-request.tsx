import { get } from '../lib/api.ts';
import { kindByType, kinds, settings, titleOf } from '../lib/kinds.ts';
import type { Answer, Listed, Person, Questions, RequestSummary, RequestView } from '../lib/types.ts';

export const pathNames: Record<string, string> = { settings: 'Settings', administrative: 'Administrative', minor: 'Minor', major: 'Major' };
/** Where a design change stands. */
export const planStates: Record<string, string> = { missing: 'No plan yet', in_work: 'Plan in work', first_view: 'Plan waits for the Regulatory Lead', gate_1: 'Plan in Gate 1', approved: 'Passed Gate 1', notified_body: 'Waits for the decision on the notified body', released: 'Released' };
/** Where any change stands, for lists. */
export const progressOf = (r: RequestSummary): string => (r.closed ? 'Closed' : r.released ? (r.openActions.length ? `Released, ${r.openActions.length} follow-up ${r.openActions.length === 1 ? 'action' : 'actions'} open` : 'Released, waits to be closed') : r.plan ? planStates[r.plan]! : '–');
/** Due dates count in UTC, like all times in the system. */
export const isLate = (dueOn: string) => dueOn < new Date().toISOString().slice(0, 10);
export const Due = ({ on }: { on: string }) => (isLate(on) ? <strong className="late">late, was due {on}</strong> : <>due {on}</>);
export const OwnerChoice = ({ people, value, ...rest }: { people: Person[]; value?: string; id?: string; 'aria-label'?: string; required?: boolean }) => <select name="owner" defaultValue={value} {...rest}><option value="">Choose…</option>{people.filter((p) => p.active || p.id === value).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
export const answerNames: Record<Answer, string> = { yes: 'Yes', no: 'No', not_sure: 'Not sure' };

function Question({ name, text, answer }: { name: string; text: string; answer: Answer | undefined }) {
  return (
    <fieldset className="answers"><legend>{text}</legend>
      {(['yes', 'no', 'not_sure'] as const).map((a) => <label key={a}><input type="radio" name={name} value={a} defaultChecked={answer === a} required /> {answerNames[a]}</label>)}
    </fieldset>
  );
}
/** Answers start empty, so that nobody accepts one that was only suggested. Changed questions are answered again from the start. */
export async function RequestFields({ revisionId, questions: q, request: r, test }: { revisionId: string; questions: Questions; request?: RequestView; test: boolean }) {
  const answers = r?.questionsCurrent && r.status !== 'prepared' ? r.answers : undefined, people = await get<Person[]>('users');
  return (
    <>
      <input type="hidden" name="questionsRevisionId" value={revisionId} /><input type="hidden" name="majorQuestions" value={q.major.length} />
      <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" defaultValue={r?.title} required /></div>
      <div className="field"><label htmlFor="description">What should change *</label><textarea id="description" name="description" rows={3} defaultValue={r?.description} required /></div>
      <div className="field"><label htmlFor="reason">Why *</label><textarea id="reason" name="reason" rows={2} defaultValue={r?.reason} required aria-describedby="reason-help" /><small id="reason-help">Leave out personal and patient data.</small></div>
      <div className="field"><label htmlFor="origin">Number of the NCR, CAPA or complaint</label><input id="origin" name="origin" defaultValue={r?.origin} /></div>
      {test && <div className="field"><label htmlFor="replayOf">Replay of this past change</label><input id="replayOf" name="replayOf" defaultValue={r?.replayOf} aria-describedby="replay-help" /><small id="replay-help">The number of its original file. Leave empty if this is no replay.</small></div>}
      <div className="field"><label htmlFor="responsibleId">Responsible</label><select id="responsibleId" name="responsibleId" defaultValue={r?.responsibleId ?? ''}><option value="">Not decided</option>{people.filter((p) => p.active || p.id === r?.responsibleId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div className="field"><label htmlFor="plannedOn">Planned completion</label><input id="plannedOn" name="plannedOn" type="date" defaultValue={r?.plannedOn ?? ''} /></div>
      <AffectedFields request={r} />
      <h2>Classification</h2>
      <p className="soft">The answers set the lowest path. Choose "Not sure" rather than guess.</p>
      <Question name="settings" text={q.settings} answer={answers?.settings} /><Question name="administrative" text={q.administrative} answer={answers?.administrative} />
      {q.major.map((text, i) => <Question key={i} name={`major-${i}`} text={text} answer={answers?.major[i]} />)}
      <div className="field"><label htmlFor="answersReason">Reason for these answers</label><textarea id="answersReason" name="answersReason" rows={2} defaultValue={r?.answersReason} /></div>
    </>
  );
}

/** Records that the requester expects to change. The Change Plan starts from them. Settings have their own path. */
async function AffectedFields({ request: r }: { request: RequestView | undefined }) {
  const all = kinds.filter((k) => !settings.includes(k.slug)), lists = await Promise.all(all.map((k) => get<Listed[]>(k.slug))), named = new Set(r?.affected.map((a) => a.itemId));
  const Decision = ({ i, value }: { i: number; value: string }) => <select name="affectedDecision" aria-label={`Decision for affected record ${i + 1}`} defaultValue={value}><option value="changes">Will change</option><option value="check">May be affected</option><option value="">Remove</option></select>;
  const rows = r?.affected ?? [];
  return (
    <fieldset className="rows">
      <legend>Affected records</legend>
      <div className="scroll"><table><thead><tr><th>Record</th><th>Decision</th><th>What changes</th></tr></thead><tbody>
        {rows.map((a, i) => { const now = lists.flat().find((x) => x.item.id === a.itemId), current = now?.released ?? now?.open; return (
          <tr key={a.itemId}><td><input type="hidden" name="affected" value={`${a.itemId}|${a.revisionId}`} />{a.key}, revision {a.label}{a.changed && current && <><br /><label className="check"><input type="checkbox" name={`affected-now-${a.itemId}`} value={current.id} /> I read revision {current.label}; this still holds</label></>}</td>
            <td><Decision i={i} value={a.changes ? 'changes' : 'check'} /></td><td><input name="affectedNote" aria-label={`What changes in ${a.key}`} defaultValue={a.note} /></td></tr>); })}
        {[0, 1, 2].map((n) => { const i = rows.length + n; return (
          <tr key={i}><td><select name="affected" aria-label={`Affected record ${i + 1}`} defaultValue=""><option value="">None</option>{all.map((k, x) => { const of = lists[x]!.filter((l) => !named.has(l.item.id)); return of.length > 0 && <optgroup key={k.slug} label={k.many}>{of.map((l) => { const v = (l.released ?? l.open)!; return <option key={l.item.id} value={`${l.item.id}|${v.id}`}>{l.item.key} {titleOf(kindByType(l.item.type), v.content).slice(0, 80)}</option>; })}</optgroup>; })}</select></td>
            <td><Decision i={i} value="changes" /></td><td><input name="affectedNote" aria-label={`What changes in record ${i + 1}`} /></td></tr>); })}
      </tbody></table></div>
      <small>Name what you know. The Change Plan finds the records linked to them.</small>
    </fieldset>
  );
}
