import Link from 'next/link';
import { kindByType, label, time, titleOf } from '../lib/kinds.ts';
import type { Person, RegisterEntry, VersionChange } from '../lib/types.ts';
import { pathNames, progressOf, stateOf } from './change-request.tsx';
import { Badge } from './content.tsx';

export type RegisterQuery = { find?: string | string[]; status?: string | string[] };

const versionOf = ({ from, to, state }: VersionChange) => `${from ?? 'New'} → ${to ?? (state === 'released' ? 'withdrawn' : 'no draft yet')}`;

function Versions({ entry }: { entry: RegisterEntry }) {
  if (entry.mergedInto) return <p className="soft">Merged into <Link href={`/changes/${entry.mergedInto.id}`}>{entry.mergedInto.key}</Link>, which lists its changes.</p>;
  if (entry.versions.length === 0) return <p className="soft">No version changes.</p>;
  return (
    <div className="scroll"><table aria-label={`Version changes of ${entry.key}`}><thead><tr><th>Record</th><th>Title</th><th>Version</th><th>What changes</th><th>Status</th></tr></thead>
      <tbody>{entry.versions.map((v) => <tr key={`${v.itemId} ${v.to}`}><td><Link href={`/items/${v.itemId}`}>{v.key}</Link></td><td className="wrap">{titleOf(kindByType(v.type), v.content)}</td><td className="nowrap">{versionOf(v)}</td><td className="wrap">{v.note || '–'}</td><td><Badge code={v.state} /></td></tr>)}</tbody></table></div>
  );
}

/** Requests with their state and what they ask for, on one page to read through. */
export function ChangeRegister({ entries, people, query, path, versions = false, empty }: { entries: RegisterEntry[]; people: Person[]; query: RegisterQuery; path: string; versions?: boolean; empty: string }) {
  const find = String(query.find ?? '').trim(), status = String(query.status ?? ''), states = [...new Set(entries.map(stateOf))];
  const rows = entries.filter((r) => (!status || stateOf(r) === status) && `${r.key} ${r.title} ${r.description}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <>
      {entries.length > 0 && (
        <form className="find" role="search">
          <input name="find" aria-label="Find a change" defaultValue={find} placeholder="Number, title or description…" />
          <select name="status" aria-label="Show status" defaultValue={status}><option value="">All statuses</option>{states.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <button className="quiet">Filter</button>
          {(find || status) && <Link href={path}>Clear</Link>}
        </form>
      )}
      {rows.length === 0 && <p className="soft">{entries.length ? 'Nothing found.' : empty}</p>}
      {rows.map((r) => (
        <section key={r.id}>
          <h2><Link href={`/changes/${r.id}`}>{r.key}</Link> {r.title} <Badge code={stateOf(r)} />{r.replayOf && <> <Badge code="replay" /></>}</h2>
          <p className="soft">{[r.path ? `${pathNames[r.path]} path` : 'Path not decided', progressOf(r) === '–' ? null : progressOf(r), r.submittedBy ? `submitted by ${people.find((p) => p.id === r.submittedBy)?.name}, ${time(r.submittedAt)}` : 'not submitted'].filter(Boolean).join(' · ')}</p>
          <dl>
            <div><dt>Description</dt><dd>{r.description}</dd></div>
            <div><dt>Why</dt><dd>{r.reason}</dd></div>
          </dl>
          {versions && <Versions entry={r} />}
        </section>
      ))}
    </>
  );
}
