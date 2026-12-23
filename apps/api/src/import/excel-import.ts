import { randomUUID } from 'node:crypto';
import { DERIVED_FROM, FULFILLS } from '@qms/design';
import { contentHash, ensure, revisionLabel, type Actor, type AcceptedFile, type Content, type ControlledContent, type Db, type Tx } from '@qms/kernel';
import { REDUCED_BY, type Classification, type ControlType, type Hazard, type NewHazards, type TriggerType } from '@qms/risk';
import type { Services } from '../services.ts';
import { columnsOf, numbersIn, readRows, type Field, type Row } from './rows.ts';
import { sheets, type SheetName } from './template.ts';
import { readWorkbook, UnreadableFile, type Problem } from './workbook.ts';

/** Why a file was refused. Nothing was imported. */
export class ImportRefused extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) { super(problems.length === 1 ? 'nothing was imported, because of one error' : `nothing was imported, because of ${problems.length} errors`); this.problems = problems; }
}
type Input = { fileName: string; productItemId: string; authorIds: string[] };
/** A record already in the system that can be linked. */
type Existing = { itemId: string; revisionId: string; contentHash: string; key: string; title: string; label: string; status: string };
type Created = { itemId: string; revisionId: string };
type Target = Row | Existing;
type Resolved = { product: string; fmeaOf: Map<Row, Existing>; targets: Map<Row, Record<string, Target[]>> };
type Plan = { rows: Row[]; resolved: Resolved; problems: Problem[]; hash: string };

const isRow = (t: Target): t is Row => 'sheet' in t;
export type PreviewLink = { title: string; to: { from: 'file'; sheet: string; row: number; number: string; title: string } | { from: 'system'; itemId: string; key: string; title: string; label: string; status: string } };
export type Preview = {
  /** Sent back to confirm the import. Null if the file has errors. */
  hash: string | null; problems: Problem[];
  records: { sheet: string; row: number; oldNumber: string; title: string; source: { document: string; documentRevision: string; place: string }; fields: Field[]; links: PreviewLink[] }[];
  existing: { itemId: string; key: string; title: string; label: string; status: string; usedBy: { sheet: string; row: number }[] }[];
};

const singular: Record<SheetName | 'FMEAs', string> = { 'Parts': 'a part', 'User needs': 'a user need', 'Hazards': 'a hazard', 'Risk controls': 'a risk control', 'Design inputs': 'a design input', 'Design outputs': 'a design output', 'FMEA lines': 'an FMEA line', 'FMEAs': 'an FMEA' };
const titleField: Record<SheetName | 'FMEAs', string> = { 'Parts': 'partNumber', 'User needs': 'statement', 'Hazards': 'name', 'Risk controls': 'description', 'Design inputs': 'statement', 'Design outputs': 'title', 'FMEA lines': 'functionOrStep', 'FMEAs': 'name' };
const titleOf = (r: Row) => (r.sheet === 'Parts' ? r.values.name || r.values.oldNumber! : r.values[titleField[r.sheet]] ?? '');

/** Turns one Excel file into drafts through the same operations the screens use (ADR-018). */
export class ExcelImport {
  constructor(private readonly s: Services) {}

  /** What an import would do, or why it is refused. Nothing is stored. */
  async preview(actor: Actor, input: Input, bytes: Uint8Array): Promise<Preview> {
    const file = await this.s.intake.check(actor, 'import', input.fileName, bytes), { rows, resolved, problems, hash } = await this.#check(input, file), existing = new Map<string, Preview['existing'][number]>();
    const system = ({ itemId, key, title, label, status }: Existing) => ({ itemId, key, title, label, status });
    const records = rows.map((r) => {
      const fmea = resolved.fmeaOf.get(r), columns = columnsOf(r.sheet), links: PreviewLink[] = [];
      for (const c of columns) for (const t of c.kind === 'fmea' ? (fmea ? [fmea] : []) : resolved.targets.get(r)?.[c.key] ?? []) {
        links.push({ title: c.title, to: isRow(t) ? { from: 'file', sheet: t.sheet, row: t.row, number: t.values.oldNumber!, title: titleOf(t) } : { from: 'system', ...system(t) } });
        if (isRow(t)) continue;
        const entry = existing.get(t.itemId) ?? { ...system(t), usedBy: [] };
        entry.usedBy.push({ sheet: r.sheet, row: r.row });
        existing.set(t.itemId, entry);
      }
      const { oldNumber, document, documentRevision, place } = r.values as Record<string, string>;
      return { sheet: r.sheet, row: r.row, oldNumber: oldNumber!, title: titleOf(r), source: { document: document!, documentRevision: documentRevision!, place: place! }, fields: r.fields, links };
    });
    return { hash: problems.length ? null : hash, problems, records, existing: [...existing.values()].sort((a, b) => a.key.localeCompare(b.key)) };
  }

  /** `previewHash` proves that the person saw exactly this import. If a linked record changed since, a new preview is needed. */
  async run(actor: Actor, input: Input & { previewHash: string }, bytes: Uint8Array): Promise<{ id: string; key: string; records: number }> {
    const confirm = (plan: Plan) => {
      if (plan.problems.length) throw new ImportRefused(plan.problems);
      ensure(plan.hash === input.previewHash, 'the file, your choices or a linked record changed after the preview; preview the import again', 'IMP-1');
    };
    const file = await this.s.intake.check(actor, 'import', input.fileName, bytes), checked = await this.#check(input, file);
    confirm(checked);
    const id = randomUUID();
    await this.s.imports.keepFile(id, file);
    return this.s.uow.run(actor, async (tx) => {
      const plan = await this.#plan(tx.db, input, file, checked.rows, []), { rows, resolved } = plan; // Again, because records can change in between.
      confirm(plan);
      const created = await this.#create(tx, rows, resolved);
      const key = await this.s.imports.register(tx, { id, file, authorIds: input.authorIds, records: rows.map((r) => {
        const v = r.values, old = { severity: v.oldSeverity ?? '', occurrence: v.oldOccurrence ?? '', detection: v.oldDetection ?? '', rpn: v.oldRPN ?? '' };
        return { revisionId: created.get(r)!.revisionId, sheet: r.sheet, row: r.row, oldNumber: v.oldNumber!, scopeItemId: resolved.fmeaOf.get(r)?.itemId ?? resolved.product, document: v.document!, documentRevision: v.documentRevision!, place: v.place!, oldRatings: Object.values(old).some(Boolean) ? old : null };
      }) });
      return { id, key, records: rows.length };
    });
  }

  async #check(input: Input, file: AcceptedFile): Promise<Plan> {
    const active = new Set((await this.s.accounts.list()).filter((u) => u.active).map((u) => u.id));
    ensure(input.authorIds.every((a) => active.has(a)), 'every named author needs an active account');
    let rows: Row[] = [], problems: Problem[];
    try {
      const workbook = await readWorkbook(file.bytes);
      problems = workbook.problems;
      if (!problems.some((p) => p.row === null)) { const read = readRows(workbook.sheets); rows = read.rows; problems = [...problems, ...read.problems]; }
    } catch (e) {
      if (!(e instanceof UnreadableFile)) throw e;
      problems = [{ sheet: 'File', row: null, message: e.message }];
    }
    return this.s.uow.read((db) => this.#plan(db, input, file, rows, problems));
  }

  #kinds(): Record<SheetName | 'FMEAs', ControlledContent<never>> {
    const { product, design, risk } = this.s;
    return { 'Parts': product.parts, 'User needs': design.userNeeds, 'Hazards': risk.hazards, 'Risk controls': risk.controls, 'Design inputs': design.inputs, 'Design outputs': design.outputs, 'FMEA lines': risk.lines, 'FMEAs': risk.fmeas } as unknown as Record<SheetName | 'FMEAs', ControlledContent<never>>;
  }

  /** Finds every record the rows refer to (IMP-3). */
  async #plan(db: Db, input: Input, file: AcceptedFile, rows: Row[], found: Problem[]): Promise<Plan> {
    const problems = [...found], product = input.productItemId, resolved: Resolved = { product, fmeaOf: new Map(), targets: new Map() }, kinds = this.#kinds();
    ensure((await this.s.product.products.list(db)).some((p) => p.item.id === product), 'choose a product');
    const system = new Map<string, Existing & { kind: string; productItemId: unknown }>();
    for (const kind of Object.keys(kinds) as (keyof typeof kinds)[]) for (const { item, released, open } of await kinds[kind].list(db)) {
      const r = (released ?? open)!, content = r.content as Content;
      system.set(item.key, { kind, productItemId: content.productItemId, itemId: item.id, key: item.key, revisionId: r.id, contentHash: r.contentHash, label: revisionLabel(r.number), status: r.status, title: String(content[titleField[kind]] ?? '') });
    }
    const inFile = new Map(rows.map((r) => [`${r.sheet}|${r.values.oldNumber}`, r])), used = await this.s.imports.oldNumbersInUse(db);
    /** One record for one number, or the reason why there is none. */
    const find = async (kind: SheetName | 'FMEAs', written: string): Promise<Target | string> => {
      const [, only, rest] = /^(file|system):\s*(.+)$/i.exec(written) ?? [], number = rest ?? written, where = only?.toLowerCase();
      const row = where === 'system' ? undefined : inFile.get(`${kind}|${number}`), record = where === 'file' ? undefined : system.get(number), usable = record?.kind === kind && record.productItemId === product;
      if (row && record && usable) return `${number} is both a row of this file and a record in the system; write file:${number} or system:${number}`;
      if (row) return row;
      if (record && usable) return record;
      if (record) return record.kind === kind ? `${number} belongs to another product` : `${number} is not ${singular[kind]} but ${singular[record.kind as SheetName]}`;
      if (where !== 'file') {
        const imported = used.find((u) => u.type === kinds[kind].type && u.scopeItemId === product && u.oldNumber === number);
        if (imported) return `${number} is the old number of ${imported.key}; write ${imported.key}`;
        const item = await this.s.items.byKey(db, number).catch(() => undefined);
        if (item) return item.type === kinds[kind].type ? `${number} is no longer in use` : `${number} is not ${singular[kind]}`;
      }
      return kind === 'FMEAs' ? `${number} is not the system number of an FMEA; enter the FMEA on screen first and write its number, such as FM-001` : `${number} is not in the sheet "${kind}" and not in the system`;
    };
    for (const r of rows) {
      const at = (message: string) => problems.push({ sheet: r.sheet, row: r.row, message }), targets: Record<string, Target[]> = {};
      for (const c of columnsOf(r.sheet)) {
        const written = r.values[c.key] ?? '';
        if ((c.kind !== 'fmea' && c.kind !== 'refs') || !written) continue;
        const numbers = c.kind === 'fmea' ? [written] : numbersIn(written), list: Target[] = [];
        if (c.kind === 'refs' && !c.many && numbers.length > 1) at(`${c.title}: only one number is allowed`);
        for (const n of numbers) {
          const target = await find(c.kind === 'fmea' ? 'FMEAs' : c.to, n);
          if (typeof target === 'string') at(`${c.title}: ${target}`);
          else if (list.includes(target)) at(`${c.title}: ${n} is listed twice`);
          else if (c.kind === 'fmea') resolved.fmeaOf.set(r, target as Existing);
          else list.push(target);
        }
        targets[c.key] = list;
      }
      resolved.targets.set(r, targets);
      const scope = r.sheet === 'FMEA lines' ? resolved.fmeaOf.get(r)?.itemId : product, before = used.find((u) => u.type === kinds[r.sheet].type && u.scopeItemId === scope && u.oldNumber === r.values.oldNumber);
      if (before) at(`${before.oldNumber} was already imported as ${before.key}`);
    }
    const seen = (t: Target | undefined) => (t === undefined ? null : isRow(t) ? { sheet: t.sheet, row: t.row } : { revisionId: t.revisionId, contentHash: t.contentHash });
    const hash = contentHash({
      file: file.sha256, fileName: input.fileName, product, authors: [...new Set(input.authorIds)].sort(),
      rows: rows.map((r) => ({ sheet: r.sheet, row: r.row, values: r.values, fmea: seen(resolved.fmeaOf.get(r)), targets: Object.fromEntries(Object.entries(resolved.targets.get(r)!).map(([k, list]) => [k, list.map(seen)])) })),
    });
    const order = ['File', ...sheets.map((s) => s.name as string)];
    return { rows, resolved, hash, problems: problems.sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet) || (a.row ?? 0) - (b.row ?? 0)) };
  }

  /** The sheets are listed in an order where every row comes after the rows it refers to. */
  async #create(tx: Tx, rows: Row[], { product: productItemId, fmeaOf, targets }: Resolved): Promise<Map<Row, Created>> {
    const { product, design, risk } = this.s, created = new Map<Row, Created>();
    const one = (target: Target | undefined) => (target === undefined ? undefined : isRow(target) ? created.get(target)! : target);
    const create = async (r: Row): Promise<Created> => {
      const v = r.values as Record<string, string>, t = targets.get(r)!;
      switch (r.sheet) {
        case 'Parts': return product.parts.create(tx, { productItemId, partNumber: v.oldNumber!, name: v.name! });
        case 'User needs': return design.userNeeds.create(tx, { productItemId, statement: v.statement!, source: v.source! });
        case 'Hazards': return risk.hazards.create(tx, { productItemId, name: v.name!, description: v.description!, applicability: v.applicability as Hazard['applicability'], rationale: v.rationale! });
        case 'Risk controls': return risk.controls.create(tx, { productItemId, description: v.description!, type: v.type as ControlType, newHazards: v.newHazards as NewHazards, newHazardsAssessment: v.newHazardsAssessment! });
        case 'Design inputs': return design.inputs.create(tx, { productItemId, statement: v.statement!, otherSource: v.otherSource!, acceptanceCriterion: v.acceptanceCriterion!, lowerLimit: v.lowerLimit || null, upperLimit: v.upperLimit || null, unit: v.unit! });
        case 'Design outputs': return design.outputs.create(tx, { productItemId, partItemId: one(t.part?.[0])?.itemId ?? null, title: v.title!, documentNumber: v.documentNumber!, documentRevision: v.drawingRevision!, documentLocation: v.documentLocation! });
        // Ratings stay empty: people rate every risk again (RSK-3).
        case 'FMEA lines': return risk.lines.create(tx, {
          fmeaItemId: fmeaOf.get(r)!.itemId, hazardItemId: one(t.hazard?.[0])?.itemId ?? null, functionOrStep: v.functionOrStep!, triggerType: v.triggerType as TriggerType, trigger: v.trigger!, cause: v.cause!, hazardousSituation: v.hazardousSituation!, harm: v.harm!,
          classification: v.classification as Classification, classificationRationale: v.classificationRationale!, initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null, furtherReduction: '', benefitRisk: '' });
      }
    };
    const links: Partial<Record<SheetName, Record<string, string>>> = { 'Design inputs': { userNeeds: DERIVED_FROM, riskControls: DERIVED_FROM }, 'Design outputs': { designInputs: FULFILLS }, 'FMEA lines': { riskControls: REDUCED_BY } };
    for (const { name } of sheets) for (const r of rows.filter((x) => x.sheet === name)) {
      const record = await create(r);
      created.set(r, record);
      for (const [column, type] of Object.entries(links[name] ?? {})) for (const target of targets.get(r)![column] ?? []) await this.s.trace.link(tx, { type, dependentRevisionId: record.revisionId, upstreamRevisionId: one(target)!.revisionId, ...(isRow(target) ? {} : { upstreamHash: target.contentHash }), rationale: r.values.linkReason! });
    }
    return created;
  }
}
