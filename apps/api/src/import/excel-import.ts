import { randomUUID } from 'node:crypto';
import { DERIVED_FROM, FULFILLS } from '@qms/design';
import { ensure, type Actor, type Content, type ControlledContent, type Db, type Tx } from '@qms/kernel';
import { REDUCED_BY, type Classification, type ControlType, type Hazard, type NewHazards, type TriggerType } from '@qms/risk';
import type { Services } from '../services.ts';
import { columnsOf, numbersIn, readRows, type Row } from './rows.ts';
import { sheets, type SheetName } from './template.ts';
import { readWorkbook, UnreadableFile, type Problem } from './workbook.ts';

/** Why a file was refused. Nothing was imported. */
export class ImportRefused extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) { super(problems.length === 1 ? 'nothing was imported, because of one error' : `nothing was imported, because of ${problems.length} errors`); this.problems = problems; }
}
type Existing = { itemId: string; revisionId: string; key: string };
type Created = { itemId: string; revisionId: string };
/** What the rows refer to: another row of this file, or a record already in the system. */
type Resolved = { product: string; fmeaOf: Map<Row, string>; targets: Map<Row, Record<string, (Row | Existing)[]>> };

/** Turns one Excel file into drafts through the same operations the screens use (ADR-018). */
export class ExcelImport {
  constructor(private readonly s: Services) {}

  async run(actor: Actor, input: { fileName: string; productItemId: string; authorIds: string[] }, bytes: Uint8Array): Promise<{ id: string; key: string; records: number }> {
    const active = new Set((await this.s.accounts.list()).filter((u) => u.active).map((u) => u.id));
    ensure(input.authorIds.every((a) => active.has(a)), 'every named author needs an active account');
    const workbook = await readWorkbook(bytes).catch((e: unknown) => { throw e instanceof UnreadableFile ? new ImportRefused([{ sheet: 'File', row: null, message: e.message }]) : e; });
    const { rows, problems } = workbook.problems.some((p) => p.row === null) ? { rows: [], problems: [] } : readRows(workbook.sheets);
    const found = [...workbook.problems, ...problems];
    const checked = await this.s.uow.read((db) => this.#resolve(db, input.productItemId, rows));
    refuseIf([...found, ...checked.problems]);
    const id = randomUUID();
    await this.s.imports.keepFile(id, bytes);
    return this.s.uow.run(actor, async (tx) => {
      const { resolved, problems } = await this.#resolve(tx.db, input.productItemId, rows); // Again, because records can change in between.
      refuseIf(problems);
      const created = await this.#create(tx, rows, resolved);
      const key = await this.s.imports.register(tx, { id, fileName: input.fileName, bytes, authorIds: input.authorIds, records: rows.map((r) => {
        const v = r.values, old = { severity: v.oldSeverity ?? '', occurrence: v.oldOccurrence ?? '', detection: v.oldDetection ?? '', rpn: v.oldRPN ?? '' };
        return { revisionId: created.get(r)!.revisionId, sheet: r.sheet, row: r.row, oldNumber: v.oldNumber!, scopeItemId: resolved.fmeaOf.get(r) ?? resolved.product, document: v.document!, documentRevision: v.documentRevision!, place: v.place!, oldRatings: Object.values(old).some(Boolean) ? old : null };
      }) });
      return { id, key, records: rows.length };
    });
  }

  #kinds(): Record<SheetName, ControlledContent<never>> {
    const { product, design, risk } = this.s;
    return { 'Parts': product.parts, 'User needs': design.userNeeds, 'Hazards': risk.hazards, 'Risk controls': risk.controls, 'Design inputs': design.inputs, 'Design outputs': design.outputs, 'FMEA lines': risk.lines } as unknown as Record<SheetName, ControlledContent<never>>;
  }

  async #resolve(db: Db, product: string, rows: Row[]): Promise<{ resolved: Resolved; problems: Problem[] }> {
    const problems: Problem[] = [], resolved: Resolved = { product, fmeaOf: new Map(), targets: new Map() }, kinds = this.#kinds();
    const ofProduct = async (kind: { list(db: Db): Promise<{ item: { id: string; key: string }; released: { id: string; content: unknown } | null; open: { id: string; content: unknown } | null }[]> }) =>
      (await kind.list(db)).map((r) => ({ itemId: r.item.id, key: r.item.key, revisionId: (r.released ?? r.open)!.id, content: (r.open ?? r.released)!.content as Content })).filter((r) => r.content.productItemId === product);
    ensure((await this.s.product.products.list(db)).some((p) => p.item.id === product), 'choose a product');
    const existing = new Map<SheetName, Existing[]>();
    for (const { name } of sheets) existing.set(name, name === 'FMEA lines' ? [] : await ofProduct(kinds[name]));
    const fmeas = await ofProduct(this.s.risk.fmeas), inFile = new Map(rows.map((r) => [`${r.sheet}|${r.values.oldNumber}`, r])), used = await this.s.imports.oldNumbersInUse(db);
    for (const r of rows) {
      const at = (message: string) => problems.push({ sheet: r.sheet, row: r.row, message }), targets: Record<string, (Row | Existing)[]> = {};
      for (const c of columnsOf(r.sheet)) {
        const written = r.values[c.key] ?? '';
        if (c.kind === 'fmea' && written) {
          const matches = fmeas.filter((f) => f.key === written || String(f.content.name).toLowerCase() === written.toLowerCase());
          if (matches.length === 1) resolved.fmeaOf.set(r, matches[0]!.itemId);
          else at(`${c.title}: ${matches.length ? `several FMEAs are called "${written}"; write its number` : `"${written}" is not an FMEA of this product; enter it on screen first`}`);
        }
        if (c.kind !== 'refs') continue;
        const numbers = numbersIn(written);
        if (!c.many && numbers.length > 1) at(`${c.title}: only one number is allowed`);
        if (new Set(numbers).size < numbers.length) at(`${c.title}: a number is listed twice`);
        targets[c.key] = [...new Set(numbers)].flatMap((n) => {
          const target = inFile.get(`${c.to}|${n}`) ?? existing.get(c.to)!.find((e) => e.key === n);
          if (!target) at(`${c.title}: ${n} is not in the sheet "${c.to}" and not in the system`);
          return target ? [target] : [];
        });
      }
      resolved.targets.set(r, targets);
      const scope = r.sheet === 'FMEA lines' ? resolved.fmeaOf.get(r) : product, before = used.find((u) => u.type === kinds[r.sheet].type && u.scopeItemId === scope && u.oldNumber === r.values.oldNumber);
      if (before) at(`${before.oldNumber} was already imported as ${before.key}`);
    }
    return { resolved, problems };
  }

  /** The sheets are listed in an order where every row comes after the rows it refers to. */
  async #create(tx: Tx, rows: Row[], { product: productItemId, fmeaOf, targets }: Resolved): Promise<Map<Row, Created>> {
    const { product, design, risk } = this.s, created = new Map<Row, Created>();
    const one = (target: Row | Existing | undefined) => (target === undefined ? undefined : 'revisionId' in target ? target : created.get(target)!);
    const create = async (r: Row): Promise<Created> => {
      const v = r.values as Record<string, string>, t = targets.get(r)!;
      switch (r.sheet) {
        case 'Parts': return product.parts.create(tx, { productItemId, partNumber: v.oldNumber!, name: v.name! });
        case 'User needs': return design.userNeeds.create(tx, { productItemId, statement: v.statement!, source: v.source! });
        case 'Hazards': return risk.hazards.create(tx, { productItemId, name: v.name!, description: v.description!, applicability: v.applicability as Hazard['applicability'], rationale: v.rationale! });
        case 'Risk controls': return risk.controls.create(tx, { productItemId, description: v.description!, type: v.type as ControlType, newHazards: v.newHazards as NewHazards, newHazardsAssessment: v.newHazardsAssessment! });
        case 'Design inputs': return design.inputs.create(tx, { productItemId, statement: v.statement!, otherSource: v.otherSource!, acceptanceCriterion: v.acceptanceCriterion!, lowerLimit: v.lowerLimit || null, upperLimit: v.upperLimit || null, unit: v.unit! });
        case 'Design outputs': return design.outputs.create(tx, { productItemId, partItemId: one(t.part![0])?.itemId ?? null, title: v.title!, documentNumber: v.documentNumber!, documentRevision: v.drawingRevision!, documentLocation: v.documentLocation! });
        // Ratings stay empty: people rate every risk again (RSK-3).
        case 'FMEA lines': return risk.lines.create(tx, {
          fmeaItemId: fmeaOf.get(r)!, hazardItemId: one(t.hazard![0])?.itemId ?? null, functionOrStep: v.functionOrStep!, triggerType: v.triggerType as TriggerType, trigger: v.trigger!, cause: v.cause!, hazardousSituation: v.hazardousSituation!, harm: v.harm!,
          classification: v.classification as Classification, classificationRationale: v.classificationRationale!, initialSeverity: null, initialSituation: null, initialHarm: null, residualSeverity: null, residualSituation: null, residualHarm: null, furtherReduction: '', benefitRisk: '' });
      }
    };
    const links: Partial<Record<SheetName, Record<string, string>>> = { 'Design inputs': { userNeeds: DERIVED_FROM, riskControls: DERIVED_FROM }, 'Design outputs': { designInputs: FULFILLS }, 'FMEA lines': { riskControls: REDUCED_BY } };
    for (const { name } of sheets) for (const r of rows.filter((x) => x.sheet === name)) {
      const record = await create(r);
      created.set(r, record);
      for (const [column, type] of Object.entries(links[name] ?? {})) for (const target of targets.get(r)![column]!) await this.s.trace.link(tx, { type, dependentRevisionId: record.revisionId, upstreamRevisionId: one(target)!.revisionId, rationale: r.values.linkReason! });
    }
    return created;
  }
}

function refuseIf(problems: Problem[]): void {
  const order = ['File', ...sheets.map((s) => s.name as string)];
  if (problems.length) throw new ImportRefused([...problems].sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet) || (a.row ?? 0) - (b.row ?? 0)));
}
