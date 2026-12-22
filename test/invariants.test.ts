import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** Rules that belong to a later roadmap step. Remove each entry when its step adds the tests. */
const later: Record<string, string[]> = {
  'step 2': ['REL-5', 'DES-1', 'TST-1', 'TST-2', 'TST-3', 'TST-4', 'RSK-1', 'RSK-2', 'RSK-3', 'RSK-4', 'RSK-5', 'RSK-6', 'RSK-7', 'IND-3'],
  'step 3': ['REL-4'],
  'step 4': ['CHG-2', 'CHG-3', 'CHG-4', 'CHG-5'],
  'step 5': ['AIW-1', 'AIW-2', 'AIW-3', 'AIW-4', 'AIW-5', 'AIW-6'],
  'step 6': ['AUD-4', 'IND-7'], // IND-7 is a procedure outside the system.
};

test('every invariant has a test that names it, or is planned for a later step', () => {
  const rules = ['docs/invariants.md', 'docs/domain/roles-and-permissions.md'].flatMap((f) => [...read(f).matchAll(/^\| \*\*([A-Z]{3}-\d+)\*\* \|/gm)].map((m) => m[1]!));
  const titles = globSync(['test/**/*.test.ts', 'packages/**/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'], { cwd: root, exclude: (f) => String(f).includes('node_modules') })
    .filter((f) => !f.endsWith('invariants.test.ts')).flatMap((f) => read(f).split('\n').filter((l) => /\b(test|describe)\b|^\s*\['/.test(l))).join('\n');
  const tested = rules.filter((id) => new RegExp(`\\b${id}\\b`).test(titles)), planned = Object.values(later).flat();
  expect(rules.length).toBeGreaterThan(40);
  expect({ untested: rules.filter((id) => !tested.includes(id) && !planned.includes(id)), alreadyTested: planned.filter((id) => tested.includes(id)), unknown: planned.filter((id) => !rules.includes(id)) })
    .toEqual({ untested: [], alreadyTested: [], unknown: [] });
});
