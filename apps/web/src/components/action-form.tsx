'use client';
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import type { FormState } from '../app/actions.ts';
import { Problems } from './problems.tsx';
import { announce } from './toaster.tsx';

export type Confirm = { title: string; text: string; yes: string };
type Props = { action: (state: FormState, data: FormData) => Promise<FormState>; submit: string; hidden?: Record<string, string>; quiet?: boolean; danger?: boolean; keep?: boolean; /** Warns before unsaved entries are left. A form that keeps only a choice needs no warning. */ warn?: boolean; confirm?: Confirm; children?: ReactNode };

/** A form that shows why a request was refused and keeps what the person typed. */
export function ActionForm({ action, submit, hidden = {}, quiet, danger, keep, warn = keep, confirm, children }: Props) {
  const [state, dispatch, pending] = useActionState(async (last: FormState, data: FormData) => {
    const next = await action(last, data);
    if (next?.done) announce();
    return next;
  }, {});
  const form = useRef<HTMLFormElement>(null), dialog = useRef<HTMLDialogElement>(null), edited = useRef(false);
  useEffect(() => { if (state.done && !keep) form.current?.reset(); }, [state.done, keep]);
  useEffect(() => { if (state.error) edited.current = true; }, [state]);
  // Edit forms warn before entries that were not saved are left behind.
  useEffect(() => {
    if (!warn) return;
    const unload = (e: BeforeUnloadEvent) => { if (edited.current) e.preventDefault(); };
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!edited.current || !link || link.target === '_blank' || link.hasAttribute('download') || link.getAttribute('href')!.startsWith('#') || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (window.confirm('Leave this page? What you entered is not saved.')) edited.current = false; else { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, [warn]);
  // React clears a form after its action. Sending the data ourselves keeps it when the request is refused.
  const send = () => {
    const data = new FormData(form.current!);
    edited.current = false;
    startTransition(() => dispatch(data));
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirm) dialog.current!.showModal(); else send();
  };
  return (
    <form ref={form} action={dispatch} onSubmit={onSubmit} onChange={() => { edited.current = true; }}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      {state.error && <p role="alert" className="error">{state.error}</p>}
      <Problems problems={state.problems ?? []} />
      {state.key && (
        <div className="notice" role="status">
          <p><strong>This key is shown only once.</strong> Give it to {state.key.name} in person or by phone:</p><pre>{state.key.value}</pre>
          <p>They use it once, within seven days, under <em>Set up the app for sign-in codes</em> on the sign-in page.</p>
        </div>
      )}
      {state.password && (
        <div className="notice" role="status">
          <p><strong>This password is shown only once.</strong> Give it to {state.password.name} in person or by phone:</p><pre>{state.password.value}</pre>
          <p>At the first sign-in they choose their own under <em>Change a temporary password</em>.</p>
        </div>
      )}
      <button className={danger ? 'quiet danger' : quiet ? 'quiet' : ''} disabled={pending}>{pending ? 'Working…' : submit}</button>
      {confirm && (
        <dialog ref={dialog} aria-label={confirm.title} onClick={(e) => { if (e.target === dialog.current) dialog.current!.close(); }}>
          <h2>{confirm.title}</h2>
          <p>{confirm.text}</p>
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => dialog.current!.close()}>Not now</button>
            <button type="button" className={danger ? 'quiet danger' : ''} onClick={() => { dialog.current!.close(); send(); }}>{confirm.yes}</button>
          </div>
        </dialog>
      )}
    </form>
  );
}
