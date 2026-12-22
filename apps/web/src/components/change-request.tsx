import type { Answer, Questions, RequestView } from '../lib/types.ts';

export const pathNames: Record<string, string> = { settings: 'Settings', administrative: 'Administrative', minor: 'Minor', major: 'Major' };
/** Where a design change stands. */
export const planStates: Record<string, string> = { missing: 'No plan yet', in_work: 'Plan in work', first_view: 'Plan waits for the Regulatory Lead', gate_1: 'Plan in Gate 1', approved: 'Passed Gate 1', notified_body: 'Waits for the decision on the notified body', released: 'Released' };
export const answerNames: Record<Answer, string> = { yes: 'Yes', no: 'No', not_sure: 'Not sure' };

function Question({ name, text, answer }: { name: string; text: string; answer: Answer | undefined }) {
  return (
    <fieldset className="answers"><legend>{text}</legend>
      {(['yes', 'no', 'not_sure'] as const).map((a) => <label key={a}><input type="radio" name={name} value={a} defaultChecked={answer === a} required /> {answerNames[a]}</label>)}
    </fieldset>
  );
}
/** Answers start empty, so that nobody accepts one that was only suggested. Changed questions are answered again from the start. */
export function RequestFields({ revisionId, questions: q, request: r }: { revisionId: string; questions: Questions; request?: RequestView }) {
  const answers = r?.questionsCurrent ? r.answers : undefined;
  return (
    <>
      <input type="hidden" name="questionsRevisionId" value={revisionId} /><input type="hidden" name="majorQuestions" value={q.major.length} />
      <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" defaultValue={r?.title} required /></div>
      <div className="field"><label htmlFor="description">What should change *</label><textarea id="description" name="description" rows={3} defaultValue={r?.description} required /></div>
      <div className="field"><label htmlFor="reason">Why *</label><textarea id="reason" name="reason" rows={2} defaultValue={r?.reason} required aria-describedby="reason-help" /><small id="reason-help">Leave out personal and patient data.</small></div>
      <div className="field"><label htmlFor="origin">Number of the NCR, CAPA or complaint</label><input id="origin" name="origin" defaultValue={r?.origin} /></div>
      <h2>Classification</h2>
      <p className="soft">The answers set the lowest path. Choose "Not sure" rather than guess.</p>
      <Question name="settings" text={q.settings} answer={answers?.settings} /><Question name="administrative" text={q.administrative} answer={answers?.administrative} />
      {q.major.map((text, i) => <Question key={i} name={`major-${i}`} text={text} answer={answers?.major[i]} />)}
    </>
  );
}
