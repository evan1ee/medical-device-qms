import type { Procedure } from '@qms/documents';

const about = (activity: Partial<Procedure['activities'][number]> & Pick<Procedure['activities'][number], 'id' | 'title' | 'when' | 'section'>): Procedure['activities'][number] => ({ personDecides: false, role: 'Engineering', evidence: 'The record it concerns', approvals: '', completion: 'The record is released', dependsOn: [], ...activity });
const changes = (...kinds: string[]) => ({ type: 'changes' as const, kinds }), next = (...kinds: string[]) => ({ type: 'next_to' as const, kinds }), yes = (question: string) => ({ type: 'yes' as const, question });
export const questionIds = { fit: 'aaaaaaaa-0000-4000-8000-000000000001', process: 'aaaaaaaa-0000-4000-8000-000000000002', use: 'aaaaaaaa-0000-4000-8000-000000000003' };
const a = (n: number) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;
export const activityIds = { request: a(1), verify: a(2), validate: a(3), risk: a(4), review: a(5), transfer: a(6), regulatory: a(7), needs: a(8) };
/** Invented procedures. They only show how rules work and are no template for a real company. */
export const changeProcedure: Procedure = {
  kind: 'qsp', number: 'QSP-07', title: 'Design changes', purpose: 'How a change of a released design is assessed, made and released.',
  sections: [
    { number: '4.1', title: 'Request', text: 'Every change starts with a Change Request that names the affected records with their current revisions.' }, { number: '5.1', title: 'Verification', text: 'If a design input or a drawing changes, assess whether the earlier verification still holds. Verify again where it does not.' },
    { number: '5.2', title: 'Validation', text: 'If the change could affect the intended use or a user need, assess validation.' }, { number: '5.3', title: 'Risk', text: 'Assess hazards, controls and residual risk for every changed design record.' },
    { number: '5.4', title: 'Design review', text: 'Review changed design inputs and outputs before release.' }, { number: '5.5', title: 'Transfer', text: 'If a drawing changes, check the process, the work instructions and the inspections before release.' }, { number: '5.6', title: 'Authorities', text: 'A person decides for each market of the product whether its authority must be told.' },
  ],
  questions: [{ id: questionIds.fit, text: 'Does the change affect how the part fits or works with another part?' }, { id: questionIds.process, text: 'Is a new or changed manufacturing or inspection process needed?' }, { id: questionIds.use, text: 'Could the change affect the intended use or how a person uses the product?' }],
  activities: [
    about({ id: activityIds.request, title: 'Name the affected records', section: '4.1', when: { match: 'any', tests: [{ type: 'always' }] }, role: 'Requester', evidence: 'The Change Request', completion: 'All affected records are named' }),
    about({ id: activityIds.verify, title: 'Assess and repeat verification', section: '5.1', when: { match: 'any', tests: [changes('design.input', 'design.output')] }, evidence: 'Protocol and signed tests', completion: 'Every changed requirement has valid evidence', dependsOn: [activityIds.request] }),
    about({ id: activityIds.validate, title: 'Assess validation', section: '5.2', when: { match: 'any', tests: [changes('design.user_need'), yes(questionIds.use)] }, evidence: 'Validation protocol or a reason' }),
    about({ id: activityIds.risk, title: 'Assess risk', section: '5.3', when: { match: 'any', tests: [next('risk.control', 'risk.hazard', 'risk.fmea_line')] }, role: 'Risk management', approvals: 'Risk', evidence: 'Reviewed risk records' }),
    about({ id: activityIds.review, title: 'Hold a design review', section: '5.4', when: { match: 'any', tests: [changes('design.input', 'design.output')] }, approvals: 'All participants', evidence: 'Signed design review' }),
    about({ id: activityIds.transfer, title: 'Transfer to manufacturing', section: '5.5', when: { match: 'any', tests: [changes('design.output'), yes(questionIds.process)] }, role: 'Manufacturing', evidence: 'Design transfer record' }),
    about({ id: activityIds.regulatory, title: 'Decide on the authorities', section: '5.6', when: { match: 'any', tests: [{ type: 'always' }] }, personDecides: true, role: 'Regulatory', evidence: 'Release Decision', approvals: 'Regulatory' }),
    about({ id: activityIds.needs, title: 'Check the parts that fit together', section: '5.1', when: { match: 'all', tests: [changes('design.output', 'product.part'), yes(questionIds.fit)] }, evidence: 'Tolerance check of the assembly' }),
  ],
};
export const workInstruction: Procedure = { kind: 'wi', number: 'WI-12', title: 'Changing a drawing', purpose: 'How a drawing gets a new revision.', sections: [{ number: '1', title: 'Revision', text: 'The design office gives the next revision. Write the new revision on the drawing and in its design output. Do not reuse a revision.' }, { number: '2', title: 'Tolerances', text: 'When a tolerance changes, check the measuring equipment and the parts that fit together.' }], questions: [], activities: [] };
