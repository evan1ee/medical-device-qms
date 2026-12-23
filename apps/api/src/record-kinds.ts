import { typeNames } from './audit-package/labels.ts';

const left = ['design.review', 'risk.rating_mapping', 'verification.test', 'verification.deviation', 'documents.template', 'documents.procedure'];
/** Kinds of record that a rule in a procedure can name. Settings, quality records and records of one change are left out. */
export const recordKinds: string[] = Object.keys(typeNames).filter((t) => /^(product|design|risk|verification|documents)\./.test(t) && !left.includes(t));
