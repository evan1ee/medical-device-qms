// Tests one exact version and writes the evidence as one file: npm run evidence   (see docs/validation.md)
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { arch, release } from 'node:os';
import { join } from 'node:path';
import { rules } from '../rules.ts';
import { assess, page, type FileResult } from './evidence.ts';

const root = join(import.meta.dirname, '../..'), out = join(root, 'evidence');
const say = (program: string, ...args: string[]) => execFileSync(program, args, { cwd: root, encoding: 'utf8' }).trim();
const version = (program: string | undefined, ...args: string[]) => { try { return program ? say(program, ...args).split('\n')[0]! : 'not found'; } catch { return 'not found'; } };
const run = (...args: string[]) => spawnSync('npm', args, { cwd: root, stdio: 'inherit', env: { ...process.env, CI: '1' } }).status === 0; // With CI set, a test whose tools are missing fails instead of being skipped.
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

if (say('git', 'status', '--porcelain')) throw new Error('there are changes that are not committed. Evidence is only made for an exact version');
const commit = say('git', 'rev-parse', 'HEAD'), started = new Date();
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
if (!run('run', 'typecheck') || !run('run', 'build')) throw new Error('the version does not build, so there is nothing to test');
const results = (['test', 'test:screens'] as const).flatMap((suite) => {
  const file = join(out, `${suite.replace(':', '-')}.json`);
  run('run', suite, '--', '--reporter=default', '--reporter=json', `--outputFile.json=${file}`); // Failures are in the results.
  const { testResults } = JSON.parse(readFileSync(file, 'utf8')) as { testResults: FileResult[] };
  if (!testResults.length) throw new Error(`${suite} gave no results`);
  return testResults;
});
if (say('git', 'status', '--porcelain') || say('git', 'rev-parse', 'HEAD') !== commit) throw new Error('the version changed during the tests');

const e = assess(rules(), results, root), chrome = process.env.CHROME_PATH ?? ['google-chrome', 'chromium'].find((c) => version(c, '--version') !== 'not found');
const embedded = (JSON.parse(readFileSync(join(root, 'packages/testing/package.json'), 'utf8')) as { dependencies: Record<string, string> }).dependencies['embedded-postgres']!;
const name = `qms-evidence-${commit.slice(0, 12)}.html`, html = page(e, [
  ['Version (commit)', commit], ['Date of the commit', say('git', 'show', '-s', '--format=%cI', 'HEAD')],
  ['Fixed versions of all libraries (SHA-256 of package-lock.json)', sha256(readFileSync(join(root, 'package-lock.json')))],
  ['Tests started', started.toISOString()], ['Tests ended', new Date().toISOString()],
  ...(process.env.GITHUB_RUN_ID ? [['Run by', `GitHub Actions, ${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`] as [string, string]] : []),
  ['Operating system', `${process.platform} ${release()} ${arch()}`], ['Node.js', process.version], ['PostgreSQL of the tests', embedded.split('-')[0]!], ['Chrome', version(chrome, '--version')],
  ['ClamAV', version(process.env.CLAMD, '--version')], ['Object storage of the tests', `Versity S3 Gateway, ${version(process.env.VERSITYGW, '--version').replace(/\s+/g, ' ')}, SHA-256 of the program ${process.env.VERSITYGW ? sha256(readFileSync(process.env.VERSITYGW)) : 'unknown'}`], ['pg_dump', version(process.env.PG_TOOLS ? `${process.env.PG_TOOLS}/pg_dump` : 'pg_dump', '--version')],
]);
writeFileSync(join(out, name), html);
console.log(`\nevidence/${name}\nSHA-256: ${sha256(html)}`);
if (e.problems.length) { console.error(`NOT USABLE FOR A RELEASE\n${e.problems.join('\n')}`); process.exitCode = 1; } else console.log('All rules that can be tested automatically have passed.');
