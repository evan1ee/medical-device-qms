import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { DomainError, ensure, found, userId, type Actor, type Db, type Tx } from '@qms/kernel';
import { taskKeys, tasks } from '../infrastructure/schema.ts';
import type { Proposal, Snapshot } from '../domain/proposal.ts';
import { ensureAgentsAllowed } from './agents-allowed.ts';
import type { AgentTasks } from './agent-tasks.ts';

export const KEY_HOURS = 24;
export type AgentActor = Extract<Actor, { kind: 'agent' }>;
export type KeyView = { madeByName: string; expiresAt: Date };
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
const refused = () => new DomainError('this key is not valid; ask the person who gave you the task', { kind: 'forbidden' });
const valid = () => and(isNull(taskKeys.endedAt), gt(taskKeys.expiresAt, sql`now()`), eq(tasks.status, 'issued'));

/**
 * Everything an agent can do itself: read one task and answer it once (AIW-1, AIW-2).
 * The task always comes from the key, so an agent cannot name another one. Only a hash of the key is stored.
 */
export class AgentKeys {
  readonly #tasks: AgentTasks;
  readonly #mayWork: (db: Db, userId: string) => Promise<boolean>;
  /** `mayWork` says whether the person who made a key still has an active account and is a contributor. An agent never may more than they do (AIW-2). */
  constructor(agentTasks: AgentTasks, mayWork: (db: Db, userId: string) => Promise<boolean>) { this.#tasks = agentTasks; this.#mayWork = mayWork; }

  /** Returns the key, which is never shown again. A new key ends the earlier one. */
  async make(tx: Tx, taskId: string): Promise<{ key: string; expiresAt: Date }> {
    await this.#tasks.ensureContributor(tx);
    await ensureAgentsAllowed(tx.db);
    const madeBy = userId(tx), task = await this.#task(tx.db, taskId);
    ensure(task.status === 'issued', `${task.key} does not wait for a proposal`, 'AIW-3');
    await this.#tasks.endKeys(tx, taskId);
    const key = `qms_${randomBytes(32).toString('base64url')}`, id = randomUUID();
    const [row] = await tx.db.insert(taskKeys).values({ id, taskId, keyHash: hashOf(key), madeBy, madeByName: tx.actor.name, expiresAt: sql`now() + make_interval(hours => ${KEY_HOURS})` }).returning({ expiresAt: taskKeys.expiresAt });
    await tx.audit({ action: 'key made for the agent task', objectType: 'agent_task', objectId: taskId, after: { keyId: id, expiresAt: row!.expiresAt.toISOString() } });
    return { key, expiresAt: row!.expiresAt };
  }
  async end(tx: Tx, taskId: string): Promise<void> {
    await this.#tasks.ensureContributor(tx);
    ensure(await this.of(tx.db, taskId), 'this task has no key in use');
    await this.#tasks.endKeys(tx, taskId);
    await tx.audit({ action: 'key of the agent task ended', objectType: 'agent_task', objectId: taskId });
  }
  async of(db: Db, taskId: string): Promise<KeyView | null> {
    return (await db.select({ madeByName: taskKeys.madeByName, expiresAt: taskKeys.expiresAt }).from(taskKeys).innerJoin(tasks, eq(tasks.id, taskKeys.taskId)).where(and(eq(taskKeys.taskId, taskId), valid())))[0] ?? null;
  }

  /** Who is calling. Null for a key that is unknown, ended or expired, or whose maker may no longer work. */
  async agent(db: Db, key: string): Promise<{ actor: AgentActor; type: string } | null> {
    const [row] = await db.select({ madeBy: taskKeys.madeBy, madeByName: taskKeys.madeByName, type: tasks.type }).from(taskKeys).innerJoin(tasks, eq(tasks.id, taskKeys.taskId)).where(and(eq(taskKeys.keyHash, hashOf(key)), valid()));
    return row && (await this.#mayWork(db, row.madeBy)) ? { actor: { kind: 'agent', name: `AI assistant with the key of ${row.madeByName}` }, type: row.type } : null;
  }
  async read(tx: Tx, key: string, part: 'task' | 'context'): Promise<{ snapshot: Snapshot; snapshotHash: string }> {
    const { snapshot, snapshotHash } = await this.#tasks.handOver(tx, await this.#taskOf(tx, key), part === 'task' ? 'direct: task' : 'direct: content');
    return { snapshot, snapshotHash };
  }
  async submit(tx: Tx, key: string, proposal: Proposal): Promise<'received' | 'already received'> { return this.#tasks.submit(tx, await this.#taskOf(tx, key), proposal, 'mcp'); }

  /** Checked again inside each change, because the key may have ended since the request began. */
  async #taskOf(tx: Tx, key: string): Promise<string> {
    ensure(tx.actor.kind === 'agent', 'only an agent uses a key');
    const [row] = await tx.db.select({ taskId: taskKeys.taskId, madeBy: taskKeys.madeBy }).from(taskKeys).innerJoin(tasks, eq(tasks.id, taskKeys.taskId)).where(and(eq(taskKeys.keyHash, hashOf(key)), valid()));
    if (!row || !(await this.#mayWork(tx.db, row.madeBy))) throw refused();
    return row.taskId;
  }
  async #task(db: Db, id: string) { return found((await db.select({ key: tasks.key, status: tasks.status }).from(tasks).where(eq(tasks.id, id)))[0], 'task'); }
}
