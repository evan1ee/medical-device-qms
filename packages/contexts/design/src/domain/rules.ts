export type UserNeed = { productItemId: string; statement: string; source: string };
/** Limits are exact decimals written as text, for example "25.0". */
export type DesignInput = { productItemId: string; statement: string; otherSource: string; acceptanceCriterion: string; lowerLimit: string | null; upperLimit: string | null; unit: string };
export type DesignOutput = { productItemId: string; partItemId: string | null; title: string; documentNumber: string; documentRevision: string; documentLocation: string; drawing?: Drawing | null };
/** The approved PDF and the CAD files it was made from. `madeFromCad` is the author's statement about exactly these files. */
export type Drawing = { fileId: string | null; cadFileIds: string[]; madeFromCad: boolean };

/** Links from a design input to its user needs or risk controls, and from a design output to the inputs it fulfills. */
export const DERIVED_FROM = 'derived_from', FULFILLS = 'fulfills';

const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);

export const needProblems = (n: UserNeed): string[] => [...missing(n.statement, 'the statement'), ...missing(n.source, 'the source')];

/** DES-1. Whether a criterion is truly measurable stays the reviewer's judgment. */
export function inputProblems(i: DesignInput, linkedSources: number): string[] {
  const problems = missing(i.statement, 'the statement');
  if (linkedSources === 0 && !i.otherSource.trim()) problems.push('it needs a linked user need, a linked risk control or another source (DES-1)');
  if (!i.acceptanceCriterion.trim()) problems.push('the acceptance criterion is missing (DES-1)');
  const hasLimit = i.lowerLimit !== null || i.upperLimit !== null;
  if (hasLimit && !i.unit.trim()) problems.push('a limit needs a unit (DES-1)');
  if (i.lowerLimit !== null && i.upperLimit !== null && Number(i.lowerLimit) > Number(i.upperLimit)) problems.push('the lower limit is above the upper limit (DES-1)');
  return problems;
}

export const outputFiles = ({ drawing }: DesignOutput): string[] => (drawing ? [...(drawing.fileId ? [drawing.fileId] : []), ...drawing.cadFileIds] : []);
/** No drawing at all is stored as null. Nothing can be stated about files that are not there. */
export function tidyOutput(o: DesignOutput): DesignOutput {
  const d = o.drawing;
  return { ...o, drawing: d && (d.fileId || d.cadFileIds.length) ? { ...d, madeFromCad: d.madeFromCad && d.fileId !== null && d.cadFileIds.length > 0 } : null };
}
export const outputProblems = (o: DesignOutput): string[] => [
  ...missing(o.title, 'the title'), ...missing(o.documentNumber, 'the drawing or document number'),
  ...missing(o.documentRevision, 'the exact document revision'), ...(o.drawing?.fileId ? [] : missing(o.documentLocation, 'the document location or the drawing as a PDF')),
  ...(o.drawing?.cadFileIds.length && !o.drawing.fileId ? ['its CAD files need the drawing as a PDF, because the PDF is what is approved (DES-3)'] : []),
  ...(o.drawing?.cadFileIds.length && o.drawing.fileId && !o.drawing.madeFromCad ? ['the author has not confirmed that the drawing was made from these CAD files (DES-3)'] : []),
];

/** What manufacturing needs before it can make the design: its documents, work instructions and inspections, and why it is ready. */
export type DesignTransfer = { productItemId: string; partItemId: string | null; title: string; manufacturingDocuments: string; workInstructions: string; inspection: string; readiness: string };
export const transferProblems = (t: DesignTransfer): string[] => [
  ...missing(t.title, 'the title'), ...missing(t.manufacturingDocuments, 'which manufacturing documents change, or why none do'), ...missing(t.workInstructions, 'which work instructions change, or why none do'),
  ...missing(t.inspection, 'the inspection requirements'), ...missing(t.readiness, 'why manufacturing is ready'),
];
