import Link from 'next/link';
import type { ReactNode } from 'react';
import { label, time } from '../lib/kinds.ts';
import { Icon } from './icons.tsx';

/** Where the page sits. The current page is the heading below, so it is not repeated as a link. */
export function Crumbs({ trail }: { trail: [href: string, name: string][] }) {
  return <nav className="crumbs" aria-label="Breadcrumb"><ol>{trail.map(([href, name]) => <li key={href}><Link href={href}>{name}</Link></li>)}</ol></nav>;
}

export type Step = { name: string; state: 'done' | 'current' | 'todo' | 'stopped' };
const said = { done: 'done', current: 'current step', todo: 'not reached', stopped: 'stopped here' };
/** Where a record stands on its way. It shows the state the API reports and offers no action. */
export function Steps({ steps, next }: { steps: Step[]; next?: ReactNode }) {
  return (
    <div className="progress">
      <ol aria-label="Progress">{steps.map((s) => (
        <li key={s.name} className={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
          <span className="mark">{s.state === 'done' ? <Icon name="check" /> : s.state === 'stopped' ? <Icon name="cross" /> : null}</span>{s.name}<span className="hidden">, {said[s.state]}</span></li>))}</ol>
      {next && <p className="next">{next}</p>}
    </div>
  );
}

/** What the system recorded. Entries are history: no screen edits or removes them. */
export function AuditTrail({ entries, who = 'Person' }: { entries: { id: string; at: string; actorName: string; action: string; reason: string | null }[]; who?: string }) {
  return (
    <details className="audit">
      <summary>Audit trail ({entries.length})</summary>
      <p className="soft"><Icon name="lock" /> Recorded by the system. Entries cannot be changed.</p>
      <div className="scroll"><table><thead><tr><th>Time</th><th>{who}</th><th>Action</th><th>Reason</th></tr></thead><tbody>{entries.map((a) => <tr key={a.id}><td>{time(a.at)}</td><td>{a.actorName}</td><td>{label(a.action)}</td><td>{a.reason}</td></tr>)}</tbody></table></div>
    </details>
  );
}
