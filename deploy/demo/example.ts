import type { Services } from '@qms/api';
import { firstSetup } from '@qms/access';
import type { Actor, Tx } from '@qms/kernel';
import { changeProcedure, questionIds, activityIds, workInstruction } from './procedures.ts';

type User = Extract<Actor, { kind: 'user' }>;
type Function = 'engineering' | 'quality' | 'risk' | 'regulatory';
/** Everyone uses it. The demo can be reached only from the computer it runs on. */
export const demoPassword = 'demo-password';
const day = (after: number) => new Date(Date.now() + after * 86_400_000).toISOString().slice(0, 10);

/**
 * An invented product, and one change that waits for its last signatures. It uses the same services as the screens and signs with
 * real passwords, so every rule applies. It runs only on an empty system, because the first setup does.
 */
export async function loadExample(s: Services): Promise<{ change: string }> {
  const person = (username: string, fullName: string, ...f: Function[]) => ({ username, fullName, temporaryPassword: 'only-for-the-setup', systemAdministrator: username === 'ada', workRoles: ['contributor' as const, 'tester' as const], functions: f.map((approvalFunction) => ({ approvalFunction, capacity: 'approver' as const })) });
  await firstSetup(s.uow, s.approvers, { appointmentRecord: 'Demo with invented people', testInstallation: true, users: [person('ada', 'Ada Author'), person('eva', 'Eva Engineer', 'engineering', 'risk', 'regulatory'), person('quinn', 'Quinn Quality', 'quality')] });
  const all = await s.accounts.list(), names = new Map<string, string>(), user = async (username: string, fullName: string): Promise<User> => { await s.accounts.changePassword(username, 'only-for-the-setup', demoPassword); const { id, name } = all.find((x) => x.name === fullName)!; names.set(id, username); return { kind: 'user', id, name }; };
  const ada = await user('ada', 'Ada Author'), eva = await user('eva', 'Eva Engineer'), quinn = await user('quinn', 'Quinn Quality'), signers: Record<string, User> = { engineering: eva, risk: eva, regulatory: eva, quality: quinn };
  const run = <T>(work: (tx: Tx) => Promise<T>, actor: User = ada) => s.uow.run(actor, work), read = s.uow.read.bind(s.uow);

  const confirm = (who: User, subjectId: string, manifestHash: string, meaning: Parameters<Services['accounts']['confirmIdentity']>[2]['meaning'], approvalFunction: string | null) => s.accounts.confirmIdentity(who, { username: names.get(who.id)!, password: demoPassword }, { subjectId, manifestHash, meaning, approvalFunction });
  const approve = async (id: string) => {
    await s.packages.prepareAndSubmit(s.uow, ada, id);
    const { requiredApprovals, manifestHash } = await read((d) => s.packages.view(d, id));
    for (const f of requiredApprovals) { const who = signers[f]!, confirmation = await confirm(who, id, manifestHash, 'approved', f); await run((tx) => s.packages.sign(tx, { packageId: id, manifestHash, meaning: 'approved', approvalFunction: f, confirmation }), who); }
    await run((tx) => s.packages.release(tx, id), quinn);
  };
  const pack = async (title: string, kind: 'baseline' | 'settings', ...made: { revisionId: string }[]) => approve(await run(async (tx) => { const p = await s.packages.create(tx, { kind, title }); for (const m of made) await s.packages.addDraft(tx, p, m.revisionId); return p; }));
  const signRecord = async (recordId: string, who: User) => { const { record } = await read((d) => s.records.history(d, recordId)), v = await read((d) => s.records.latest(d, recordId)), confirmation = await confirm(who, v.id, v.contentHash, s.records.handler(record.type).meaning, null); await run((tx) => s.records.sign(tx, { versionId: v.id, contentHash: v.contentHash, confirmation }), who); return record.key; };
  const link = (type: string, from: { revisionId: string }, to: { revisionId: string }, rationale: string) => run((tx) => s.trace.link(tx, { type, dependentRevisionId: from.revisionId, upstreamRevisionId: to.revisionId, rationale }));

  const product = await run((tx) => s.product.products.create(tx, { name: 'Example tube holder', description: 'Holds an infusion tube at a bed rail. Invented for this demo.', markets: [{ market: 'EU', deviceClass: 'I', route: 'self_declaration' }, { market: 'US', deviceClass: 'II', route: '510k' }, { market: 'CN', deviceClass: 'II', route: 'registration' }] })), productItemId = product.itemId;
  const part = (partNumber: string, name: string) => run(async (tx) => { await s.product.numbers.addIfMissing(tx, { number: partNumber, type: 'part', description: name }); return s.product.parts.create(tx, { productItemId, partNumber, name }); }), partA = await part('A-100', 'Part A'), partB = await part('B-200', 'Part B');
  const need = (statement: string, source: string) => run((tx) => s.design.userNeeds.create(tx, { productItemId, statement, source })), staysIn = await need('The tube must not slip out while the patient moves.', 'Interview 3'), staysOn = await need('The holder must stay on the bed rail when someone pulls the tube.', 'Interview 5');
  const control = (description: string) => run((tx) => s.risk.controls.create(tx, { productItemId, description, type: 'design', newHazards: 'none', newHazardsAssessment: 'None found' })), holdsTube = await control('The slot of Part A holds the tube tight enough that it cannot slip out.'), holdsRail = await control('The clips of Part B are thick enough that the holder does not come off the bed rail.');
  const slot = await run((tx) => s.design.inputs.create(tx, { productItemId, statement: 'The slot of Part A is 10.00 mm wide with a tolerance of ±0.10 mm.', otherSource: '', acceptanceCriterion: 'Measured slot width of every sample', lowerLimit: '9.90', upperLimit: '10.10', unit: 'mm' }));
  const clipInput = { productItemId, statement: 'The clip of Part B is 2.00 mm thick with a tolerance of ±0.10 mm.', otherSource: '', acceptanceCriterion: 'Measured thickness of every sample', lowerLimit: '1.90', upperLimit: '2.10', unit: 'mm' }, clip = await run((tx) => s.design.inputs.create(tx, clipInput));
  const drawing = (partItemId: string, title: string, documentNumber: string, documentRevision: string) => ({ productItemId, partItemId, title, documentNumber, documentRevision, documentLocation: 'Example drawing store' }), drawingOfB = drawing(partB.itemId, 'Drawing of Part B', 'D-200', 'A');
  const drawingA = await run((tx) => s.design.outputs.create(tx, drawing(partA.itemId, 'Drawing of Part A', 'D-100', 'B'))), drawingB = await run((tx) => s.design.outputs.create(tx, drawingOfB));
  const bom = await run((tx) => s.product.boms.create(tx, { productItemId, assemblyItemId: null, name: 'Tube holder, complete', lines: [{ partItemId: partA.itemId, quantity: '1', unit: 'pcs', note: '' }, { partItemId: partB.itemId, quantity: '2', unit: 'pcs', note: 'One per side' }] }));
  await link('derived_from', slot, staysIn, 'The slot width decides how tight the tube sits'); await link('derived_from', slot, holdsTube, 'The slot is this control'); await link('fulfills', drawingA, slot, 'The drawing gives the slot width');
  await link('derived_from', clip, staysOn, 'The clip thickness decides how firmly the holder sits'); await link('derived_from', clip, holdsRail, 'The clip is this control'); await link('fulfills', drawingB, clip, 'The drawing gives the clip thickness');
  const review = async (title: string, scope: string, decisions: string, ...reviewedRevisionIds: string[]) => signRecord((await run((tx) => s.reviews.create(tx, { productItemId, title, heldOn: day(0), scope, reviewedRevisionIds, participants: [{ userId: eva.id, role: 'Engineering' }], guests: '', decisions, actions: [], fileIds: [] }))).recordId, eva);
  await review('Review of the first design', 'All requirements and drawings', 'The design can be released.', slot.revisionId, clip.revisionId, drawingA.revisionId, drawingB.revisionId);
  await pack('First release of the tube holder', 'baseline', product, partA, partB, staysIn, staysOn, holdsTube, holdsRail, slot, clip, drawingA, drawingB, bom);
  const protocol = (title: string, method: string) => run((tx) => s.verification.protocols.create(tx, { productItemId, title, purpose: 'verification', method, sampleSize: 3, sampleRationale: 'Same number as in the first series' }));
  const slotProtocol = await protocol('Slot width of Part A', 'Measure the slot of each sample with a caliper.'), clipProtocol = await protocol('Clip thickness of Part B', 'Measure the clip of each sample with a micrometer.');
  await link('checks', slotProtocol, slot, 'It measures the slot'); await link('checks', clipProtocol, clip, 'It measures the clip'); await pack('Protocols of the tube holder', 'baseline', slotProtocol, clipProtocol);

  const qsp = await run((tx) => s.procedures.create(tx, changeProcedure)), wi = await run((tx) => s.procedures.create(tx, workInstruction));
  const questions = await run((tx) => s.changes.createQuestions(tx, { settings: 'Does it change only settings of this system?', administrative: 'Does it change only wording, with no effect on the product?', major: ['Could it affect safety or performance?', 'Does it change the intended use?'] }));
  await pack('Procedures and classification questions', 'settings', qsp, wi, questions);

  const company = await run((tx) => s.regulatory.createCompany(tx, { name: 'Example Medical Devices', address: 'Example Street 1, Example City' })), lists = [];
  for (const market of ['EU', 'US', 'CN']) {
    const list = await run((tx) => s.regulatory.createRequirements(tx, market)), draft = await read((d) => s.items.revision(d, list.revisionId)), { lines } = await read((d) => s.regulatory.requirements.load(d, list.revisionId));
    await run((tx) => s.regulatory.editRequirements(tx, list.revisionId, { checkedAgainst: 'Only for this demo. Nobody compared this list with the law.', lines }, draft.contentHash)); lists.push(list);
  }
  await pack('Company and market requirements', 'settings', company, ...lists);
  // The file for the EU is begun, so the one for the US starts with its evidence.
  const file = await run((tx) => s.regulatory.startFile(tx, productItemId, 'EU')), opened = await read((d) => s.regulatory.view(d, file.itemId)), numberOf = (itemId: string) => read(async (d) => (await s.items.item(d, itemId)).key), productKey = await numberOf(productItemId), protocolKey = await numberOf(slotProtocol.itemId);
  const answers: Record<string, [note: string, evidence: string[]]> = { description: ['The product record describes it.', [productKey]], classification: ['Class I, own declaration.', [productKey]], verification: ['', [protocolKey]], electrical: ['The holder has no electrical parts.', []], software: ['The holder has no software.', []], sterility: ['It is not sterile.', []] };
  await run((tx) => s.regulatory.editFile(tx, file.revisionId, { lines: opened.rows.map(({ requirement: { code, topic } }) => { const a = answers[topic]; return { code, applies: !a ? '' : a[1].length ? 'yes' : 'no', note: a?.[0] ?? '', evidence: (a?.[1] ?? []).map((k) => ({ key: k, version: null })) }; }) }, opened.revision.contentHash));

  const why = 'Two clips broke in a trial with an invented prototype';
  const id = await run((tx) => s.changes.submit(tx, {
    title: 'Thicker clip on Part B', description: 'Clip thickness of Part B from 2.00 mm to 2.40 mm, tolerance ±0.10 mm as before', reason: why, origin: '', questionsRevisionId: questions.revisionId, answers: { settings: 'no', administrative: 'no', major: ['yes', 'no'] }, answersReason: 'The clip keeps the holder on the bed rail', plannedOn: day(60), responsibleId: ada.id,
    affected: [{ itemId: clip.itemId, revisionId: clip.revisionId, changes: true, note: 'New limits' }, { itemId: drawingB.itemId, revisionId: drawingB.revisionId, changes: true, note: 'New thickness' }],
  })), view = () => read((d) => s.changes.view(d, id));
  const { hash, key } = await view(); await run((tx) => s.changes.decide(tx, id, { decision: 'accepted', path: 'major', reason: '', basedOn: hash }), quinn);

  const draftOf = async (itemId: string) => { const revisionId = await run((tx) => s.changes.openDraft(tx, id, itemId)); return { revisionId, basedOn: (await read((d) => s.items.revision(d, revisionId))).contentHash }; };
  const newClip = await draftOf(clip.itemId), newDrawing = await draftOf(drawingB.itemId);
  await run((tx) => s.design.inputs.edit(tx, newClip.revisionId, { ...clipInput, statement: 'The clip of Part B is 2.40 mm thick with a tolerance of ±0.10 mm.', lowerLimit: '2.30', upperLimit: '2.50' }, newClip.basedOn));
  await run((tx) => s.design.outputs.edit(tx, newDrawing.revisionId, { ...drawingOfB, documentRevision: 'B' }, newDrawing.basedOn));
  const transfer = await run((tx) => s.design.transfers.create(tx, { productItemId, partItemId: partB.itemId, title: 'Part B with a thicker clip', manufacturingDocuments: 'Drawing D-200 revision B', workInstructions: 'No change', inspection: 'Clip thickness 2.30 to 2.50 mm', readiness: 'Same machine and settings, checked with three samples' }));

  /** Decides on every record that the search finds, until nothing is new. */
  const plan = async () => (await read((d) => s.changes.plans.view(d, id)))!, changing = [clip.itemId, drawingB.itemId, transfer.itemId];
  const savePlan = async () => {
    const p = await plan(), impacts: { itemId: string; revisionId: string; changes: boolean; note: string }[] = [];
    for (const itemId of new Set([...changing, ...p.rows.map((r) => r.itemId)])) impacts.push({ itemId, revisionId: (await read(async (d) => (await s.items.released(d, itemId)) ?? (await s.items.open(d, itemId))))!.id, changes: changing.includes(itemId), note: changing.includes(itemId) ? 'Follows the new thickness' : 'Read again. It stays as it is' });
    await run((tx) => s.changes.plans.edit(tx, p.revision.id, { goal: 'The clip of Part B no longer breaks', risk: 'The clip keeps the holder on the bed rail. A thicker clip makes this control stronger.', tests: 'Measure the clip thickness of three samples with the released protocol', actions: [{ id: null, text: 'Tell the team in production about drawing D-200 revision B', ownerId: ada.id, dueOn: day(30) }], impacts }, p.revision.contentHash));
  };
  await run((tx) => s.changes.plans.start(tx, id)); await savePlan(); await savePlan();
  for (const l of await read((d) => s.trace.links(d, { upstreamItemIds: [clip.itemId] }))) if (['draft', 'released'].includes(l.dependentStatus)) await run((tx) => s.trace.assess(tx, { linkId: l.id, upstreamRevisionId: newClip.revisionId, rationale: 'Read against the new limits' }));

  const assessment = () => read((d) => s.changes.assessments.view(d, id)), answer = (question: string, said: 'yes' | 'no', reason: string) => ({ procedureRevisionId: qsp.revisionId, question, answer: said, reason });
  await run((tx) => s.changes.assessments.answer(tx, id, [answer(questionIds.fit, 'no', 'The clip touches only the bed rail'), answer(questionIds.process, 'no', 'Same machine and settings'), answer(questionIds.use, 'no', 'The holder is used as before')]));
  const body = (await assessment()).activities.find((a) => a.id.endsWith(activityIds.regulatory))!; await run((tx) => s.changes.assessments.decide(tx, id, { activity: body.id, applies: true, reason: 'Every change of a control is looked at', seen: body.seen }), eva);
  const { hash: assessed } = await assessment(); await run((tx) => s.changes.assessments.confirm(tx, id, assessed));
  const p = await plan(); await run((tx) => s.changes.plans.giveFirstView(tx, p.revision.id, p.markets.map((m) => ({ market: m.code, view: 'not_needed' as const, reason: 'The intended use and the principle of the clip stay the same' })), p.revision.contentHash), eva);
  await approve(await run((tx) => s.changes.openGate1(tx, id)));

  const { recordId: test } = await run((tx) => s.verification.startTest(tx, { protocolItemId: clipProtocol.itemId, outputRevisionId: newDrawing.revisionId })), started = await read((d) => s.records.latest(d, test));
  await run((tx) => s.verification.recordTest(tx, started.id, { testedOn: day(0), samples: 'Three invented samples', equipment: [{ name: 'Micrometer 4', calibrationDue: day(200), note: '' }], notes: '', fileIds: [], results: ['2.41', '2.38', '2.43'].map((value, i) => ({ sample: String(i + 1), entries: [{ value, observation: '', result: 'pass' as const }] })) }, started.contentHash));
  const testKey = await signRecord(test, ada), set = await run((tx) => s.evidence.submit(tx, { title: 'Clip thickness of Part B', recordIds: [test] }));
  for (const f of ['engineering', 'quality'] as const) { const { manifestHash } = await read((d) => s.evidence.set(d, set)), confirmation = await confirm(signers[f]!, set, manifestHash, 'approved', f); await run((tx) => s.evidence.approve(tx, { setId: set, manifestHash, approvalFunction: f, confirmation }), signers[f]!); }
  const reviewKey = await review('Review of the thicker clip', 'New requirement and drawing of Part B', 'The change can be released.', newClip.revisionId, newDrawing.revisionId);

  const release = () => read((d) => s.changes.releases.view(d, id));
  const { stateHash } = await release(); await run((tx) => s.changes.releases.saveReview(tx, id, { results: 'All three samples are within 2.30 to 2.50 mm.', controls: 'The control stays and gets stronger.', residualRisk: 'Not higher than before.', notes: [], stateHash }, null));
  await approve(await run((tx) => s.changes.openGate2(tx, id)));
  const none = (note: string) => ({ effect: 'none' as const, note });
  await run((tx) => s.changes.releases.saveEffectivity(tx, id, { start: { from: 'release', value: '' }, stock: none('No stock, invented product'), inWork: none('No parts in work'), inField: none('Never delivered') }, null));
  const r = await release(); await run((tx) => s.changes.releases.decideOnMarkets(tx, id, { markets: r.markets.map((m) => ({ market: m.code, report: 'none' as const, reason: 'The intended use and the principle stay the same', answer: '', dueOn: '' })), seenHash: r.seenHash }, r.decision!.revision.contentHash), eva);

  const keyOf = async (itemId: string) => (await read((d) => s.items.item(d, itemId))).key, shown: Record<string, [string, string[]]> = {
    [activityIds.request]: ['Both changed records are named in the request.', [key]], [activityIds.verify]: ['Three samples were measured against the new limits.', [testKey]], [activityIds.risk]: ['The control was read again. It gets stronger.', [await keyOf(holdsRail.itemId)]],
    [activityIds.review]: ['Held and signed.', [reviewKey]], [activityIds.transfer]: ['Prepared. It is released with this change.', [await keyOf(transfer.itemId)]], [activityIds.regulatory]: ['The Release Decision holds the answer for the EU, the US and China: no authority has to be told.', [key]],
  };
  for (const a of (await assessment()).confirmed!.activities.filter((x) => x.state === 'required')) { const [text, evidence] = shown[a.id.split('/')[1]!]!; await run((tx) => s.changes.assessments.recordOutcome(tx, id, a.id, { text, evidence })); }
  await s.packages.prepareAndSubmit(s.uow, ada, await run((tx) => s.changes.openRelease(tx, id)));
  return { change: key };
}
