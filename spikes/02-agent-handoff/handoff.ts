// Spike 2: one use case behind both MCP and file handoff. Storage is in memory; the risk here is the protocol.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { canonical, contentHash, sha256 } from '../lib/hash.ts';

const Claim = z.strictObject({ text: z.string().min(1), source: z.string().min(1).nullable() });
const Suggestion = z.strictObject({
  kind: z.enum(['new_item', 'revised_item', 'possible_impact', 'possible_gap']),
  target: z.string().min(1),
  baseHash: z.string().nullable(),
  content: z.strictObject({ statement: z.string().min(1), acceptanceCriterion: z.string().nullable() }).nullable(),
  claims: z.array(Claim),
  assumptions: z.array(z.string()),
});
export const Proposal = z.strictObject({
  submissionKey: z.string().min(8),
  snapshotHash: z.string(),
  declared: z.strictObject({ agent: z.string().min(1), model: z.string().min(1), extraSources: z.array(z.string()) }),
  suggestions: z.array(Suggestion).max(200),
  openQuestions: z.array(z.string()),
});
export type Proposal = z.infer<typeof Proposal>;

export type Item = { id: string; revision: string; statement: string };
type Task = {
  id: string; type: string; intent: string; requester: string; allowedTargets: string[];
  snapshot: { items: Item[]; instructionsVersion: string }; snapshotHash: string; tokenHash: string; expiresAt: number;
  proposals: { proposal: Proposal; outdated: string[]; unsourcedClaims: number; via: 'mcp' | 'file' }[];
  log: string[];
};

export class Handoff {
  tasks = new Map<string, Task>();
  current = new Map<string, Item>();
  now = () => Date.now();

  issue(input: { type: string; intent: string; requester: string; items: Item[]; allowedTargets: string[] }) {
    const token = randomBytes(32).toString('base64url');
    const snapshot = structuredClone({ items: input.items, instructionsVersion: 'draft-inputs/1' });
    for (const i of input.items) this.current.set(i.id, structuredClone(i));
    const id = `T-${this.tasks.size + 1}`;
    this.tasks.set(id, { ...input, id, snapshot, snapshotHash: contentHash(snapshot), tokenHash: sha256(token), expiresAt: this.now() + 3_600_000, proposals: [], log: [] });
    return { id, token };
  }
  taskForToken(token: string) {
    const hash = sha256(token);
    return [...this.tasks.values()].find((t) => t.tokenHash === hash && t.expiresAt > this.now())?.id;
  }
  getTask(id: string) {
    const t = this.tasks.get(id)!; t.log.push('task read');
    return { id: t.id, type: t.type, intent: t.intent, allowedTargets: t.allowedTargets, snapshotHash: t.snapshotHash };
  }
  getContext(id: string) {
    const t = this.tasks.get(id)!; t.log.push('context read');
    return { snapshotHash: t.snapshotHash, ...t.snapshot, items: t.snapshot.items.map((i) => ({ ...i, contentHash: contentHash(i) })) };
  }
  exportFile(id: string) { return JSON.stringify({ task: this.getTask(id), context: this.getContext(id) }, null, 2); }

  submit(id: string, raw: unknown, via: 'mcp' | 'file') {
    const t = this.tasks.get(id)!;
    const proposal = Proposal.parse(raw);
    const earlier = t.proposals.find((p) => p.proposal.submissionKey === proposal.submissionKey);
    if (earlier) {
      if (canonical(earlier.proposal) !== canonical(proposal)) throw new Error('submission key already used with different content');
      return { status: 'already received', outdated: earlier.outdated, unsourcedClaims: earlier.unsourcedClaims };
    }
    if (proposal.snapshotHash !== t.snapshotHash) throw new Error('wrong context snapshot');
    const known = new Set([...t.snapshot.items.map((i) => i.id), ...proposal.declared.extraSources]);
    const outdated: string[] = [];
    let unsourcedClaims = 0;
    for (const s of proposal.suggestions) {
      if (!t.allowedTargets.includes(s.target)) throw new Error(`target not allowed: ${s.target}`);
      const read = t.snapshot.items.find((i) => i.id === s.target);
      if (s.kind !== 'new_item' && (!read || s.baseHash !== contentHash(read))) throw new Error(`wrong base version: ${s.target}`);
      if (read && contentHash(this.current.get(s.target)) !== contentHash(read)) outdated.push(s.target);
      for (const c of s.claims) {
        if (c.source === null) unsourcedClaims++;
        else if (!known.has(c.source)) throw new Error(`unknown source: ${c.source}`);
      }
    }
    t.proposals.push({ proposal, outdated, unsourcedClaims, via }); t.log.push(`proposal received via ${via}`);
    return { status: 'received', outdated, unsourcedClaims };
  }
}
