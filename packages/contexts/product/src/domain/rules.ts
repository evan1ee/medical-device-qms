export type Product = { name: string; description: string };
export type Part = { productItemId: string; partNumber: string; name: string };

export const productProblems = (p: Product): string[] => (p.name.trim() ? [] : ['the name is missing']);
export const partProblems = (p: Part): string[] => [
  ...(p.partNumber.trim() ? [] : ['the part number is missing']),
  ...(p.name.trim() ? [] : ['the name is missing']),
];

/** One part in an assembly. The quantity is an exact decimal, written as text. */
export type BomLine = { partItemId: string; quantity: string; unit: string; note: string };
/** What a product or one of its assemblies is made of. */
export type Bom = { productItemId: string; /** The part that is assembled, or null for the whole product. */ assemblyItemId: string | null; name: string; lines: BomLine[] };
/** 2 and 2.0 are the same quantity, so they get the same text. */
export const tidyBom = (b: Bom): Bom => ({ ...b, lines: b.lines.map((l) => ({ ...l, quantity: l.quantity.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''), unit: l.unit.trim(), note: l.note.trim() })) });
export function bomProblems(b: Bom): string[] {
  const parts = b.lines.map((l) => l.partItemId);
  return [
    ...(b.name.trim() ? [] : ['the name is missing']), ...(b.lines.length ? [] : ['it names no part']),
    ...(new Set(parts).size === parts.length ? [] : ['a part is listed twice']), ...(b.assemblyItemId && parts.includes(b.assemblyItemId) ? ['the assembly contains itself'] : []),
    ...b.lines.flatMap((l, i) => [...(Number(l.quantity) > 0 ? [] : [`line ${i + 1}: the quantity must be more than zero`]), ...(l.unit ? [] : [`line ${i + 1}: the unit is missing`])]),
  ];
}
