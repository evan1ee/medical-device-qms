import { ActionForm } from '../../../../components/action-form.tsx';
import { ReviewFields } from '../../../../components/records.tsx';
import { get } from '../../../../lib/api.ts';
import { kinds } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { Listed, Person } from '../../../../lib/types.ts';
import { createReview } from '../../../actions.ts';
import { RoleNote } from '../../../../components/work-roles.tsx';
import { Crumbs } from '../../../../components/page.tsx';

export default async function NewReview() {
  const [names, people, items] = await Promise.all([lookups(), get<Person[]>('users'), Promise.all(kinds.map((k) => get<Listed[]>(k.slug)))]);
  return <><Crumbs trail={[['/reviews', 'Design reviews']]} /><h1>New design review</h1><RoleNote needs="contributor" /><section><ActionForm action={createReview} keep submit="Create review"><ReviewFields names={names} people={people} items={items} /></ActionForm></section></>;
}
