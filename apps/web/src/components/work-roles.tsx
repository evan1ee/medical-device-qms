import { get } from '../lib/api.ts';
import type { Me, WorkRole } from '../lib/types.ts';

export const workRoleNames: Record<WorkRole, string> = { contributor: 'Contributor', tester: 'Tester' };

/** Says why somebody cannot do this, before they fill in a form for nothing. The API decides. */
export async function RoleNote({ needs }: { needs: WorkRole }) {
  if ((await get<Me>('me')).workRoles.includes(needs)) return null;
  return <p role="note">{needs === 'contributor' ? 'Only contributors prepare records.' : 'Only testers record tests.'} If this is your work, ask a Quality approver to give you the role.</p>;
}
