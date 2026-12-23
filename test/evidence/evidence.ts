import { names, procedures, type Rule } from '../rules.ts';

/** What Vitest's JSON report says about one file. */
export type FileResult = { name: string; status: string; message?: string; assertionResults: { fullName: string; status: string; failureMessages?: string[] | null }[] };
export type Test = { file: string; title: string; result: 'passed' | 'failed' | 'not run' };
type RuleResult = Rule & { tests: Test[]; result: 'passed' | 'failed' | 'not tested' | 'procedure' };
export type Evidence = { rules: RuleResult[]; tests: Test[]; problems: string[] };

/** These need a signed-in AI assistant and are run by hand, so they may be missing. */
const onRequest = 'apps/api/test/claude-trial.test.ts';

/** Decides from the results alone. Anything unclear counts as a problem. */
export function assess(all: Rule[], files: FileResult[], root: string): Evidence {
  const short = (name: string) => name.replace(`${root}/`, ''), problems: string[] = [];
  const tests = files.flatMap((f) => f.assertionResults.map((a): Test => ({ file: short(f.name), title: a.fullName.trim(), result: a.status === 'passed' ? 'passed' : a.status === 'failed' ? 'failed' : 'not run' })))
    .sort((a, b) => a.file.localeCompare(b.file, 'en'));
  if (tests.length === 0) problems.push('No test was run.');
  // A file can fail before any of its tests starts.
  for (const f of files) if (f.status !== 'passed' && !f.assertionResults.some((a) => a.status === 'failed')) problems.push(`${short(f.name)} could not be run completely.`);
  for (const t of tests) {
    if (t.result === 'failed') problems.push(`Failed: ${t.title} (${t.file})`);
    if (t.result === 'not run' && t.file !== onRequest) problems.push(`Not run: ${t.title} (${t.file})`);
  }
  const results = all.map((rule): RuleResult => {
    const own = tests.filter((t) => names(rule.id, t.title));
    if (procedures.includes(rule.id)) return { ...rule, tests: own, result: 'procedure' };
    const result = own.some((t) => t.result === 'failed') ? 'failed' : own.some((t) => t.result === 'passed') ? 'passed' : 'not tested';
    if (result === 'not tested') problems.push(`${rule.id} has no test that passed.`);
    return { ...rule, tests: own, result };
  });
  return { rules: results, tests, problems };
}

const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const table = (head: string[], rows: string[][]) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const shown = (result: string) => `<span class="${result === 'passed' ? 'ok' : result === 'procedure' ? '' : 'bad'}">${result === 'procedure' ? 'Procedure outside the system' : result[0]!.toUpperCase() + result.slice(1)}</span>`;

/** One file that opens in any browser without internet. */
export function page(e: Evidence, build: [string, string][]): string {
  const count = (r: Test['result']) => e.tests.filter((t) => t.result === r).length, missing = e.tests.filter((t) => t.result === 'not run'), groups = [...new Set(e.rules.map((r) => r.group))];
  const automatic = e.rules.filter((r) => r.result !== 'procedure'), files = [...new Set(e.tests.map((t) => t.file))];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Test evidence of the Medical Device QMS</title><style>
body{font:15px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#1d2328}table{border-collapse:collapse;width:100%;margin:.5rem 0 1.5rem}th,td{border:1px solid #c9d0d5;padding:.35rem .6rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f2f5f7}tr{break-inside:avoid}ul{margin:0;padding-left:1.1rem}h2{margin-top:2.2rem}.ok{color:#17663a;font-weight:600}.bad{color:#a3231d;font-weight:600}.verdict{border:2px solid;padding:.6rem 1rem;font-size:1.1rem}td:first-child{white-space:nowrap}.wide td:first-child{white-space:normal}
</style></head><body>
<h1>Test evidence of the Medical Device QMS</h1>
<p class="verdict ${e.problems.length ? 'bad' : 'ok'}">${e.problems.length ? `Not usable for a release: ${e.problems.length} problem${e.problems.length === 1 ? '' : 's'}` : 'All rules that can be tested automatically have passed'}</p>
<p>This file shows the results of the automated tests for one exact version. It isn't the validation report and approves nothing. The company decides in its report whether the QMS is fit for its intended use.</p>
${e.problems.length ? `<h2>Problems</h2><ul>${e.problems.map((p) => `<li>${escaped(p)}</li>`).join('')}</ul>` : ''}
<h2>Version and test environment</h2>${table(['What', 'Value'], build.map(([a, b]) => [escaped(a), escaped(b)]))}
<h2>Summary</h2>${table(['What', 'Number'], [['Rules tested automatically', `${automatic.filter((r) => r.result === 'passed').length} of ${automatic.length} passed`], ['Tests passed', String(count('passed'))], ['Tests failed', String(count('failed'))], ['Tests not run', String(missing.length)]])}
${missing.length ? `<h2>Tests not run</h2><p>The tests in <code>${onRequest}</code> use a real AI assistant with someone's account. They are run by hand and their answers are read by a person.</p><ul>${missing.map((t) => `<li>${escaped(t.title)} (${escaped(t.file)})</li>`).join('')}</ul>` : ''}
<h2>Rules and their tests</h2><p>Each rule is a requirement of the QMS. A test belongs to a rule if its name contains the rule's ID.</p>
${groups.map((g) => `<h3>${escaped(g)}</h3>${table(['ID', 'Rule', 'Tests', 'Result'], e.rules.filter((r) => r.group === g).map((r) => [r.id, escaped(r.text), `<ul>${r.tests.map((t) => `<li>${escaped(t.title)}${t.result === 'passed' ? '' : `: ${shown(t.result)}`}</li>`).join('')}</ul>`, shown(r.result)]))}`).join('')}
<h2>All tests</h2>${files.map((f) => `<h3>${escaped(f)}</h3><div class="wide">${table(['Test', 'Result'], e.tests.filter((t) => t.file === f).map((t) => [escaped(t.title), shown(t.result)]))}</div>`).join('')}
</body></html>
`;
}
