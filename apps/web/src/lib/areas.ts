import type { IconName } from '../components/icons.tsx';
import { kinds, lower, type Kind } from './kinds.ts';
import type { Me } from './types.ts';

/** One entry of the side panel. With `lists`, the newest records stand below it. */
export type Section = { href: string; name: string; lists?: Kind | 'changes' | 'packages' };
export type Area = { name: string; icon: IconName; href: string; sections: Section[]; create: [href: string, name: string][] };

const ofGroup = (group: Kind['group']): Section[] => kinds.filter((k) => k.group === group).map((k) => ({ href: `/records/${k.slug}`, name: k.many, lists: k }));
const newOf = (group: Kind['group']): Area['create'] => kinds.filter((k) => k.group === group).map((k) => [`/records/${k.slug}/new`, `New ${lower(k.one)}`]);
const area = (name: string, icon: IconName, sections: Section[], create: Area['create']): Area => ({ name, icon, href: sections[0]!.href, sections, create });

export function areas(me: Me): Area[] {
  const agents: Area['create'] = me.testInstallation ? [['/assignments/new', 'New assignment'], ['/ai-tasks/new', 'New AI task']] : [];
  const all = [
    area('Work', 'inbox', [{ href: '/', name: 'Overview' }, { href: '/trace', name: 'Traceability' }, { href: '/changes', name: 'Change Requests', lists: 'changes' }, { href: '/change-register', name: 'Change register' }, { href: '/design-changes', name: 'Design changes' }, { href: '/packages', name: 'Packages', lists: 'packages' }], [['/changes/new', 'New Change Request'], ['/packages/new', 'New package']]),
    area('Product', 'box', [...ofGroup('Product'), { href: '/part-numbers', name: 'Part numbers' }, { href: '/batches', name: 'Batch numbers' }], newOf('Product')),
    area('Design', 'pencil', [...ofGroup('Design'), { href: '/reviews', name: 'Design reviews' }], [...newOf('Design'), ['/reviews/new', 'New design review']]),
    area('Risk', 'shield', ofGroup('Risk'), newOf('Risk')),
    area('Testing', 'flask', [...ofGroup('Testing'), { href: '/tests', name: 'Tests' }, { href: '/deviations', name: 'Deviations' }], newOf('Testing')),
    area('Documents', 'file', [...ofGroup('Documents'), { href: '/evidence', name: 'Stored files' }], newOf('Documents')),
    area('Markets', 'globe', [{ href: '/markets', name: 'Market readiness' }, { href: '/records/market-requirements', name: 'Market requirements', lists: kinds.find((k) => k.slug === 'market-requirements')! }], []),
    area('AI', 'ai', [{ href: '/assignments', name: 'Assignments' }, { href: '/ai-tasks', name: 'AI tasks' }, ...ofGroup('AI')], [...agents, ...newOf('AI')]),
    area('Admin', 'sliders', [...ofGroup('Change'), { href: '/imports', name: 'Import' }, { href: '/approvers', name: 'Approvers' }, ...(me.givesAppKeys || me.approvalFunctions.includes('quality') ? [{ href: '/people', name: 'People' }] : []), ...(me.systemAdministrator ? [{ href: '/accounts', name: 'Accounts' }] : [])], newOf('Change')),
  ];
  return me.workRoles.includes('contributor') ? all : all.map((a) => ({ ...a, create: a.create.filter(([href]) => href === '/changes/new') }));
}

/** Pages that belong to an area without standing below one of its sections. */
const elsewhere: Record<string, string> = { numbers: 'Work', search: 'Work', 'evidence-approvals': 'Testing', 'market-files': 'Markets' };

export function areaOfPath(all: Area[], path: string): string {
  const first = path.split('/')[1] ?? '';
  return elsewhere[first] ?? all.find((a) => a.sections.some((s) => (s.href === '/' ? path === '/' : path === s.href || path.startsWith(`${s.href}/`))))?.name ?? 'Work';
}
