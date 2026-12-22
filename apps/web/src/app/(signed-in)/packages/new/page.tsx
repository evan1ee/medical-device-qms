import { ActionForm } from '../../../../components/action-form.tsx';
import { createPackage } from '../../../actions.ts';

export default function NewPackage() {
  return (
    <>
      <h1>New package</h1>
      <section>
        <ActionForm action={createPackage} submit="Create package">
          <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" required /></div>
          <div className="field"><label htmlFor="kind">Kind *</label><select id="kind" name="kind" defaultValue="baseline">
            <option value="baseline">Baseline: first release of new records</option>
            <option value="change:minor">Minor change of released records</option>
            <option value="change:major">Major change of released records</option>
            <option value="settings">Settings: document templates</option>
            <option value="administrative">Administrative correction, no change in meaning</option>
          </select></div>
          <div className="field"><label htmlFor="changeRequestRef">Change Request reference</label><input id="changeRequestRef" name="changeRequestRef" aria-describedby="cr-help" /><small id="cr-help">Needed for every change of something already released.</small></div>
        </ActionForm>
      </section>
    </>
  );
}
