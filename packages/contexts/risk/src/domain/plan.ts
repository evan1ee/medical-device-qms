import { missing, type Acceptability, type RiskPlan } from './types.ts';

/** Severity of the harm, probability of the hazardous situation, and probability that it leads to harm. Levels start at 1. */
export type Rating = { severity: number | null; situation: number | null; harm: number | null };
export type Evaluation = { probability: number; result: Exclude<Acceptability, ''> };

/** Acceptability under one Risk Plan. Severity and probability of harm are its only inputs (RSK-3). Null if it cannot be determined. */
export function evaluate(plan: RiskPlan, r: Rating): Evaluation | null {
  const fits = (level: number | null, levels: string[]): level is number => level !== null && Number.isInteger(level) && level >= 1 && level <= levels.length;
  if (!fits(r.severity, plan.severityLevels) || !fits(r.situation, plan.situationLevels) || !fits(r.harm, plan.harmLevels)) return null;
  const probability = plan.combination[(r.situation - 1) * plan.harmLevels.length + r.harm - 1];
  if (!probability) return null;
  const result = plan.acceptability[(r.severity - 1) * plan.probabilityLevels.length + probability - 1];
  return result ? { probability, result } : null;
}

/** Tables always fit the scales. Changing the number of levels clears the affected table, so no old decision moves to another cell. */
export function fitTables(plan: RiskPlan): RiskPlan {
  const cells = plan.situationLevels.length * plan.harmLevels.length, results = plan.severityLevels.length * plan.probabilityLevels.length;
  return {
    ...plan,
    combination: plan.combination.length === cells && plan.combination.every((p) => p <= plan.probabilityLevels.length) ? plan.combination : Array<number>(cells).fill(0),
    acceptability: plan.acceptability.length === results ? plan.acceptability : Array<Acceptability>(results).fill(''),
  };
}

export function planProblems(plan: RiskPlan): string[] {
  const problems = missing(plan.scope, 'the scope');
  const scales = [['severity', plan.severityLevels], ['hazardous situation', plan.situationLevels], ['harm from the situation', plan.harmLevels], ['probability of harm', plan.probabilityLevels]] as const;
  for (const [name, levels] of scales) if (levels.length < 2 || levels.some((l) => !l.trim())) problems.push(`the ${name} scale needs at least two described levels`);
  if (plan.combination.length === 0 || plan.combination.includes(0)) problems.push('the probability table is not complete');
  else if (!rises(plan.combination, plan.harmLevels.length)) problems.push('the probability table contradicts itself: a higher input gives a lower probability');
  if (plan.acceptability.length === 0 || plan.acceptability.includes('')) problems.push('the acceptability table is not complete');
  else if (!rises(plan.acceptability.map((a) => (a === 'acceptable' ? 0 : 1)), plan.probabilityLevels.length)) problems.push('the acceptability table contradicts itself: a higher risk is acceptable while a lower one is not');
  return problems;
}
/** True if no value falls when moving right or down. */
function rises(cells: number[], width: number): boolean {
  return cells.every((v, i) => (i % width === 0 || v >= cells[i - 1]!) && (i < width || v >= cells[i - width]!));
}
