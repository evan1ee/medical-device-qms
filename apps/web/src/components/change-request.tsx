import type { Answer, Person, Questions, RequestSummary, RequestView } from '../lib/types.ts';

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
export function RequestFields({ revisionId, questions: q, request: r, test }: { revisionId: string; questions: Questions; request?: RequestView; test: boolean }) {
  const answers = r?.questionsCurrent ? r.answers : undefined;
  return (
    <>
      <input type="hidden" name="questionsRevisionId" value={revisionId} /><input type="hidden" name="majorQuestions" value={q.major.length} />
      <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" defaultValue={r?.title} required /></div>
      <div className="field"><label htmlFor="description">What should change *</label><textarea id="description" name="description" rows={3} defaultValue={r?.description} required /></div>
      <div className="field"><label htmlFor="reason">Why *</label><textarea id="reason" name="reason" rows={2} defaultValue={r?.reason} required aria-describedby="reason-help" /><small id="reason-help">Leave out personal and patient data.</small></div>
      <div className="field"><label htmlFor="origin">Number of the NCR, CAPA or complaint</label><input id="origin" name="origin" defaultValue={r?.origin} /></div>
      {test && <div className="field"><label htmlFor="replayOf">Replay of this past change</label><input id="replayOf" name="replayOf" defaultValue={r?.replayOf} aria-describedby="replay-help" /><small id="replay-help">The number of its original file. Leave empty if this is no replay.</small></div>}
      <h2>Classification</h2>
      <p className="soft">The answers set the lowest path. Choose "Not sure" rather than guess.</p>
      <Question name="settings" text={q.settings} answer={answers?.settings} /><Question name="administrative" text={q.administrative} answer={answers?.administrative} />
      {q.major.map((text, i) => <Question key={i} name={`major-${i}`} text={text} answer={answers?.major[i]} />)}
    </>
  );
}
