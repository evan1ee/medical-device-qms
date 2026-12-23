import type pg from 'pg';
import { firstSetup } from '@qms/access';
import type { Procedure } from '@qms/documents';
import type { Actor, Tx } from '@qms/kernel';
import type { Services } from '../src/index.ts';
import { approveAll } from './accepted-request.ts';

export type User = Extract<Actor, { kind: 'user' }>;
const about = (activity: Partial<Procedure['activities'][number]> & Pick<Procedure['activities'][number], 'id' | 'title' | 'when' | 'section'>): Procedure['activities'][number] => ({ personDecides: false, role: 'Engineering', evidence: 'The record it concerns', approvals: '', completion: 'The record is released', dependsOn: [], ...activity });
const changes = (...kinds: string[]) => ({ type: 'changes' as const, kinds }), next = (...kinds: string[]) => ({ type: 'next_to' as const, kinds }), yes = (question: string) => ({ type: 'yes' as const, question });
export const q = { fit: 'aaaaaaaa-0000-4000-8000-000000000001', process: 'aaaaaaaa-0000-4000-8000-000000000002', use: 'aaaaaaaa-0000-4000-8000-000000000003' };
const a = (n: number) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;
export const activity = { request: a(1), verify: a(2), validate: a(3), risk: a(4), review: a(5), transfer: a(6), regulatory: a(7), needs: a(8) };
/** Invented procedures. They only show how rules work and are no template for a real company. */
export const changeProcedure: Procedure = {
  kind: 'qsp', number: 'QSP-07', title: 'Design changes', purpose: 'How a change of a released design is assessed, made and released.',
  sections: [
    { number: '4.1', title: 'Request', text: 'Every change starts with a Change Request that names the affected records with their current revisions.' }, { number: '5.1', title: 'Verification', text: 'If a design input or a drawing changes, assess whether the earlier verification still holds. Verify again where it does not.' },
    { number: '5.2', title: 'Validation', text: 'If the change could affect the intended use or a user need, assess validation.' }, { number: '5.3', title: 'Risk', text: 'Assess hazards, controls and residual risk for every changed design record.' },
    { number: '5.4', title: 'Design review', text: 'Review changed design inputs and outputs before release.' }, { number: '5.5', title: 'Transfer', text: 'If a drawing changes, check the process, the work instructions and the inspections before release.' }, { number: '5.6', title: 'Notified body', text: 'A person decides whether the notified body must be told.' },
  ],
  questions: [{ id: q.fit, text: 'Does the change affect how the part fits or works with another part?' }, { id: q.process, text: 'Is a new or changed manufacturing or inspection process needed?' }, { id: q.use, text: 'Could the change affect the intended use or how a person uses the product?' }],
  activities: [
    about({ id: activity.request, title: 'Name the affected records', section: '4.1', when: { match: 'any', tests: [{ type: 'always' }] }, role: 'Requester', evidence: 'The Change Request', completion: 'All affected records are named' }),
    about({ id: activity.verify, title: 'Assess and repeat verification', section: '5.1', when: { match: 'any', tests: [changes('design.input', 'design.output')] }, evidence: 'Protocol and signed tests', completion: 'Every changed requirement has valid evidence', dependsOn: [activity.request] }),
    about({ id: activity.validate, title: 'Assess validation', section: '5.2', when: { match: 'any', tests: [changes('design.user_need'), yes(q.use)] }, evidence: 'Validation protocol or a reason' }),
    about({ id: activity.risk, title: 'Assess risk', section: '5.3', when: { match: 'any', tests: [next('risk.control', 'risk.hazard', 'risk.fmea_line')] }, role: 'Risk management', approvals: 'Risk', evidence: 'Reviewed risk records' }),
    about({ id: activity.review, title: 'Hold a design review', section: '5.4', when: { match: 'any', tests: [changes('design.input', 'design.output')] }, approvals: 'All participants', evidence: 'Signed design review' }),
    about({ id: activity.transfer, title: 'Transfer to manufacturing', section: '5.5', when: { match: 'any', tests: [changes('design.output'), yes(q.process)] }, role: 'Manufacturing', evidence: 'Design transfer record' }),
    about({ id: activity.regulatory, title: 'Decide on the notified body', section: '5.6', when: { match: 'any', tests: [{ type: 'always' }] }, personDecides: true, role: 'Regulatory', evidence: 'Release Decision', approvals: 'Regulatory' }),
    about({ id: activity.needs, title: 'Check the parts that fit together', section: '5.1', when: { match: 'all', tests: [changes('design.output', 'product.part'), yes(q.fit)] }, evidence: 'Tolerance check of the assembly' }),
  ],
};
const workInstruction: Procedure = { kind: 'wi', number: 'WI-12', title: 'Changing a drawing', purpose: 'How a drawing gets a new revision.', sections: [{ number: '1', title: 'Revision', text: 'The design office gives the next revision. Write the new revision on the drawing and in its design output. Do not reuse a revision.' }, { number: '2', title: 'Tolerances', text: 'When a tolerance changes, check the measuring equipment and the parts that fit together.' }], questions: [], activities: [] };

/** An invented, released product with a drawing, a BOM, requirements, a protocol and procedures. */
export async function assignmentTrial(s: Services, owner: pg.Pool) {
  const person = (username: string, fullName: string, ...f: ('engineering' | 'quality' | 'risk' | 'regulatory')[]) => ({ username, fullName, temporaryPassword: 'temporary-password', systemAdministrator: username === 'ada', functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation: true, users: [person('ada', 'Ada Author'), person('eva', 'Eva Engineer', 'engineering', 'risk', 'regulatory'), person('quinn', 'Quinn Quality', 'quality')] });
  const { rows } = await owner.query<{ id: string; full_name: string }>('select id, full_name from access.users order by username'), [ada, eva, quinn] = rows.map((r) => ({ kind: 'user', id: r.id, name: r.full_name })) as [User, User, User];
  await s.accounts.changePassword('ada', 'temporary-password', 'ada-own-password');
  const { token: session } = await s.accounts.signIn('ada', 'ada-own-password');
  s.accounts.consume = async () => {}; // Re-authentication is tested elsewhere.
  const people = { engineering: eva, risk: eva, regulatory: eva, quality: quinn }, run = <T>(work: (tx: Tx) => Promise<T>, actor: Actor = ada) => s.uow.run(actor, work), read = s.uow.read.bind(s.uow);
  const pack = async (kind: 'baseline' | 'settings', ...ids: string[]) => approveAll(s, await run(async (tx) => { const p = await s.packages.create(tx, { kind, title: 'First' }); for (const r of ids) await s.packages.addDraft(tx, p, r); return p; }), people);
  const link = (type: string, from: { revisionId: string }, to: { revisionId: string }) => run((tx) => s.trace.link(tx, { type, dependentRevisionId: from.revisionId, upstreamRevisionId: to.revisionId, rationale: 'Read both' }));
  const review = async (title: string, ...reviewedRevisionIds: string[]) => { const { recordId } = await run((tx) => s.reviews.create(tx, { productItemId: product.itemId, title, heldOn: '2026-03-01', scope: 'All', reviewedRevisionIds, participants: [{ userId: eva.id, role: 'Reviewer' }], guests: '', decisions: 'Go on', actions: [], fileIds: [] })), v = await read((d) => s.records.latest(d, recordId)); await run((tx) => s.records.sign(tx, { versionId: v.id, contentHash: v.contentHash, confirmation: 'x' }), eva); return recordId; };

  const product = await run((tx) => s.product.products.create(tx, { name: 'Example tube holder', description: 'Holds an infusion tube at a bed rail' })), productItemId = product.itemId;
  const part = (partNumber: string, name: string) => run((tx) => s.product.parts.create(tx, { productItemId, partNumber, name })), partA = await part('A-100', 'Part A'), partB = await part('B-200', 'Part B');
  const need = await run((tx) => s.design.userNeeds.create(tx, { productItemId, statement: 'The tube must not slip out while the patient moves.', source: 'Interview 3' }));
  const control = await run((tx) => s.risk.controls.create(tx, { productItemId, description: 'The slot of Part A holds the tube tight enough that it cannot slip out.', type: 'design', newHazards: 'none', newHazardsAssessment: 'None found' }));
  const input = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The slot of Part A is 10.00 mm wide with a tolerance of ±0.10 mm.', otherSource: '', acceptanceCriterion: 'Measured slot width of every sample', lowerLimit: '9.90', upperLimit: '10.10', unit: 'mm' }));
  const output = (partItemId: string, title: string, documentNumber: string, documentRevision: string) => run((tx) => s.design.outputs.create(tx, { productItemId, partItemId, title, documentNumber, documentRevision, documentLocation: 'Example drawing store' }));
  const drawingA = await output(partA.itemId, 'Drawing of Part A', 'D-100', 'B'), drawingB = await output(partB.itemId, 'Drawing of Part B', 'D-200', 'A');
  const bom = await run((tx) => s.product.boms.create(tx, { productItemId, assemblyItemId: null, name: 'Tube holder, complete', lines: [{ partItemId: partA.itemId, quantity: '1', unit: 'pcs', note: '' }, { partItemId: partB.itemId, quantity: '2.0', unit: 'pcs', note: 'One per side' }] }));
  await link('derived_from', input, need); await link('derived_from', input, control); await link('fulfills', drawingA, input); await link('fulfills', drawingB, input);
  await review('First review', input.revisionId, drawingA.revisionId, drawingB.revisionId);
  await pack('baseline', ...[product, partA, partB, need, control, input, drawingA, drawingB, bom].map((x) => x.revisionId));
  const protocol = await run((tx) => s.verification.protocols.create(tx, { productItemId, title: 'Slot width of Part A', purpose: 'verification', method: 'Measure the slot of each sample with a caliper.', sampleSize: 5, sampleRationale: 'Same number as in the first series' }));
  await link('checks', protocol, input); await pack('baseline', protocol.revisionId);

  const qsp = await run((tx) => s.procedures.create(tx, changeProcedure)), wi = await run((tx) => s.procedures.create(tx, workInstruction)), form = await run((tx) => s.changes.createQuestions(tx, { settings: 'Does it change only settings of this system?', administrative: 'Does it change only wording, with no effect on the product?', major: ['Could it affect safety or performance?', 'Does it change the intended use?'] }));
  await pack('settings', qsp.revisionId, wi.revisionId, form.revisionId);

  const assigned = async (objective = "Change Part A's drawing tolerance from ±0.10 mm to ±0.05 mm.", firstAssessment = 'I expect the drawing of Part A and its requirement to change. A tighter slot could hold the tube better, but the tube might also be harder to insert, so risk has to be checked.') => {
    const id = await run((tx) => s.assignments.request(tx, { objective, productItemId, firstAssessment, noPersonalData: true }));
    return { id, key: (await run((tx) => s.assignments.makeKey(tx, id))).key };
  };
  return { ada, eva, quinn, people, run, read, session, productItemId, product, partA, partB, need, control, input, drawingA, drawingB, bom, protocol, qsp, wi, assigned, pack, link, review };
}
