import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type { Json } from '../domain/hash.ts';
import { DomainError } from '../domain/errors.ts';
import { remembering } from './read-cache.ts';
import { auditEntries } from './schema.ts';

/** Who is acting. The system actor is used for setup and scheduled work only. An agent has no rights of its own (AIW-2). */
export type Actor = { kind: 'user'; id: string; name: string } | { kind: 'system'; name: string } | { kind: 'agent'; name: string };

export type AuditInput = {
  action: string; objectType: string; objectId: string;
  before?: Json; after?: Json; reason?: string | undefined;
};

export type Db = Pick<NodePgDatabase, 'select' | 'selectDistinct' | 'insert' | 'update' | 'delete' | 'execute'>;
export type Tx = { db: Db; actor: Actor; /** See `asDuty`. */ duty?: true; audit(entry: AuditInput): Promise<void> };
/** For a decision of an approver that is kept in a controlled record. It is not preparing, so it needs no contributor (ACC-6). The caller checks the approver first. */
export const asDuty = (tx: Tx): Tx => ({ ...tx, duty: true });

export function userId(tx: Tx): string {
  if (tx.actor.kind !== 'user') throw new DomainError('this action needs a named person', { kind: 'forbidden' });
  return tx.actor.id;
}

export class UnitOfWork {
  readonly #db: NodePgDatabase;
  constructor(pool: pg.Pool) { this.#db = drizzle(pool); }

  /**
   * Runs one controlled change. Changes run one after another (ADR-014), so rules that read before writing are safe.
   * The database refuses to commit controlled data without an audit entry (AUD-1).
   */
  async run<T>(actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.#db.transaction(async (db) => {
      await db.execute(sql`set local lock_timeout = '10s'`);
      await db.execute(sql`set local idle_in_transaction_session_timeout = '30s'`);
      await db.execute(sql`select pg_advisory_xact_lock(7151001)`);
      return work({
        db, actor,
        async audit(e) {
          await db.insert(auditEntries).values({
            actorId: actor.kind === 'user' ? actor.id : null, actorName: actor.name, action: e.action, objectType: e.objectType,
            objectId: e.objectId, before: e.before ?? null, after: e.after ?? null, reason: e.reason ?? null,
          });
        },
      });
    });
  }

  /** Consistent read-only view. It reads each row only once. */
  async read<T>(work: (db: Db) => Promise<T>): Promise<T> {
    return this.#db.transaction((db) => work(remembering(db)), { accessMode: 'read only', isolationLevel: 'repeatable read' });
  }
}
