import writeExcelFile from 'write-excel-file/node';
import { heading, sheets, type SheetName } from '../src/import/template.ts';

export type Rows = Partial<Record<SheetName, Record<string, string | number | Date | boolean>[]>>;
const source = { document: 'DHF-1', documentRevision: 'C', place: 'Table 1' };

/** An import file with invented records. Missing source columns get a standard source. */
export async function importFile(rows: Rows, titleRows = 0): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await writeExcelFile(sheets.map((s) => ({ sheet: s.name, data: [
    ...Array.from({ length: titleRows }, (_, i) => [{ value: `Title ${i + 1}` }]), s.columns.map((c) => ({ value: heading(c) })),
    ...(rows[s.name] ?? []).map((r) => s.columns.map((c) => { const value = ({ ...source, ...r } as NonNullable<Rows[SheetName]>[number])[c.key]; return value === undefined || value === '' ? null : value instanceof Date ? { value, type: Date, format: 'yyyy-mm-dd' } : { value }; })),
  ] }))).toBuffer();
  return new Uint8Array(buffer);
}

/** A small mechanical holder: every kind of record, linked. `fmea` is the system number of its FMEA. */
export const holder = (fmea = 'FM-001'): Required<Rows> => ({
  'Parts': [{ oldNumber: 'P-100', name: 'Clip' }],
  'User needs': [{ oldNumber: 'UN 1', statement: 'The holder must not fall off.', source: 'Interview 3' }],
  'Hazards': [{ oldNumber: 'H1', name: 'Falling part', applicability: 'Yes' }],
  'Risk controls': [{ oldNumber: 'M1', description: 'Clip with 25 N holding force', type: 'safe by design', newHazards: 'None', newHazardsAssessment: 'No sharp edges' }],
  'Design inputs': [{ oldNumber: 'REQ-7', statement: 'The holder stays attached.', acceptanceCriterion: 'Holding force', lowerLimit: 25.1, unit: 'N', userNeeds: 'UN 1', riskControls: 'M1', linkReason: 'Covers normal use' }],
  'Design outputs': [{ oldNumber: 'DO-1', title: 'Clip drawing', part: 'P-100', documentNumber: 'D-100', drawingRevision: 'B', documentLocation: 'Drawings/D-100', designInputs: 'REQ-7', linkReason: 'Defines the clip' }],
  'FMEA lines': [{ oldNumber: 1, fmea, functionOrStep: 'Hold the device', triggerType: 'Failure', trigger: 'Clip breaks', cause: 'Overload', hazardousSituation: 'Device falls', harm: 'Bruise', hazard: 'H1', classification: 'Safety', riskControls: 'M1', linkReason: 'Prevents the break', oldSeverity: 7, oldOccurrence: 3, oldDetection: 2, oldRPN: 42 }],
});
