import type pg from 'pg';
import { contentHash, type Json } from '../domain/hash.ts';
import { missingDays, type Digest } from '../domain/digest.ts';

/** Storage that keeps every original. `read` returns originals, oldest day first, and reports anything written over them. */
export interface DigestStore {
  put(digest: Digest): Promise<void>;
  read(): Promise<{ digests: Digest[]; problems: string[] }>;
}
type Queryable = Pick<pg.PoolClient, 'query'>;

async function hashEntries(db: Queryable, fromId: string, toId: string) {
  const { rows } = await db.query<Record<string, Json>>(`
    select id::text, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') as at, actor_id::text, actor_name, action, object_type, object_id, before, after, reason
    from kernel.audit_entries where id > $1 and id <= $2 order by audit_entries.id`, [fromId, toId]);
  return { count: rows.length, entriesHash: contentHash(rows) };
}

export class AuditDigest {
  readonly #pool: pg.Pool;
  readonly #store: DigestStore;
  constructor(pool: pg.Pool, store: DigestStore) { this.#pool = pool; this.#store = store; }

  /** Seals every audit entry since the last digest. A failed run can simply be repeated. */
  async seal(day: string): Promise<Digest> {
    const { digests, problems } = await this.#store.read();
    if (problems.length) throw new Error(`existing digests have problems: ${problems.join('; ')}`);
    const previous = digests.at(-1) ?? null;
    if (previous && previous.day >= day) throw new Error(`${day} is already sealed`);
    const client = await this.#pool.connect();
    let digest: Digest;
    try {
      await client.query('begin');
      // Waits for unfinished writers, so no slow transaction can add an entry behind the seal.
      await client.query(`set local lock_timeout = '30s'`);
      await client.query('lock table kernel.audit_entries in share mode');
      const fromId = previous?.toId ?? '0';
      const { rows } = await client.query<{ id: string }>('select greatest(coalesce(max(id), 0), $1::bigint)::text as id from kernel.audit_entries', [fromId]);
      const toId = rows[0]!.id;
      digest = { version: 1, day, fromId, toId, ...(await hashEntries(client, fromId, toId)), previousHash: previous && contentHash(previous) };
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
    await this.#store.put(digest);
    return digest;
  }

  /** Returns readable problems; empty means the sealed history is intact up to `lastDay`. */
  async verify(lastDay: string): Promise<string[]> {
    const { digests, problems } = await this.#store.read();
    problems.push(...missingDays(digests.map((d) => d.day), lastDay).map((d) => `${d}: no digest`));
    let previous: Digest | null = null;
    for (const d of digests) {
      if (d.previousHash !== (previous && contentHash(previous)) || d.fromId !== (previous?.toId ?? '0')) problems.push(`${d.day}: chain broken`);
      const now = await hashEntries(this.#pool, d.fromId, d.toId);
      if (now.count !== d.count || now.entriesHash !== d.entriesHash) problems.push(`${d.day}: sealed entries changed`);
      previous = d;
    }
    return problems;
  }
}
