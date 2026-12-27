import 'server-only';
import { get } from './api.ts';
import { lookupFields, type LookupName } from './kinds.ts';
import type { EvidenceFile, FileBlocks, FileKind, Listed, MarketProfile, PartNumber } from './types.ts';

export type Option = { value: string; text: string };
export type FileOption = Option & { kind: FileKind };
export type Lookups = Record<LookupName | 'templates' | 'tables' | 'recordKinds' | 'numbers', Option[]> & { files: FileOption[]; markets: MarketProfile[] };

export async function lookups(): Promise<Lookups> {
  const read = async ([name, field]: [string, string]) => [name, (await get<Listed[]>(name)).map(({ item, open, released }) => ({ value: item.id, text: `${item.key} ${(open ?? released)?.content[field] ?? ''}` }))];
  const files = async () => ['files', await listFiles()];
  /** Only released revisions, because a document is written with one of them. */
  const templates = async () => ['templates', (await get<Listed[]>('document-templates')).flatMap(({ item, released }) => (released ? [{ value: released.id, text: `${item.key}, revision ${released.label}: ${released.content.name}` }] : []))];
  const tables = async () => ['tables', (await get<{ id: string; name: string }[]>('document-tables')).map((t) => ({ value: t.id, text: t.name }))];
  const recordKinds = async () => ['recordKinds', (await get<{ type: string; name: string }[]>('procedures/record-kinds')).map((k) => ({ value: k.type, text: k.name }))];
  const numbers = async () => ['numbers', (await get<PartNumber[]>('part-numbers')).filter((n) => !n.withdrawnReason).map((n) => ({ value: n.number, text: `${n.number} ${n.description}` }))];
  const markets = async () => ['markets', await get<MarketProfile[]>('markets')];
  return Object.fromEntries(await Promise.all([...Object.entries(lookupFields).map(read), files(), templates(), tables(), recordKinds(), numbers(), markets()])) as Lookups;
}
export async function listFiles(): Promise<FileOption[]> {
  const [files, { blocks }] = await Promise.all([get<EvidenceFile[]>('evidence-files'), get<FileBlocks>('file-blocks')]), blocked = new Set(blocks.filter((b) => !b.lifted).map((b) => b.file.id));
  return files.map((f) => ({ value: f.id, kind: f.kind, text: `${f.key} ${f.name}${blocked.has(f.id) ? ' (blocked)' : f.unchecked ? ' (not checked for malware)' : ''}` }));
}
