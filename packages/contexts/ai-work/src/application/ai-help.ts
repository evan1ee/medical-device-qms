import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { ensure, found, userId, type Db, type ItemService, type Tx } from '@qms/kernel';
import { aiHelp, assignments, decisions, preparedDecisions, preparedRecords, proposals, tasks } from '../infrastructure/schema.ts';

/** AI help with one revision, either declared by a person or known from an accepted suggestion. */
export type HelpView = { id: string; revisionId: string; tool: string; use: string; byName: string; at: Date; task: { id: string; key: string; suggestion: number; edited: boolean } | null; /** Set if an agent prepared it in an assignment. */ assignment?: { id: string; key: string; number: number; edited: boolean } };

/** Shows approvers where AI helped with a draft (ADR-024). */
export class AiHelp {
  readonly #items: ItemService;
  constructor(items: ItemService) { this.#items = items; }

  async declare(tx: Tx, revisionId: string, { tool, use }: { tool: string; use: string }): Promise<void> {
    const revision = await this.#draft(tx.db, revisionId), id = randomUUID(), declaredBy = userId(tx);
    ensure(tool.trim() && use.trim(), 'name the tool and what it helped with');
    await tx.db.insert(aiHelp).values({ id, revisionId, tool, use, declaredBy, declaredByName: tx.actor.name });
    await tx.audit({ action: 'AI help declared', objectType: 'item', objectId: revision.itemId, after: { id, revisionId, tool, use } });
  }
  /** Corrects a wrong declaration. Help from an accepted suggestion cannot be removed. */
  async remove(tx: Tx, id: string, reason: string): Promise<void> {
    userId(tx);
    const { revisionId, tool, use } = found((await tx.db.select().from(aiHelp).where(eq(aiHelp.id, id)))[0], 'declaration'), revision = await this.#draft(tx.db, revisionId);
    ensure(reason.trim(), 'a reason is required');
    await tx.db.delete(aiHelp).where(eq(aiHelp.id, id));
    await tx.audit({ action: 'AI help declaration removed', objectType: 'item', objectId: revision.itemId, before: { id, revisionId, tool, use }, reason });
  }
  async with(db: Db, revisionIds: string[]): Promise<HelpView[]> {
    if (revisionIds.length === 0) return [];
    const declared = await db.select().from(aiHelp).where(inArray(aiHelp.revisionId, revisionIds));
    const accepted = await db.select({ d: decisions, content: proposals.content, key: tasks.key }).from(decisions).innerJoin(proposals, eq(proposals.taskId, decisions.taskId)).innerJoin(tasks, eq(tasks.id, decisions.taskId)).where(inArray(decisions.revisionId, revisionIds));
    const prepared = await db.select({ d: preparedDecisions, by: preparedRecords.preparedByName, key: assignments.key }).from(preparedDecisions).innerJoin(preparedRecords, and(eq(preparedRecords.assignmentId, preparedDecisions.assignmentId), eq(preparedRecords.number, preparedDecisions.number))).innerJoin(assignments, eq(assignments.id, preparedDecisions.assignmentId)).where(inArray(preparedDecisions.revisionId, revisionIds));
    return [
      ...prepared.map(({ d, by, key }) => ({ id: `${d.assignmentId}-${d.number}`, revisionId: d.revisionId!, tool: by, use: `Prepared record ${d.number} of ${key}${d.decision === 'edited' ? ', edited by the person who took it over' : ''}`, byName: d.decidedByName, at: d.decidedAt, task: null, assignment: { id: d.assignmentId, key, number: d.number, edited: d.decision === 'edited' } })),
      ...declared.map((h) => ({ id: h.id, revisionId: h.revisionId, tool: h.tool, use: h.use, byName: h.declaredByName, at: h.declaredAt, task: null })),
      ...accepted.map(({ d, content, key }) => ({ id: `${d.taskId}-${d.suggestion}`, revisionId: d.revisionId!, tool: `${content.agent}, ${content.model}`, use: '', byName: d.decidedByName, at: d.decidedAt, task: { id: d.taskId, key, suggestion: d.suggestion, edited: d.decision === 'edited' } })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
  }
  async #draft(db: Db, revisionId: string) {
    const revision = await this.#items.revision(db, revisionId);
    ensure(revision.status === 'draft', 'AI help can be declared only while the record is a draft', 'REL-1');
    return revision;
  }
}
