/** The classification questions, a controlled setting (ADR-023, decision 2). */
export type Questions = {
  /** Whether only templates or controlled settings change. */
  settings: string;
  /** Whether only wording or layout is corrected. */
  administrative: string;
  /** Each asks for one possible effect. A single yes or "not sure" makes the change major. */
  major: string[];
};
export const answers = ['yes', 'no', 'not_sure'] as const;
export type Answer = (typeof answers)[number];
export type Answers = { settings: Answer; administrative: Answer; major: Answer[] };
export const paths = ['settings', 'administrative', 'minor', 'major'] as const;
export type Path = (typeof paths)[number];

export function questionsProblems(q: Questions): string[] {
  const all = [q.settings, q.administrative, ...q.major].map((t) => t.trim().toLowerCase());
  return [
    ...(q.settings.trim() ? [] : ['the question about settings is missing']), ...(q.administrative.trim() ? [] : ['the question about corrections is missing']),
    ...(q.major.length ? [] : ['the questions about a major change are missing']), ...(q.major.some((t) => !t.trim()) ? ['a question is empty'] : []),
    ...(new Set(all.filter(Boolean)).size === all.filter(Boolean).length ? [] : ['a question appears twice']),
  ];
}

/** The lowest path these answers allow. Uncertainty never leads to a lighter path. */
export function minimumPath(a: Answers): Path {
  if (a.settings === 'yes') return 'settings'; // Safe, because its package can then hold only settings.
  if (a.major.some((x) => x !== 'no')) return 'major';
  return a.administrative === 'yes' ? 'administrative' : 'minor';
}
const designPaths: Path[] = ['administrative', 'minor', 'major'];
/** CHG-2: the paths that may be chosen. Settings are approved differently, so they cannot be exchanged with the others. */
export const allowedPaths = (minimum: Path): Path[] => (minimum === 'settings' ? ['settings'] : designPaths.slice(designPaths.indexOf(minimum)));
/** The minimum for requests that are handled together, or null if they cannot be. */
export function strictest(minimums: Path[]): Path | null {
  const design = minimums.filter((p) => p !== 'settings');
  if (design.length === 0) return 'settings';
  return design.length === minimums.length ? design.reduce((a, b) => (designPaths.indexOf(b) > designPaths.indexOf(a) ? b : a)) : null;
}
/** These have one package with one approval (ADR-005). */
export const hasOnePackage = (path: Path): boolean => path === 'settings' || path === 'administrative';
