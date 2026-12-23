import writeExcelFile from 'write-excel-file/node';

/** The fixed import template (ADR-018). Reading, checking and the downloadable file all use this one description. */
export type SheetName = 'Parts' | 'User needs' | 'Design inputs' | 'Design outputs' | 'Hazards' | 'Risk controls' | 'FMEA lines';
export type Column = { key: string; title: string; help: string; required?: true } & (
  /** Decides which cell types are allowed. Only a date field takes a date. */
  | { kind: 'text' | 'decimal' | 'date' }
  /** An old rating, kept exactly as written. */
  | { kind: 'original' }
  | { kind: 'choice'; options: [title: string, value: string][] }
  /** Rows of the same file by old number, or records in the system by their system number. */
  | { kind: 'refs'; to: SheetName; many: boolean }
  | { kind: 'fmea' });
export type Sheet = { name: SheetName; columns: Column[] };

const text = (key: string, title: string, help: string, required?: true): Column => ({ key, title, help, kind: 'text', ...(required ? { required } : {}) });
const refs = (key: string, title: string, to: SheetName, many = true): Column => ({ key, title, kind: 'refs', to, many, help: `${many ? 'Old numbers' : 'An old number'} from the sheet "${to}", or ${many ? 'system numbers' : 'the system number'} of records already in the system.${many ? ' Separate them with semicolons.' : ''}` });
const oldNumber = text('oldNumber', 'Old number', 'The number in the original. If it has none, give the row a number here.', true);
const reason = text('linkReason', 'Reason for the links', 'Why the linked records are right. Needed if the row has links.');
const source = [text('document', 'Source document', 'The approved original this row comes from.', true), text('documentRevision', 'Source revision', 'The exact revision of the original.', true), text('place', 'Place in the source', 'For example a section, table or row.', true)];

export const sheets: Sheet[] = [
  { name: 'Parts', columns: [text('oldNumber', 'Part number', 'The part number used on drawings.', true), text('name', 'Name', ''), ...source] },
  { name: 'User needs', columns: [oldNumber, text('statement', 'User need', '', true), text('source', 'Where it comes from', 'Such as an interview or study.'), ...source] },
  { name: 'Hazards', columns: [oldNumber, text('name', 'Hazard', '', true), text('description', 'Description', ''),
    { key: 'applicability', title: 'Applies to this product', kind: 'choice', required: true, options: [['Yes', 'applies'], ['No', 'not_applicable']], help: '' }, text('rationale', 'Reason', 'Needed before approval if the hazard does not apply.'), ...source] },
  { name: 'Risk controls', columns: [oldNumber, text('description', 'Risk control', '', true),
    { key: 'type', title: 'Type', kind: 'choice', required: true, options: [['Safe by design', 'design'], ['Protective measure', 'protective'], ['Information for safety', 'information']], help: '' },
    { key: 'newHazards', title: 'New hazards', kind: 'choice', options: [['None', 'none'], ['Some', 'found']], help: 'Leave empty if this was not assessed.' }, text('newHazardsAssessment', 'Assessment of new hazards', 'Why there are none, or which ones there are.'), ...source] },
  { name: 'Design inputs', columns: [oldNumber, text('statement', 'Requirement', '', true), text('otherSource', 'Other source', 'Such as a standard and clause. Not needed if a user need or risk control is linked.'),
    text('acceptanceCriterion', 'Acceptance criterion', 'What is measured or inspected.'), { key: 'lowerLimit', title: 'Lower limit', kind: 'decimal', help: 'A number without its unit, such as 25.5.' }, { key: 'upperLimit', title: 'Upper limit', kind: 'decimal', help: 'A number without its unit.' }, text('unit', 'Unit', ''),
    refs('userNeeds', 'User needs', 'User needs'), refs('riskControls', 'Risk controls', 'Risk controls'), reason, ...source] },
  { name: 'Design outputs', columns: [oldNumber, text('title', 'Title', '', true), refs('part', 'Part number', 'Parts', false), text('documentNumber', 'Drawing or document number', ''), text('drawingRevision', 'Drawing or document revision', 'The exact revision.'), text('documentLocation', 'Location', 'The folder where this exact revision is kept.'),
    refs('designInputs', 'Design inputs', 'Design inputs'), reason, ...source] },
  { name: 'FMEA lines', columns: [oldNumber, { key: 'fmea', title: 'FMEA', kind: 'fmea', required: true, help: 'The system number of an FMEA already entered on screen, such as FM-001.' }, text('functionOrStep', 'Function or step', '', true),
    { key: 'triggerType', title: 'What starts it', kind: 'choice', required: true, options: [['Failure', 'failure'], ['Use error', 'use_error'], ['Normal use', 'normal_use']], help: '' },
    text('trigger', 'Failure or use error', ''), text('cause', 'Cause', ''), text('hazardousSituation', 'Hazardous situation', ''), text('harm', 'Harm', ''), refs('hazard', 'Hazard', 'Hazards', false),
    { key: 'classification', title: 'Concerns', kind: 'choice', required: true, options: [['Safety', 'safety'], ['Quality only', 'quality_only']], help: '' }, text('classificationRationale', 'Reason if quality only', ''), refs('riskControls', 'Risk controls', 'Risk controls'), reason,
    ...(['Severity', 'Occurrence', 'Detection', 'RPN'] as const).map((name): Column => ({ key: `old${name}`, title: `Old ${name === 'RPN' ? name : name.toLowerCase()}`, kind: 'original', help: 'A number or text, exactly as in the original. Kept as history only. People rate the risk again.' })), ...source] },
];
export const INSTRUCTIONS = 'Instructions';
export const heading = (c: Column) => (c.required ? `${c.title} *` : c.title);

const instructions = [
  'Copy records from the approved originals into the sheets that follow. Leave sheets you do not need empty.',
  'Enter the product, the Risk Plan and the FMEAs on screen first. This file does not create them.',
  'Do not rename, move or delete sheets or columns. Columns marked * must be filled in for every row.',
  'Do not merge cells below the headings. Fill in every row, because a merged value is never copied to the rows it covers.',
  'Do not use formulas. Paste values only. Cells that show an error, such as #REF!, are refused.',
  'If a number means both a row of this file and a record in the system, write file: or system: before it, such as system:DI-001.',
  'Remove patient, complaint and other personal data first. The file is kept unchanged.',
  'If any row has an error, nothing is imported. Every error is listed with its sheet and row.',
];
/** The empty template. Cells are formatted as text, so Excel does not turn a revision such as 1-2 into a date. */
export async function templateFile(): Promise<Uint8Array> {
  const bold = (value: string) => ({ value, fontWeight: 'bold' as const, wrap: true, backgroundColor: '#dde6ee' as const }), line = (value: string) => ({ value, wrap: true, alignVertical: 'top' as const });
  const rules = (c: Column) => [c.kind === 'choice' ? `${c.options.map(([title]) => title).join(', ')}.` : '', c.help].filter(Boolean).join(' ');
  return writeExcelFile([
    { sheet: INSTRUCTIONS, columns: [{ width: 20 }, { width: 32 }, { width: 80 }], data: [
      [{ value: 'Import of existing design and risk records', fontWeight: 'bold' as const }], ...instructions.map((t) => [{ value: t }]), [],
      [bold('Sheet'), bold('Column'), bold('What to write')], ...sheets.flatMap((s) => s.columns.map((c) => [line(s.name), line(heading(c)), line(rules(c))]))] },
    ...sheets.map((s) => ({ sheet: s.name, stickyRowsCount: 1, columns: s.columns.map((c) => ({ width: c.kind === 'text' && c.key !== 'oldNumber' ? 30 : 18 })),
      data: [s.columns.map((c) => bold(heading(c))), ...Array.from({ length: 200 }, () => s.columns.map(() => ({ value: '', type: String, format: '@', wrap: true, alignVertical: 'top' as const })))] })),
  ]).toBuffer();
}
