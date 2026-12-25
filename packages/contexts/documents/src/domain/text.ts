export type Run = { text: string; bold: boolean; italic: boolean } | { record: string };
export type Paragraph = { type: 'paragraph'; runs: Run[] };
export type List = { type: 'list'; numbered: boolean; items: Run[][] };
/** An evidence file shown in the text. */
export type Picture = { type: 'picture'; fileId: string; caption: string };
export type TextBlock = Paragraph | List | Picture;
export type PictureFile = { id: string; key: string };
export class TextError extends Error {}

const runsOf = (blocks: TextBlock[]): Run[] => blocks.flatMap((b) => (b.type === 'paragraph' ? b.runs : b.type === 'list' ? b.items.flat() : []));
export const picturesIn = (blocks: TextBlock[]): string[] => [...new Set(blocks.flatMap((b) => (b.type === 'picture' ? [b.fileId] : [])))];
export const recordsIn = (blocks: TextBlock[]): string[] => [...new Set(runsOf(blocks).flatMap((r) => ('record' in r ? [r.record] : [])))];
export const isEmpty = (blocks: TextBlock[]): boolean => picturesIn(blocks).length === 0 && !runsOf(blocks).some((r) => 'record' in r || r.text.trim() !== '');

// Plain-text markup shared by document reading and MCP input (kept identical to apps/web/src/lib/text.ts).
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

const linesOf = (blocks: TextBlock[], files: PictureFile[]): string[] => blocks.flatMap((b) => {
  if (b.type === 'paragraph') return [paragraph(typed(b.runs))];
  if (b.type === 'picture') return [`[picture ${files.find((f) => f.id === b.fileId)?.key ?? b.fileId}: ${b.caption}]`];
  return b.items.map((item, i) => `${b.numbered ? `${i + 1}.` : '-'} ${typed(item)}`);
});
export function writeText(blocks: TextBlock[], files: PictureFile[]): string {
  return blocks.map((b, i) => {
    const next = blocks[i + 1], split = b.type === 'list' && next?.type === 'list' && next.numbered === b.numbered; // An empty line keeps two lists apart.
    return linesOf([b], files).join('\n') + (split ? '\n' : '');
  }).join('\n');
}
