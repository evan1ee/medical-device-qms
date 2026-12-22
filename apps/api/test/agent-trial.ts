import type pg from 'pg';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import type { Services } from '../src/index.ts';

export type Trial = Awaited<ReturnType<typeof agentTrial>>;
/** An invented product with released instructions, so that tasks can be given to an agent. */
export async function agentTrial(s: Services, owner: pg.Pool) {
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [
    { username: 'ada', fullName: 'Ada Author', temporaryPassword: 'temporary-password', systemAdministrator: true, functions: [] },
    { username: 'quinn', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', functions: [{ approvalFunction: 'quality', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'eva', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'regulatory', capacity: 'approver' }] },
  ] });
  const person = async (username: string): Promise<Extract<Actor, { kind: 'user' }>> => { const [u] = (await owner.query<{ id: string; full_name: string }>('select id, full_name from access.users where username = $1', [username])).rows; return { kind: 'user', id: u!.id, name: u!.full_name }; };
  const ada = await person('ada'), quinn = await person('quinn'), run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work);
  for (const username of ['ada', 'quinn']) await s.accounts.changePassword(username, 'temporary-password', `${username}-own-password`);
  const { token: session } = await s.accounts.signIn('ada', 'ada-own-password');

  const instructions = await run((tx) => s.agentTasks.createInstructions(tx, { taskType: 'draft_design_inputs', text: 'One requirement each.' }));
  const packageId = await run(async (tx) => { const p = await s.packages.create(tx, { kind: 'settings', title: 'Instructions' }); await s.packages.addDraft(tx, p, instructions.revisionId); await s.packages.submit(tx, p); return p; });
  const { manifestHash } = await s.uow.read((d) => s.packages.view(d, packageId)), intent = { subjectId: packageId, manifestHash, meaning: 'approved' as const, approvalFunction: 'quality' as const };
  const confirmation = await s.accounts.confirmIdentity(quinn, { username: 'quinn', password: 'quinn-own-password' }, intent);
  await run((tx) => s.packages.sign(tx, { packageId, manifestHash, meaning: 'approved', approvalFunction: 'quality', confirmation }), quinn);
  await run((tx) => s.packages.release(tx, packageId), quinn);

  const { itemId: productItemId } = await run((tx) => s.product.products.create(tx, { name: 'Example tube holder', description: 'Holds an infusion tube at a bed rail' }));
  const need = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'The tube must not slip out while the patient moves.', source: 'Interview 3' }));
  const draft = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The clamp holds the tube.', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }));
  const issued = async (goal = 'Draft inputs for the clamp', notes = 'About 25 N.') => {
    const id = await run((tx) => s.agentTasks.create(tx, { type: 'draft_design_inputs', productItemId, goal, notes, readRevisionIds: [need.revisionId], reviseRevisionIds: [draft.revisionId], continuesTaskId: null, answers: [] }));
    const { snapshotHash } = await s.uow.read((d) => s.agentTasks.view(d, id));
    await run((tx) => s.agentTasks.issue(tx, id, { snapshotHash, noPersonalData: true }));
    return { id, key: (await run((tx) => s.agentKeys.make(tx, id))).key };
  };
  return { session, issued };
}
