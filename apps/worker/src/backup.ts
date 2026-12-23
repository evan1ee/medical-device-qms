import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GetObjectCommand, ListObjectVersionsCommand, PutObjectCommand, PutObjectRetentionCommand, type S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { auditPackageFiles, draftFiles } from '@qms/change';
import { frozenFiles } from '@qms/documents';
import { AuditDigest, storedFiles, UnitOfWork, type Db, type DigestStore, type FileStore } from '@qms/kernel';
import { dump, load } from './pg-tools.ts';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
type Kept = { id: string; key: string; sha256: string };
/** Every file whose hash the database holds: uploads, signed PDFs and audit packages. */
export const allFiles = async (db: Db): Promise<Kept[]> => [...(await storedFiles(db)), ...(await frozenFiles(db)), ...(await auditPackageFiles(db)), ...(await draftFiles(db))].map(({ id, key, sha256 }) => ({ id, key, sha256 }));

type Manifest = { version: 1; madeAt: string; database: { sha256: string; bytes: number }; files: number; problems: string[] };

type Original = { key: string; version: string };

/** Backups in a bucket with versioning and object lock. Each file is kept once, each database dump every day. */
export class BackupStore {
  readonly #s3: S3Client;
  readonly #bucket: string;
  readonly #days: number;
  constructor(s3: S3Client, bucket: string, days: number) { this.#s3 = s3; this.#bucket = bucket; this.#days = days; }

  #until() { return new Date(Date.now() + this.#days * 86_400_000); }
  async put(key: string, bytes: Uint8Array): Promise<void> {
    await this.#s3.send(new PutObjectCommand({ Bucket: this.#bucket, Key: key, Body: bytes, IfNoneMatch: '*', ObjectLockMode: 'COMPLIANCE', ObjectLockRetainUntilDate: this.#until() }));
  }
  /** The newest backup needs the file too, so its lock starts again. */
  async lockAgain({ key, version }: Original): Promise<void> {
    await this.#s3.send(new PutObjectRetentionCommand({ Bucket: this.#bucket, Key: key, VersionId: version, Retention: { Mode: 'COMPLIANCE', RetainUntilDate: this.#until() } }));
  }
  async get({ key, version }: Original): Promise<Uint8Array> { return (await this.#s3.send(new GetObjectCommand({ Bucket: this.#bucket, Key: key, VersionId: version }))).Body!.transformToByteArray(); }
  /** The first version of each object. Object lock protects versions, not names: a newer version or delete marker can hide the original, but not remove it. */
  async originals(prefix: string): Promise<Map<string, Original>> {
    const found = new Map<string, Original>();
    let key: string | undefined, version: string | undefined;
    do {
      const page = await this.#s3.send(new ListObjectVersionsCommand({ Bucket: this.#bucket, Prefix: prefix, KeyMarker: key, VersionIdMarker: version }));
      for (const v of page.Versions ?? []) found.set(v.Key!, { key: v.Key!, version: v.VersionId! }); // Newest first, so the last one seen is the original.
      key = page.IsTruncated ? page.NextKeyMarker : undefined;
      version = page.IsTruncated ? page.NextVersionIdMarker : undefined;
    } while (key);
    return found;
  }
}

/** Runs `work` on all, a few at a time. */
async function each<T>(all: T[], work: (one: T) => Promise<void>): Promise<void> {
  const left = [...all];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let one = left.shift(); one !== undefined; one = left.shift()) await work(one); }));
}
async function inFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'qms-backup-'));
  try { return await work(folder); } finally { await rm(folder, { recursive: true, force: true }); }
}

/**
 * BKP-1: the dump first, then every file. Files are stored before the database names them and never change,
 * so the files always include all that the dump names.
 */
export async function backUp({ address, pool, files, store, now = new Date() }: { address: string; pool: pg.Pool; files: Pick<FileStore, 'get'>; store: BackupStore; now?: Date }): Promise<{ name: string; files: number; added: number; problems: string[] }> {
  const { rows } = await pool.query<{ name: string }>(`select nspname as name from pg_namespace where exists (select 1 from aclexplode(nspacl) a where a.grantee = 'qms_backup'::regrole) order by 1`);
  if (!rows.some((r) => r.name === 'kernel')) throw new Error('the backup account cannot read the database. Run the migration program once');
  return inFolder(async (folder) => {
    const path = join(folder, 'database.dump');
    await dump(address, rows.map((r) => r.name), path);
    const kept = await new UnitOfWork(pool).read(allFiles), there = await store.originals('files/'), problems: string[] = [];
    let added = 0;
    await each(kept, async (file) => {
      const key = `files/${file.id}`, copy = there.get(key);
      try {
        if (copy) return await store.lockAgain(copy);
        const bytes = await files.get(file.id);
        if (sha256(bytes) !== file.sha256) { problems.push(`${file.key}: the file no longer matches its recorded hash, so it was not backed up`); return; }
        await store.put(key, bytes);
        added++;
      } catch (error) { problems.push(`${file.key}: ${reason(error)}`); }
    });
    const bytes = await readFile(path), name = now.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(':', '-');
    const manifest: Manifest = { version: 1, madeAt: now.toISOString(), database: { sha256: sha256(bytes), bytes: bytes.length }, files: kept.length, problems: problems.sort() };
    await store.put(`backups/${name}/database.dump`, bytes);
    await store.put(`backups/${name}/manifest.json`, Buffer.from(JSON.stringify(manifest, null, 2))); // Last, so a backup without it is known to be incomplete.
    return { name, files: kept.length, added, problems };
  });
}

/** Names of complete backups, oldest first. */
export const backups = async (store: BackupStore) => [...(await store.originals('backups/')).keys()].flatMap((k) => /^backups\/([^/]+)\/manifest\.json$/.exec(k)?.[1] ?? []).sort();

/**
 * BKP-2: restores into an empty database and says what does not match. `name` is a backup, or the newest one.
 * `files` may be a new store or the original one: files that are already there are compared, not replaced.
 */
export async function restore({ address, files, store, name, digests }: { address: string; files: FileStore; store: BackupStore; name?: string | undefined; digests?: DigestStore | undefined }): Promise<{ name: string; files: number; problems: string[]; lostDays: string[] }> {
  const all = await backups(store), chosen = name ?? all.at(-1);
  if (!chosen || !all.includes(chosen)) throw new Error(all.length ? `there is no backup ${chosen}. Use one of: ${all.join(', ')}` : 'there is no complete backup');
  const pool = new pg.Pool({ connectionString: address });
  try {
    if ((await pool.query(`select 1 from pg_namespace where nspname in ('kernel', 'drizzle')`)).rowCount) throw new Error('the database is not empty. Restore only into a new one');
    const originals = new Map([...(await store.originals(`backups/${chosen}/`)), ...(await store.originals('files/'))]);
    const copy = (key: string) => { const o = originals.get(key); if (!o) throw new Error(`the backup has no ${key}`); return store.get(o); };
    const manifest = JSON.parse(Buffer.from(await copy(`backups/${chosen}/manifest.json`)).toString()) as Manifest, bytes = await copy(`backups/${chosen}/database.dump`);
    if (sha256(bytes) !== manifest.database.sha256) throw new Error(`the database dump of ${chosen} does not match its hash. Use an earlier backup`);
    // The dump grants rights to these roles but doesn't create them.
    for (const role of ['qms_app', 'qms_sealer', 'qms_backup']) if (!(await pool.query('select 1 from pg_roles where rolname = $1', [role])).rowCount) await pool.query(`create role ${role} nologin`);
    await inFolder(async (folder) => { const path = join(folder, 'database.dump'); await writeFile(path, bytes, { mode: 0o600 }); await load(address, path); });
    const uow = new UnitOfWork(pool), kept = await uow.read(allFiles), problems: string[] = [];
    await each(kept, async (file) => {
      try {
        let stored = await files.get(file.id).catch(() => null);
        if (!stored) { await files.put(file.id, await copy(`files/${file.id}`)); stored = await files.get(file.id); }
        if (sha256(stored) !== file.sha256) problems.push(`${file.key}: the file does not match its recorded hash`);
      } catch (error) { problems.push(`${file.key}: ${reason(error)}`); }
    });
    let lostDays: string[] = [];
    if (digests) { const seal = await new AuditDigest(pool, digests).verifyRestored(manifest.madeAt.slice(0, 10)); problems.push(...seal.problems.map((p) => `audit trail, ${p}`)); lostDays = seal.lost; }
    await uow.run({ kind: 'system', name: 'Restore' }, (tx) => tx.audit({ action: 'restored from a backup', objectType: 'backup', objectId: chosen, after: { databaseSha256: manifest.database.sha256, files: kept.length, problems, lostDays } }));
    return { name: chosen, files: kept.length, problems, lostDays };
  } finally { await pool.end(); }
}
