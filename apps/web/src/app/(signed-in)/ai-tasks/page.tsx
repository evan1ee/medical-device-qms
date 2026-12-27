import Link from 'next/link';
import { AgentsOff, TaskBadge } from '../../../components/ai-work.tsx';
import { get } from '../../../lib/api.ts';
import { taskTitle, time } from '../../../lib/kinds.ts';
import type { AgentTaskSummary, Me } from '../../../lib/types.ts';

export default async function Tasks() {
  const [tasks, me] = await Promise.all([get<AgentTaskSummary[]>('agent-tasks'), get<Me>('me')]);
  return (
    <>
      <div className="top"><h1>AI tasks</h1>{me.testInstallation && me.workRoles.includes('contributor') && <Link className="button" href="/ai-tasks/new">New AI task</Link>}</div>
      {!me.testInstallation && <section><AgentsOff /></section>}
      <section className="scroll">
        {tasks.length === 0 ? <p className="soft">No tasks yet. A task gives an AI assistant exactly the records you choose. Its answer changes nothing until a person accepts it.</p> : (
          <table><thead><tr><th>Number</th><th>For</th><th>Goal</th><th>Made by</th><th>Status</th><th>Suggestions</th></tr></thead>
            <tbody>{tasks.map((t) => <tr key={t.id}><td><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link></td><td>{taskTitle(t.type)}</td><td>{t.goal.slice(0, 160)}</td><td>{t.createdByName}, {time(t.createdAt)}</td><td><TaskBadge code={t.status} /></td><td>{t.suggestions > 0 ? `${t.decided} of ${t.suggestions} decided` : '–'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
