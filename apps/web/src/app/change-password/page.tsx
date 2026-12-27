import Link from 'next/link';
import { ActionForm } from '../../components/action-form.tsx';
import { changePassword } from '../actions.ts';

const Password = ({ name, text, complete, help }: { name: string; text: string; complete: string; help?: string }) => <div className="field"><label htmlFor={name}>{text}</label><input id={name} name={name} type="password" autoComplete={complete} required aria-describedby={help && `${name}-help`} />{help && <small id={`${name}-help`}>{help}</small>}</div>;

export default function ChangePassword() {
  return (
    <main className="narrow">
      <p className="logo" aria-hidden="true">Q</p>
      <h1>Change password</h1>
      <div className="card">
        <ActionForm action={changePassword} submit="Change password">
          <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="username" required /></div>
          <Password name="currentPassword" text="Current or temporary password" complete="current-password" />
          <Password name="newPassword" text="New password" complete="new-password" help="At least 12 characters. Several unrelated words work well." />
          <Password name="repeated" text="New password again" complete="new-password" />
          <div className="field"><label htmlFor="code">Code from your app</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-describedby="code-help" /><small id="code-help">Leave it empty if you have not set up an app.</small></div>
        </ActionForm>
      </div>
      <p><Link href="/sign-in">Back to sign-in</Link></p>
    </main>
  );
}
