'use client';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from './icons.tsx';

/** A dot on the link that was clicked, while its page is being read. The style shows it only if that takes a moment. */
export function Pending() {
  return <span className={useLinkStatus().pending ? 'hint pending' : 'hint'} aria-hidden="true" />;
}

export function Search() {
  const router = useRouter();
  const go = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, find = String(new FormData(form).get('find') ?? '').trim();
    if (find) { router.push(`/search?jump=1&find=${encodeURIComponent(find)}`); form.reset(); }
  };
  return <form className="goto" role="search" onSubmit={go}><input name="find" aria-label="Search all records" placeholder="Search, or go to DI-012…" maxLength={200} autoComplete="off" /></form>;
}

/** The rail's New menu, closed automatically on Escape, outside clicks, or navigation. */
export function NewMenu({ items }: { items: [href: string, name: string][] }) {
  const path = usePathname(), ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) ref.current.open = false; };
    const onClick = (e: PointerEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onClick); };
  }, []);
  return (
    <details ref={ref} className="new">
      <summary><Icon name="plus" />New</summary>
      <ul>{items.map(([href, text]) => <li key={href}><Link href={href}>{text}</Link></li>)}</ul>
    </details>
  );
}

/** The navigation, which stays beside the page on wide screens and opens over it on narrow ones. */
export function Sidebar({ children }: { children: ReactNode }) {
  const path = usePathname(), [open, setOpen] = useState(false);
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
  return (
    <>
      <div className="bar">
        <button type="button" className="quiet" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(!open)}><Icon name="menu" />Menu</button>
        <span>Medical Device QMS</span>
      </div>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside id="sidebar" className={open ? 'open' : ''}>{children}</aside>
    </>
  );
}
