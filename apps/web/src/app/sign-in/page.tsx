import Link from 'next/link';
import { ActionForm } from '../../components/action-form.tsx';
import { signIn } from '../actions.ts';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ changed?: string; app?: string }> }) {
  const { changed, app } = await searchParams;
  return (
    <main className="narrow">
      <p className="logo" aria-hidden="true">Q</p>
      <h1>Medical Device QMS</h1>
      <div className="card">
        {changed && <p role="status" className="ok">Your password was changed. Sign in with the new one.</p>}
        {app && <p role="status" className="ok">Your app is set up. Sign in with a code from it.</p>}
        <ActionForm action={signIn} submit="Sign in">
          <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="username" required /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
          <div className="field"><label htmlFor="code">Code from your app</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-describedby="code-help" /><small id="code-help">Leave it empty if you have not set up an app.</small></div>
        </ActionForm>
      </div>
      <p><Link href="/change-password">Change a temporary password</Link></p>
      <p><Link href="/app-setup">Set up the app for sign-in codes</Link></p>
      <p className="soft">Password forgotten, or account locked? An IT Admin gives you a new temporary password. Phone lost or replaced? Someone from Quality gives you a key to set up the app again.</p>
    </main>
  );
}
