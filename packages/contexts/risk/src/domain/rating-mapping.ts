import { missing, type RiskPlan } from './types.ts';

/** Old ratings that can be explained on a current scale. Detection and RPN have none, so they are never mapped (RSK-3). */
export const mappedRatings = ['severity', 'occurrence'] as const;
export type MappedRating = (typeof mappedRatings)[number];
/** The Risk Plan scales an old rating can correspond to. */
export const planScales = ['severity', 'situation', 'harm', 'probability'] as const;
export type PlanScale = (typeof planScales)[number];
/** An old occurrence can mean different probabilities, so the mapping names which one. */
export const scalesFor: Record<MappedRating, readonly PlanScale[]> = { severity: ['severity'], occurrence: ['situation', 'harm', 'probability'] };
export const levelsOf = (plan: RiskPlan, scale: PlanScale): string[] => plan[`${scale}Levels`];

/** `old` is the exact text of the old rating, including capitals and spaces. */
export type MappingEntry = { rating: MappedRating; old: string; scale: PlanScale; level: number };
/** Explains the old ratings of one FMEA on the scales of one exact Risk Plan revision. */
export type RatingMapping = { fmeaItemId: string; riskPlanRevisionId: string; rationale: string; entries: MappingEntry[] };
export type OldRating = { rating: MappedRating; old: string };

const same = (a: OldRating, b: OldRating) => a.rating === b.rating && a.old === b.old;
/** Null means unresolved. Nothing is guessed, not even for a number or a different spelling. */
export const resolve = (entries: MappingEntry[], old: OldRating): MappingEntry | null => entries.find((e) => same(e, old)) ?? null;
export const named = (r: OldRating) => `old ${r.rating} "${r.old}"`;
const scaleNames: Record<PlanScale, string> = { severity: 'severity', situation: 'probability of the hazardous situation', harm: 'probability that it leads to harm', probability: 'probability of harm' };
export const described = (e: MappingEntry, plan: RiskPlan) => `${scaleNames[e.scale]} ${e.level}, ${levelsOf(plan, e.scale)[e.level - 1]}`;

/** `known` are the ratings that were really imported into this FMEA. */
export function mappingProblems(m: RatingMapping, plan: RiskPlan, known: OldRating[]): string[] {
  const problems = missing(m.rationale, 'the basis for the mapping');
  if (m.entries.length === 0) problems.push('it maps no rating');
  m.entries.forEach((e, i) => {
    if (m.entries.findIndex((x) => same(x, e)) !== i) problems.push(`${named(e)} is mapped twice`);
    if (!known.some((k) => same(k, e))) problems.push(`${named(e)} is not an old rating of this FMEA`);
    if (!scalesFor[e.rating].includes(e.scale)) problems.push(`${named(e)} cannot be mapped to the ${scaleNames[e.scale]}`);
    else if (e.level < 1 || e.level > levelsOf(plan, e.scale).length) problems.push(`${named(e)} is mapped to a level that the Risk Plan does not have`);
  });
  return problems;
}
