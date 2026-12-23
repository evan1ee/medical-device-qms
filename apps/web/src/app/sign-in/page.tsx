import Link from 'next/link';
import { ActionForm } from '../../components/action-form.tsx';
import { signIn } from '../actions.ts';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ changed?: string }> }) {
  return (
    <main className="narrow">
      <p className="logo" aria-hidden="true">Q</p>
      <h1>Medical Device QMS</h1>
      <div className="card">
        {(await searchParams).changed && <p role="status" className="ok">Your password was changed. Sign in with the new one.</p>}
        <ActionForm action={signIn} submit="Sign in">
          <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="username" required /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
        </ActionForm>
      </div>
      <p><Link href="/change-password">Change a temporary password</Link></p>
      <p className="soft">Forgotten or locked after too many attempts? An IT Admin gives you a new temporary password.</p>
    </main>
  );
}
