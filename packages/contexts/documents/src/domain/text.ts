/** Authored text with basic formatting (ADR-021). Stored in parts, so every reader and the PDF show the same thing. */
export type Run = { text: string; bold: boolean; italic: boolean } | { /** The number of a record, such as DI-012. */ record: string };
export type Paragraph = { type: 'paragraph'; runs: Run[] };
export type List = { type: 'list'; numbered: boolean; items: Run[][] };
/** An evidence file shown in the text. */
export type Picture = { type: 'picture'; fileId: string; caption: string };
export type TextBlock = Paragraph | List | Picture;

const runsOf = (blocks: TextBlock[]): Run[] => blocks.flatMap((b) => (b.type === 'paragraph' ? b.runs : b.type === 'list' ? b.items.flat() : []));
export const picturesIn = (blocks: TextBlock[]): string[] => [...new Set(blocks.flatMap((b) => (b.type === 'picture' ? [b.fileId] : [])))];
export const recordsIn = (blocks: TextBlock[]): string[] => [...new Set(runsOf(blocks).flatMap((r) => ('record' in r ? [r.record] : [])))];
export const isEmpty = (blocks: TextBlock[]): boolean => picturesIn(blocks).length === 0 && !runsOf(blocks).some((r) => 'record' in r || r.text.trim() !== '');
