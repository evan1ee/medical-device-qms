type Base = { name: string; label: string; help?: string; required?: boolean; /** Appears only after the draft exists, because it depends on other entries. */ later?: boolean };
export type Field = Base & (
  | { input: 'text' | 'long' | 'number' | 'levels' | 'probabilities' | 'acceptability' | 'count' | 'files' | 'mapping' | 'plan revision' | 'template' | 'template parts' | 'texts' | 'file' | 'drawing' | 'date' | 'check' | 'bom lines' | 'markets' | 'market' | 'requirements' | 'market answers' | 'part number' | 'procedure' | 'with the procedure' }
  | { input: 'record'; from: LookupName }
  | { input: 'choice'; options: [value: string, text: string][] }
  | { input: 'rating'; scale: 'severityLevels' | 'situationLevels' | 'harmLevels' });
export const lookupFields = { products: 'name', parts: 'partNumber', fmeas: 'name', hazards: 'name' } as const;
export type LookupName = keyof typeof lookupFields;
export type Kind = { slug: string; type: string; group: 'Product' | 'Design' | 'Risk' | 'Testing' | 'Documents' | 'Markets' | 'Change' | 'AI'; one: string; many: string; title: string; fields: Field[]; links?: { to: string; type: string; label: string }[]; /** Can rely on approved tests. */ evidence?: boolean };

const product: Field = { name: 'productItemId', label: 'Product', input: 'record', from: 'products', required: true };
const rating = (when: 'initial' | 'residual', text: string): Field[] => [
  { name: `${when}Severity`, label: `${text} risk: severity of the harm`, input: 'rating', scale: 'severityLevels', later: true },
  { name: `${when}Situation`, label: `${text} risk: probability of the hazardous situation`, input: 'rating', scale: 'situationLevels', later: true },
  { name: `${when}Harm`, label: `${text} risk: probability that it leads to harm`, input: 'rating', scale: 'harmLevels', later: true }];
const oneLine = 'One level per line, from lowest to highest. Describe each so two people would choose the same one.';

export const taskTypes: [value: string, text: string][] = [['draft_design_inputs', 'Draft design inputs'], ['propose_change_impacts', 'Further impacts of a change'], ['check_traceability', 'Check traceability']];
/** How each record type is shown. The rules live in the API. */
export const kinds: Kind[] = [
  { slug: 'products', type: 'product.product', group: 'Product', one: 'Product', many: 'Products', title: 'name', fields: [
    { name: 'name', label: 'Name', input: 'text', required: true }, { name: 'description', label: 'Description', input: 'long' },
    { name: 'markets', label: 'Markets', input: 'markets', help: 'The rules of every market chosen here apply to this product and to each change of it.' }] },
  { slug: 'parts', type: 'product.part', group: 'Product', one: 'Part', many: 'Parts', title: 'partNumber', fields: [
    product, { name: 'partNumber', label: 'Part number', input: 'part number', required: true, help: 'Assign or add a number on the Part numbers page first.' }, { name: 'name', label: 'Name', input: 'text' }] },
  { slug: 'boms', type: 'product.bom', group: 'Product', one: 'BOM', many: 'BOMs', title: 'name', fields: [
    product, { name: 'assemblyItemId', label: 'Assembly', input: 'record', from: 'parts', help: 'The part that this list builds. Leave empty if it builds the product.' }, { name: 'name', label: 'Name', input: 'text', required: true }, { name: 'lines', label: 'Parts', input: 'bom lines' }] },
  { slug: 'user-needs', type: 'design.user_need', group: 'Design', one: 'User need', many: 'User needs', title: 'statement', fields: [
    product, { name: 'statement', label: 'Need', input: 'long', required: true }, { name: 'source', label: 'Source', input: 'text', help: 'Where the need comes from, such as an interview or study.' }] },
  { slug: 'design-inputs', type: 'design.input', group: 'Design', one: 'Design input', many: 'Design inputs', title: 'statement',
    links: [{ to: 'user-needs', type: 'derived_from', label: 'User need' }, { to: 'risk-controls', type: 'derived_from', label: 'Risk control' }], fields: [
      product, { name: 'statement', label: 'Requirement', input: 'long', required: true },
      { name: 'otherSource', label: 'Other source', input: 'text', help: 'For example a standard and clause. Not needed if a user need or risk control is linked.' },
      { name: 'acceptanceCriterion', label: 'Acceptance criterion', input: 'long', help: 'What is measured or inspected, and how you know it passes.' },
      { name: 'lowerLimit', label: 'Lower limit', input: 'number' }, { name: 'upperLimit', label: 'Upper limit', input: 'number' }, { name: 'unit', label: 'Unit', input: 'text' }] },
  { slug: 'design-outputs', type: 'design.output', group: 'Design', one: 'Design output', many: 'Design outputs', title: 'title', links: [{ to: 'design-inputs', type: 'fulfills', label: 'Design input' }], fields: [
    product, { name: 'partItemId', label: 'Part', input: 'record', from: 'parts' }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'documentNumber', label: 'Drawing or document number', input: 'text' }, { name: 'documentRevision', label: 'Exact document revision', input: 'text' },
    { name: 'documentLocation', label: 'Location', input: 'text', help: 'The folder where this exact revision is kept. Not needed if the drawing is stored here.' },
    { name: 'drawing', label: 'Drawing', input: 'drawing' }] },
  { slug: 'design-transfers', type: 'design.transfer', group: 'Design', one: 'Design transfer', many: 'Design transfers', title: 'title', fields: [
    product, { name: 'partItemId', label: 'Part', input: 'record', from: 'parts' }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'manufacturingDocuments', label: 'Manufacturing documents', input: 'long', help: 'Drawings, specifications and programs that manufacturing needs, with their exact revisions.' }, { name: 'workInstructions', label: 'Work instructions', input: 'long', help: 'Which ones change or are new. If none, why.' },
    { name: 'inspection', label: 'Inspection', input: 'long', help: 'What is inspected, how often, and with which equipment.' }, { name: 'readiness', label: 'Readiness', input: 'long', help: 'What shows that manufacturing can make it: process, tools, training and supplier.' }] },
  { slug: 'risk-plans', type: 'risk.plan', group: 'Risk', one: 'Risk Plan', many: 'Risk Plans', title: 'scope', fields: [
    product, { name: 'scope', label: 'Scope', input: 'long', required: true }, { name: 'reviewNeeds', label: 'Review needs', input: 'long', help: 'When and by whom risks are reviewed.' },
    { name: 'severityLevels', label: 'Severity of harm', input: 'levels', help: oneLine }, { name: 'situationLevels', label: 'Probability of the hazardous situation', input: 'levels', help: oneLine },
    { name: 'harmLevels', label: 'Probability that the situation leads to harm', input: 'levels', help: oneLine }, { name: 'probabilityLevels', label: 'Resulting probability of harm', input: 'levels', help: oneLine },
    { name: 'combination', label: 'How the two probabilities combine', input: 'probabilities', later: true, help: 'Changing the number of levels clears this table.' },
    { name: 'acceptability', label: 'What is acceptable', input: 'acceptability', later: true, help: 'Changing the number of levels clears this table.' }] },
  { slug: 'hazards', type: 'risk.hazard', group: 'Risk', one: 'Hazard', many: 'Hazards', title: 'name', fields: [
    product, { name: 'name', label: 'Hazard', input: 'text', required: true }, { name: 'description', label: 'Description', input: 'long' },
    { name: 'applicability', label: 'Applies to this product', input: 'choice', options: [['applies', 'Yes'], ['not_applicable', 'No']] },
    { name: 'rationale', label: 'Reason', input: 'long', help: 'Needed if the hazard does not apply.' }] },
  { slug: 'fmeas', type: 'risk.fmea', group: 'Risk', one: 'FMEA', many: 'FMEAs', title: 'name', fields: [
    product, { name: 'name', label: 'Name', input: 'text', required: true }, { name: 'type', label: 'Type', input: 'choice', options: [['design', 'Design'], ['process', 'Process'], ['use', 'Use']] },
    { name: 'scope', label: 'Scope', input: 'long' }] },
  { slug: 'rating-mappings', type: 'risk.rating_mapping', group: 'Risk', one: 'Rating mapping', many: 'Rating mappings', title: 'rationale', fields: [
    { name: 'fmeaItemId', label: 'FMEA', input: 'record', from: 'fmeas', required: true }, { name: 'rationale', label: 'Basis for the mapping', input: 'long', required: true, help: 'How you know what the old ratings meant, such as the old procedure and its revision.' },
    { name: 'riskPlanRevisionId', label: 'Risk Plan', input: 'plan revision', later: true }, { name: 'entries', label: 'Old ratings on the current scales', input: 'mapping', later: true, help: 'Leave a rating unresolved if its meaning is not certain. The mapping only explains old ratings. It never fills in a current one.' }] },
  { slug: 'fmea-lines', type: 'risk.fmea_line', group: 'Risk', one: 'FMEA line', many: 'FMEA lines', title: 'functionOrStep',
    links: [{ to: 'risk-plans', type: 'evaluated_under', label: 'Risk Plan' }, { to: 'risk-controls', type: 'reduced_by', label: 'Risk control' }], fields: [
      { name: 'fmeaItemId', label: 'FMEA', input: 'record', from: 'fmeas', required: true }, { name: 'functionOrStep', label: 'Function or step', input: 'text', required: true },
      { name: 'triggerType', label: 'What starts it', input: 'choice', options: [['failure', 'A failure'], ['use_error', 'A use error'], ['normal_use', 'Normal use, no failure']] },
      { name: 'trigger', label: 'Failure or use error', input: 'text' }, { name: 'cause', label: 'Cause', input: 'text' },
      { name: 'hazardousSituation', label: 'Hazardous situation', input: 'long' }, { name: 'harm', label: 'Harm', input: 'text' },
      { name: 'classification', label: 'Concerns', input: 'choice', options: [['safety', 'Safety'], ['quality_only', 'Quality only']] },
      { name: 'classificationRationale', label: 'Reason if quality only', input: 'text' }, { name: 'hazardItemId', label: 'Hazard', input: 'record', from: 'hazards', help: 'Every safety line names one.' },
      ...rating('initial', 'Initial'), ...rating('residual', 'Residual'),
      { name: 'furtherReduction', label: 'Why the risk is not reduced further', input: 'long', later: true, help: 'Needed for every safety line, even if the risk is acceptable.' },
      { name: 'benefitRisk', label: 'Benefit-risk justification', input: 'long', later: true, help: 'Needed if the residual risk is not acceptable.' }] },
  { slug: 'risk-controls', type: 'risk.control', group: 'Risk', one: 'Risk control', many: 'Risk controls', title: 'description', fields: [
    product, { name: 'description', label: 'Control', input: 'long', required: true },
    { name: 'type', label: 'Type', input: 'choice', options: [['design', 'Safe by design'], ['protective', 'Protective measure'], ['information', 'Information for safety']] },
    { name: 'newHazards', label: 'New hazards', input: 'choice', options: [['', 'Not assessed yet'], ['none', 'Introduces none'], ['found', 'Introduces some']] },
    { name: 'newHazardsAssessment', label: 'Assessment of new hazards', input: 'long', help: 'Why there are none, or which ones there are and where they are covered.' }] },
  { slug: 'control-conclusions', type: 'risk.control_conclusion', group: 'Risk', one: 'Control conclusion', many: 'Control conclusions', title: 'aspect', evidence: true,
    links: [{ to: 'risk-controls', type: 'concludes_on', label: 'Risk control' }, { to: 'design-outputs', type: 'shown_by', label: 'Design output that shows it' }], fields: [
      { name: 'aspect', label: 'About', input: 'choice', options: [['implemented', 'The control is implemented'], ['effective', 'The control is effective']] },
      { name: 'result', label: 'Conclusion', input: 'choice', options: [['', 'Not decided yet'], ['yes', 'Yes'], ['no', 'No']] },
      { name: 'rationale', label: 'Reasoning', input: 'long', help: 'How the linked evidence shows this.' }, { name: 'fileIds', label: 'Evidence files', input: 'files' }] },
  { slug: 'risk-evaluations', type: 'risk.evaluation', group: 'Risk', one: 'Overall evaluation', many: 'Overall evaluations', title: 'result', fields: [
    product, { name: 'result', label: 'Overall residual risk', input: 'choice', options: [['', 'Not concluded yet'], ['acceptable', 'Acceptable'], ['not_acceptable', 'Not acceptable']], help: 'Your conclusion. The system never suggests one.' },
    { name: 'rationale', label: 'Reasoning', input: 'long', help: 'All remaining risks together, weighed against the benefits.' }] },
  { slug: 'protocols', type: 'verification.protocol', group: 'Testing', one: 'Protocol', many: 'Protocols', title: 'title', links: [{ to: 'design-inputs', type: 'checks', label: 'Design input' }, { to: 'user-needs', type: 'checks', label: 'User need' }], fields: [
    product, { name: 'title', label: 'Title', input: 'text', required: true }, { name: 'purpose', label: 'Purpose', input: 'choice', options: [['verification', 'Verification: design inputs are met'], ['validation', 'Validation: user needs are met']] },
    { name: 'method', label: 'Method', input: 'long', help: 'Setup, equipment and steps. Limits come from the linked design inputs.' }, { name: 'sampleSize', label: 'Number of samples', input: 'count' },
    { name: 'sampleRationale', label: 'Why this number', input: 'long' }] },
  { slug: 'documents', type: 'documents.document', group: 'Documents', one: 'Document', many: 'Documents', title: 'title', fields: [
    product, { name: 'templateRevisionId', label: 'Template', input: 'template', required: true }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'existingNumber', label: 'Existing number', input: 'text', help: 'If this document already has a number outside this system.' }, { name: 'texts', label: 'Texts', input: 'texts', later: true }] },
  { slug: 'controlled-files', type: 'documents.controlled_file', group: 'Documents', one: 'Controlled file', many: 'Controlled files', title: 'title', fields: [
    { ...product, required: false, help: 'Leave empty if it is not about one product, such as a standard.' }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'source', label: 'Source', input: 'choice', options: [['supplier', 'A supplier'], ['external', 'Another outside source'], ['own', 'Our company, written outside this system']] },
    { name: 'issuer', label: 'Issued by', input: 'text', help: 'The supplier, authority or standards body. Not needed for our own documents.' }, { name: 'existingNumber', label: 'Existing number', input: 'text', help: 'The number on the file, if it has one.' },
    { name: 'issuedRevision', label: 'Revision or date on the file', input: 'text' }, { name: 'fileId', label: 'File', input: 'file', help: 'Upload it under Stored files first.' },
    { name: 'validUntil', label: 'Valid until', input: 'date', help: 'Only if it expires, such as a certificate. Expired files are listed on the Overview.' },
    { name: 'concernsRisk', label: 'It concerns product risks, so the Risk Owner must approve it too', input: 'check' }] },
  { slug: 'document-templates', type: 'documents.template', group: 'Documents', one: 'Template', many: 'Templates', title: 'name', fields: [
    { name: 'name', label: 'Name', input: 'text', required: true }, { name: 'purpose', label: 'Purpose', input: 'long', help: 'When this template is used.' }, { name: 'blocks', label: 'Parts', input: 'template parts' }] },
  { slug: 'procedures', type: 'documents.procedure', group: 'Documents', one: 'Procedure', many: 'Procedures', title: 'title', fields: [
    { name: 'kind', label: 'Kind', input: 'choice', options: [['qsp', 'QSP: quality system procedure'], ['wi', 'WI: work instruction']] }, { name: 'number', label: 'Number', input: 'text', required: true, help: 'The number people know it by, such as QSP-07.' }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'purpose', label: 'Purpose and scope', input: 'long' }, { name: 'sections', label: 'Sections', input: 'procedure', later: true }, { name: 'questions', label: 'Questions', input: 'with the procedure', later: true }, { name: 'activities', label: 'Activities', input: 'with the procedure', later: true }] },
  { slug: 'market-files', type: 'regulatory.market_file', group: 'Markets', one: 'Market file', many: 'Market files', title: 'market', fields: [product, { name: 'market', label: 'Market', input: 'market' }, { name: 'lines', label: 'Answers', input: 'market answers', later: true }] },
  { slug: 'market-requirements', type: 'regulatory.requirements', group: 'Markets', one: 'Requirements of a market', many: 'Market requirements', title: 'market', fields: [
    { name: 'market', label: 'Market', input: 'market' }, { name: 'checkedAgainst', label: 'Checked against', input: 'long', help: 'Who compared this list with the law, which edition or consolidated text they used, and when. Without this it cannot be released.' }, { name: 'lines', label: 'Requirements', input: 'requirements', later: true }] },
  { slug: 'companies', type: 'regulatory.company', group: 'Change', one: 'Company', many: 'Company', title: 'name', fields: [{ name: 'name', label: 'Name', input: 'text', required: true, help: 'The legal name of the manufacturer. Every new PDF shows it.' }, { name: 'address', label: 'Address', input: 'long' }] },
  { slug: 'classification-questions', type: 'change.questions', group: 'Change', one: 'Classification questions', many: 'Classification questions', title: 'administrative', fields: [
    { name: 'settings', label: 'Is it only about settings?', input: 'long', required: true, help: 'A yes means the settings path.' }, { name: 'administrative', label: 'Is it only wording?', input: 'long', required: true, help: 'A yes means the administrative path, unless a question below is answered with yes or "not sure".' },
    { name: 'major', label: 'What makes it major?', input: 'levels', help: 'One question per line, each about one possible effect. One yes or "not sure" makes the change major.' }] },
  { slug: 'task-instructions', type: 'ai_work.instructions', group: 'AI', one: 'Task instructions', many: 'Task instructions', title: 'taskType', fields: [
    { name: 'taskType', label: 'Kind of task', input: 'choice', options: taskTypes },
    { name: 'text', label: 'Instructions', input: 'long', required: true, help: 'What makes a good result in this company. The system always adds its own rules, such as never inventing a value and naming every source.' }] },
];
export const settings = ['classification-questions', 'document-templates', 'procedures', 'task-instructions', 'market-requirements', 'companies'];
/** They start on the page that shows what every market still needs. */
export const startedElsewhere: Record<string, string> = { 'market-files': '/markets', 'market-requirements': '/markets' };
export const suggestedImpact: Kind = { slug: '', type: '', group: 'AI', one: 'Possible impact', many: '', title: 'note', fields: [
  { name: 'decision', label: 'Decision', input: 'choice', options: [['changes', 'Will change'], ['stays', 'Not affected']] },
  { name: 'note', label: 'What will change, or why it is not affected', input: 'long', required: true }] };
export const suggestedGap: Kind = { slug: '', type: '', group: 'AI', one: 'Possible gap', many: '', title: 'gap', fields: [{ name: 'gap', label: 'What is missing or does not fit', input: 'long', required: true }] };
/** What an agent may suggest for a design input. The product comes from the task. */
export const suggestedInput: Kind = { ...kinds.find((k) => k.slug === 'design-inputs')!, fields: kinds.find((k) => k.slug === 'design-inputs')!.fields.filter((f) => f.name !== 'productItemId') };
export const kindBySlug = (slug: string) => kinds.find((k) => k.slug === slug);
export const kindByType = (type: string) => kinds.find((k) => k.type === type);

export function titleOf(kind: Kind | undefined, content: Record<string, unknown>): string {
  const field = kind?.fields.find((f) => f.name === kind.title), value = String(content[field?.name ?? ''] ?? '');
  return field?.input === 'choice' ? field.options.find(([v]) => v === value)?.[1] ?? value : value;
}

export const lower = (name: string) => (/^(FMEA|Risk Plan)/.test(name) ? name : name.toLowerCase());
export const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
export const time = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const recordNames: Record<string, string> = { 'verification.test': 'Test', 'verification.deviation': 'Deviation', 'design.review': 'Design review' };
export const recordName = (type: string) => recordNames[type] ?? type;
export const suggestedKind = (taskType: string): Kind => ({ propose_change_impacts: suggestedImpact, check_traceability: suggestedGap }[taskType] ?? suggestedInput);
export const taskTitle = (taskType: string) => (taskTypes.find(([v]) => v === taskType)?.[1] ?? taskType).toLowerCase();
export { label } from './labels.ts';
