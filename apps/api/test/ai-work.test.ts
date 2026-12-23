import { describe, expect, test } from 'vitest';
import { contentHash } from '@qms/kernel';
import type { ProposalRefused, Snapshot } from '@qms/ai-work';
import { formatOf, readProposal, taskFile } from '../src/ai/proposal-format.ts';

const content = { statement: 'Holds', otherSource: '', acceptanceCriterion: '', lowerLimit: null, upperLimit: null, unit: '' };
const suggestion = { kind: 'new_item', target: null, baseHash: null, content, claims: [{ about: ['statement'], text: 'x', source: 'notes' }], assumptions: [] };
const valid = { task: 'AT-001', snapshotHash: 'v1:x', submissionKey: '12345678', agent: 'Example', model: 'example-1', extraSources: [], suggestions: [suggestion], openQuestions: [] };
const problems = (value: unknown) => { try { readProposal(typeof value === 'string' ? value : JSON.stringify(value), 'draft_design_inputs'); return []; } catch (e) { return (e as ProposalRefused).problems; } };

describe('reading an answer', () => {
  test('with or without a code block around it', () => {
    for (const text of [JSON.stringify(valid), `\`\`\`json\n${JSON.stringify(valid, null, 2)}\n\`\`\`\n`]) expect(readProposal(text, 'draft_design_inputs')).toEqual(valid);
    expect(problems('Here is the answer: {}')).toEqual([{ suggestion: null, message: expect.stringMatching(/not valid JSON/) }]);
  });
  test('names every mistake with its place', () => {
    const found = problems({ ...valid, agent: '', suggestions: [suggestion, { ...suggestion, content: { ...content, lowerLimit: 25 } }] });
    expect(found).toEqual([{ suggestion: null, message: expect.stringMatching(/^agent: /) }, { suggestion: 2, message: expect.stringMatching(/^content\.lowerLimit: /) }]);
  });
});

describe('AIW-2: an agent cannot send results, approvals or signatures', () => {
  test.each([
    ['a test result', { ...suggestion, content: { ...content, result: 'pass' } }], ['an approval', { ...suggestion, approved: true }], ['a signature', { ...suggestion, content: { ...content, signature: 'Quinn' } }],
    ['another action', { ...suggestion, kind: 'release' }], ['the product', { ...suggestion, content: { ...content, productItemId: '00000000-0000-4000-8000-000000000000' } }],
  ])('refuses %s', (_, s) => expect(problems({ ...valid, suggestions: [s] })).not.toEqual([]));
});

test('the task file contains the rules, the frozen context and the answer format', () => {
  const snapshot: Snapshot = { format: 1, task: 'AT-001', type: 'draft_design_inputs', goal: 'Draft', notes: 'Notes', answers: [], instructions: { id: 'TI-001', revision: '1', text: 'One each' }, product: 'PRD-001', records: [], mayRevise: [] };
  const file = JSON.parse(taskFile(snapshot, contentHash(snapshot)));
  expect(contentHash(file.context)).toBe(file.snapshotHash);
  expect(file.rules.join(' ')).toMatch(/Never invent/);
  expect(file.answerFormat.required).toEqual(Object.keys(formatOf('draft_design_inputs').shape));
  expect(file.answerFormat.properties.suggestions.items.properties.content.properties.lowerLimit).toBeTruthy();
});
