import { notFound, redirect } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { Fields } from '../../../../../components/content.tsx';
import { kindBySlug, lower, startedElsewhere } from '../../../../../lib/kinds.ts';
import { lookups } from '../../../../../lib/lookup.ts';
import { createRecord } from '../../../../actions.ts';
import { RoleNote } from '../../../../../components/work-roles.tsx';
import { Crumbs } from '../../../../../components/page.tsx';

export default async function NewRecord({ params }: { params: Promise<{ kind: string }> }) {
  const kind = kindBySlug((await params).kind);
  if (!kind) notFound();
  if (startedElsewhere[kind.slug]) redirect(startedElsewhere[kind.slug]!);
  return (
    <>
      <Crumbs trail={[[`/records/${kind.slug}`, kind.many]]} />
      <h1>New {lower(kind.one)}</h1>
      <RoleNote needs="contributor" />
      <section>
        <p className="soft">This creates a draft. You can save it incomplete and finish it later.{kind.fields.some((f) => f.later) && ' More fields appear once the draft exists.'}</p>
        <ActionForm action={createRecord} submit="Create draft" keep hidden={{ recordKind: kind.slug }}><Fields kind={kind} names={await lookups()} /></ActionForm>
      </section>
    </>
  );
}
