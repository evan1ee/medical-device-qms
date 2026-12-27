'use client';
import { useState } from 'react';
import { beginApp, confirmApp, type FormState } from '../app/actions.ts';
import { ActionForm } from './action-form.tsx';

/** Two steps on one page, because the secret is shown only once and never comes back from the server. */
export function AppSetup() {
  const [app, setApp] = useState<FormState['app']>();
  if (!app) return (
    <ActionForm key="begin" action={async (last, data) => { const next = await beginApp(last, data); if (next.app) setApp(next.app); return next; }} submit="Continue">
      <p className="soft">You need an app that makes codes, such as Google Authenticator, Microsoft Authenticator or a password manager. If your password is temporary, change it first.</p>
      <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="username" required /></div>
      <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <div className="field"><label htmlFor="key">Key from Quality</label><input id="key" name="key" spellCheck={false} autoCapitalize="none" autoComplete="off" required aria-describedby="key-help" /><small id="key-help">Someone in the approver list for Quality gives it to you. It works once.</small></div>
    </ActionForm>
  );
  const { size, path } = app.picture;
  return (
    <ActionForm key="confirm" action={confirmApp} submit="Confirm" hidden={{ token: app.token }}>
      <p>Scan this picture with the app:</p>
      <svg className="scan" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Picture for the app. You can type in the text below instead." shapeRendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" /></svg>
      <details><summary>Type it in instead</summary><pre>{app.secret.match(/.{4}/g)!.join(' ')}</pre></details>
      <div className="field"><label htmlFor="code">Code that the app shows now</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required /></div>
    </ActionForm>
  );
}
