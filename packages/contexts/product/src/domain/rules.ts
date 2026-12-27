import { marketProblems, type ProductMarket } from './markets.ts';

export type Product = { name: string; description: string; /** Left out if there is none, so that products from before keep their hash. */ markets?: ProductMarket[] | null };
export type Part = { productItemId: string; partNumber: string; name: string };

/** The number starts with the code of its type, then a counter: 10-00001 is the first part. */
export const numberTypes = { part: '10', assembly: '20', tool: '30', packaging: '40' } as const;
export type NumberType = keyof typeof numberTypes;
export const partNumber = (type: NumberType, counter: number): string => `${numberTypes[type]}-${String(counter).padStart(5, '0')}`;

/** The day of production, then a counter for that day: 20261224-001 is the first batch of 24 December 2026. */
export const batchNumber = (producedOn: string, counter: number): string => `${producedOn.replaceAll('-', '')}-${String(counter).padStart(3, '0')}`;

export const productProblems = (p: Product): string[] => [...(p.name.trim() ? [] : ['the name is missing']), ...marketProblems(p.markets)];
export const partProblems = (p: Part): string[] => [
  ...(p.partNumber.trim() ? [] : ['the part number is missing']),
  ...(p.name.trim() ? [] : ['the name is missing']),
];

export type BomLine = { partItemId: string; quantity: string; unit: string; note: string };
export type Bom = { productItemId: string; assemblyItemId: string | null; name: string; lines: BomLine[] };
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
