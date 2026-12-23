import Link from 'next/link';
import type { ReactNode } from 'react';
import { get } from '../../lib/api.ts';
import { kinds } from '../../lib/kinds.ts';
import type { Me } from '../../lib/types.ts';
import { signOut } from '../actions.ts';

const more: Partial<Record<string, [href: string, name: string][]>> = { Design: [['/reviews', 'Design reviews']], Testing: [['/tests', 'Tests'], ['/deviations', 'Deviations']], Documents: [['/evidence', 'Stored files']], Change: [['/changes', 'Change Requests']], AI: [['/assignments', 'Assignments'], ['/ai-tasks', 'AI tasks']] };

export default async function SignedIn({ children }: { children: ReactNode }) {
  const me = await get<Me>('me');
  return (
    <>
      <header>
        <nav aria-label="Main">
          <div><Link href="/">Overview</Link><Link href="/packages">Packages</Link><Link href="/trace">Traceability</Link><Link href="/imports">Import</Link>{me.systemAdministrator && <Link href="/accounts">Accounts</Link>}</div>
          {(['Product', 'Design', 'Risk', 'Testing', 'Documents', 'Change', 'AI'] as const).map((group) => <div key={group}><b>{group}</b>{kinds.filter((k) => k.group === group).map((k) => <Link key={k.slug} href={`/records/${k.slug}`}>{k.many}</Link>)}{(more[group] ?? []).map(([href, name]) => <Link key={href} href={href}>{name}</Link>)}</div>)}
        </nav>
        <form action={signOut}><span>{me.name}</span><button className="quiet">Sign out</button></form>
      </header>
      {me.testInstallation && <p className="test" role="note">Test installation. Nothing here is an official record.</p>}
      <main>{children}</main>
      <footer>{me.version === 'unknown' ? 'Unknown version, not built for an installation' : <>Version <code>{me.version.slice(0, 12)}</code></>}</footer>
    </>
  );
}
