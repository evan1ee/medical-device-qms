import { afterRelease, type DocumentTable, type ItemService, type ShownRevision } from '@qms/kernel';
import type { MarketFile } from '../domain/market-file.ts';
import type { Profile } from '../domain/requirements.ts';
import type { Regulatory } from './regulatory.ts';

/** One checklist for each market, for a technical file or a submission: what the law asks, and which record shows it. */
export const marketTables = ({ items, regulatory, profiles }: { items: ItemService; regulatory: Regulatory; profiles: Profile[] }): DocumentTable[] => profiles.map((profile) => ({
  id: `regulatory.${profile.code.toLowerCase()}`, name: `Requirements of ${profile.name}`, wide: true, approvalClass: 'standard', whenEmpty: null,
  columns: [{ title: 'Requirement', width: 34 }, { title: 'Source', width: 22 }, { title: 'Applies', width: 9 }, { title: 'Explanation', width: 17 }, { title: 'Evidence', width: 18 }],
  async rows(db, { productItemId, packageId }) {
    const rows = [];
    for (const r of await regulatory.files.list(db)) {
      const after = afterRelease(r, packageId), file = after?.revision.content as MarketFile | undefined;
      if (!after || !file || file.productItemId !== productItemId || file.market !== profile.code) continue;
      const own: ShownRevision = { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce }, { lines } = await regulatory.requirements.load(db, file.requirementsRevisionId);
      for (const a of file.lines) {
        const requirement = lines.find((l) => l.code === a.code)!, shows = [own];
        for (const e of a.evidence) { const s = e.kind === 'item' && (await items.shownWith(db, e.id, packageId)); if (s) shows.push(s); }
        rows.push({ cells: [`${a.code} ${requirement.title}`, requirement.citation, { yes: 'Yes', no: 'No', '': 'Not decided' }[a.applies], a.note, a.evidence.map((e) => `${e.key}, ${e.kind === 'item' ? 'revision' : 'version'} ${e.label}`).join('\n')], shows });
      }
    }
    return rows;
  },
}));
