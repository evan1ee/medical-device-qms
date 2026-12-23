import Link from 'next/link';
import type { Tone } from '../lib/status.ts';
import { namedFields } from './ai-work.tsx';
import { StatusBadge } from './status.tsx';
import type { Assignment, Fields, PreparedRecord } from '../lib/types.ts';

const states: Record<string, [string, Tone]> = {
  requested: ['Not started', 'neutral'], in_progress: ['Agent at work', 'progress'], awaiting_input: ['Waits for your answer', 'pending'], ready_for_review: ['Ready for review', 'pending'], approved: ['Review finished', 'success'], rejected: ['Rejected', 'critical'], completed: ['Completed', 'success'],
  open: ['Open', 'pending'], accepted: ['Accepted', 'success'], edited: ['Accepted with changes', 'success'], replaced: ['Replaced', 'neutral'], returned: ['Returned to the agent', 'warning'],
  not_applicable: ['Not applicable', 'neutral'], required: ['Required', 'progress'], pending: ['Information missing', 'pending'], person: ['A person must decide', 'pending'],
};
export const StateBadge = ({ code }: { code: string }) => <StatusBadge code={code} tone={states[code]?.[1] ?? 'neutral'}>{states[code]?.[0] ?? code}</StatusBadge>;
export const stateOf = (p: PreparedRecord) => (p.replacedBy ? 'replaced' : p.decision?.decision ?? 'open');

/** Fields that an agent fills differently from the form of the record: numbers of records instead of a choice, and lists as text. */
const own: Record<string, [name: string, label: string, help?: string][]> = {
  bom: [['assembly', 'Assembly'], ['name', 'Name'], ['lines', 'Parts', 'One per line: part | quantity | unit | note']], design_transfer: [['part', 'Part'], ['title', 'Title'], ['manufacturingDocuments', 'Manufacturing documents'], ['workInstructions', 'Work instructions'], ['inspection', 'Inspection'], ['readiness', 'Readiness']],
  design_review: [['title', 'Title'], ['scope', 'Scope'], ['records', 'Records to review'], ['questions', 'Questions for the review']], impact: [['decision', 'Decision'], ['note', 'What will change, or why it is not affected']],
  verification_protocol: [['title', 'Title'], ['method', 'Method'], ['sampleSize', 'Number of samples'], ['sampleRationale', 'Why this number']], validation_protocol: [['title', 'Title'], ['method', 'Method'], ['sampleSize', 'Number of samples'], ['sampleRationale', 'Why this number']],
  design_output: [['part', 'Part'], ['title', 'Title'], ['documentNumber', 'Drawing or document number'], ['documentRevision', 'Exact document revision'], ['documentLocation', 'Location']],
};
export function preparedFields(p: PreparedRecord, content: Fields): { name: string; label: string; help?: string | undefined }[] {
  const known = own[p.kind]; if (known) return known.filter(([n]) => n in content).map(([name, label, help]) => ({ name, label, help }));
  return namedFields(p.kind === 'change_plan' ? 'Change Plan' : p.name, content);
}
const decisions: Record<string, string> = { changes: 'Will change', stays: 'Not affected' };
export const shown = (p: PreparedRecord, name: string, value: string | null | undefined) => (p.kind === 'impact' && name === 'decision' ? decisions[value ?? ''] ?? value : value) || <em>empty</em>;

/** Where a claim comes from. A named source was read by the agent; whether it supports the claim is for the person to check. */
export function PreparedSource({ source, of }: { source: string | null; of: Assignment }) {
  if (source === null) return <StatusBadge code="rejected">No source</StatusBadge>;
  if (source === 'objective') return <>your objective</>; if (source === 'first assessment') return <>your first assessment</>;
  if (/^(answer|note) \d+$/.test(source)) return <>your {source}</>;
  const record = of.calls.flatMap((c) => c.reads).find((r) => r.key === source);
  return record ? <Link href={`/items/${record.itemId}`} target="_blank">{source}</Link> : <>{source}</>;
}
