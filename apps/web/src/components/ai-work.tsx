import Link from 'next/link';
import { declareHelp, markPersonalData, removeHelp, unmarkPersonalData } from '../app/actions.ts';
import { get } from '../lib/api.ts';
import { kinds, suggestedGap, suggestedImpact, time, type Field } from '../lib/kinds.ts';
import type { AgentTask, Fields, Help, Suggestion } from '../lib/types.ts';
import { planTexts } from './change-plan.tsx';
import { ActionForm } from './action-form.tsx';
import { Reason } from './content.tsx';
import { StatusBadge } from './status.tsx';
import type { Tone } from '../lib/status.ts';

const states: Record<string, [text: string, tone: Tone]> = {
  ready: ['Not issued', 'neutral'], issued: ['Waiting for the answer', 'progress'], proposed: ['Waiting for decisions', 'pending'], reviewed: ['Decided', 'success'], Open: ['Open', 'pending'], cancelled: ['Cancelled', 'neutral'],
  accepted: ['Accepted', 'success'], edited: ['Accepted with changes', 'success'], rejected: ['Rejected', 'critical'], gap: ['Open gap', 'warning'], solved: ['Solved', 'success'],
};
export const TaskBadge = ({ code }: { code: string }) => <StatusBadge code={code} tone={states[code]?.[1] ?? 'neutral'}>{states[code]?.[0] ?? code}</StatusBadge>;
const planFields: Record<string, Field[]> = { 'Change Plan': planTexts.map(([name, label]) => ({ name, label, input: 'long' })) };
/** Shown instead of a way to start agent work (AIW-9). */
export const AgentsOff = () => <p className="soft">Agents work only on a test installation, because the company has not yet settled its rules for giving them real data.</p>;

/** The fields of a record as people know them, in the order of its form. The database does not keep an order. */
export function namedFields(kindName: string, content: Fields): { name: string; label: string; value: string | null }[] {
  const fields = [suggestedImpact, suggestedGap, ...kinds].find((k) => k.one === kindName)?.fields ?? planFields[kindName] ?? [], at = (name: string) => { const i = fields.findIndex((f) => f.name === name); return i < 0 ? fields.length : i; };
  return Object.entries(content).sort(([a], [b]) => at(a) - at(b)).map(([name, value]) => {
    const field = fields.find((f) => f.name === name);
    return { name, label: field?.label ?? name, value: field?.input === 'choice' ? field.options.find(([v]) => v === value)?.[1] ?? value : value };
  });
}

/** Where a claim comes from. A named source exists; whether it supports the claim is for the person to check. */
export function Source({ source, task }: { source: string | null; task: AgentTask }) {
  if (source === null) return <StatusBadge code="rejected">No source</StatusBadge>;
  if (source === 'notes' || source === 'answers') return <>Your {source}</>;
  const record = task.records.find((r) => r.key === source);
  return record ? <Link href={`/items/${record.itemId}`} target="_blank">{source}</Link> : <><StatusBadge code="outdated">Not in the task</StatusBadge> {source}</>;
}
export const summaryOf = (s: Suggestion) => { const c = s.decision?.content ?? s.content; return c.statement ?? c.note ?? c.gap ?? ''; };

/** Shown to approvers next to the content. */
export function HelpList({ help }: { help: Help[] }) {
  if (help.length === 0) return null;
  return <><p>AI helped with this</p><ul>{help.map((h) => <li key={h.id}><HelpText help={h} /></li>)}</ul></>;
}
const HelpText = ({ help: h }: { help: Help }) => (h.assignment
  ? <><Link href={`/assignments/${h.assignment.id}/${h.assignment.number}`}>{h.assignment.key}, prepared record {h.assignment.number}</Link>, accepted {h.assignment.edited && 'with changes '}by {h.byName}</>
  : h.task
  ? <><Link href={`/ai-tasks/${h.task.id}/${h.task.suggestion}`}>{h.task.key}, suggestion {h.task.suggestion}</Link> from {h.tool}, accepted {h.task.edited && 'with changes '}by {h.byName}</>
  : <>{h.tool}: {h.use} <span className="soft">(declared by {h.byName}, {time(h.at)})</span></>);

/** AI help with one revision. It can be declared only while it is a draft, so approvers see a fixed list. */
export async function AiHelp({ itemId, revision: r }: { itemId: string; revision: { id: string; label: string; status: string } }) {
  const help = (await get<Help[]>(`items/${itemId}/ai-help`)).filter((h) => h.revisionId === r.id), draft = r.status === 'draft';
  if (help.length === 0 && !draft) return null;
  return (
    <section className={help.length ? 'from-ai' : ''}>
      <h2>AI help with revision {r.label}</h2>
      {help.length === 0 ? <p className="soft">None declared.</p> : <ul>{help.map((h) => <li key={h.id}><HelpText help={h} />{draft && !h.task && !h.assignment && <details><summary>Remove this entry</summary><ActionForm action={removeHelp} submit="Remove entry" quiet hidden={{ helpId: h.id }}><Reason id={`help-${h.id}`} /></ActionForm></details>}</li>)}</ul>}
      {draft && (
        <details>
          <summary>Declare AI help</summary>
          <p className="soft">Needed if you used text or ideas from an AI tool. Approvers see it.</p>
          <ActionForm action={declareHelp} submit="Declare" quiet hidden={{ revisionId: r.id }}>
            <div className="field"><label htmlFor={`tool-${r.id}`}>Tool *</label><input id={`tool-${r.id}`} name="tool" required /></div>
            <div className="field"><label htmlFor={`use-${r.id}`}>What it helped with *</label><input id={`use-${r.id}`} name="use" required /></div>
          </ActionForm>
        </details>
      )}
    </section>
  );
}

/** The mark that keeps a record away from AI tools. */
export async function PersonalData({ itemId }: { itemId: string }) {
  const { mark } = await get<{ mark: { markedByName: string; markedAt: string } | null }>(`items/${itemId}/personal-data`);
  return (
    <section>
      <h2>Personal data</h2>
      {mark ? (
        <>
          <p>Marked as containing personal data by {mark.markedByName}, {time(mark.markedAt)}. It never goes to an AI tool.</p>
          <details><summary>Remove the mark</summary><ActionForm action={unmarkPersonalData} submit="Remove mark" quiet hidden={{ itemId }}><Reason id="unmark-reason" /></ActionForm></details>
        </>
      ) : <details><summary>This record contains personal data</summary><p className="soft">A marked record never goes to an AI tool.</p><ActionForm action={markPersonalData} submit="Mark record" quiet hidden={{ itemId }} /></details>}
    </section>
  );
}
