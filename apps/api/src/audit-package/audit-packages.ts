import { randomUUID } from 'node:crypto';
import { zipSync, type Zippable } from 'fflate';
import { canonicalJson, DomainError, ensure, sha256Of, type Actor, type EvidenceFile, type FileStore, type Json } from '@qms/kernel';
import type { Services } from '../services.ts';
import { gather } from './gather.ts';
import { auditPage, startPage, type Paths } from './page.ts';

/** The whole ZIP file is made in memory, so its size has a limit. */
export const maxPackageBytes = 500 * 1024 * 1024;
/** Safe on every system and never a path. The number in front keeps it unique. */
const safe = (name: string) => name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/[. ]+$/, '').slice(-120);
const utf8 = (text: string) => new TextEncoder().encode(text);

/** Makes the audit package of a released change (ADR-025). It reads through every context, so it belongs to none of them. */
export class AuditPackages {
  readonly #s: Services;
  readonly #store: FileStore | undefined;
  readonly #limit: number;
  #last: Promise<unknown> = Promise.resolve();
  constructor(s: Services, store: FileStore | undefined, limit = maxPackageBytes) { this.#s = s; this.#store = store; this.#limit = limit; }

  /** One at a time, because each needs much memory. */
  make(actor: Actor, changeRequestId: string): Promise<{ id: string }> {
    const result = this.#last.then(() => this.#make(actor, changeRequestId));
    this.#last = result.catch(() => {});
    return result;
  }
  async #make(actor: Actor, changeRequestId: string): Promise<{ id: string }> {
    const s = this.#s, store = this.#needStore(), people = new Map((await s.accounts.list()).map((p) => [p.id, p.name]));
    const g = await s.uow.read(async (db) => { await s.changes.auditPackages.ensureMayMake({ db, actor }); await s.changes.auditPackages.ensureReleased(db, changeRequestId); return gather(s, db, changeRequestId, people); }), at = new Date();
    ensure(g.files.reduce((sum, f) => sum + f.size, 0) <= this.#limit, `the files of this change are larger than ${this.#limit / 1024 / 1024} MB together, which is too much for one audit package`);

    const inside = new Map<string, Uint8Array>(), paths: Paths = { files: new Map(), missing: new Map(), signaturePages: new Map(), pdfs: new Map(), signed: new Map() };
    const add = (path: string, bytes: Uint8Array) => { if (inside.has(path)) throw new Error(`two files are called ${path}`); inside.set(path, bytes); return path; };
    const exact = (name: string, content: Json) => add(`signed/${name}.json`, utf8(canonicalJson(content)));
    for (const p of g.released) {
      paths.signaturePages.set(p.id, add(`signatures/Package ${p.number} signature page.pdf`, (await s.documents.signaturePage({ packageId: p.id })).bytes));
      paths.signed.set(p.id, exact(`Package ${p.number}`, p.manifest));
      for (const e of p.entries) {
        if (!paths.signed.has(e.revisionId)) paths.signed.set(e.revisionId, exact(`${e.key} ${e.label}`, e.content));
        if (e.type === 'documents.document' && e.action === 'release') paths.pdfs.set(`${p.id} ${e.revisionId}`, add(`documents/${e.key} ${e.label}.pdf`, (await s.documents.packagePdf(p.id, e.revisionId)).bytes));
      }
    }
    for (const r of [...g.tests, ...g.reviews]) for (const v of r.versions) paths.signed.set(v.id, exact(`${r.record.key} version ${v.number}`, v.content));
    for (const f of g.files) {
      const read = await this.#evidence(f);
      if (typeof read === 'string') paths.missing.set(f.id, read); else paths.files.set(f.id, add(`files/${f.key} ${safe(f.name)}`, read));
    }

    // The start page shows all other files. The list at the end also covers the start page.
    add('audit-trail.html', utf8(auditPage(g)));
    const listed = () => [...inside].map(([path, bytes]) => ({ path, sha256: sha256Of(bytes), size: bytes.length })).sort((a, b) => (a.path < b.path ? -1 : 1));
    const others = listed(), page = utf8(startPage(g, paths, others, { at, by: actor.name }));
    add('index.html', page);
    add('SHA256SUMS.txt', utf8([{ path: 'index.html', sha256: sha256Of(page) }, ...others].map((f) => `${f.sha256}  ${f.path}\n`).join('')));

    // Text is compressed. Files are stored as they are, because PDFs, pictures and CAD files hardly get smaller.
    const zip = zipSync(Object.fromEntries([...inside].map(([path, bytes]) => [path, [bytes, { level: /\.(html|json|txt)$/.test(path) && !path.startsWith('files/') ? 6 : 0, mtime: at }]])) as Zippable), id = randomUUID();
    // Stored before it is registered. If registration fails, an unused copy remains, but never a record without its file.
    await store.put(id, zip);
    await s.uow.run(actor, (tx) => s.changes.auditPackages.record(tx, { id, changeRequestId, sha256: sha256Of(zip), size: zip.length, files: inside.size, evidenceFileIds: [...paths.files.keys()], closed: g.requests[0].closed !== null }));
    return { id };
  }
  /** The original file, or why it is left out. A blocked file never leaves the system (FIL-3). */
  async #evidence(f: EvidenceFile): Promise<Uint8Array | string> {
    try { return (await this.#s.files.download(f.id)).bytes; } catch (e) { if (e instanceof DomainError) return e.message; throw e; }
  }

  async download(id: string): Promise<{ name: string; bytes: Uint8Array }> {
    const store = this.#needStore(), { row, changeRequest } = await this.#s.uow.read((db) => this.#s.changes.auditPackages.forDownload(db, id)), bytes = await store.get(id);
    if (sha256Of(bytes) !== row.sha256) throw new DomainError('this audit package no longer matches its recorded hash; tell the quality lead', { rule: 'AUD-4' });
    return { name: `Audit package ${changeRequest} ${row.madeAt.toISOString().slice(0, 16).replace('T', ' ').replace(':', '')}.zip`, bytes };
  }
  #needStore(): FileStore { if (!this.#store) throw new DomainError('file storage is not set up on this system'); return this.#store; }
}
