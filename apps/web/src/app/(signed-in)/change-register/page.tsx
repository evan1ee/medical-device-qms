import { ChangeRegister, type RegisterQuery } from '../../../components/change-register.tsx';
import { get } from '../../../lib/api.ts';
import type { Person, RegisterEntry } from '../../../lib/types.ts';

export default async function ChangeRegisterPage({ searchParams }: { searchParams: Promise<RegisterQuery> }) {
  const [entries, people, query] = await Promise.all([get<RegisterEntry[]>('change-register'), get<Person[]>('users'), searchParams]);
  return (
    <>
      <div className="top"><h1>Change register</h1></div>
      <ChangeRegister entries={entries} people={people} query={query} path="/change-register" versions empty="No Change Requests yet." />
    </>
  );
}
