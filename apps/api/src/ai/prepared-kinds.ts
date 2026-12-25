import type { Fields, PreparedKind } from '@qms/ai-work';
import { parseText, placesOf, TextError, type Document } from '@qms/documents';
import { DomainError, ensure, found, revisionLabel, type Content, type ControlledContent, type Db, type Tx } from '@qms/kernel';
import { controlTypes, fmeaTypes, triggerTypes, type ControlType, type FmeaType, type TriggerType } from '@qms/risk';
import { typeName } from '../audit-package/labels.ts';
import type { Services } from '../services.ts';
import { currentFor, documentToFields, lineText, SECTION_PREFIX, traceLinkAllowed, traceRelations, type TraceRelation } from './library.ts';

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
  const waitingFor = async (db: Db, changeRequestId: string | null, changesReleased: boolean): Promise<string | null> => {
    if (changeRequestId) return waiting(db, changeRequestId);
    return changesReleased ? 'there is no Change Request yet, so a released record cannot be changed (CHG-1)' : null;
  };

  const record = <C extends Content>(kind: string, name: string, content: ControlledContent<C>, toFields: (db: Db, c: C) => Promise<Fields>, toContent: (db: Db, f: Fields, at: At, before: C | undefined) => Promise<C>): PreparedKind => ({
    kind, name,
    async look(db, at) {
      const released = at.targetItemId ? await items.released(db, at.targetItemId) : undefined;
      let blocked = await waitingFor(db, at.changeRequestId, Boolean(released)), now: Fields | undefined;
      if (at.targetItemId) {
        const item = await items.item(db, at.targetItemId), open = await items.open(db, item.id), current = await currentFor(s, db, item.id, at.changeRequestId), holder = await changes.holderOf(db, item.id);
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
    record('user_need', 'User need', design.userNeeds, async (_db, { productItemId: _, ...n }) => n, async (_db, f, at, before) => {
      ensure(text(f, 'statement'), 'the statement is missing');
      return { productItemId: before?.productItemId ?? at.productItemId, statement: text(f, 'statement'), source: text(f, 'source') };
    }),
    record('part', 'Part', product.parts, async (_db, { productItemId: _, ...p }) => p, async (_db, f, at, before) => {
      ensure(text(f, 'partNumber'), 'the part number is missing');
      ensure(text(f, 'name'), 'the name is missing');
      return { productItemId: before?.productItemId ?? at.productItemId, partNumber: text(f, 'partNumber'), name: text(f, 'name') };
    }),
    record('hazard', 'Hazard', s.risk.hazards, async (_db, h) => ({ name: h.name, description: h.description }), async (_db, f, at, before) => {
      ensure(text(f, 'name'), 'the name is missing');
      return {
        productItemId: before?.productItemId ?? at.productItemId,
        name: text(f, 'name'),
        description: text(f, 'description'),
        applicability: before?.applicability ?? 'applies',
        rationale: before?.rationale ?? '',
      };
    }),
    record('fmea', 'FMEA', s.risk.fmeas, async (_db, { productItemId: _, ...m }) => m, async (_db, f, at, before) => {
      const type = text(f, 'type') as FmeaType;
      ensure(text(f, 'name'), 'the name is missing');
      ensure(fmeaTypes.includes(type), 'choose design, process or use for the FMEA type');
      return { productItemId: before?.productItemId ?? at.productItemId, name: text(f, 'name'), type, scope: text(f, 'scope') };
    }),
    record('fmea_line', 'FMEA line', s.risk.lines,
      async (db, l) => ({
        fmea: (await keyOf(db, l.fmeaItemId))!,
        hazard: await keyOf(db, l.hazardItemId),
        functionOrStep: l.functionOrStep,
        triggerType: l.triggerType,
        trigger: l.trigger,
        cause: l.cause,
        hazardousSituation: l.hazardousSituation,
        harm: l.harm,
      }),
      async (db, f, _at, before) => {
        const triggerType = text(f, 'triggerType') as TriggerType;
        ensure(text(f, 'functionOrStep'), 'the function or step is missing');
        ensure(triggerTypes.includes(triggerType), 'choose failure, use_error or normal_use for the trigger type');
        const fmeaItemId = await itemOf(db, text(f, 'fmea'), 'risk.fmea', 'FMEA');
        const hazardItemId = text(f, 'hazard') ? await itemOf(db, text(f, 'hazard'), 'risk.hazard', 'hazard') : null;
        return {
          fmeaItemId,
          hazardItemId,
          functionOrStep: text(f, 'functionOrStep'),
          triggerType,
          trigger: text(f, 'trigger'),
          cause: text(f, 'cause'),
          hazardousSituation: text(f, 'hazardousSituation'),
          harm: text(f, 'harm'),
          classification: before?.classification ?? 'safety',
          classificationRationale: before?.classificationRationale ?? '',
          initialSeverity: before?.initialSeverity ?? null,
          initialSituation: before?.initialSituation ?? null,
          initialHarm: before?.initialHarm ?? null,
          residualSeverity: before?.residualSeverity ?? null,
          residualSituation: before?.residualSituation ?? null,
          residualHarm: before?.residualHarm ?? null,
          furtherReduction: before?.furtherReduction ?? '',
          benefitRisk: before?.benefitRisk ?? '',
        };
      },
    ),
    record('risk_control', 'Risk control', s.risk.controls, async (_db, c) => ({ description: c.description, type: c.type, newHazardsAssessment: c.newHazardsAssessment }), async (_db, f, at, before) => {
      const type = text(f, 'type') as ControlType;
      ensure(text(f, 'description'), 'the description is missing');
      ensure(controlTypes.includes(type), 'choose design, protective or information for the control type');
      return {
        productItemId: before?.productItemId ?? at.productItemId,
        description: text(f, 'description'),
        type,
        newHazards: before?.newHazards ?? '',
        newHazardsAssessment: text(f, 'newHazardsAssessment'),
      };
    }),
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
    {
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
    {
      kind: 'design_review', name: 'Design review package',
      async look(db, at) { return { now: undefined, blocked: at.changeRequestId ? await waiting(db, at.changeRequestId) : null }; },
      async write(tx: Tx, at, f) {
        const reviewedRevisionIds = []; ensure(text(f, 'title'), 'the title is missing');
        for (const key of text(f, 'records').split(/[\s,]+/).filter(Boolean)) { ensure(isKey(key), `"${key}" is not a record number`); const item = await items.byKey(tx.db, key); reviewedRevisionIds.push(found(await currentFor(s, tx.db, item.id, at.changeRequestId), key).id); }
        const { recordId } = await s.reviews.create(tx, { productItemId: at.productItemId, title: text(f, 'title'), heldOn: null, scope: [text(f, 'scope'), text(f, 'questions') && `Questions for the review:\n${text(f, 'questions')}`].filter(Boolean).join('\n\n'), participants: [], guests: '', decisions: '', actions: [], fileIds: [], reviewedRevisionIds });
        return { itemId: null, revisionId: null, recordId };
      },
    },
    {
      kind: 'document', name: 'Document',
      async look(db, at) {
        const released = at.targetItemId ? await items.released(db, at.targetItemId) : undefined;
        let blocked = await waitingFor(db, at.changeRequestId, Boolean(released)), now: Fields | undefined;
        if (at.targetItemId) {
          const item = await items.item(db, at.targetItemId), open = await items.open(db, item.id), current = await currentFor(s, db, item.id, at.changeRequestId), holder = await changes.holderOf(db, item.id);
          ensure(item.type === s.documents.documents.type, `${item.key} is not a document`);
          if (current) {
            const doc = await s.documents.documents.load(db, current.id);
            const tplRev = await items.revision(db, doc.templateRevisionId);
            const tplItem = await items.item(db, tplRev.itemId);
            const tpl = await s.documents.templates.load(db, doc.templateRevisionId);
            now = await documentToFields(db, doc, tplItem, tplRev, tpl);
          }
          if (!current) blocked ??= `${item.key} was withdrawn`;
          else if (released && open && holder?.id !== at.changeRequestId) blocked ??= `${item.key} already has a draft${holder ? ` for ${holder.key}` : ''}`;
          else if (current.status === 'in_review') blocked ??= `${item.key} is in review`;
        }
        return { now, blocked };
      },
      async write(tx, at, fields, reason) {
        const title = text(fields, 'title'), existingNumber = text(fields, 'existingNumber'), templateKey = text(fields, 'template'), templateRevLabel = text(fields, 'templateRevision');
        ensure(title, 'the title is missing');
        ensure(isKey(templateKey), `"${templateKey}" is not the number of a template`);
        const tplItem = await items.byKey(tx.db, templateKey);
        ensure(tplItem.type === s.documents.templates.type, `${templateKey} is not a template`);
        const pictureFiles = (await s.files.list(tx.db)).filter((f) => f.kind === 'other').map((f) => ({ id: f.id, key: f.key }));
        const parse = (label: string, raw: string) => {
          try { return parseText(raw, pictureFiles); } catch (e) {
            if (e instanceof TextError) throw new DomainError(`${label}: ${e.message}`);
            throw e;
          }
        };
        if (!at.targetItemId) {
          const newest = await items.released(tx.db, tplItem.id);
          ensure(newest && revisionLabel(newest.number) === templateRevLabel, `${tplItem.key} revision ${templateRevLabel} is not the released revision in force`, 'DOC-3');
          const tpl = await s.documents.templates.load(tx.db, newest.id), places = placesOf(tpl), texts = [];
          for (const [field, value] of Object.entries(fields)) {
            if (!field.startsWith(SECTION_PREFIX)) continue;
            const label = field.slice(SECTION_PREFIX.length), place = places.find((p) => p.label === label);
            ensure(place, `the template ${tplItem.key} has no place for "${label}"`);
            texts.push({ blockId: place.id, content: parse(label, value ?? '') });
          }
          const created = await s.documents.createIn(tx, { productItemId: at.productItemId, templateRevisionId: newest.id, title, existingNumber, texts });
          return { itemId: created.itemId, revisionId: created.revisionId, recordId: null };
        }
        const itemId = at.targetItemId, now = found(await currentFor(s, tx.db, itemId, at.changeRequestId), 'document');
        const revisionId = now.status === 'released' ? await changes.openDraft(tx, at.changeRequestId!, itemId) : now.id;
        const draft = await items.revision(tx.db, revisionId), before = await s.documents.documents.load(tx.db, revisionId) as Document;
        const beforeTplRev = await items.revision(tx.db, before.templateRevisionId);
        ensure(beforeTplRev.itemId === tplItem.id, `this document uses a different template, not ${tplItem.key}`);
        let targetTplRevId = before.templateRevisionId;
        if (templateRevLabel !== revisionLabel(beforeTplRev.number)) {
          const newest = await items.released(tx.db, tplItem.id);
          ensure(newest && revisionLabel(newest.number) === templateRevLabel, `${tplItem.key} revision ${templateRevLabel} is not the released revision in force`, 'DOC-3');
          targetTplRevId = newest.id;
        }
        const targetTpl = await s.documents.templates.load(tx.db, targetTplRevId), places = placesOf(targetTpl), texts = [];
        for (const [field, value] of Object.entries(fields)) {
          if (!field.startsWith(SECTION_PREFIX)) continue;
          const label = field.slice(SECTION_PREFIX.length);
          const blockId = places.find((p) => p.label === label)?.id ?? before.texts.find((t) => t.label === label)?.blockId;
          ensure(blockId, `there is no place for "${label}" in ${tplItem.key}`);
          texts.push({ blockId, content: parse(label, value ?? '') });
        }
        await s.documents.editIn(tx, revisionId, { productItemId: before.productItemId, templateRevisionId: targetTplRevId, title, existingNumber, texts }, draft.contentHash, reason);
        return { itemId, revisionId, recordId: null };
      },
    },
    {
      kind: 'trace_link', name: 'Trace link',
      async look(db, at) { return { now: undefined, blocked: at.changeRequestId ? await waiting(db, at.changeRequestId) : null }; },
      async write(tx, at, fields) {
        const fromKey = text(fields, 'from'), relation = text(fields, 'relation') as TraceRelation, toKey = text(fields, 'to'), rationale = text(fields, 'rationale');
        ensure(isKey(fromKey), `"${fromKey}" is not a record number`);
        ensure(isKey(toKey), `"${toKey}" is not a record number`);
        ensure(traceRelations.includes(relation), `unknown link relation "${relation}"`);
        ensure(rationale, 'a rationale is required', 'TRC-3');
        const fromItem = await items.byKey(tx.db, fromKey), toItem = await items.byKey(tx.db, toKey);
        ensure(traceLinkAllowed(fromItem.type, relation, toItem.type), `${typeName(fromItem.type)} cannot have a "${relation}" link to ${typeName(toItem.type)}`);
        const fromDraft = await items.open(tx.db, fromItem.id);
        ensure(fromDraft?.status === 'draft', `${fromItem.key} must have an open draft before this link can be added; accept or open its draft first`);
        const toCurrent = found(await currentFor(s, tx.db, toItem.id, at.changeRequestId), toItem.key);
        const existing = await s.trace.links(tx.db, { dependentRevisionIds: [fromDraft.id] });
        ensure(!existing.some((l) => l.type === relation && l.upstreamItemId === toItem.id), `${fromItem.key} already has a "${relation}" link to ${toItem.key}`, 'TRC-3');
        await s.trace.link(tx, { type: relation, dependentRevisionId: fromDraft.id, upstreamRevisionId: toCurrent.id, upstreamHash: toCurrent.contentHash, rationale });
        return { itemId: fromItem.id, revisionId: fromDraft.id, recordId: null };
      },
    },
  ];
}
