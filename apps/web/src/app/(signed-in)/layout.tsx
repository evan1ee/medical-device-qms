import Link from 'next/link';
import type { ReactNode } from 'react';
import { get } from '../../lib/api.ts';
import { kinds } from '../../lib/kinds.ts';
import type { Me } from '../../lib/types.ts';
import { signOut } from '../actions.ts';

export default async function SignedIn({ children }: { children: ReactNode }) {
  const me = await get<Me>('me');
  return (
    <>
      <header>
        <nav aria-label="Main">
          <Link href="/">Overview</Link>
          {kinds.map((k) => <Link key={k.slug} href={`/records/${k.slug}`}>{k.many}</Link>)}
          <Link href="/trace">Traceability</Link>
          <Link href="/packages">Packages</Link>
        </nav>
        <form action={signOut}><span>{me.name}</span><button className="quiet">Sign out</button></form>
      </header>
      <main>{children}</main>
    </>
  );
}
