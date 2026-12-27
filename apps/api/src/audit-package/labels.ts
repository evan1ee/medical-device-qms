/** Names of record types for a reader outside the company. A test checks that every registered type has one. */
export const typeNames: Record<string, string> = {
  'access.approver_roster': 'Approver roster', 'product.product': 'Product', 'product.part': 'Part', 'design.user_need': 'User need', 'design.input': 'Design input', 'design.output': 'Design output', 'design.review': 'Design review', 'product.bom': 'BOM', 'design.transfer': 'Design transfer', 'documents.procedure': 'Procedure or work instruction',
  'risk.plan': 'Risk Plan', 'risk.hazard': 'Hazard', 'risk.fmea': 'FMEA', 'risk.fmea_line': 'FMEA line', 'risk.control': 'Risk control', 'risk.control_conclusion': 'Control conclusion', 'risk.evaluation': 'Overall residual risk evaluation', 'risk.rating_mapping': 'Rating mapping',
  'verification.protocol': 'Protocol', 'verification.test': 'Test', 'verification.deviation': 'Deviation',
  'documents.document': 'Document', 'documents.controlled_file': 'Controlled file', 'documents.template': 'Document template',
  'change.questions': 'Classification questions', 'change.plan': 'Change Plan', 'change.review': 'Evidence Review', 'change.release_decision': 'Release Decision', 'ai_work.instructions': 'AI task instructions',
  'regulatory.company': 'Company', 'regulatory.requirements': 'Requirements of a market', 'regulatory.market_file': 'Market file',
};
export const typeName = (type: string): string => typeNames[type] ?? type;
export const taskNames: Record<string, string> = { draft_design_inputs: 'Draft design inputs', propose_change_impacts: 'Further impacts of a change', check_traceability: 'Check traceability' };
export const pathNames: Record<string, string> = { settings: 'Settings', administrative: 'Administrative', minor: 'Minor', major: 'Major' };

/** Fields whose name alone would not be understood. */
const fields: Record<string, string> = { fmeaItemId: 'FMEA', key: 'Number', label: 'Revision', changes: 'Will change', stock: 'Parts in stock', inWork: 'Parts in work', inField: 'Parts in the field', bodyDecision: 'Decision on the authorities', firstView: 'First view on the authorities', needed: 'The notified body must be told', markets: 'Markets', report: 'Must the authority be told', later: 'Report after the release', start: 'Applies from', otherSource: 'Other source', sampleRationale: 'Why this number of samples' };
export function fieldName(name: string): string {
  const known = fields[name];
  if (known) return known;
  const words = name.replace(/RevisionId$/, 'Revision').replace(/(Item)?Id(s?)$/, '$2').replace(/([a-z\d])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : name;
}
