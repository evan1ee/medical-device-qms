import { describe, expect, test } from 'vitest';
import { approvalProblems, requiredApprovals, type PackageFacts } from '../src/domain/approval-policy.ts';
import { delegationProblems } from '../src/domain/delegation.ts';
import { rosterProblems } from '../src/domain/roster.ts';

const facts = (over: Partial<PackageFacts> = {}): PackageFacts => ({ kind: 'baseline', path: null, approvalClasses: ['standard'], authors: ['author'], ...over });
const EQ = ['engineering', 'quality'], EQR = [...EQ, 'risk'];

describe('approval matrix (docs/domain/roles-and-permissions.md)', () => {
  test.each<[string, Partial<PackageFacts>, string[]]>([
    ['administrative change', { kind: 'administrative' }, ['quality']],
    ['administrative change of a risk item', { kind: 'administrative', approvalClasses: ['risk'] }, ['quality']],
    ['minor change', { kind: 'change', path: 'minor' }, EQ],
    ['major change', { kind: 'change', path: 'major' }, EQR],
    ['baseline without risk items', {}, EQ],
    ['baseline with risk items', { approvalClasses: ['risk', 'standard'] }, EQR],
    ['protocol before testing', { kind: 'change', path: 'major', approvalClasses: ['protocol'] }, EQ],
    ['protocol together with other content in a major change', { kind: 'change', path: 'major', approvalClasses: ['protocol', 'standard'] }, EQR],
    ['Risk Plan, first release', { approvalClasses: ['risk_plan'] }, EQR],
    ['Risk Plan, minor change', { kind: 'change', path: 'minor', approvalClasses: ['risk_plan'] }, EQR],
    ['Risk Plan, administrative change', { kind: 'administrative', approvalClasses: ['risk_plan'] }, EQR],
    ['market file', { approvalClasses: ['market'] }, ['quality', 'regulatory']],
    ['market file in a minor change', { kind: 'change', path: 'minor', approvalClasses: ['market', 'standard'] }, [...EQ, 'regulatory']],
    ['market file in a major change', { kind: 'change', path: 'major', approvalClasses: ['market', 'standard'] }, [...EQR, 'regulatory']],
    ['market file together with risk items', { approvalClasses: ['market', 'risk'] }, [...EQR, 'regulatory']],
    ['market file together with the Risk Plan', { approvalClasses: ['market', 'risk_plan'] }, [...EQR, 'regulatory']],
    ['market file, administrative change', { kind: 'administrative', approvalClasses: ['market'] }, ['quality']],
    ['templates and controlled settings', { kind: 'settings', approvalClasses: ['settings'] }, ['quality']],
  ])('%s', (_, over, expected) => expect(requiredApprovals(facts(over))).toEqual(expected));
});

describe('independence', () => {
  const check = (over: Partial<PackageFacts>, given: Record<string, string>) => approvalProblems(facts(over), Object.entries(given).map(([approvalFunction, userId]) => ({ approvalFunction, userId }))).map((p) => /\((IND-\d)\)/.exec(p.text)?.[1] ?? 'missing');
  test.each<[string, Partial<PackageFacts>, Record<string, string>, string[]]>([
    ['IND-2: both approvers are authors', { authors: ['a', 'b'] }, { engineering: 'a', quality: 'b' }, ['IND-2']],
    ['IND-2: one approver is independent', { authors: ['a'] }, { engineering: 'a', quality: 'b' }, []],
    ['IND-2: not judged until all approvals are present', { authors: ['a', 'b'] }, { engineering: 'a' }, ['missing']],
    ['IND-4: one person for Engineering and Quality', {}, { engineering: 'a', quality: 'a' }, ['IND-4']],
    ['IND-5: Risk combined with Engineering', { approvalClasses: ['risk'] }, { engineering: 'a', risk: 'a', quality: 'b' }, []],
    ['IND-5: Risk combined with Quality', { approvalClasses: ['risk'] }, { engineering: 'a', risk: 'b', quality: 'b' }, []],
    ['IND-8: one person for Quality and Regulatory', { approvalClasses: ['market'] }, { quality: 'a', regulatory: 'a' }, ['IND-8']],
    ['IND-8: Regulatory combined with Engineering', { approvalClasses: ['market', 'standard'] }, { engineering: 'a', regulatory: 'a', quality: 'b' }, []],
    ['IND-2: both approvers of a market file wrote in it', { approvalClasses: ['market'], authors: ['a', 'b'] }, { quality: 'a', regulatory: 'b' }, ['IND-2']],
    ['IND-9: every approver of a major change worked on it', { kind: 'change', path: 'major', workers: ['a', 'b'] }, { engineering: 'a', risk: 'a', quality: 'b' }, ['IND-9']],
    ['IND-9: one approver did not', { kind: 'change', path: 'major', workers: ['a', 'c'] }, { engineering: 'a', risk: 'a', quality: 'b' }, []],
    ['IND-9: not judged until all approvals are present', { kind: 'change', path: 'major', workers: ['a', 'b'] }, { engineering: 'a', risk: 'a' }, ['missing']],
    ['IND-9: not asked of other packages', { kind: 'change', path: 'minor' }, { engineering: 'a', quality: 'b' }, []],
    ['IND-6: author of an administrative change', { kind: 'administrative' }, { quality: 'author' }, ['IND-6']],
    ['IND-6: author of a setting', { kind: 'settings' }, { quality: 'author' }, ['IND-6']],
    ['IND-6: someone else', { kind: 'settings' }, { quality: 'b' }, []],
  ])('%s', (_, over, given, expected) => expect(check(over, given)).toEqual(expected));
});

test('DEL-1, DEL-2: delegation limits', () => {
  const at = (days: number) => new Date(days * 86_400_000), d = { fromUserId: 'a', toUserId: 'b', startsAt: at(0), endsAt: at(30) };
  expect(delegationProblems(d, true)).toEqual([]);
  expect(delegationProblems({ ...d, endsAt: new Date(at(30).getTime() + 1) }, true)).toHaveLength(1);
  expect(delegationProblems({ ...d, toUserId: 'a', endsAt: at(0) }, false)).toHaveLength(3);
});

test('a roster must make every approval possible', () => {
  const e = (userId: string, approvalFunction: 'engineering' | 'quality' | 'risk', capacity: 'approver' | 'delegate' = 'approver') => ({ userId, approvalFunction, capacity });
  expect(rosterProblems([e('a', 'engineering'), e('b', 'quality'), e('a', 'risk')])).toEqual([]);
  expect(rosterProblems([e('a', 'engineering'), e('a', 'quality'), e('a', 'risk')])[0]).toMatch(/IND-4/);
  expect(rosterProblems([e('a', 'engineering'), e('b', 'quality', 'delegate')])).toHaveLength(2);
});
