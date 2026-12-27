import Link from 'next/link';
import { notFound } from 'next/navigation';
import { accountState, functionsOf } from '../../../../components/account.tsx';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { time } from '../../../../lib/kinds.ts';
import type { Account, AccountStep, Me } from '../../../../lib/types.ts';
import { deactivateAccount, resetOrReactivate } from '../../../actions.ts';
import { Crumbs } from '../../../../components/page.tsx';

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, [accounts, me] = await Promise.all([get<Account[]>('accounts'), get<Me>('me')]), a = accounts.find((x) => x.id === id);
  if (!a) notFound();
  const history = await get<AccountStep[]>(`accounts/${a.id}/history`), hidden = { userId: a.id, name: a.name, active: a.active ? 'yes' : 'no' };
  return (
    <>
      <Crumbs trail={[['/accounts', 'Accounts']]} />
      <h1>{a.name}</h1>
      <section>
        <dl>
          <div><dt>Username</dt><dd>{a.username}</dd></div>
          <div><dt>State</dt><dd>{accountState(a)}</dd></div>
          <div><dt>App for codes</dt><dd>{a.appSet ? 'Set up' : 'Not set up'}</dd></div>
          <div><dt>IT Admin</dt><dd>{a.systemAdministrator ? 'Yes' : 'No'}</dd></div>
          <div><dt>Approves for</dt><dd>{functionsOf(a)}</dd></div>
          <div><dt>Roles</dt><dd>Given by Quality, see the history below</dd></div>
        </dl>
      </section>
      {a.id === me.id ? <section><h2>Your own account</h2><p>You can <Link href="/change-password">change your password</Link>. Another IT Admin must do everything else.</p></section> : (
        <>
          <section>
            <h2>{a.active ? 'Reset the password' : 'Reactivate'}</h2>
            <p>First make sure that you are talking to {a.name}, for example in person or by calling a number you already know. {a.appSet ? `They also need the app that makes their sign-in codes. If the phone is lost, someone in the approver list for Quality gives them a new key.` : `Whoever has the new password can ${me.testInstallation ? `sign as ${a.name}` : 'still not sign in without an app, for which Quality gives the key'}.`}</p>
            <p className="soft">{a.active ? 'It ends their sessions and unlocks the account.' : 'They get their old account back with a new temporary password. Their place in the approver list, if any, counts again.'}</p>
            <ActionForm action={resetOrReactivate} submit={a.active ? 'Reset password' : 'Reactivate account'} hidden={hidden}><Reason id="password-reason" /></ActionForm>
          </section>
          {a.active && (
            <section>
              <h2>Deactivate</h2>
              <p className="soft">For someone who leaves. They can no longer sign in, and keys they made for AI assistants stop working. Their records and signatures stay valid.{a.functions.length > 0 && ' They are in the approver list, so Quality should name someone else first.'}</p>
              <ActionForm action={deactivateAccount} submit="Deactivate account" danger hidden={hidden}><Reason id="deactivation-reason" /></ActionForm>
            </section>
          )}
        </>
      )}
      <section className="scroll">
        <h2>History</h2>
        <table><thead><tr><th>Time</th><th>By</th><th>Step</th><th>Reason</th></tr></thead>
          <tbody>{[...history].reverse().map((h) => <tr key={h.id}><td>{time(h.at)}</td><td>{h.actorName}</td><td>{steps[h.action] ?? h.action}</td><td>{h.reason ?? '–'}</td></tr>)}</tbody></table>
      </section>
    </>
  );
}
const steps: Record<string, string> = { 'user created': 'Account created', 'password reset by administrator': 'Password reset', 'password reset on the server': 'Emergency unlock on the server', 'password changed': 'Own password set', 'app key given': 'Key for the app given', 'app key given on the server': 'Emergency key on the server', 'app key given at the first setup': 'Key for the app given at the first setup', 'app set up': 'App for codes set up', 'user deactivated': 'Deactivated', 'user reactivated': 'Reactivated', 'contributor role given': 'Made a contributor', 'contributor role ended': 'No longer a contributor', 'tester role given': 'Made a tester', 'tester role ended': 'No longer a tester' };
