'use client';
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import type { FormState } from '../app/actions.ts';
import { Problems } from './problems.tsx';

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
      <Problems problems={state.problems ?? []} />
      {state.password && (
        <div className="notice" role="status">
          <p><strong>This password is shown only once.</strong> Give it to {state.password.name} in person or by phone:</p><pre>{state.password.value}</pre>
          <p>At the first sign-in they choose their own under <em>Change a temporary password</em>.</p>
        </div>
      )}
      <button className={quiet ? 'quiet' : ''} disabled={pending}>{pending ? 'Working…' : submit}</button>
    </form>
  );
}
