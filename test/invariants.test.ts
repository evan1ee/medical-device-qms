import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { names, procedures, rules } from './rules.ts';

const root = join(import.meta.dirname, '..');

test('every invariant has a test that names it, or is a procedure outside the system', () => {
  const ids = rules().map((r) => r.id);
  const titles = globSync(['test/**/*.test.ts', 'packages/**/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'], { cwd: root, exclude: (f) => String(f).includes('node_modules') })
    .filter((f) => !/(invariants|evidence\/evidence)\.test\.ts$/.test(f)).flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n').filter((l) => /\b(test|describe)\b|^\s*\['/.test(l))).join('\n');
  const tested = ids.filter((id) => names(id, titles));
  expect(ids.length).toBeGreaterThan(40);
  expect({ untested: ids.filter((id) => !tested.includes(id) && !procedures.includes(id)), alreadyTested: procedures.filter((id) => tested.includes(id)), unknown: procedures.filter((id) => !ids.includes(id)) })
    .toEqual({ untested: [], alreadyTested: [], unknown: [] });
});
