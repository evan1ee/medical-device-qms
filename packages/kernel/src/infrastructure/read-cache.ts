import type { Db } from './unit-of-work.ts';

const caches = new WeakMap<Db, Map<string, Promise<unknown>>>();
const refuse = (): never => { throw new Error('this view of the database only reads'); };

/**
 * A view of the database for work that changes nothing, such as showing a page or checking a release: what it has read once,
 * it does not read again. It refuses to write, so nothing it remembers can get out of date. Use it only while nothing else
 * writes on the same connection.
 */
export function remembering(db: Db): Db {
  if (caches.has(db)) return db;
  const view: Db = { select: db.select.bind(db), selectDistinct: db.selectDistinct.bind(db), execute: db.execute.bind(db), insert: refuse, update: refuse, delete: refuse };
  caches.set(view, new Map());
  return view;
}

/** Whether this is a view, on which reading ahead is worth it. */
export const remembers = (db: Db): boolean => caches.has(db);

/** Loads once per view. On the database itself it loads every time. */
export function once<T>(db: Db, key: string, load: () => Promise<T>): Promise<T> {
  const cache = caches.get(db);
  if (!cache) return load();
  let value = cache.get(key) as Promise<T> | undefined;
  if (!value) cache.set(key, (value = load()));
  return value;
}

/**
 * The rows that belong to each of these ids, read with one query. A view reads only the ids it has not read before,
 * so asking for many at the start saves asking for them one by one later.
 */
export async function rowsBy<R>(db: Db, space: string, ids: readonly string[], load: (ids: string[]) => PromiseLike<R[]>, idOf: (row: R) => string): Promise<Map<string, R[]>> {
  const cache = caches.get(db), wanted = [...new Set(ids)], missing = cache ? wanted.filter((id) => !cache.has(`${space} ${id}`)) : wanted;
  const read = new Map<string, R[]>(missing.map((id) => [id, []]));
  if (missing.length) for (const row of await load(missing)) read.get(idOf(row))!.push(row);
  if (!cache) return read;
  for (const [id, rows] of read) cache.set(`${space} ${id}`, Promise.resolve(rows));
  const result = new Map<string, R[]>();
  for (const id of wanted) result.set(id, (await cache.get(`${space} ${id}`)) as R[]);
  return result;
}
