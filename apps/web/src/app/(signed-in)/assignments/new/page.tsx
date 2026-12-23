import { ActionForm } from '../../../../components/action-form.tsx';
import { AgentsOff } from '../../../../components/ai-work.tsx';
import { get } from '../../../../lib/api.ts';
import type { Listed, Me } from '../../../../lib/types.ts';
import { requestAssignment } from '../../../actions.ts';
import { Crumbs } from '../../../../components/page.tsx';

export default async function NewAssignment() {
  if (!(await get<Me>('me')).testInstallation) return <><Crumbs trail={[['/assignments', 'Assignments']]} /><h1>New assignment</h1><section><AgentsOff /></section></>;
  const products = await get<Listed[]>('products');
  return (
    <>
      <Crumbs trail={[['/assignments', 'Assignments']]} />
      <h1>New assignment</h1>
      <section>
        <ActionForm action={requestAssignment} submit="Create assignment" keep>
          <div className="field"><label htmlFor="productItemId">Product *</label><select id="productItemId" name="productItemId" required defaultValue=""><option value="">Choose…</option>{products.map((p) => <option key={p.item.id} value={p.item.id}>{p.item.key} {String((p.open ?? p.released)!.content.name)}</option>)}</select><small>The agent can read the records of this product and the released procedures, and nothing else. It never sees records marked as containing personal data.</small></div>
          <div className="field"><label htmlFor="objective">What should be done *</label><textarea id="objective" name="objective" rows={3} required aria-describedby="objective-help" /><small id="objective-help">In your own words, with exact values. For example: Change the slot tolerance of Part A from ±0.10 mm to ±0.05 mm.</small></div>
          <div className="field"><label htmlFor="firstAssessment">Your own first assessment *</label><textarea id="firstAssessment" name="firstAssessment" rows={4} required aria-describedby="first-help" /><small id="first-help">What you expect to be affected, including risk. Write it before the agent looks, so that its view does not replace yours.</small></div>
          <p className="error">Use only invented data. The system can’t check this.</p>
          <div className="field"><label className="check"><input type="checkbox" name="noPersonalData" required /> My text contains no personal data.</label></div>
        </ActionForm>
      </section>
    </>
  );
}
