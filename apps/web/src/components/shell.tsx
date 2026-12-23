'use client';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { signOut } from '../app/actions.ts';
import { Icon } from './icons.tsx';

export type NavGroup = { name: string; links: [href: string, name: string][] };

/** A dot on the link that was clicked, while its page is being read. The style shows it only if that takes a moment. */
function Pending() {
  return <span className={useLinkStatus().pending ? 'hint pending' : 'hint'} aria-hidden="true" />;
}

/** The navigation, which stays beside the page on wide screens and opens over it on narrow ones. */
export function Sidebar({ groups, user }: { groups: NavGroup[]; user: string }) {
  const path = usePathname(), router = useRouter(), [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    // Focus stays out of the page behind the menu, until the menu closes or the window gets wide enough to show both.
    const page = document.querySelector<HTMLElement>('.page')!, wide = window.matchMedia('(min-width: 60.02rem)'), widened = () => { if (wide.matches) setOpen(false); };
    page.inert = true;
    wide.addEventListener('change', widened);
    document.addEventListener('keydown', close);
    return () => { page.inert = false; wide.removeEventListener('change', widened); document.removeEventListener('keydown', close); };
  }, [open]);
  const here = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  /** Goes to a record by its number, such as DI-012. */
  const go = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, number = String(new FormData(form).get('number') ?? '').trim().toUpperCase();
    if (number) { router.push(`/numbers/${encodeURIComponent(number)}`); form.reset(); setOpen(false); }
  };
  return (
    <>
      <div className="bar">
        <button type="button" className="quiet" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(!open)}><Icon name="menu" />Menu</button>
        <span>Medical Device QMS</span>
      </div>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside id="sidebar" className={open ? 'open' : ''}>
        <Link href="/" className="brand"><span className="logo" aria-hidden="true">Q</span>Medical Device QMS</Link>
        <form className="goto" role="search" onSubmit={go}><input name="number" aria-label="Go to number" placeholder="Go to number, e.g. DI-012…" autoComplete="off" /></form>
        <nav aria-label="Main">
          {groups.map((g) => <div key={g.name}><b>{g.name}</b>{g.links.map(([href, name]) => <Link key={href} href={href} aria-current={here(href) ? 'page' : undefined}>{name}<Pending /></Link>)}</div>)}
        </nav>
        <form action={signOut} className="user">
          <div><span className="name">{user}</span><Link href="/change-password">Change password</Link></div>
          <button className="quiet">Sign out</button>
        </form>
      </aside>
    </>
  );
}
