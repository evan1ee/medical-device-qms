import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { accountState, functionsOf } from '../../../components/account.tsx';
import { get } from '../../../lib/api.ts';
import type { Account, Me } from '../../../lib/types.ts';
import { createAccount } from '../../actions.ts';

export default async function Accounts() {
  const [accounts, me] = await Promise.all([get<Account[]>('accounts'), get<Me>('me')]), admins = accounts.filter((a) => a.systemAdministrator && a.active), approving = admins.filter((a) => a.functions.length);
  return (
    <>
      <h1>Accounts</h1>
      {admins.length < 2 && <p role="note"><strong>There is only one IT Admin.</strong> If that person is away, nobody can reset a password. Create a second one.</p>}
      {approving.length > 0 && <p role="note"><strong>{approving.map((a) => a.name).join(', ')}</strong> can reset passwords and also approve. An IT Admin should be someone who never signs records, and can give nobody a key for the app that makes sign-in codes.</p>}
      <section className="scroll">
        <table><thead><tr><th>Name</th><th>Username</th><th>State</th><th>Approves for</th></tr></thead>
          <tbody>{accounts.map((a) => <tr key={a.id}><td><Link href={`/accounts/${a.id}`}>{a.name}</Link>{a.systemAdministrator && <><br /><small>IT Admin</small></>}</td><td>{a.username}</td><td>{accountState(a)}{a.active && !a.appSet && !me.testInstallation && <><br /><small>No app for sign-in codes yet</small></>}</td><td>{functionsOf(a)}</td></tr>)}</tbody></table>
        <p className="soft">Who approves is decided by Quality in the <Link href="/approvers">approver list</Link>, not here. Quality also gives the roles contributor and tester. Without one, a new person can read, submit a Change Request and finish actions given to them.</p>
      </section>
      <section>
        <h2>New account</h2>
        {!me.testInstallation && <p>The new person also needs a key for the app that makes their sign-in codes. Someone in the approver list for Quality gives it to them.</p>}
        <p className="soft">One person has one account for good. If someone returns, reactivate the old one.</p>
        <ActionForm action={createAccount} submit="Create account">
          <div className="field"><label htmlFor="fullName">Full name *</label><input id="fullName" name="fullName" required aria-describedby="fullName-help" /><small id="fullName-help">It appears beside every signature and cannot be changed later.</small></div>
          <div className="field"><label htmlFor="username">Username *</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" required aria-describedby="username-help" autoComplete="off" /><small id="username-help">3 to 50 letters, digits, dots, hyphens or underscores.</small></div>
          <label className="check"><input type="checkbox" name="systemAdministrator" /> IT Admin: manages accounts</label>
        </ActionForm>
      </section>
    </>
  );
}
