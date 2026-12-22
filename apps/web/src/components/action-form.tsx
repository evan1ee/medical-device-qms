'use client';
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import type { FormState } from '../app/actions.ts';

type Props = { action: (state: FormState, data: FormData) => Promise<FormState>; submit: string; hidden?: Record<string, string>; quiet?: boolean; keep?: boolean; children?: ReactNode };

/** A form that shows why a request was refused and keeps what the person typed. */
export function ActionForm({ action, submit, hidden = {}, quiet, keep, children }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.done && !keep) form.current?.reset(); }, [state.done, keep]);
  // React clears a form after its action. Sending the data ourselves keeps it when the request is refused.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => dispatch(data));
  };
  return (
    <form ref={form} action={dispatch} onSubmit={onSubmit}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      {state.error && <p role="alert" className="error">{state.error}</p>}
      {state.problems && state.problems.length > 0 && <div className="scroll"><table className="found"><thead><tr><th>Sheet</th><th>Row</th><th>What to correct</th></tr></thead><tbody>{state.problems.map((p, i) => <tr key={i}><td>{p.sheet}</td><td>{p.row ?? 'All'}</td><td>{p.message[0]!.toUpperCase() + p.message.slice(1)}</td></tr>)}</tbody></table></div>}
      <button className={quiet ? 'quiet' : ''} disabled={pending}>{pending ? 'Working…' : submit}</button>
    </form>
  );
}
