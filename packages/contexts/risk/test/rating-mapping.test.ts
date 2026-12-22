import { describe, expect, test } from 'vitest';
import { evaluate, mappingProblems, resolve, type MappingEntry, type RatingMapping } from '../src/index.ts';
import { examplePlan } from './example-plan.ts';

const plan = examplePlan('p'), high: MappingEntry = { rating: 'severity', old: 'High', scale: 'severity', level: 4 };
const known = [{ rating: 'severity', old: 'High' }, { rating: 'severity', old: '3' }, { rating: 'occurrence', old: 'rare' }] as const;
const problems = (entries: MappingEntry[], over: Partial<RatingMapping> = {}) => mappingProblems({ fmeaItemId: 'f', riskPlanRevisionId: 'r', rationale: 'Old procedure', entries, ...over }, plan, [...known]).join('\n');

describe('RSK-9: old ratings are explained only by an exact entry', () => {
  test('nothing is guessed from spelling, spaces, numbers or another column', () => {
    expect(resolve([high], { rating: 'severity', old: 'High' })).toBe(high);
    for (const old of ['high', 'High ', ' High', '3', '4']) expect(resolve([high], { rating: 'severity', old })).toBeNull();
    expect(resolve([high], { rating: 'occurrence', old: 'High' })).toBeNull();
  });
  test('a mapping needs a basis and valid entries for ratings that exist', () => {
    expect(problems([high, { rating: 'occurrence', old: 'rare', scale: 'harm', level: 1 }])).toBe('');
    expect(problems([], { rationale: ' ' })).toMatch(/basis for the mapping is missing[\s\S]*maps no rating/);
    expect(problems([high, { ...high, level: 5 }])).toMatch(/mapped twice/);
    expect(problems([{ ...high, old: 'high' }])).toMatch(/is not an old rating of this FMEA/);
    expect(problems([{ ...high, scale: 'harm' }])).toMatch(/cannot be mapped/);
    expect(problems([{ ...high, level: 6 }])).toMatch(/level that the Risk Plan does not have/);
  });
  test('an evaluation has no input for old ratings', () => expect(evaluate(plan, { severity: null, situation: 1, harm: 1 })).toBeNull());
});
