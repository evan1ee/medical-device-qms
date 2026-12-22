import type { RiskPlan } from '../src/index.ts';

/** Invented 5 × 5 scales for tests. The Risk Owner decides the real ones (OD-3). */
export function examplePlan(productItemId: string): RiskPlan {
  const five = [1, 2, 3, 4, 5], scale = (name: string) => five.map((n) => `${name} ${n}`);
  return {
    productItemId, scope: 'Example holder', reviewNeeds: '',
    severityLevels: scale('Severity'), situationLevels: scale('Situation'), harmLevels: scale('Harm'), probabilityLevels: scale('Probability'),
    combination: five.flatMap((s) => five.map((h) => Math.max(1, Math.ceil((s * h) / 5)))),
    acceptability: five.flatMap((s) => five.map((p) => (s * p <= 6 ? 'acceptable' : 'not_acceptable'))),
  };
}
