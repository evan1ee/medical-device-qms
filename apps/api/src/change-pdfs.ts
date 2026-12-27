import { randomUUID } from 'node:crypto';
import type { DraftKind } from '@qms/change';
import { recordPage, type PdfPrinter, type RecordPart } from '@qms/documents';
import { contentHash, DomainError, ensure, isTestInstallation, sha256Of, type Actor, type Db, type FileStore, type Json, type Tx } from '@qms/kernel';
import { fieldName, pathNames, typeName } from './audit-package/labels.ts';
import type { Services } from './services.ts';

export const pdfNames: Record<DraftKind, string> = { change_record: 'Change record', assessment: 'Assessment of activities', design_control: 'Design control summary' };
const stateNames = { required: 'Required', not_applicable: 'Not applicable', pending: 'Pending assessment', person: 'Requires human decision' } as const;
const day = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const words = (v: string) => v.replaceAll('_', ' ');
type Source = { key: string; label: string; hash: string };
type Made = { id: string; number: number; again: boolean };

/**
 * Draft PDFs of a change (ADR-028). They are made from the records as they are, name every revision they show, and are never
 * signed: people approve the records. A new one gets the next number, so nothing is overwritten.
 */
export class ChangePdfs {
  readonly #s: Services;
  readonly #store: FileStore | undefined;
  readonly #printer: PdfPrinter | undefined;
  constructor(s: Services, store: FileStore | undefined, printer: PdfPrinter | undefined) { this.#s = s; this.#store = store; this.#printer = printer; }

  /** `finish` registers it, in the transaction of the caller. Unchanged records give the PDF that already exists. */
  async make(changeRequestId: string, kind: DraftKind, maker: Actor, finish: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>): Promise<Made> {
    const { uow, changes, accounts } = this.#s, people = new Map((await accounts.list()).map((p) => [p.id, p.name]));
    const g = await uow.read(async (db) => { await changes.draftDocuments.ensureMayMake({ db, actor: maker }); return { ...(await this.#gather(db, changeRequestId, kind, people)), ...(await changes.draftDocuments.next(db, changeRequestId, kind)), test: await isTestInstallation(db), company: await this.#s.regulatory.company(db) }; });
    const sourceHash = contentHash({ parts: g.parts, sources: g.sources } as unknown as Json);
    if (g.last?.sourceHash === sourceHash) { const { id, number } = g.last; return finish(async () => ({ id, number, again: true })); }
    ensure(this.#printer, 'making PDFs is not set up on this system'); ensure(this.#store, 'file storage is not set up on this system');
    const bytes = await this.#printer.print(recordPage({ key: g.key, title: g.title, name: pdfNames[kind], version: g.number, made: `${day(new Date())}, for ${maker.name}`, sourceHash, company: g.company ? `${g.company.name}\n${g.company.address}` : '', test: g.test, parts: g.parts })), id = randomUUID();
    await this.#store.put(id, bytes); // Stored first: if registration fails, an unused file remains, but never an entry without its file.
    return finish(async (tx) => {
      ensure((await changes.draftDocuments.next(tx.db, changeRequestId, kind)).number === g.number, 'another PDF of this change was made at the same time; try again');
      await changes.draftDocuments.add(tx, { id, changeRequestId, kind, number: g.number, sha256: sha256Of(bytes), size: bytes.length, sourceHash, sources: g.sources });
      return { id, number: g.number, again: false };
    });
  }
  async open(id: string): Promise<{ name: string; bytes: Uint8Array }> {
    const { row, key } = await this.#s.uow.read(async (db) => { const row = await this.#s.changes.draftDocuments.one(db, id); return { row, key: (await this.#s.changes.view(db, row.changeRequestId)).key }; });
    ensure(this.#store, 'file storage is not set up on this system');
    const bytes = await this.#store.get(id);
    if (sha256Of(bytes) !== row.sha256) throw new DomainError('this PDF no longer matches its recorded hash; tell the quality lead', { rule: 'AUD-4' });
    return { name: `${key}-${row.kind}-draft-${row.number}.pdf`, bytes };
  }

  async #gather(db: Db, id: string, kind: DraftKind, people: Map<string, string>): Promise<{ key: string; title: string; parts: RecordPart[]; sources: Source[] }> {
    const { changes } = this.#s, r = await changes.view(db, id), assessment = await changes.assessments.view(db, id), sources: Source[] = [{ key: r.key, label: '', hash: r.hash }];
    const activities = (assessment.confirmed?.current ? assessment.confirmed.activities : assessment.activities), state = !assessment.applies && !assessment.confirmed ? 'No released procedure says which activities a change needs, so none were worked out.' : assessment.confirmed?.current ? `Confirmed by ${assessment.confirmed.byName} on ${day(assessment.confirmed.at)}.` : 'Not confirmed by a person yet.';
    const affected: RecordPart = { heading: 'Affected records', columns: [{ title: 'Record', width: 22 }, { title: 'Now', width: 8 }, { title: 'Next', width: 8 }, { title: 'What changes, or why to check it', width: 62 }], whenEmpty: 'None named yet.', rows: r.affected.map((a) => [`${a.key} (${typeName(a.type)})`, a.label, a.nextLabel ?? '–', a.changes ? a.note : `To check: ${a.note}`]) };
    for (const a of r.affected) sources.push({ key: a.key, label: a.label, hash: (await this.#s.items.revision(db, a.revisionId)).contentHash });
    const procedures = assessment.confirmed?.current ? assessment.confirmed.procedures : assessment.procedures;
    for (const p of procedures) sources.push({ key: p.key, label: p.label, hash: (await this.#s.items.revision(db, p.revisionId)).contentHash });
    const drawn = (wide: boolean): RecordPart => ({ heading: 'Activities', intro: state, wide, whenEmpty: 'None.', columns: [{ title: 'Activity', width: 18 }, { title: 'Applies', width: 12 }, { title: 'Why', width: 27 }, { title: 'Source', width: 13 }, { title: 'Role and approvals', width: 13 }, { title: 'Evidence and completion', width: 17 }],
      rows: activities.map((a) => [a.title, stateNames[a.state], [a.justification, a.decision ? `Decided by ${a.decision.name}: ${a.decision.reason}` : ''].filter(Boolean).join('\n'), `${a.source.number} rev. ${a.source.revision}, section ${a.source.section}`, [a.role, a.approvals].filter(Boolean).join('\n'), `${a.evidence}\n${a.completion}`]) });
    const parts: RecordPart[] = [];
    if (kind === 'change_record') {
      const answers = [[r.questions.settings, r.answers.settings], [r.questions.administrative, r.answers.administrative], ...r.questions.major.map((q, i) => [q, r.answers.major[i]!] as const)] as const;
      parts.push({ heading: 'Change Request', details: [
        ['Number', r.key], ['Status', words(r.status)], ['Requested by', r.submittedBy ? people.get(r.submittedBy) ?? 'Unknown' : 'Not submitted by a person yet'], ...(r.preparedByName ? [['Prepared by', r.preparedByName] as [string, string]] : []), ['Date', day(r.submittedAt)],
        ['Planned completion', r.plannedOn ?? 'Not set'], ['Responsible', r.responsibleId ? people.get(r.responsibleId) ?? 'Unknown' : 'Not set'], ['What should change', r.description], ['Why', r.reason], ['NCR, CAPA or complaint', r.origin || 'None']] }, affected,
      { heading: 'Classification', intro: `Lowest path from these answers: ${pathNames[r.minimumPath]}. ${r.path ? `Path decided at triage: ${pathNames[r.path]}.` : 'Triage has not decided yet.'}${r.answersReason ? `\n${r.answersReason}` : ''}`, columns: [{ title: 'Question', width: 80 }, { title: 'Answer', width: 20 }], rows: answers.map(([q, a]) => [q, words(a)]), whenEmpty: 'None.' },
      { heading: 'Procedures', columns: [{ title: 'Number', width: 20 }, { title: 'Title', width: 65 }, { title: 'Revision', width: 15 }], rows: procedures.map((p) => [p.number, p.title, p.label]), whenEmpty: 'None in force.' }, drawn(true));
      const plan = await changes.plans.view(db, id);
      if (plan) { sources.push({ key: plan.item.key, label: plan.revision.label, hash: plan.revision.contentHash }); parts.push({ heading: 'Change Plan', details: [['Number', `${plan.item.key}, revision ${plan.revision.label}, ${words(plan.revision.status)}`], ['What will change', plan.content.goal || 'Not written yet'], ['Effect on risk', plan.content.risk || 'Not written yet'], ['Tests', plan.content.tests || 'Not written yet']] },
        { heading: 'Decisions about records', columns: [{ title: 'Record', width: 20 }, { title: 'Decision', width: 15 }, { title: 'Explanation', width: 65 }], rows: plan.rows.map((x) => [x.key, x.decided ? (x.decided.changes ? 'Changes' : 'Stays') : 'Open', x.decided?.note ?? x.because.join('; ')]), whenEmpty: 'None.' }); }
      parts.push({ heading: 'Triage and packages', columns: [{ title: 'What', width: 45 }, { title: 'State', width: 55 }], whenEmpty: 'None yet.', rows: [...r.decisions.map((d) => [`Triage, ${day(d.decidedAt)}`, `${words(d.decision)}${d.safetyCase ? `, urgent (safety case ${d.safetyCase})` : ''} by ${people.get(d.decidedBy) ?? 'Unknown'}${d.reason ? `: ${d.reason}` : ''}`]), ...r.packages.map((p) => [`Package ${p.number}: ${p.title}`, words(p.status)])] });
    } else if (kind === 'assessment') {
      parts.push(affected, drawn(true),
        { heading: 'Questions of the procedures', columns: [{ title: 'Procedure', width: 15 }, { title: 'Question', width: 45 }, { title: 'Answer', width: 40 }], whenEmpty: 'None.', rows: assessment.procedures.flatMap((p) => p.questions.map((q) => [p.number, q.text, q.answer ? `${words(q.answer.answer)}, by ${q.answer.name}${q.answer.by === 'agent' ? ' (suggested by an agent)' : ''}${q.answer.reason ? `: ${q.answer.reason}` : ''}` : 'Not answered'])) },
        { heading: 'Records next to the change', columns: [{ title: 'Record', width: 30 }, { title: 'Connection', width: 70 }], whenEmpty: 'None.', rows: assessment.next.map((n) => [`${n.key} (${typeName(n.type)})`, n.because]) },
        { heading: 'Outcomes', columns: [{ title: 'Activity', width: 25 }, { title: 'Outcome', width: 45 }, { title: 'Records', width: 15 }, { title: 'By', width: 15 }], whenEmpty: 'None yet.', rows: (assessment.confirmed?.outcomes ?? []).map((o) => [assessment.confirmed!.activities.find((a) => a.id === o.activity)?.title ?? '', o.text, o.evidence.join(', '), `${o.byName}, ${day(o.at)}`]) });
    } else {
      parts.push({ heading: 'What this shows', text: 'The drafts of this change next to what is released now. Results of tests are not repeated here; they stay in the signed test records.' });
      for (const d of r.drafts) {
        const h = await this.#s.items.history(db, d.itemId), open = h.revisions.find((x) => ['draft', 'in_review'].includes(x.status)) ?? h.revisions[0]!, old = h.revisions.find((x) => x.status === 'released' && x.id !== open.id), now = await this.#named(db, open.content), was = old ? await this.#named(db, old.content) : {};
        sources.push({ key: h.item.key, label: open.label, hash: open.contentHash });
        parts.push({ heading: `${typeName(h.item.type)} ${h.item.key}, revision ${open.label} (${words(open.status)})`, whenEmpty: 'Empty.', columns: [{ title: 'Field', width: 20 }, { title: old ? `Released, revision ${old.label}` : 'Released', width: 40 }, { title: `Draft, revision ${open.label}`, width: 40 }], rows: Object.keys(now).map((f) => [fieldName(f), was[f] ?? (old ? '' : 'New record'), now[f]!]) });
      }
      if (!r.drafts.length) parts.push({ heading: 'Drafts', text: 'This change has no draft yet.' });
      for (const a of await this.#s.assignments.ofChange(db, id)) { const open = a.prepared.filter((p) => !p.decision && p.replacedBy === null); if (open.length) parts.push({ heading: `Prepared by an agent in ${a.key}, not accepted by a person`, whenEmpty: '', columns: [{ title: 'Prepared record', width: 25 }, { title: 'Content', width: 75 }], rows: open.map((p) => [`${p.number}. ${p.name}${p.target ? `, changes ${p.target.key}` : ''}`, Object.entries(p.content).filter(([, v]) => v).map(([f, v]) => `${fieldName(f)}: ${v}`).join('\n')]) }); }
    }
    return { key: r.key, title: r.title, parts, sources };
  }
  /** Numbers of records instead of their identifiers. */
  async #named(db: Db, content: Json): Promise<Record<string, string>> {
    const show = async (v: Json): Promise<string> => {
      if (v === null) return '–'; if (typeof v !== 'object') { const s = String(v); if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(s)) return s; try { return (await this.#s.items.item(db, s)).key; } catch { return 'a file or person'; } }
      if (Array.isArray(v)) { const all = []; for (const x of v) all.push(await show(x)); return all.join('\n'); }
      const all = []; for (const [k, x] of Object.entries(v)) all.push(`${fieldName(k)}: ${await show(x as Json)}`); return all.join(', ');
    };
    const all: Record<string, string> = {}; for (const [f, v] of Object.entries(content as Record<string, Json>)) all[f] = await show(v);
    return all;
  }
}
