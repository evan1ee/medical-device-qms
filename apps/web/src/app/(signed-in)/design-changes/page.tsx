import { ChangeRegister, type RegisterQuery } from '../../../components/change-register.tsx';
import { get } from '../../../lib/api.ts';
import type { Person, RegisterEntry } from '../../../lib/types.ts';

export default async function DesignChanges({ searchParams }: { searchParams: Promise<RegisterQuery> }) {
  const [entries, people, query] = await Promise.all([get<RegisterEntry[]>('change-register'), get<Person[]>('users'), searchParams]);
  return (
    <>
      <div className="top"><h1>Design changes</h1></div>
      <p className="soft">Change Requests that triage accepted as minor or major.</p>
      <ChangeRegister entries={entries.filter((r) => r.path === 'minor' || r.path === 'major')} people={people} query={query} path="/design-changes" empty="No design changes yet." />
    </>
  );
}
