import { isTopic } from './topics.ts';

/** One thing that the law of a market asks for. Empty classes or routes mean all of them. */
export type Requirement = { code: string; title: string; citation: string; topic: string; /** What usually shows it. */ shows: string; classes: string[]; routes: string[] };
/** `checkedAgainst` says who compared the list with which edition of the law, and when (MKT-6). */
export type MarketRequirements = { market: string; checkedAgainst: string; lines: Requirement[] };
/** The market as the product context knows it. */
export type Profile = { code: string; name: string; law: string; paths: { deviceClass: string; route: string; name: string }[] };
export type Chosen = { market: string; deviceClass: string; route: string };

export const tidyRequirements = (r: MarketRequirements): MarketRequirements => {
  const codes = (all: string[]) => [...new Set(all.map((c) => c.trim()).filter(Boolean))];
  return { ...r, checkedAgainst: r.checkedAgainst.trim(), lines: r.lines.map((l) => ({ code: l.code.trim(), title: l.title.trim(), citation: l.citation.trim(), topic: l.topic, shows: l.shows.trim(), classes: codes(l.classes), routes: codes(l.routes) })) };
};
export const applicable = (all: Requirement[], { deviceClass, route }: Pick<Chosen, 'deviceClass' | 'route'>): Requirement[] => all.filter((r) => (!r.classes.length || r.classes.includes(deviceClass)) && (!r.routes.length || r.routes.includes(route)));

export function requirementProblems(r: MarketRequirements, profile: Profile | undefined): string[] {
  if (!profile) return [`this system does not know the market ${r.market}`];
  const codes = r.lines.map((l) => l.code), problems: string[] = [];
  if (!r.checkedAgainst) problems.push('it does not say who checked it against which edition of the law, and when (MKT-6)');
  if (!r.lines.length) problems.push('it holds no requirement');
  for (const c of new Set(codes.filter((c, i) => c && codes.indexOf(c) !== i))) problems.push(`the code ${c} is used twice`);
  r.lines.forEach((l, i) => {
    const name = l.code || `line ${i + 1}`;
    if (!l.code) problems.push(`${name} has no code`);
    if (!l.title) problems.push(`${name} does not say what is required`);
    if (!l.citation) problems.push(`${name} does not name its source in the law (MKT-6)`);
    if (!isTopic(l.topic)) problems.push(`${name} has no topic`);
    for (const c of l.classes) if (!profile.paths.some((p) => p.deviceClass === c)) problems.push(`${name} names the class ${c}, which ${profile.name} does not have`);
    for (const c of l.routes) if (!profile.paths.some((p) => p.route === c)) problems.push(`${name} names the route ${c}, which ${profile.name} does not have`);
  });
  return problems;
}
