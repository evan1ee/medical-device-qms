import type { Run, TextBlock } from './types.ts';

/**
 * How authored text is typed: every line is a paragraph, "- " or "1. " starts a list entry, **bold**, *italic*,
 * [DI-012] names a record and [picture EF-003: caption] on its own line shows a stored picture. "\" keeps the next
 * sign as it is. Only typing uses these signs; the text is stored in parts.
 */
export type PictureFile = { id: string; key: string };
/** Evidence files by number, from the list whose texts start with it. */
export const pictureFiles = (files: { value: string; text: string; kind: string }[]) => files.filter((f) => f.kind === 'other').map((f) => ({ id: f.value, key: f.text.split(' ')[0]!, text: f.text }));
export class TextError extends Error {}

const sign = /\\([\\*[\-•.)])|\[([A-Z]{1,5}-\d{1,9})\]|(\*{1,3})(?=[^\s*])((?:\\.|[^\\])*?[^\s\\*]|(?:\\.|[^\\])*?\\.)\3(?!\*)/gsu;
type Style = { bold: boolean; italic: boolean };
function styled(line: string, style: Style): Run[] {
  const runs: Run[] = [];
  let at = 0;
  for (const m of line.matchAll(sign)) {
    if (m.index > at) runs.push({ text: line.slice(at, m.index), ...style });
    if (m[1] !== undefined) runs.push({ text: m[1], ...style });
    else if (m[2] !== undefined) runs.push({ record: m[2] });
    else runs.push(...styled(m[4]!, { bold: style.bold || m[3]!.length > 1, italic: style.italic || m[3]!.length !== 2 }));
    at = m.index + m[0].length;
  }
  if (at < line.length) runs.push({ text: line.slice(at), ...style });
  return runs;
}
const joined = (runs: Run[]): Run[] => runs.reduce<Run[]>((all, r) => {
  const last = all.at(-1);
  return 'text' in r && last && 'text' in last && last.bold === r.bold && last.italic === r.italic ? [...all.slice(0, -1), { ...last, text: last.text + r.text }] : [...all, r];
}, []);
/** Spaces at the edge of bold or italic text become plain and equal neighbours are joined, so the same look is always stored the same way. */
const tidy = (runs: Run[]): Run[] => joined(joined(runs).flatMap((r) => {
  if (!('text' in r) || (!r.bold && !r.italic)) return [r];
  const [, before, middle, after] = /^(\s*)(.*?)(\s*)$/su.exec(r.text)!, space = (text: string) => ({ text, bold: false, italic: false });
  return [space(before!), { ...r, text: middle! }, space(after!)].filter((x) => x.text);
}));
const inline = (line: string) => tidy(styled(line, { bold: false, italic: false }));

export function parseText(source: string, files: PictureFile[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  let open: Extract<TextBlock, { type: 'list' }> | undefined;
  for (const raw of source.replaceAll('\t', ' ').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/\p{Cc}/gu, '').trim();
    if (!line) { open = undefined; continue; }
    const picture = /^\[picture ([A-Z]+-\d+)(?::(.*))?\]$/i.exec(line), entry = /^(?:([-•])|\d{1,3}[.)])\s+(.*)$/u.exec(line);
    if (picture) {
      const key = picture[1]!.toUpperCase(), file = files.find((f) => f.key === key);
      if (!file) throw new TextError(`There is no evidence file ${key}.`);
      open = undefined;
      blocks.push({ type: 'picture', fileId: file.id, caption: (picture[2] ?? '').trim() });
    } else if (entry) {
      const numbered = !entry[1];
      if (!open || open.numbered !== numbered) { open = { type: 'list', numbered, items: [] }; blocks.push(open); }
      open.items.push(inline(entry[2]!));
    } else { open = undefined; blocks.push({ type: 'paragraph', runs: inline(line) }); }
  }
  return blocks;
}

const typed = (runs: Run[]): string => runs.map((r) => {
  if ('record' in r) return `[${r.record}]`;
  const mark = `${r.bold ? '**' : ''}${r.italic ? '*' : ''}`;
  return `${mark}${r.text.replace(/[\\*[]/g, '\\$&')}${mark}`;
}).join('');
/** A paragraph that only looks like a list entry gets a "\" so it stays a paragraph. */
const paragraph = (text: string) => text.replace(/^([-•])(?=\s)/u, '\\$1').replace(/^(\d{1,3})([.)])(?=\s)/, '$1\\$2');

/** Each line that can be compared on its own: a paragraph, one list entry or a picture. */
export type TextLine = { typed: string; block: TextBlock; start: number };
export function linesOf(blocks: TextBlock[], files: PictureFile[]): TextLine[] {
  return blocks.flatMap((b): TextLine[] => {
    if (b.type === 'paragraph') return [{ typed: paragraph(typed(b.runs)), block: b, start: 1 }];
    if (b.type === 'picture') return [{ typed: `[picture ${files.find((f) => f.id === b.fileId)?.key ?? b.fileId}: ${b.caption}]`, block: b, start: 1 }];
    return b.items.map((item, i) => ({ typed: `${b.numbered ? `${i + 1}.` : '-'} ${typed(item)}`, block: { ...b, items: [item] }, start: i + 1 }));
  });
}
export function writeText(blocks: TextBlock[], files: PictureFile[]): string {
  return blocks.map((b, i) => {
    const next = blocks[i + 1], split = b.type === 'list' && next?.type === 'list' && next.numbered === b.numbered; // An empty line keeps two lists apart.
    return linesOf([b], files).map((l) => l.typed).join('\n') + (split ? '\n' : '');
  }).join('\n');
}

export type Change<T> = { kind: 'same' | 'removed' | 'added'; line: T };
/** Lines removed, added and kept, in reading order. Finds the longest common part. */
export function compare<T>(before: T[], after: T[], key: (line: T) => string): Change<T>[] {
  const a = before.map(key), b = after.map(key), length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) length[i]![j] = a[i] === b[j] ? length[i + 1]![j + 1]! + 1 : Math.max(length[i + 1]![j]!, length[i]![j + 1]!);
  const changes: Change<T>[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { changes.push({ kind: 'same', line: after[j]! }); i++; j++; }
    else if (j >= b.length || (i < a.length && length[i + 1]![j]! >= length[i]![j + 1]!)) changes.push({ kind: 'removed', line: before[i++]! });
    else changes.push({ kind: 'added', line: after[j++]! });
  }
  return changes;
}
