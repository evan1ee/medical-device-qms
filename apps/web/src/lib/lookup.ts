import 'server-only';
import { get } from './api.ts';
import { lookupFields, type LookupName } from './kinds.ts';
import type { EvidenceFile, Listed } from './types.ts';

export type Option = { value: string; text: string };
export type Lookups = Record<LookupName | 'files', Option[]>;

export async function lookups(): Promise<Lookups> {
  const read = async ([name, field]: [string, string]) => [name, (await get<Listed[]>(name)).map(({ item, open, released }) => ({ value: item.id, text: `${item.key} ${(open ?? released)?.content[field] ?? ''}` }))];
  const files = async () => ['files', (await get<EvidenceFile[]>('evidence-files')).map((f) => ({ value: f.id, text: `${f.key} ${f.name}` }))];
  return Object.fromEntries(await Promise.all([...Object.entries(lookupFields).map(read), files()])) as Lookups;
}
