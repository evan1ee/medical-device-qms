import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { RequestFields } from '../../../../components/change-request.tsx';
import { get } from '../../../../lib/api.ts';
import type { Questions } from '../../../../lib/types.ts';
import { submitRequest } from '../../../actions.ts';

export default async function NewChange() {
  const { current } = await get<{ current: { revisionId: string; questions: Questions } | null }>('classification-questions/in-force');
  return (
    <>
      <h1>New Change Request</h1>
      <section>
        {current ? <ActionForm action={submitRequest} submit="Submit"><RequestFields revisionId={current.revisionId} questions={current.questions} /></ActionForm>
          : <p>Quality must first write and release the <Link href="/records/classification-questions">classification questions</Link>. They decide which path a change takes.</p>}
      </section>
    </>
  );
}
