import type { ReactNode } from 'react';
import { Icon } from '../../components/icons.tsx';
import { Sidebar } from '../../components/shell.tsx';
import { Toaster } from '../../components/toaster.tsx';
import { get } from '../../lib/api.ts';
import type { Me } from '../../lib/types.ts';

export default async function SignedIn({ children, panel }: { children: ReactNode; panel: ReactNode }) {
  const me = await get<Me>('me');
  return (
    <div className="app">
      <a className="skip" href="#content">Skip to content</a>
      <Sidebar>{panel}</Sidebar>
      <div className="page">
        {me.testInstallation && <p className="test" role="note"><Icon name="alert" />Test installation. Nothing here is an official record.</p>}
        <main id="content">{children}</main>
        <footer>{me.version === 'unknown' ? 'Unknown version, not built for an installation' : <>Version <code>{me.version.slice(0, 12)}</code></>}</footer>
      </div>
      <Toaster />
    </div>
  );
}
