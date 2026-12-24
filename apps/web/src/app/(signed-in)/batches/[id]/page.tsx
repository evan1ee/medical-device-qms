import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge } from '../../../../components/content.tsx';
import { Crumbs, Split } from '../../../../components/page.tsx';
import { get } from '../../../../lib/api.ts';
import { time } from '../../../../lib/kinds.ts';
import type { Batch } from '../../../../lib/types.ts';
import { changeBatchState, correctBatch } from '../../../actions.ts';

export default async function OneBatch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, b = (await get<Batch[]>('batches')).find((x) => x.id === id);
  if (!b) notFound();
  const state = { id: b.id, withdrawn: b.withdrawnReason ? 'yes' : 'no' };
  return (
    <>
      <Crumbs trail={[['/batches', 'Batch numbers']]} />
      <h1>{b.number}{b.withdrawnReason && <> <Badge code="withdrawn" /></>}</h1>
      <Split side={<>
        <section>
          <h2>Correct the quantity</h2>
          <ActionForm key={b.quantity} action={correctBatch} submit="Save" hidden={{ id: b.id }}>
            <div className="field"><label htmlFor="quantity">Quantity *</label><input id="quantity" name="quantity" type="number" required min={1} max={1000000000} step={1} defaultValue={b.quantity} /></div>
            <div className="field"><label htmlFor="correction">Reason for the correction *</label><input id="correction" name="reason" required /></div>
          </ActionForm>
        </section>
        <section>
          <h2>{b.withdrawnReason ? 'Reinstate' : 'Withdraw'}</h2>
          <p className="soft">{b.withdrawnReason ? 'The batch counts again.' : 'For a number given by mistake, or a batch that was not produced. It is never given out again.'}</p>
          <ActionForm key={state.withdrawn} action={changeBatchState} submit={b.withdrawnReason ? 'Reinstate batch' : 'Withdraw batch'} hidden={state} danger={!b.withdrawnReason}>
            <div className="field"><label htmlFor="reason">Reason *</label><input id="reason" name="reason" required /></div>
          </ActionForm>
        </section>
      </>}>
        <section>
          <dl>
            <div><dt>Part number</dt><dd><Link href={`/part-numbers/${b.partNumberId}`}>{b.partNumber}</Link> {b.description}</dd></div>
            <div><dt>Production date</dt><dd>{b.producedOn}</dd></div>
            <div><dt>Quantity</dt><dd>{b.quantity}</dd></div>
            <div><dt>Recorded by</dt><dd>{b.addedByName}, {time(b.addedAt)}</dd></div>
            {b.withdrawnReason && <div><dt>Withdrawn because</dt><dd>{b.withdrawnReason}</dd></div>}
          </dl>
        </section>
      </Split>
    </>
  );
}
