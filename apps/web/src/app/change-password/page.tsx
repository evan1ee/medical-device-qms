import Link from 'next/link';
import { ActionForm } from '../../components/action-form.tsx';
import { changePassword } from '../actions.ts';

const Password = ({ name, text, complete }: { name: string; text: string; complete: string }) => <div className="field"><label htmlFor={name}>{text}</label><input id={name} name={name} type="password" autoComplete={complete} required /></div>;

export default function ChangePassword() {
  return (
    <main className="narrow">
      <p className="logo" aria-hidden="true">Q</p>
      <h1>Change password</h1>
      <div className="card">
        <ActionForm action={changePassword} submit="Change password">
          <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="username" required /></div>
          <Password name="currentPassword" text="Current or temporary password" complete="current-password" />
          <Password name="newPassword" text="New password" complete="new-password" />
          <Password name="repeated" text="New password again" complete="new-password" />
        </ActionForm>
      </div>
      <p><Link href="/sign-in">Back to sign-in</Link></p>
    </main>
  );
}
