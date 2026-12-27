import { functionsOf } from '../../../components/account.tsx';
import { ActionForm } from '../../../components/action-form.tsx';
import { Reason } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { Me, People } from '../../../lib/types.ts';
import { checkAccounts, giveAppKey } from '../../actions.ts';

const apps = { set: 'Set up', 'key given': 'Key given, not set up yet', none: 'Not set up' };

export default async function PeoplePage() {
  const [p, me] = await Promise.all([get<People>('people'), get<Me>('me')]), active = p.accounts.filter((a) => a.active), gone = p.accounts.filter((a) => !a.active);
  const givers = active.filter((a) => !a.systemAdministrator && a.functions.some((f) => f.approvalFunction === 'quality'));
  return (
    <>
      <h1>People</h1>
      {p.appNeeded && givers.length < 2 && <p role="note"><strong>Only {givers.map((a) => a.name).join('') || 'nobody'} can give keys.</strong> If that person loses their phone, only IT can help, on the server. Name a second person for Quality in the approver list who is not an IT Admin.</p>}
      <section className="scroll">
        <h2>Who has an account</h2>
        <table><thead><tr><th>Name</th><th>Username</th><th>App for codes</th><th>IT Admin</th><th>Approves for</th></tr></thead>
          <tbody>{active.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.username}</td><td>{apps[a.app]}</td><td>{a.systemAdministrator ? 'Yes' : 'No'}</td><td>{functionsOf(a)}</td></tr>)}</tbody></table>
        {gone.length > 0 && <p className="soft">Deactivated: {gone.map((a) => a.name).join(', ')}.</p>}
      </section>
      {p.givesKeys && (
        <section>
          <h2>Give a key for the app</h2>
          <p>First make sure that you are talking to the right person, for example in person or by calling a number you already know. Together with a password reset by IT, the key opens the account.</p>
          <p className="soft">For someone new, or whose phone was lost or replaced. Their old app stops working at once, and they are signed out. {p.appNeeded ? 'Without an app nobody can sign in here.' : 'On a test installation an app is optional.'}</p>
          <ActionForm action={giveAppKey} submit="Make key">
            <div className="field"><label htmlFor="person">Person</label><select id="person" name="person" required defaultValue=""><option value="">Choose…</option>{active.filter((a) => a.id !== me.id).map((a) => <option key={a.id} value={`${a.id}|${a.name}`}>{a.name}</option>)}</select></div>
            <Reason id="key-reason" />
          </ActionForm>
        </section>
      )}
      <section>
        <h2>Yearly check</h2>
        <p>Once a year, Quality confirms that everyone in this list still needs their account and their rights. {p.due && <strong>It is due now.</strong>}</p>
        {p.lastCheck ? <p className="soft">Last done on {time(p.lastCheck.at)} by {p.lastCheck.by}{p.lastCheck.note && <>: “{p.lastCheck.note}”</>}. {p.lastCheck.unchanged ? 'Nothing has changed since.' : 'The list has changed since.'}</p> : <p className="soft">Not done yet.</p>}
        {p.mayCheck && (
          <ActionForm key={p.hash} action={checkAccounts} submit="Confirm the list" quiet hidden={{ hash: p.hash }}>
            <div className="field"><label htmlFor="note">Note</label><input id="note" name="note" aria-describedby="note-help" /><small id="note-help">For example what you asked IT to correct.</small></div>
          </ActionForm>
        )}
      </section>
    </>
  );
}
