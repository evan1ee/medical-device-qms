import { randomUUID } from 'node:crypto';
import { ControlledContent, ensure, revisionLabel, type Db, type ItemService, type Tx } from '@qms/kernel';
import { procedureProblems, type ActivityRule, type Procedure } from '../domain/procedure.ts';
import { procedures } from '../infrastructure/schema.ts';

/** Procedures and work instructions. Quality approves them like any other setting, because they decide what a change needs. */
export class Procedures {
  readonly procedures: ControlledContent<Procedure>;
  readonly #items: ItemService;
  /** `kinds` are the kinds of record a rule can name. */
  constructor(items: ItemService, kinds: () => string[]) {
    this.#items = items;
    this.procedures = new ControlledContent<Procedure>(items, { type: 'documents.procedure', prefix: 'QP', approvalClass: 'settings', table: procedures, problems: (p) => procedureProblems(p, kinds()) });
  }
  async create(tx: Tx, p: Procedure) { await this.#checkNumber(tx.db, p.number, null); return this.procedures.create(tx, p); }
  async edit(tx: Tx, revisionId: string, p: Procedure, basedOn: string, reason?: string): Promise<void> {
    await this.#checkNumber(tx.db, p.number, (await this.#items.revision(tx.db, revisionId)).itemId);
    await this.procedures.edit(tx, revisionId, p, basedOn, reason);
  }
  /** Two procedures with one number could not be told apart in an assessment. */
  async #checkNumber(db: Db, number: string, own: string | null): Promise<void> {
    const same = (await this.procedures.list(db)).find((x) => x.item.id !== own && [x.open, x.released].some((r) => r && (r.content as unknown as Procedure).number.trim().toLowerCase() === number.trim().toLowerCase()));
    ensure(!same, `${number} already exists as ${same?.item.key}`);
  }
  /** Only released revisions count. */
  async inForce(db: Db) {
    return (await this.procedures.list(db)).flatMap(({ item, released }) => (released ? [{ itemId: item.id, key: item.key, revisionId: released.id, label: revisionLabel(released.number), hash: released.contentHash, ...(released.content as unknown as Procedure) }] : []));
  }
}
/** New questions and activities have no identifier yet. Rules can still name them by the temporary one they came with. */
export function withIdentifiers(p: Procedure): Procedure {
  const known = /^[0-9a-f-]{36}$/, ids = new Map([...p.questions, ...p.activities].filter((x) => !known.test(x.id)).map((x) => [x.id, randomUUID() as string])), of = (id: string) => ids.get(id) ?? id;
  return { ...p, questions: p.questions.map((q) => ({ ...q, id: of(q.id) })), activities: p.activities.map((a): ActivityRule => ({ ...a, id: of(a.id), dependsOn: a.dependsOn.map(of), when: { ...a.when, tests: a.when.tests.map((t) => (t.type === 'yes' ? { ...t, question: of(t.question) } : t)) } })) };
}
