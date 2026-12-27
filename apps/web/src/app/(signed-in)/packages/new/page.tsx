import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { createPackage } from '../../../actions.ts';
import { RoleNote } from '../../../../components/work-roles.tsx';
import { Crumbs } from '../../../../components/page.tsx';

export default function NewPackage() {
  return (
    <>
      <Crumbs trail={[['/packages', 'Packages']]} />
      <h1>New package</h1>
      <RoleNote needs="contributor" />
      <p className="soft">This is for new records. To change something already released, start from its <Link href="/changes">Change Request</Link>.</p>
      <section>
        <ActionForm action={createPackage} submit="Create package">
          <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" required /></div>
          <div className="field"><label htmlFor="kind">Kind *</label><select id="kind" name="kind" defaultValue="baseline">
            <option value="baseline">Baseline: first release of new records</option>
            <option value="settings">Settings: first release of templates or classification questions</option>
          </select></div>
        </ActionForm>
      </section>
    </>
  );
}
