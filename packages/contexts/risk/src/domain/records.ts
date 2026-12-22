import { evaluate, type Evaluation, type Rating } from './plan.ts';
import { missing, type Fmea, type FmeaLine, type Hazard, type RiskControl, type RiskPlan } from './types.ts';

/** Links from an FMEA line to the Risk Plan it was evaluated under, and to the controls that reduce its risk. */
export const EVALUATED_UNDER = 'evaluated_under', REDUCED_BY = 'reduced_by';

/** `usedBy` are current FMEA lines that name this hazard. */
export function hazardProblems(h: Hazard, usedBy: string[]): string[] {
  const problems = missing(h.name, 'the name');
  if (h.applicability === 'not_applicable') {
    problems.push(...missing(h.rationale, 'the reason why this hazard does not apply'));
    if (usedBy.length) problems.push(`it is marked as not applicable, but ${usedBy.join(', ')} names it`);
  }
  return problems;
}
export const fmeaProblems = (f: Fmea): string[] => [...missing(f.name, 'the name'), ...missing(f.scope, 'the scope')];

/** RSK-5. */
export function controlProblems(c: RiskControl): string[] {
  const problems = missing(c.description, 'the description');
  if (!c.newHazards) problems.push('it has not been assessed for new hazards (RSK-5)');
  else if (!c.newHazardsAssessment.trim()) problems.push(c.newHazards === 'found' ? 'the assessment must say which new hazards it introduces and where they are covered (RSK-5)' : 'the assessment must say why it introduces no new hazard (RSK-5)');
  return problems;
}

export const initialRating = (l: FmeaLine): Rating => ({ severity: l.initialSeverity, situation: l.initialSituation, harm: l.initialHarm });
export const residualRating = (l: FmeaLine): Rating => ({ severity: l.residualSeverity, situation: l.residualSituation, harm: l.residualHarm });
export const evaluations = (l: FmeaLine, plan: RiskPlan): { initial: Evaluation | null; residual: Evaluation | null } => ({ initial: evaluate(plan, initialRating(l)), residual: evaluate(plan, residualRating(l)) });

/** What the line's own content must show. `plan` is the revision it was evaluated under, if any. */
export function lineProblems(l: FmeaLine, plan: RiskPlan | null, controls: number): string[] {
  const problems = [...missing(l.functionOrStep, 'the function or step'), ...missing(l.hazardousSituation, 'the hazardous situation'), ...missing(l.harm, 'the harm')];
  if (l.triggerType !== 'normal_use') problems.push(...missing(l.trigger, 'the failure or use error'), ...missing(l.cause, 'the cause'));
  if (l.classification === 'quality_only') return [...problems, ...missing(l.classificationRationale, 'the reason why this line is quality only')];

  if (!l.hazardItemId) problems.push('a safety line names its hazard');
  problems.push(...missing(l.furtherReduction, 'the reason why the risk is not reduced further (RSK-7)'));
  if (!plan) return [...problems, 'it has not been evaluated under a Risk Plan (RSK-1)'];
  const { initial, residual } = evaluations(l, plan);
  if (!initial) problems.push('the initial risk is not rated on the scales of the Risk Plan');
  if (!residual) problems.push('the residual risk is not rated on the scales of the Risk Plan');
  if (controls === 0 && initial && residual && lower(residualRating(l), initialRating(l))) problems.push('the residual risk is lower than the initial risk, but no control is linked');
  if (residual?.result === 'not_acceptable' && !l.benefitRisk.trim()) problems.push('the residual risk is not acceptable, so a benefit-risk justification is required');
  return problems;
}
const lower = (a: Rating, b: Rating) => a.severity! < b.severity! || a.situation! < b.situation! || a.harm! < b.harm!;
