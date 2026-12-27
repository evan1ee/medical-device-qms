import type pg from 'pg';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import type { Services } from '../src/index.ts';
import { acceptedRequest } from './accepted-request.ts';

export type Trial = Awaited<ReturnType<typeof agentTrial>>;
export async function agentTrial(s: Services, owner: pg.Pool) {
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [
    { username: 'ada', fullName: 'Ada Author', temporaryPassword: 'temporary-password', systemAdministrator: true, workRoles: ['contributor' as const, 'tester' as const], functions: [] },
    { username: 'quinn', fullName: 'Quinn Quality', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'quality', capacity: 'approver' }, { approvalFunction: 'risk', capacity: 'approver' }] },
    { username: 'eva', fullName: 'Eva Engineer', temporaryPassword: 'temporary-password', workRoles: ['contributor' as const, 'tester' as const], functions: [{ approvalFunction: 'engineering', capacity: 'approver' }, { approvalFunction: 'regulatory', capacity: 'approver' }] },
  ] });
  const person = async (username: string): Promise<Extract<Actor, { kind: 'user' }>> => { const [u] = (await owner.query<{ id: string; full_name: string }>('select id, full_name from access.users where username = $1', [username])).rows; return { kind: 'user', id: u!.id, name: u!.full_name }; };
  const ada = await person('ada'), quinn = await person('quinn'), run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work);
  for (const username of ['ada', 'quinn']) await s.accounts.changePassword(username, 'temporary-password', `${username}-own-password`);
  const { token: session } = await s.accounts.signIn('ada', 'ada-own-password');

  const instructions: string[] = [];
  for (const [taskType, text] of [['draft_design_inputs', 'One requirement each.'], ['propose_change_impacts', 'Look at interfaces too.'], ['check_traceability', 'Look at needs first.']] as const) instructions.push((await run((tx) => s.agentTasks.createInstructions(tx, { taskType, text }))).revisionId);
  const packageId = await run(async (tx) => { const p = await s.packages.create(tx, { kind: 'settings', title: 'Instructions' }); for (const id of instructions) await s.packages.addDraft(tx, p, id); await s.packages.submit(tx, p); return p; });
  const { manifestHash } = await s.uow.read((d) => s.packages.view(d, packageId)), intent = { subjectId: packageId, manifestHash, meaning: 'approved' as const, approvalFunction: 'quality' as const };
  const confirmation = await s.accounts.confirmIdentity(quinn, { username: 'quinn', password: 'quinn-own-password' }, intent);
  await run((tx) => s.packages.sign(tx, { packageId, manifestHash, meaning: 'approved', approvalFunction: 'quality', confirmation }), quinn);
  await run((tx) => s.packages.release(tx, packageId), quinn);

  const { itemId: productItemId } = await run((tx) => s.product.products.create(tx, { name: 'Example tube holder', description: 'Holds an infusion tube at a bed rail', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
  const need = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'The tube must not slip out while the patient moves.', source: 'Interview 3' }));
  const draft = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The clamp holds the tube.', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' }));
  const issue = async (id: string) => {
    const { snapshotHash } = await s.uow.read((d) => s.agentTasks.view(d, id));
    await run((tx) => s.agentTasks.issue(tx, id, { snapshotHash, noPersonalData: true }));
    return { id, key: (await run((tx) => s.agentKeys.make(tx, id))).key };
  };
  const issued = async (goal = 'Draft inputs for the clamp', notes = 'About 25 N.') => {
    const id = await run((tx) => s.agentTasks.create(tx, { type: 'draft_design_inputs', productItemId, changeRequestId: null, goal, notes, readRevisionIds: [need.revisionId], reviseRevisionIds: [draft.revisionId], continuesTaskId: null, answers: [] }));
    return issue(id);
  };
  /** A change with a person's first assessment, beside records that it affects and one that it does not. */
  const issuedImpact = async (notes = '') => {
    const add = (statement: string, limit: Partial<{ lowerLimit: string; upperLimit: string; unit: string }> = {}) => run((tx) => s.design.inputs.create(tx, { productItemId, statement, otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '', ...limit }));
    const range = await add('The clamp accepts tubes with this outer diameter.', { lowerLimit: '4', upperLimit: '8', unit: 'mm' }), opening = await add('The jaw of the clamp opens at least this far.', { lowerLimit: '9', unit: 'mm' }), color = await add('The label on the clamp is white.');
    const control = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'A stop limits how far the jaw closes, so that an 8 mm tube is not squeezed shut.', type: 'design', newHazards: 'none', newHazardsAssessment: 'None found' }));
    const request = await acceptedRequest(s, ada, quinn, 'minor'); await run((tx) => s.changes.plans.start(tx, request));
    const { revision } = (await s.uow.read((d) => s.changes.plans.view(d, request)))!;
    await run((tx) => s.changes.plans.edit(tx, revision.id, { goal: 'The clamp also accepts tubes with an outer diameter of up to 10 mm.', risk: 'A thicker tube could be squeezed or slip out.', tests: '', actions: [], impacts: [{ itemId: range.itemId, revisionId: range.revisionId, changes: true, note: 'Upper limit from 8 to 10 mm' }] }, revision.contentHash));
    const id = await run((tx) => s.agentTasks.create(tx, { type: 'propose_change_impacts', productItemId: null, changeRequestId: request, goal: 'Find records that this change may also affect', notes, readRevisionIds: [opening, color, control].map((r) => r.revisionId), reviseRevisionIds: [], continuesTaskId: null, answers: [] }));
    return { ...(await issue(id)), request, range: range.key, opening: opening.key, color: color.key, control: control.key };
  };
  /** An invented product of its own: one need without an input, one input that contradicts its need, one confirmed pair, and a record that is left out. */
  const issuedCheck = async (notes = '') => {
    const { itemId: product } = await run((tx) => s.product.products.create(tx, { name: 'Example cup holder', description: 'Holds a cup at a bed', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }] }));
    const need = (statement: string) => run((tx) => s.design.userNeeds.create(tx, { productItemId: product, statement, source: 'Interview 7' })), add = (statement: string, acceptanceCriterion: string) => run((tx) => s.design.inputs.create(tx, { productItemId: product, statement, otherSource: '', acceptanceCriterion, lowerLimit: null, upperLimit: null, unit: '' }));
    const link = (from: { revisionId: string }, to: { revisionId: string }, rationale: string) => run((tx) => s.trace.link(tx, { type: 'derived_from', dependentRevisionId: from.revisionId, upstreamRevisionId: to.revisionId, rationale }));
    const uncovered = await need('The holder can be cleaned without tools.'), oneHand = await need('A patient can take out the cup with one hand.'), wide = await need('It takes the usual cups of the ward.');
    const twoHands = await add('The user opens the lock with one hand and takes the cup with the other hand.', 'Both hands are needed'), cups = await add('The holder takes cups with an outer diameter from 60 to 90 mm.', 'Both sizes fit'), control = await run((tx) => s.risk.controls.create(tx, { productItemId: product, description: 'Left out of the task', type: 'design', newHazards: 'none', newHazardsAssessment: 'None' }));
    await link(twoHands, oneHand, 'It describes how the cup is taken'); await link(cups, wide, 'The ward uses cups of 60 to 90 mm'); await link(cups, control, 'x');
    const id = await run((tx) => s.agentTasks.create(tx, { type: 'check_traceability', productItemId: product, changeRequestId: null, goal: 'Look for missing links and for linked records that do not fit together', notes, readRevisionIds: [uncovered, oneHand, wide, twoHands, cups].map((r) => r.revisionId), reviseRevisionIds: [], continuesTaskId: null, answers: [] }));
    return { ...(await issue(id)), uncovered: uncovered.key, oneHand: oneHand.key, twoHands: twoHands.key, control: control.key };
  };
  return { session, issued, issuedImpact, issuedCheck };
}
