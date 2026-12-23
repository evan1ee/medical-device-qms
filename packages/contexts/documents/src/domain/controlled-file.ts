/** Files from outside, and the company's own documents that were not written in this system (ADR-021, decision 12). */
export type ControlledFile = {
  /** Null if the file is not about one product, such as a standard. */
  productItemId: string | null;
  title: string;
  source: 'supplier' | 'external' | 'own';
  issuer: string; existingNumber: string;
  /** As printed on the file, so that it can be told apart from other editions. */
  issuedRevision: string;
  fileId: string | null;
  concernsRisk: boolean;
  /** The last valid day, such as 2027-06-30. */
  validUntil: string | null;
};

const missing = (value: string, name: string) => (value.trim() ? [] : [`${name} is missing`]);
export const controlledFileProblems = (f: ControlledFile): string[] => [
  ...missing(f.title, 'the title'), ...(f.fileId ? [] : ['the file is missing']), ...missing(f.issuedRevision, 'the revision or date shown on the file'),
  ...(f.source === 'own' ? missing(f.existingNumber, 'the existing number') : missing(f.issuer, 'the name of who issued it')),
];
/** `today` is a day such as 2026-12-22. The last valid day itself still counts. */
export const isExpired = (f: Pick<ControlledFile, 'validUntil'>, today: string): boolean => f.validUntil !== null && f.validUntil < today;
