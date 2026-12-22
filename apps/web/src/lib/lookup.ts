import 'server-only';
import { get } from './api.ts';
import type { Listed } from './types.ts';

export type Option = { value: string; text: string };
export type Lookups = { products: Option[]; parts: Option[] };

const options = (rows: Listed[], field: string) => rows.map(({ item, open, released }) => ({ value: item.id, text: `${item.key} ${(open ?? released)?.content[field] ?? ''}` }));
export async function lookups(): Promise<Lookups> {
  const [products, parts] = await Promise.all([get<Listed[]>('products'), get<Listed[]>('parts')]);
  return { products: options(products, 'name'), parts: options(parts, 'partNumber') };
}
