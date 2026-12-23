import type { Fields, PreparedKind } from '@qms/ai-work';
import { ensure, found, type Content, type ControlledContent, type Db, type Tx } from '@qms/kernel';
import type { Services } from '../services.ts';
import { currentFor, lineText } from './library.ts';

type At = { changeRequestId: string | null; productItemId: string; targetItemId: string | null };
const text = (c: Fields, field: string) => (c[field] ?? '').trim();
const isKey = (s: string) => /^[A-Z]{1,5}-\d+$/.test(s);

/**
 * What an agent can prepare. Acceptance writes through the same use cases as typed content, as the person who accepts it.
 * A record that was released is only touched through an accepted change (CHG-1, CHG-11).
 */
export function preparedKinds(s: Services): PreparedKind[] {
  const { items, changes, design, product, verification } = s;
  const itemOf = async (db: Db, key: string, type: string, name: string) => { ensure(isKey(key), `"${key}" is not the number of a ${name}`); const item = await items.byKey(db, key); ensure(item.type === type, `${key} is not a ${name}`); return item.id; };
  const optionalPart = async (db: Db, c: Fields, field: string) => (text(c, field) ? itemOf(db, text(c, field), 'product.part', 'part') : null);
  const keyOf = async (db: Db, id: string | null) => (id ? (await items.item(db, id)).key : null);
  const waiting = async (db: Db, changeRequestId: string | null): Promise<string | null> => {
    if (!changeRequestId) return 'there is no Change Request yet, so nothing can be written';
    const r = await changes.view(db, changeRequestId);
    return r.status !== 'accepted' ? `${r.key} must first be accepted at triage` : r.released ? `${r.key} was already released` : null;
  };

  /** A kind whose content is one controlled record. `toFields` shows the record, and `toContent` turns accepted fields into a full record. */
  const record = <C extends Content>(kind: string, name: string, content: ControlledContent<C>, toFields: (db: Db, c: C) => Promise<Fields>, toContent: (db: Db, f: Fields, at: At, before: C | undefined) => Promise<C>): PreparedKind => ({
    kind, name,
    async look(db, at) {
      let blocked = await waiting(db, at.changeRequestId), now: Fields | undefined;
      if (at.targetItemId) {
        const item = await items.item(db, at.targetItemId), open = await items.open(db, item.id), released = await items.released(db, item.id), current = await currentFor(s, db, item.id, at.changeRequestId), holder = await changes.holderOf(db, item.id);
        ensure(item.type === content.type, `${item.key} is not a ${name.toLowerCase()}`);
        now = current && (await toFields(db, await content.load(db, current.id)));
        if (!current) blocked ??= `${item.key} was withdrawn`;
        else if (released && open && holder?.id !== at.changeRequestId) blocked ??= `${item.key} already has a draft${holder ? ` for ${holder.key}` : ''}`;
        else if (current.status === 'in_review') blocked ??= `${item.key} is in review`;
      }
      return { now, blocked };
    },
    async write(tx, at, fields, reason) {
      if (!at.targetItemId) return { ...(({ itemId, revisionId }) => ({ itemId, revisionId }))(await content.create(tx, await toContent(tx.db, fields, at, undefined))), recordId: null };
      const itemId = at.targetItemId, now = found(await currentFor(s, tx.db, itemId, at.changeRequestId), 'record'), revisionId = now.status === 'released' ? await changes.openDraft(tx, at.changeRequestId!, itemId) : now.id, draft = await items.revision(tx.db, revisionId), before = await content.load(tx.db, revisionId);
      await content.edit(tx, revisionId, await toContent(tx.db, fields, at, before), draft.contentHash, reason);
      return { itemId, revisionId, recordId: null };
    },
  });
  const protocol = (purpose: 'verification' | 'validation') => record(`${purpose}_protocol`, purpose === 'verification' ? 'Verification protocol' : 'Validation protocol', verification.protocols,
    async (_db, p) => ({ title: p.title, method: p.method, sampleSize: p.sampleSize === null ? null : String(p.sampleSize), sampleRationale: p.sampleRationale }),
    async (_db, f, at, before) => {
      const size = text(f, 'sampleSize'); ensure(!size || (/^\d{1,3}$/.test(size) && Number(size) >= 1 && Number(size) <= 500), 'the number of samples must be a whole number from 1 to 500'); ensure(!before || before.purpose === purpose, `that protocol is not for ${purpose}`); ensure(text(f, 'title'), 'the title is missing');
      return { productItemId: before?.productItemId ?? at.productItemId, title: text(f, 'title'), purpose, method: text(f, 'method'), sampleSize: size ? Number(size) : null, sampleRationale: text(f, 'sampleRationale') };
    });

  return [
    record('design_input', 'Design input', design.inputs, async (_db, { productItemId: _, ...f }) => f, async (_db, f, at, before) => {
      const limit = (n: string) => { const v = text(f, n); ensure(!v || /^-?\d{1,12}(\.\d{1,9})?$/.test(v), 'write a limit as a number such as 25.5'); return v || null; }; ensure(text(f, 'statement'), 'the statement is missing');
      return { productItemId: before?.productItemId ?? at.productItemId, statement: text(f, 'statement'), otherSource: text(f, 'otherSource'), acceptanceCriterion: text(f, 'acceptanceCriterion'), lowerLimit: limit('lowerLimit'), upperLimit: limit('upperLimit'), unit: text(f, 'unit') };
    }),
    record('design_output', 'Design output', design.outputs, async (db, o) => ({ part: await keyOf(db, o.partItemId), title: o.title, documentNumber: o.documentNumber, documentRevision: o.documentRevision, documentLocation: o.documentLocation }), async (db, f, at, before) => {
      const documentNumber = text(f, 'documentNumber'), documentRevision = text(f, 'documentRevision'); ensure(text(f, 'title'), 'the title is missing');
      // The file shows the earlier revision of the drawing, so it does not belong to a new one. A person adds the new file.
      const same = before && before.documentNumber === documentNumber && before.documentRevision === documentRevision;
      return { productItemId: before?.productItemId ?? at.productItemId, partItemId: await optionalPart(db, f, 'part'), title: text(f, 'title'), documentNumber, documentRevision, documentLocation: text(f, 'documentLocation'), drawing: same ? before.drawing ?? null : null };
    }),
    record('bom', 'BOM', product.boms, async (db, b) => { const lines = []; for (const l of b.lines) lines.push(lineText((await keyOf(db, l.partItemId))!, l)); return { assembly: await keyOf(db, b.assemblyItemId), name: b.name, lines: lines.join('\n') }; }, async (db, f, at, before) => {
      const lines = []; ensure(text(f, 'name'), 'the name is missing');
      for (const [i, line] of text(f, 'lines').split('\n').filter((l) => l.trim()).entries()) {
        const [part = '', quantity = '', unit = '', ...note] = line.split('|').map((x) => x.trim()); ensure(/^\d{1,9}(\.\d{1,6})?$/.test(quantity), `line ${i + 1}: write "part number | quantity | unit | note"`);
        lines.push({ partItemId: await itemOf(db, part, 'product.part', 'part'), quantity, unit, note: note.join(' | ') });
      }
      return { productItemId: before?.productItemId ?? at.productItemId, assemblyItemId: await optionalPart(db, f, 'assembly'), name: text(f, 'name'), lines };
    }),
    protocol('verification'), protocol('validation'),
    record('design_transfer', 'Design transfer', design.transfers, async (db, { productItemId: _, partItemId, ...t }) => ({ part: await keyOf(db, partItemId), ...t }), async (db, f, at, before) => {
      ensure(text(f, 'title'), 'the title is missing');
      return { productItemId: before?.productItemId ?? at.productItemId, partItemId: await optionalPart(db, f, 'part'), title: text(f, 'title'), manufacturingDocuments: text(f, 'manufacturingDocuments'), workInstructions: text(f, 'workInstructions'), inspection: text(f, 'inspection'), readiness: text(f, 'readiness') };
    }),
    { // The Change Plan. The records it decides on come one by one, as impacts.
      kind: 'change_plan', name: 'Change Plan',
      async look(db, at) {
        const plan = at.changeRequestId ? await changes.plans.find(db, at.changeRequestId) : null, shown = plan?.draft ?? plan?.released, now = shown && (await changes.plans.content.load(db, shown.id));
        return { now: now ? { goal: now.goal, risk: now.risk, tests: now.tests } : undefined, blocked: (await waiting(db, at.changeRequestId)) ?? (plan && plan.draft?.status !== 'draft' ? `${plan.item.key} is not a draft` : null) };
      },
      async write(tx, at, f, reason) {
        const id = at.changeRequestId!; if (!(await changes.plans.find(tx.db, id))) await changes.startPlan(tx, id);
        return { ...(await changes.plans.editText(tx, id, { goal: text(f, 'goal'), risk: text(f, 'risk'), tests: text(f, 'tests') }, reason)), recordId: null };
      },
    },
    { // One record that the change also affects. An agent can only say that it may change.
      kind: 'impact', name: 'Affected record',
      async look(db, at) {
        const plan = at.changeRequestId ? await changes.plans.find(db, at.changeRequestId) : null, shown = plan?.draft ?? plan?.released, impact = shown && (await changes.plans.content.load(db, shown.id)).impacts.find((i) => i.itemId === at.targetItemId);
        return { now: impact && { decision: impact.changes ? 'changes' : 'stays', note: impact.note }, blocked: (await waiting(db, at.changeRequestId)) ?? (!plan ? 'start the Change Plan first' : plan.draft?.status !== 'draft' ? `${plan.item.key} is not a draft` : null) };
      },
      async write(tx, at, f, reason) {
        ensure(f.decision === 'changes' || f.decision === 'stays', 'decide whether the record changes'); ensure(text(f, 'note'), 'say what will change, or why the record is not affected');
        return { ...(await changes.plans.decideOn(tx, at.changeRequestId!, { itemId: at.targetItemId!, changes: f.decision === 'changes', note: text(f, 'note') }, reason)), recordId: null };
      },
    },
    { // The package for a design review. Participants, date, decisions and actions come from the people who hold it.
      kind: 'design_review', name: 'Design review package',
      async look(db, at) { return { now: undefined, blocked: await waiting(db, at.changeRequestId) }; },
      async write(tx: Tx, at, f) {
        const reviewedRevisionIds = []; ensure(text(f, 'title'), 'the title is missing');
        for (const key of text(f, 'records').split(/[\s,]+/).filter(Boolean)) { ensure(isKey(key), `"${key}" is not a record number`); const item = await items.byKey(tx.db, key); reviewedRevisionIds.push(found(await currentFor(s, tx.db, item.id, at.changeRequestId), key).id); }
        const { recordId } = await s.reviews.create(tx, { productItemId: at.productItemId, title: text(f, 'title'), heldOn: null, scope: [text(f, 'scope'), text(f, 'questions') && `Questions for the review:\n${text(f, 'questions')}`].filter(Boolean).join('\n\n'), participants: [], guests: '', decisions: '', actions: [], fileIds: [], reviewedRevisionIds });
        return { itemId: null, revisionId: null, recordId };
      },
    },
  ];
}
