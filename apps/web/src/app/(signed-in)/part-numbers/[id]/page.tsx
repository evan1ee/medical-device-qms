import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge } from '../../../../components/content.tsx';
import { Crumbs, Split } from '../../../../components/page.tsx';
import { TypeChoice } from '../../../../components/part-number.tsx';
import { get } from '../../../../lib/api.ts';
import { time } from '../../../../lib/kinds.ts';
import { numberTypeNames, type PartNumber } from '../../../../lib/types.ts';
import { changeNumberState, correctNumber } from '../../../actions.ts';

export default async function OnePartNumber({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, n = (await get<PartNumber[]>('part-numbers')).find((x) => x.id === id);
  if (!n) notFound();
  const state = { id: n.id, withdrawn: n.withdrawnReason ? 'yes' : 'no' };
  return (
    <>
      <Crumbs trail={[['/part-numbers', 'Part numbers']]} />
      <h1>{n.number}{n.withdrawnReason && <> <Badge code="withdrawn" /></>}</h1>
      <Split side={<>
        <section>
          <h2>Correct</h2>
          <ActionForm key={`${n.type} ${n.description}`} action={correctNumber} submit="Save" hidden={{ id: n.id }} keep>
            {n.origin === 'existing' ? <TypeChoice id="type" value={n.type} /> : <input type="hidden" name="type" value={n.type} />}
            <div className="field"><label htmlFor="description">Description *</label><input id="description" name="description" defaultValue={n.description} required maxLength={500} /></div>
          </ActionForm>
        </section>
        {(n.withdrawnReason || !n.usedBy.length) && (
          <section>
            <h2>{n.withdrawnReason ? 'Reinstate' : 'Withdraw'}</h2>
            <p className="soft">{n.withdrawnReason ? 'Part records can use the number again.' : 'For a number that will not be used. It stays in the register and is never given out again.'}</p>
            <ActionForm key={state.withdrawn} action={changeNumberState} submit={n.withdrawnReason ? 'Reinstate number' : 'Withdraw number'} hidden={state} danger={!n.withdrawnReason}>
              <div className="field"><label htmlFor="reason">Reason *</label><input id="reason" name="reason" required /></div>
            </ActionForm>
          </section>
        )}
      </>}>
        <section>
          <dl>
            <div><dt>Type</dt><dd>{numberTypeNames[n.type]}</dd></div>
            <div><dt>Description</dt><dd>{n.description}</dd></div>
            <div><dt>Origin</dt><dd>{n.origin === 'assigned' ? 'Assigned here' : 'Existing company number'}</dd></div>
            <div><dt>Recorded by</dt><dd>{n.addedByName}, {time(n.addedAt)}</dd></div>
            {n.withdrawnReason && <div><dt>Withdrawn because</dt><dd>{n.withdrawnReason}</dd></div>}
            <div><dt>Part records</dt><dd>{n.usedBy.length ? n.usedBy.map((u) => <span key={u.itemId}><Link href={`/items/${u.itemId}`}>{u.key}</Link> </span>) : 'None yet'}</dd></div>
          </dl>
        </section>
      </Split>
    </>
  );
}
