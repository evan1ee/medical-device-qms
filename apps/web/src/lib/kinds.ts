export type Field = { name: string; label: string; help?: string; input: 'text' | 'long' | 'number' | 'products' | 'parts'; required?: boolean };
export type Kind = { slug: string; type: string; one: string; many: string; title: string; fields: Field[]; link?: { to: string; type: string; label: string } };

const product: Field = { name: 'productItemId', label: 'Product', input: 'products', required: true };

/** How each record type is shown. The rules live in the API. */
export const kinds: Kind[] = [
  { slug: 'products', type: 'product.product', one: 'Product', many: 'Products', title: 'name', fields: [
    { name: 'name', label: 'Name', input: 'text', required: true }, { name: 'description', label: 'Description', input: 'long' }] },
  { slug: 'parts', type: 'product.part', one: 'Part', many: 'Parts', title: 'partNumber', fields: [
    product, { name: 'partNumber', label: 'Part number', input: 'text', required: true }, { name: 'name', label: 'Name', input: 'text' }] },
  { slug: 'user-needs', type: 'design.user_need', one: 'User need', many: 'User needs', title: 'statement', fields: [
    product, { name: 'statement', label: 'Need', input: 'long', required: true }, { name: 'source', label: 'Source', input: 'text', help: 'Where the need comes from, such as an interview or study.' }] },
  { slug: 'design-inputs', type: 'design.input', one: 'Design input', many: 'Design inputs', title: 'statement', link: { to: 'user-needs', type: 'derived_from', label: 'User need' }, fields: [
    product, { name: 'statement', label: 'Requirement', input: 'long', required: true },
    { name: 'otherSource', label: 'Other source', input: 'text', help: 'For example a standard and clause. Not needed if a user need is linked.' },
    { name: 'acceptanceCriterion', label: 'Acceptance criterion', input: 'long', help: 'What is measured or inspected, and how you know it passes.' },
    { name: 'lowerLimit', label: 'Lower limit', input: 'number' }, { name: 'upperLimit', label: 'Upper limit', input: 'number' }, { name: 'unit', label: 'Unit', input: 'text' }] },
  { slug: 'design-outputs', type: 'design.output', one: 'Design output', many: 'Design outputs', title: 'title', link: { to: 'design-inputs', type: 'fulfills', label: 'Design input' }, fields: [
    product, { name: 'partItemId', label: 'Part', input: 'parts' }, { name: 'title', label: 'Title', input: 'text', required: true },
    { name: 'documentNumber', label: 'Drawing or document number', input: 'text' }, { name: 'documentRevision', label: 'Exact document revision', input: 'text' },
    { name: 'documentLocation', label: 'Location', input: 'text', help: 'The folder where this exact revision is kept.' }] },
];
export const kindBySlug = (slug: string) => kinds.find((k) => k.slug === slug);
export const kindByType = (type: string) => kinds.find((k) => k.type === type);

const words: Record<string, string> = { in_review: 'In review', awaiting_release: 'Matches a draft', current: 'Checked', suspect: 'Needs a check' };
export const label = (code: string) => words[code] ?? code[0]!.toUpperCase() + code.slice(1).replaceAll('_', ' ');
export const time = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
