import { describe, expect, test } from 'vitest';
import { allowedPaths, minimumPath, questionsProblems, strictest, type Answer } from '@qms/change';

const path = (settings: Answer, administrative: Answer, ...major: Answer[]) => minimumPath({ settings, administrative, major });
describe('CHG-2: the answers set the lowest path', () => {
  test.each([
    [['no', 'no', 'no', 'no'], 'minor'], [['no', 'yes', 'no', 'no'], 'administrative'], [['yes', 'no', 'no', 'no'], 'settings'],
    [['no', 'no', 'no', 'yes'], 'major'], [['no', 'no', 'not_sure', 'no'], 'major'],
    [['no', 'yes', 'no', 'not_sure'], 'major'], // A correction with a possible effect is no correction.
    [['not_sure', 'not_sure', 'no', 'no'], 'minor'], // Uncertainty never opens a lighter path.
  ] as [Answer[], string][])('%j is %s', ([s, a, ...m], expected) => { expect(path(s!, a!, ...m)).toBe(expected); });
  test('a person can only choose a stricter path', () => {
    expect([allowedPaths('administrative'), allowedPaths('minor'), allowedPaths('major'), allowedPaths('settings')]).toEqual([['administrative', 'minor', 'major'], ['minor', 'major'], ['major'], ['settings']]);
  });
  test('merged requests need the strictest path of all', () => {
    expect([strictest(['administrative', 'major', 'minor']), strictest(['settings', 'settings']), strictest(['settings', 'minor'])]).toEqual(['major', 'settings', null]);
  });
});
test('incomplete or doubled questions are reported', () => {
  expect(questionsProblems({ settings: 'a', administrative: 'b', major: ['c'] })).toEqual([]);
  expect(questionsProblems({ settings: '', administrative: '', major: [] })).toHaveLength(3);
  expect(questionsProblems({ settings: 'a', administrative: 'A ', major: [''] })).toEqual(['a question is empty', 'a question appears twice']);
});
