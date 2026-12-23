import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { RequestFields } from '../../../../components/change-request.tsx';
import { get } from '../../../../lib/api.ts';
import type { Me, Questions } from '../../../../lib/types.ts';
import { submitRequest } from '../../../actions.ts';
import { Crumbs } from '../../../../components/page.tsx';

export default async function NewChange() {
  const [{ current }, me] = await Promise.all([get<{ current: { revisionId: string; questions: Questions } | null }>('classification-questions/in-force'), get<Me>('me')]);
  return (
    <>
      <Crumbs trail={[['/changes', 'Change Requests']]} />
      <h1>New Change Request</h1>
      <section>
        {current ? <ActionForm action={submitRequest} submit="Submit" keep><RequestFields revisionId={current.revisionId} questions={current.questions} test={me.testInstallation} /></ActionForm>
          : <p>Quality must first write and release the <Link href="/records/classification-questions">classification questions</Link>. They decide which path a change takes.</p>}
      </section>
    </>
  );
}
