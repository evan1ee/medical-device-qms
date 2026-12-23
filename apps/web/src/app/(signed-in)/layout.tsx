import type { ReactNode } from 'react';
import { Icon } from '../../components/icons.tsx';
import { Sidebar, type NavGroup } from '../../components/shell.tsx';
import { Toaster } from '../../components/toaster.tsx';
import { get } from '../../lib/api.ts';
import { kinds } from '../../lib/kinds.ts';
import type { Me } from '../../lib/types.ts';

const more: Partial<Record<string, [href: string, name: string][]>> = { Design: [['/reviews', 'Design reviews']], Testing: [['/tests', 'Tests'], ['/deviations', 'Deviations']], Documents: [['/evidence', 'Stored files']], AI: [['/assignments', 'Assignments'], ['/ai-tasks', 'AI tasks']] };

export default async function SignedIn({ children }: { children: ReactNode }) {
  const me = await get<Me>('me');
  const groups: NavGroup[] = [
    { name: 'Work', links: [['/', 'Overview'], ['/changes', 'Change Requests'], ['/packages', 'Packages'], ['/trace', 'Traceability']] },
    ...(['Product', 'Design', 'Risk', 'Testing', 'Documents', 'Change', 'AI'] as const).map((group) => ({ name: group === 'Change' ? 'Change settings' : group, links: [...kinds.filter((k) => k.group === group).map((k): [string, string] => [`/records/${k.slug}`, k.many]), ...(more[group] ?? [])] })),
    { name: 'Administration', links: [['/imports', 'Import'], ...(me.systemAdministrator ? [['/accounts', 'Accounts'] as [string, string]] : [])] },
  ];
  return (
    <div className="app">
      <a className="skip" href="#content">Skip to content</a>
      <Sidebar groups={groups} user={me.name} />
      <div className="page">
        {me.testInstallation && <p className="test" role="note"><Icon name="alert" />Test installation. Nothing here is an official record.</p>}
        <main id="content">{children}</main>
        <footer>{me.version === 'unknown' ? 'Unknown version, not built for an installation' : <>Version <code>{me.version.slice(0, 12)}</code></>}</footer>
      </div>
      <Toaster />
    </div>
  );
}
