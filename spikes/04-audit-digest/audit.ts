// Spike 4: add-only audit table and daily chained digest in write-protected storage.
import { GetObjectCommand, ListObjectVersionsCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type pg from 'pg';
import { contentHash } from '../lib/hash.ts';

export const schema = `
  create table audit_entries (
    id bigint generated always as identity primary key, at timestamptz not null default clock_timestamp(),
    actor text not null, action text not null, detail jsonb not null);
  create table items (id text primary key, statement text not null);
  create role qms_app login; create role qms_sealer login;
  grant select, insert, update on items to qms_app;
  grant select, insert on audit_entries to qms_app;
  grant select, maintain on audit_entries to qms_sealer; -- "maintain" allows the lock used below; new in PostgreSQL 17
`;
const BUCKET = 'digests';
type Digest = { day: string; fromId: string; toId: string; count: number; entries: string; previous: string | null };

export async function audited(db: pg.Pool, actor: string, id: string, statement: string, before?: () => Promise<void>) {
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('insert into items values ($1,$2) on conflict (id) do update set statement=excluded.statement', [id, statement]);
    await c.query('insert into audit_entries (actor, action, detail) values ($1,$2,$3)', [actor, 'item changed', { id, statement }]);
    await before?.();
    await c.query('commit');
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}

const rowsHash = async (q: pg.Pool | pg.PoolClient, fromId: string, toId: string) => {
  const { rows } = await q.query(`select id::text, to_char(at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') at, actor, action, detail
    from audit_entries where id>$1 and id<=$2 order by audit_entries.id`, [fromId, toId]);
  return { count: rows.length, entries: contentHash(rows) };
};
const read = async (s3: S3Client, key: string, version?: string): Promise<Digest> =>
  JSON.parse(await (await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, VersionId: version }))).Body!.transformToString());

async function originals(s3: S3Client) {
  // Object lock protects versions, not names: a newer version or delete marker can still be added on top.
  const problems: string[] = [], first = new Map<string, string>();
  let KeyMarker: string | undefined, VersionIdMarker: string | undefined;
  do {
    const page = await s3.send(new ListObjectVersionsCommand({ Bucket: BUCKET, KeyMarker, VersionIdMarker }));
    for (const m of page.DeleteMarkers ?? []) problems.push(`${m.Key}: delete marker added`);
    for (const v of page.Versions ?? []) { // Newest first for each key, so the last one kept is the original.
      if (first.has(v.Key!)) problems.push(`${v.Key}: written more than once`);
      first.set(v.Key!, v.VersionId!);
    }
    KeyMarker = page.IsTruncated ? page.NextKeyMarker : undefined; VersionIdMarker = page.NextVersionIdMarker;
  } while (KeyMarker);
  return { problems, keys: [...first].sort(([a], [b]) => a.localeCompare(b)) };
}

export async function seal(sealer: pg.Pool, s3: S3Client, day: string, retainUntil: Date) {
  const last = (await originals(s3)).keys.at(-1);
  const previous = last ? await read(s3, ...last) : null;
  if (previous && previous.day >= day) throw new Error('day already sealed');
  const c = await sealer.connect();
  try {
    await c.query('begin');
    // Wait for unfinished writers. Otherwise a slow transaction could commit an entry behind the seal.
    await c.query(`set local lock_timeout = '10s'`);
    await c.query('lock table audit_entries in share mode');
    const fromId = previous?.toId ?? '0';
    const { rows: [{ to }] } = await c.query('select coalesce(max(id),0)::text as to from audit_entries');
    const toId = BigInt(to) > BigInt(fromId) ? to : fromId;
    const digest: Digest = { day, fromId, toId, ...(await rowsHash(c, fromId, toId)), previous: previous && contentHash(previous) };
    await c.query('commit'); // Release the lock before the slower upload. A failed upload is simply retried.
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: `${day}.json`, Body: JSON.stringify(digest), IfNoneMatch: '*',
      ObjectLockMode: 'COMPLIANCE', ObjectLockRetainUntilDate: retainUntil }));
    return digest;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}

export async function verify(db: pg.Pool, s3: S3Client, firstDay: string, lastDay: string) {
  const { problems, keys } = await originals(s3);
  const digests = await Promise.all(keys.map(([k, v]) => read(s3, k, v)));
  const have = new Set(digests.map((d) => d.day));
  for (let t = Date.parse(firstDay); t <= Date.parse(lastDay); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (!have.has(day)) problems.push(`${day}: no digest`);
  }
  let prev: Digest | null = null;
  for (const d of digests) {
    if (d.previous !== (prev && contentHash(prev)) || d.fromId !== (prev?.toId ?? '0')) problems.push(`${d.day}: chain broken`);
    const now = await rowsHash(db, d.fromId, d.toId);
    if (now.count !== d.count || now.entries !== d.entries) problems.push(`${d.day}: entries changed`);
    prev = d;
  }
  return problems;
}
