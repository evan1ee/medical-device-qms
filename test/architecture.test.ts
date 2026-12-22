import { globSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '..');
const files = globSync(['packages/**/src/**/*.ts', 'apps/*/src/**/*.{ts,tsx}'], { cwd: root, exclude: (f) => String(f).includes('node_modules') }).map((path) => {
  const text = readFileSync(join(root, path), 'utf8');
  return { path, imports: [...text.matchAll(/(?<!')\b(?:from|import)\b\s*\(?\s*'([^']+)'/g)].map((m) => m[1]!) };
});
const violations = (inside: RegExp, forbidden: (target: string) => boolean) => files.filter((f) => inside.test(f.path)).flatMap((f) => f.imports.filter(forbidden).map((i) => `${f.path} imports ${i}`));

test('there are files to check', () => expect(files.length).toBeGreaterThan(20));
test('domain code uses only domain code and Node hashing', () => expect(violations(/\/src\/domain\//, (i) => i !== 'node:crypto' && !/^\.\/[^/]+$/.test(i))).toEqual([]));
test('the kernel depends on no context or app', () => expect(violations(/^packages\/kernel\//, (i) => i.startsWith('@qms/'))).toEqual([]));
test('contexts depend only on the kernel', () => expect(violations(/^packages\/contexts\//, (i) => i.startsWith('@qms/') && i !== '@qms/kernel')).toEqual([]));
test('nothing reaches into the internals of another package', () => {
  const home = (path: string) => /^(apps\/[^/]+|packages\/contexts\/[^/]+|packages\/[^/]+)\//.exec(path)?.[1];
  const leaving = files.flatMap((f) => f.imports.filter((i) => i.startsWith('.') && home(posix.join(posix.dirname(f.path), i)) !== home(f.path)).map((i) => `${f.path} imports ${i}`));
  expect([...leaving, ...violations(/./, (i) => /^@qms\/[^/]+\//.test(i))]).toEqual([]);
});
test('the screens reach the system only through the API', () => expect(violations(/^apps\/web\//, (i) => !/^(\.{1,2}\/|next|react|server-only$)/.test(i))).toEqual([]));
test('Supabase is used only as PostgreSQL', () => expect(violations(/./, (i) => i.includes('supabase'))).toEqual([]));
test('test helpers stay out of the application', () => expect(violations(/^(apps|packages\/(kernel|contexts))\//, (i) => i === '@qms/testing')).toEqual([]));
