import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { Fields } from '../../../../../components/content.tsx';
import { kindBySlug } from '../../../../../lib/kinds.ts';
import { lookups } from '../../../../../lib/lookup.ts';
import { createRecord } from '../../../../actions.ts';

export default async function NewRecord({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindBySlug((await params).kind);
  if (!kind) notFound();
  return (
    <>
      <h1>New {kind.one.toLowerCase()}</h1>
      <section>
        <p className="soft">This creates a draft. You can save it incomplete and finish it later.</p>
        <ActionForm action={createRecord} submit="Create draft" hidden={{ kind: kind.slug }}><Fields kind={kind} names={await lookups()} /></ActionForm>
      </section>
    </>
  );
}
