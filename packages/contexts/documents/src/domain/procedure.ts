export type Section = { /** As printed, such as 5.2. */ number: string; title: string; text: string };
/** A question about a change that only its content can answer, such as "Does the change affect the interface to another part?". */
export type ProcedureQuestion = { id: string; text: string };
/** One fact about a change. Kinds are kinds of record, such as a drawing or an FMEA line. */
export type RuleTest = { type: 'always' } | { type: 'changes'; kinds: string[] } | { type: 'next_to'; kinds: string[] } | { type: 'yes'; question: string };
/** An activity that the procedure asks for when its tests hold. */
export type ActivityRule = {
  id: string; title: string; when: { match: 'any' | 'all'; tests: RuleTest[] };
  /** The rule only raises the matter. A person always decides whether the activity applies. */
  personDecides: boolean;
  role: string; evidence: string; approvals: string; completion: string;
  /** Number of the section that asks for it. */
  section: string;
  /** Activities of this procedure that must be finished first, if they apply. */
  dependsOn: string[];
};
export type Procedure = { kind: 'qsp' | 'wi'; number: string; title: string; purpose: string; sections: Section[]; questions: ProcedureQuestion[]; activities: ActivityRule[] };

const twice = (values: string[]) => [...new Set(values.filter((v, i) => v && values.indexOf(v) !== i))];
/** `kinds` are the kinds of record a rule can name. */
export function procedureProblems(p: Procedure, kinds: string[]): string[] {
  const problems: string[] = [], sections = p.sections.map((s) => s.number.trim()), questions = p.questions.map((q) => q.id), ids = p.activities.map((a) => a.id);
  for (const [text, name] of [[p.number, 'its number'], [p.title, 'the title'], [p.purpose, 'the purpose and scope']] as const) if (!text.trim()) problems.push(`${name} is missing`);
  if (!p.sections.length) problems.push('it has no section');
  p.sections.forEach((s, i) => { if (!s.number.trim() || !s.title.trim() || !s.text.trim()) problems.push(`section ${s.number.trim() || i + 1} needs a number, a title and a text`); });
  for (const n of twice(sections)) problems.push(`section ${n} appears twice`);
  for (const t of twice(p.questions.map((q) => q.text.trim().toLowerCase()))) problems.push(`the question "${t}" appears twice`);
  if (p.questions.some((q) => !q.text.trim())) problems.push('a question is empty');
  if (twice(questions).length || twice(ids).length) problems.push('two questions or activities have the same identifier');
  for (const a of p.activities) {
    const name = a.title.trim() ? `the activity "${a.title.trim()}"` : 'an activity';
    for (const [text, what] of [[a.title, 'title'], [a.role, 'responsible role'], [a.evidence, 'evidence'], [a.completion, 'completion criterion']] as const) if (!text.trim()) problems.push(`${name} has no ${what}`);
    if (!sections.includes(a.section.trim())) problems.push(`${name} does not name a section of this procedure`);
    if (!a.when.tests.length) problems.push(`${name} does not say when it applies`);
    for (const t of a.when.tests) {
      if (t.type === 'yes' && !questions.includes(t.question)) problems.push(`${name} depends on a question that does not exist`);
      if (t.type === 'changes' || t.type === 'next_to') { if (!t.kinds.length) problems.push(`${name} has a rule without a kind of record`); for (const k of t.kinds) if (!kinds.includes(k)) problems.push(`${name} names the unknown kind of record ${k}`); }
    }
    if (a.dependsOn.some((d) => !ids.includes(d))) problems.push(`${name} depends on an activity that does not exist`);
  }
  const waits = (id: string, seen: string[]): boolean => seen.includes(id) || (p.activities.find((a) => a.id === id)?.dependsOn ?? []).some((d) => waits(d, [...seen, id]));
  if (ids.some((id) => waits(id, []))) problems.push('activities wait for each other in a circle');
  for (const q of p.questions) if (!p.activities.some((a) => a.when.tests.some((t) => t.type === 'yes' && t.question === q.id))) problems.push(`no activity depends on the question "${q.text.trim()}"`);
  return problems;
}
