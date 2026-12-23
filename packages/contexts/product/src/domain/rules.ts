export type Product = { name: string; description: string };
export type Part = { productItemId: string; partNumber: string; name: string };

export const productProblems = (p: Product): string[] => (p.name.trim() ? [] : ['the name is missing']);
export const partProblems = (p: Part): string[] => [
  ...(p.partNumber.trim() ? [] : ['the part number is missing']),
  ...(p.name.trim() ? [] : ['the name is missing']),
];
