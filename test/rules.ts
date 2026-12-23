import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
/** Rules that people follow outside the system, so no automated test can show them. The validation report covers them. */
export const procedures = ['IND-7'];

export type Rule = { id: string; group: string; text: string };
/** Every rule of the invariants and of the roles, in the order of the documents. */
export const rules = (): Rule[] => ['docs/invariants.md', 'docs/domain/roles-and-permissions.md'].flatMap((file) => {
  let group = '';
  return readFileSync(join(root, file), 'utf8').split('\n').flatMap((line) => {
    group = /^#+ (.+)$/.exec(line)?.[1] ?? group;
    const [, id, text] = /^\| \*\*([A-Z]{3}-\d+)\*\* \| (.+?) \|/.exec(line) ?? [];
    return id && text ? [{ id, group, text: text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replaceAll('`', '') }] : [];
  });
});
export const names = (id: string, title: string): boolean => new RegExp(`\\b${id}\\b`).test(title);
