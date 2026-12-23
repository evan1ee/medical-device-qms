import Link from 'next/link';
import { get } from '../lib/api.ts';
import type { Person, Plan } from '../lib/types.ts';

export const firstViewNames: Record<string, string> = { needed: 'The notified body probably must be told', not_needed: 'The notified body probably need not be told', unclear: 'Not clear yet' };
export const planTexts = [['goal', 'What will change, and how'], ['risk', 'Effect on risk'], ['tests', 'How it will be tested']] as const;

/** A plan as signers read it, with what changed since the last approved one. */
export async function PlanContent({ plan, previous }: { plan: Plan; previous?: Plan | undefined }) {
  const people = await get<Person[]>('users'), actionsOf = (p: Plan) => p.actions.map((a) => `${a.text} (${people.find((x) => x.id === a.ownerId)?.name ?? 'no owner'}, due ${a.dueOn || 'not set'})`).join('\n'), actions = actionsOf(plan), actionsChanged = previous !== undefined && actionsOf(previous) !== actions;
  const before = new Map(previous?.impacts.map((i) => [i.itemId, i])), gone = previous?.impacts.filter((i) => !plan.impacts.some((x) => x.itemId === i.itemId)) ?? [];
  const decision = (changes: boolean) => (changes ? 'Will change' : 'Not affected');
  const list = (changes: boolean) => (
    <div className="wide"><dt>{changes ? 'Records that will change' : 'Records that stay as they are'}</dt><dd>
      {plan.impacts.some((i) => i.changes === changes) ? (
        <div className="scroll"><table className="plan"><thead><tr><th>Record</th><th>{changes ? 'What will change' : 'Why it is not affected'}</th></tr></thead><tbody>
          {plan.impacts.filter((i) => i.changes === changes).map((i) => { const old = before.get(i.itemId); return (
            <tr key={i.itemId}><td><Link href={`/items/${i.itemId}`}>{i.key}</Link>, revision {i.label}{previous && !old && <strong> (new)</strong>}{old && old.changes !== i.changes && <strong> (was: {decision(old.changes).toLowerCase()})</strong>}</td><td>{old && old.note !== i.note && <><del>{old.note}</del> → </>}{i.note}</td></tr>); })}
        </tbody></table></div>
      ) : <em>none</em>}
    </dd></div>
  );
  return (
    <dl>
      <div><dt>Change Requests covered</dt><dd>{plan.basis.requests.join(', ')}</dd></div>
      {planTexts.map(([name, title]) => { const changed = previous && previous[name] !== plan[name]; return <div key={name} className={changed ? 'changed' : ''}><dt>{title}{changed && ' (changed)'}</dt><dd>{changed && <><del>{previous[name]}</del> → </>}{plan[name] || <em>empty</em>}</dd></div>; })}
      {list(true)}{list(false)}
      {gone.length > 0 && <div><dt>No longer in the plan</dt><dd>{gone.map((i) => i.key).join(', ')}</dd></div>}
      <div className={actionsChanged ? 'changed' : ''}><dt>Follow-up actions{actionsChanged && ' (changed)'}</dt><dd>{actionsChanged && <><del>{actionsOf(previous!) || 'none'}</del>{' → '}</>}{actions || <em>none</em>}</dd></div>
      <div className="fact"><dt>Notified body, first view</dt><dd>{plan.firstView ? `${firstViewNames[plan.firstView.view]}. ${plan.firstView.reason}\n${plan.firstView.name}${plan.firstView.actingForName ? ` for ${plan.firstView.actingForName}` : ''}` : <em>none yet</em>}</dd></div>
    </dl>
  );
}
