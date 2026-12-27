'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api, Refusal, SESSION_COOKIE } from '../lib/api.ts';
import { kindBySlug, suggestedKind, type Kind } from '../lib/kinds.ts';
import { listFiles } from '../lib/lookup.ts';
import { parseText, pictureFiles, TextError, type PictureFile } from '../lib/text.ts';
import { numberTypeNames, type AgentTask, type Assignment, type Content, type Preview, type Problem, type Procedure } from '../lib/types.ts';

export type FormState = { error?: string; problems?: Problem[]; preview?: Preview; done?: number; password?: { name: string; value: string }; key?: { name: string; value: string }; app?: { token: string; secret: string; picture: { size: number; path: string } } };
type Data = FormData;
const text = (d: Data, name: string) => String(d.get(name) ?? '');

async function attempt(work: () => Promise<string | void>): Promise<FormState> {
  let next: string | void;
  try { next = await work(); } catch (e) {
    if (e instanceof Refusal) return { error: e.message, problems: e.problems };
    throw e;
  }
  revalidatePath('/', 'layout');
  if (next) redirect(next);
  return { done: Date.now() };
}

export async function signIn(_: FormState, d: Data) {
  return attempt(async () => {
    const { token } = await api<{ token: string }>('POST', 'sign-in', { username: text(d, 'username'), password: text(d, 'password'), code: text(d, 'code') });
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' });
    return '/';
  });
}
export async function changePassword(_: FormState, d: Data) {
  if (text(d, 'newPassword') !== text(d, 'repeated')) return { error: 'The new passwords are not the same.' };
  return attempt(async () => {
    await api('POST', 'change-password', { username: text(d, 'username'), currentPassword: text(d, 'currentPassword'), newPassword: text(d, 'newPassword'), code: text(d, 'code') });
    return '/sign-in?changed=1';
  });
}
export async function beginApp(_: FormState, d: Data): Promise<FormState> {
  let app: FormState['app'];
  const state = await attempt(async () => {
    app = await api<NonNullable<FormState['app']>>('POST', 'app-setup', { username: text(d, 'username'), password: text(d, 'password'), key: text(d, 'key') });
  });
  return app ? { app } : state;
}
export async function confirmApp(_: FormState, d: Data) {
  return attempt(async () => { await api('POST', 'app-setup/confirmation', { token: text(d, 'token'), code: text(d, 'code') }); return '/sign-in?app=1'; });
}
export async function signOut() {
  await api('POST', 'sign-out');
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/sign-in');
}

async function givePassword(name: string, path: string, body: object): Promise<FormState> {
  let value = '';
  const state = await attempt(async () => { value = (await api<{ temporaryPassword: string }>('POST', path, body)).temporaryPassword; });
  return state.error ? state : { ...state, password: { name, value } };
}
export async function giveAppKey(_: FormState, d: Data): Promise<FormState> {
  let value = '';
  const [userId = '', name = ''] = text(d, 'person').split('|'), state = await attempt(async () => { value = (await api<{ key: string }>('POST', `users/${userId}/app-key`, { reason: text(d, 'reason') })).key; });
  return state.error ? state : { ...state, key: { name, value } };
}
const role = (d: Data) => { const [userId = '', name = ''] = text(d, 'place').split('|'); return { userId, body: { role: name, reason: text(d, 'reason') } }; };
export async function giveRole(_: FormState, d: Data) { const { userId, body } = role(d); return attempt(() => api('POST', `users/${userId}/roles`, body)); }
export async function endRole(_: FormState, d: Data) { const { userId, body } = role(d); return attempt(() => api('POST', `users/${userId}/roles/end`, body)); }
export async function checkAccounts(_: FormState, d: Data) { return attempt(() => api('POST', 'account-checks', { hash: text(d, 'hash'), note: text(d, 'note') })); }
const described = (d: Data) => ({ type: text(d, 'type'), description: text(d, 'description') });
export async function assignNumber(_: FormState, d: Data) { return attempt(async () => `/part-numbers/${(await api<{ id: string }>('POST', 'part-numbers', described(d))).id}`); }
/** Rows as they are copied from a spreadsheet: number, type, description. */
export async function addNumbers(_: FormState, d: Data) {
  return attempt(async () => {
    const rows = text(d, 'rows').split('\n').flatMap((line, i) => {
      if (!line.trim()) return [];
      const [number = '', type = '', ...rest] = line.split(/\t|;/).map((x) => x.trim()), found = Object.entries(numberTypeNames).find(([, name]) => name.toLowerCase() === type.toLowerCase())?.[0];
      if (!number || !found || !rest.join('; ')) throw new Refusal(`Line ${i + 1}: write the number, the type (${Object.values(numberTypeNames).join(', ')}) and the description, separated by a tab or a semicolon.`);
      return [{ number, type: found, description: rest.join('; ') }];
    });
    if (!rows.length) throw new Refusal('There is no number to add.');
    await api('POST', 'part-numbers/existing', { rows });
  });
}
export async function correctNumber(_: FormState, d: Data) { return attempt(() => api('PUT', `part-numbers/${text(d, 'id')}`, described(d))); }
export async function changeNumberState(_: FormState, d: Data) { return attempt(() => api('POST', `part-numbers/${text(d, 'id')}/${text(d, 'withdrawn') === 'yes' ? 'reinstatement' : 'withdrawal'}`, { reason: text(d, 'reason') })); }
export async function assignBatch(_: FormState, d: Data) { return attempt(async () => `/batches/${(await api<{ id: string }>('POST', 'batches', { partNumberId: text(d, 'partNumberId'), producedOn: text(d, 'producedOn'), quantity: Number(text(d, 'quantity')) })).id}`); }
export async function correctBatch(_: FormState, d: Data) { return attempt(() => api('PUT', `batches/${text(d, 'id')}`, { quantity: Number(text(d, 'quantity')), reason: text(d, 'reason') })); }
export async function changeBatchState(_: FormState, d: Data) { return attempt(() => api('POST', `batches/${text(d, 'id')}/${text(d, 'withdrawn') === 'yes' ? 'reinstatement' : 'withdrawal'}`, { reason: text(d, 'reason') })); }
export async function createAccount(_: FormState, d: Data) { return givePassword(text(d, 'fullName'), 'users', { username: text(d, 'username'), fullName: text(d, 'fullName'), systemAdministrator: d.has('systemAdministrator') }); }
/** Both give a new temporary password, so they share one form and the password stays visible after the page updates. */
export async function resetOrReactivate(_: FormState, d: Data) { return givePassword(text(d, 'name'), `users/${text(d, 'userId')}/${text(d, 'active') === 'yes' ? 'password-reset' : 'reactivation'}`, { reason: text(d, 'reason') }); }
export async function deactivateAccount(_: FormState, d: Data) { return attempt(() => api('POST', `users/${text(d, 'userId')}/deactivation`, { reason: text(d, 'reason') })); }

const files = (d: Data) => d.getAll('fileIds').map(String);
const typedText = (source: string, pictures: PictureFile[]) => { try { return parseText(source, pictures); } catch (e) { if (e instanceof TextError) throw new Refusal(e.message.replace(/\.$/, '')); throw e; } };
type TypedPart = { id: string | null; type: string; content?: string };
async function contentFrom(kind: Kind, d: Data): Promise<Content> {
  const pictures = kind.fields.some((f) => f.input === 'texts') ? pictureFiles(await listFiles()) : [];
  return Object.fromEntries(kind.fields.filter((f) => f.input !== 'market').map((f) => { // The market of a list never changes.
    const value = text(d, f.name).trim();
    switch (f.input) {
      case 'number': return [f.name, value === '' ? null : value.replace(',', '.')];
      case 'count': return [f.name, value === '' ? null : Number(value)];
      case 'files': return [f.name, files(d)];
      case 'record': case 'file': case 'date': case 'plan revision': case 'template': return [f.name, value || null];
      case 'check': return [f.name, d.has(f.name)];
      case 'drawing': return [f.name, value ? JSON.parse(value) : null]; // The API checks it.
      case 'mapping': return [f.name, d.getAll(f.name).map(String).filter(Boolean).map((e) => JSON.parse(e))];
      case 'texts': { const bodies = d.getAll('textBody').map(String); return [f.name, d.getAll('textPlace').map((blockId, i) => ({ blockId: String(blockId), content: typedText(bodies[i]!, pictures) }))]; }
      case 'bom lines': return [f.name, rows(d, 'part', 'quantity', 'unit', 'lineNote').map(([partItemId, quantity, unit, note]) => ({ partItemId: partItemId!, quantity: quantity!.replace(',', '.'), unit: unit!, note: note! }))];
      case 'markets': return [f.name, d.getAll('marketPath').map(String).filter(Boolean).map((v) => { const [market, deviceClass, route] = v.split('|'); return { market: market!, deviceClass: deviceClass!, route: route! }; })];
      case 'requirements': { const at = (column: string) => d.getAll(column).map((v) => String(v).trim()), [title, citation, topic, shows] = ['reqTitle', 'reqCitation', 'reqTopic', 'reqShows'].map(at) as [string[], string[], string[], string[]];
        // Only an empty one is dropped. One without a code stays, so the API can say what is missing.
        return [f.name, at('reqCode').flatMap((code, i) => (code || title[i] || citation[i] || shows[i] ? [{ code, title: title[i]!, citation: citation[i]!, topic: topic[i]!, shows: shows[i]!, classes: at(`reqClasses-${i}`), routes: at(`reqRoutes-${i}`) }] : []))]; }
      case 'procedure': case 'with the procedure': return [f.name, JSON.parse(value || '[]') as Procedure['sections']]; // The API checks it.
      case 'template parts': return [f.name, (JSON.parse(value || '[]') as TypedPart[]).map((p) => (p.type === 'fixed' ? { ...p, content: typedText(p.content!, []) } : p))];
      case 'rating': return [f.name, value === '' ? null : Number(value)];
      case 'levels': return [f.name, value.split('\n').map((l) => l.trim()).filter(Boolean)];
      case 'probabilities': return [f.name, d.getAll(f.name).map(Number)];
      case 'acceptability': return [f.name, d.getAll(f.name).map(String)];
      default: return [f.name, value];
    }
  }));
}
const kindOf = (d: Data) => { const kind = kindBySlug(text(d, 'recordKind')); if (!kind) throw new Refusal('Unknown kind of record.'); return kind; };

export async function createRecord(_: FormState, d: Data) {
  return attempt(async () => { const kind = kindOf(d); return `/items/${(await api<{ itemId: string }>('POST', kind.slug, await contentFrom(kind, d))).itemId}`; });
}
export async function saveDraft(_: FormState, d: Data) {
  return attempt(async () => { const kind = kindOf(d); await api('PUT', `${kind.slug}/drafts/${text(d, 'revisionId')}`, { content: await contentFrom(kind, d), basedOn: text(d, 'basedOn') }); });
}
export async function startMarketFile(_: FormState, d: Data) { return attempt(async () => `/market-files/${(await api<{ itemId: string }>('POST', 'market-files', { productItemId: text(d, 'productItemId'), market: text(d, 'market') })).itemId}`); }
export async function startRequirements(_: FormState, d: Data) { return attempt(async () => `/items/${(await api<{ itemId: string }>('POST', 'market-requirements', { market: text(d, 'market') })).itemId}`); }
export async function saveMarketFile(_: FormState, d: Data) {
  const lines = d.getAll('code').map(String).map((code) => ({ code, applies: text(d, `applies-${code}`), note: text(d, `note-${code}`), evidence: [
    ...d.getAll(`evidence-${code}`).map(String).filter(Boolean).map((e) => ({ key: e.slice(0, e.indexOf('|')), version: e.slice(e.indexOf('|') + 1) as string | null })),
    ...text(d, `add-${code}`).split(/[\s,;]+/).filter(Boolean).map((key) => ({ key: key.toUpperCase(), version: null }))] }));
  return attempt(() => api('PUT', `market-files/drafts/${text(d, 'revisionId')}`, { content: { lines }, basedOn: text(d, 'basedOn') }));
}
export async function revise(_: FormState, d: Data) { return attempt(async () => { await api('POST', `items/${text(d, 'itemId')}/drafts`, { changeRequestId: text(d, 'changeRequestId') }); }); }
export async function discard(_: FormState, d: Data) { return attempt(() => api('POST', `drafts/${text(d, 'revisionId')}/discard`, { reason: text(d, 'reason') })); }

const seen = (d: Data) => { const [upstreamRevisionId, upstreamHash] = text(d, 'upstream').split('|'); return { upstreamRevisionId, upstreamHash, rationale: text(d, 'rationale') }; };
export async function addLink(_: FormState, d: Data) { return attempt(async () => {
    const [type, upstreamRevisionId, upstreamHash] = text(d, 'upstream').split('|');
    await api('POST', 'links', { type, dependentRevisionId: text(d, 'revisionId'), upstreamRevisionId, upstreamHash, rationale: text(d, 'rationale') });
  }); }
export async function assessLink(_: FormState, d: Data) { return attempt(() => api('POST', `links/${text(d, 'linkId')}/assessments`, seen(d))); }
export async function removeLink(_: FormState, d: Data) { return attempt(() => api('POST', `links/${text(d, 'linkId')}/removal`, { reason: text(d, 'reason') })); }

export async function createPackage(_: FormState, d: Data) { return attempt(async () => `/packages/${(await api<{ id: string }>('POST', 'packages', { kind: text(d, 'kind'), title: text(d, 'title') })).id}`); }

const request = (d: Data) => ({
  ...Object.fromEntries(['title', 'description', 'reason', 'origin', 'replayOf', 'questionsRevisionId'].map((f) => [f, text(d, f)])),
  answers: { settings: d.get('settings'), administrative: d.get('administrative'), major: Array.from({ length: Number(text(d, 'majorQuestions')) }, (_, i) => d.get(`major-${i}`)) },
  answersReason: text(d, 'answersReason'), plannedOn: text(d, 'plannedOn') || null, responsibleId: text(d, 'responsibleId') || null,
  affected: d.getAll('affected').map(String).flatMap((value, i) => { const [itemId, revisionId] = value.split('|'), decision = String(d.getAll('affectedDecision')[i]); return itemId && decision ? [{ itemId, revisionId: String(d.get(`affected-now-${itemId}`) ?? revisionId), changes: decision === 'changes', note: String(d.getAll('affectedNote')[i] ?? '') }] : []; }),
});
const step = (d: Data, name: string) => `change-requests/${text(d, 'requestId')}/${name}`;
export async function submitRequest(_: FormState, d: Data) { return attempt(async () => `/changes/${(await api<{ id: string }>('POST', 'change-requests', request(d))).id}`); }
export async function editRequest(_: FormState, d: Data) { return attempt(() => api('PUT', `change-requests/${text(d, 'requestId')}`, { content: request(d), basedOn: text(d, 'basedOn') })); }
export async function submitPrepared(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'submission'), { content: request(d), basedOn: text(d, 'basedOn') })); }
export async function withdrawPrepared(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'withdrawal'), { reason: text(d, 'reason') })); }
/** Only questions that were answered here are sent, so an agent's answer stays an agent's answer until a person gives their own. */
export async function answerProcedures(_: FormState, d: Data) {
  const answers = d.getAll('question').map(String).flatMap((name) => { const [procedureRevisionId, question] = name.split('|'), answer = text(d, `answer-${name}`); return answer ? [{ procedureRevisionId, question, answer, reason: text(d, `why-${name}`) }] : []; });
  return answers.length ? attempt(() => api('POST', step(d, 'assessment/answers'), { answers })) : { error: 'Answer at least one question.' };
}
export async function decideActivity(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'assessment/decisions'), { activity: text(d, 'activity'), applies: text(d, 'applies') === 'yes', reason: text(d, 'reason'), seen: text(d, 'seen') })); }
export async function confirmAssessment(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'assessment/confirmation'), { hash: text(d, 'hash') })); }
export async function recordActivity(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'assessment/outcomes'), { activity: text(d, 'activity'), text: text(d, 'outcome'), evidence: text(d, 'evidence').split(/[\s,]+/).filter(Boolean) })); }
export async function makeDraftPdf(_: FormState, d: Data) { return attempt(async () => { await api('POST', step(d, 'draft-pdfs'), { kind: text(d, 'kind') }); }); }
export async function decideRequest(_: FormState, d: Data) {
  const [decision, path] = text(d, 'decision').split(':'), intoId = text(d, 'intoId');
  if (decision === 'merged' && !intoId) return { error: 'Choose the request it is merged into.' };
  const safetyCase = text(d, 'safetyCase').trim();
  if (safetyCase && decision === 'rejected') return { error: 'A rejected request cannot be marked urgent. Empty the safety case number.' };
  return attempt(() => api('POST', step(d, 'decisions'), { decision, basedOn: text(d, 'basedOn'), reason: text(d, 'reason'), ...(path ? { path } : {}), ...(decision === 'merged' ? { intoId } : {}), ...(safetyCase ? { safetyCase } : {}) }));
}
export async function returnRequest(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'return'), { reason: text(d, 'reason') })); }
export async function startPlan(_: FormState, d: Data) { return attempt(async () => { await api('POST', step(d, 'plan')); return `/changes/${text(d, 'requestId')}/plan`; }); }
export async function savePlan(_: FormState, d: Data) {
  // A record without a decision is left out. If the search still finds it, it comes back as undecided.
  const impacts = d.getAll('itemId').map(String).flatMap((itemId) => {
    const decision = text(d, `decision-${itemId}`), checked = d.get(`checked-${itemId}`);
    return decision ? [{ itemId, revisionId: String(checked ?? text(d, `revision-${itemId}`)), changes: decision === 'changes', note: text(d, `note-${itemId}`) }] : [];
  });
  const [addId, addRevision] = text(d, 'add').split('|');
  if (addId) impacts.push({ itemId: addId, revisionId: addRevision!, changes: text(d, 'addDecision') === 'changes', note: text(d, 'addNote') });
  return attempt(() => api('PUT', `change-plans/drafts/${text(d, 'revisionId')}`, { content: { goal: text(d, 'goal'), risk: text(d, 'risk'), tests: text(d, 'tests'), impacts, actions: rows(d, 'action', 'actionId', 'owner', 'dueOn').map(([what, id, ownerId, dueOn]) => ({ id: id || null, text: what, ownerId, dueOn })) }, basedOn: text(d, 'basedOn') }));
}
export async function addFollowUp(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'actions'), { text: text(d, 'action'), ownerId: text(d, 'owner'), dueOn: text(d, 'dueOn') })); }
export async function finishFollowUp(_: FormState, d: Data) { return attempt(() => api('POST', step(d, `actions/${text(d, 'actionId')}/outcome`), { outcome: text(d, 'outcome') })); }
export async function closeChange(_: FormState, d: Data) { return attempt(() => api('POST', step(d, 'closure'), { note: text(d, 'note'), basedOn: text(d, 'basedOn') })); }
export async function makeAuditPackage(_: FormState, d: Data) { return attempt(async () => { await api('POST', step(d, 'audit-packages')); }); }
export async function giveFirstView(_: FormState, d: Data) { return attempt(() => api('POST', `change-plans/drafts/${text(d, 'revisionId')}/first-view`, { views: d.getAll('market').map(String).map((m) => ({ market: m, view: text(d, `view-${m}`), reason: text(d, `reason-${m}`) })), basedOn: text(d, 'basedOn') })); }
export async function openGate1(_: FormState, d: Data) { return attempt(async () => `/packages/${(await api<{ id: string }>('POST', step(d, 'gate-1'))).id}`); }
const basedOn = (d: Data) => text(d, 'basedOn') || null;
export async function saveEvidenceReview(_: FormState, d: Data) {
  const notes = d.getAll('recordId').map(String).map((recordId) => ({ recordId, note: text(d, `note-${recordId}`) }));
  return attempt(() => api('PUT', step(d, 'review'), { content: { results: text(d, 'results'), controls: text(d, 'controls'), residualRisk: text(d, 'residualRisk'), notes, stateHash: text(d, 'stateHash') }, basedOn: basedOn(d) }));
}
export async function saveEffectivity(_: FormState, d: Data) {
  const part = (name: string) => ({ effect: text(d, `${name}-effect`), note: text(d, `${name}-note`) }), from = text(d, 'from');
  return attempt(() => api('PUT', step(d, 'effectivity'), { content: { start: { from, value: from === 'release' ? '' : text(d, 'value') }, stock: part('stock'), inWork: part('inWork'), inField: part('inField') }, basedOn: basedOn(d) }));
}
export async function decideOnMarkets(_: FormState, d: Data) {
  const markets = d.getAll('market').map(String).map((m) => ({ market: m, report: text(d, `report-${m}`), reason: text(d, `reason-${m}`), answer: text(d, `answer-${m}`), dueOn: text(d, `due-${m}`) }));
  return attempt(() => api('POST', step(d, 'regulatory-decision'), { markets, seenHash: text(d, 'seenHash'), basedOn: basedOn(d) }));
}
export async function openGate2(_: FormState, d: Data) { return attempt(async () => `/packages/${(await api<{ id: string }>('POST', step(d, 'gate-2'))).id}`); }
export async function openRelease(_: FormState, d: Data) { return attempt(async () => `/packages/${(await api<{ id: string }>('POST', step(d, 'release-package'))).id}`); }
export async function openPackage(_: FormState, d: Data) { return attempt(async () => `/packages/${(await api<{ id: string }>('POST', step(d, 'packages'), { title: text(d, 'title') })).id}`); }
const pkg = (d: Data, step: string) => `packages/${text(d, 'packageId')}/${step}`;
export async function addDraft(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'entries'), { action: 'release', revisionId: text(d, 'revisionId') })); }
export async function addWithdrawal(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'entries'), { action: 'withdraw', itemId: text(d, 'itemId'), reason: text(d, 'reason') })); }
export async function removeEntry(_: FormState, d: Data) { return attempt(() => api('DELETE', pkg(d, `entries/${text(d, 'itemId')}`))); }
export async function submitPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'submission'))); }
export async function returnPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'return'), { reason: text(d, 'reason') })); }
export async function cancelPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'cancellation'), { reason: text(d, 'reason') })); }
export async function releasePackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'release'))); }

/** Re-authenticates for one signature. The hash is the content that was on the signer's screen (SIG-1, SIG-3). */
async function confirm(d: Data, subjectId: string, manifestHash: string, meaning: string, approvalFunction: string | null) {
  return (await api<{ confirmation: string }>('POST', 'signature-confirmations', { username: text(d, 'username'), password: text(d, 'password'), subjectId, manifestHash, meaning, approvalFunction })).confirmation;
}
export async function signPackage(_: FormState, d: Data) {
  return attempt(async () => {
    const [meaning, approvalFunction] = text(d, 'meaning').split(':'), packageId = text(d, 'packageId'), manifestHash = text(d, 'manifestHash');
    const confirmation = await confirm(d, packageId, manifestHash, meaning!, approvalFunction ?? null);
    await api('POST', `packages/${packageId}/signatures`, { manifestHash, meaning, confirmation, ...(approvalFunction ? { approvalFunction } : {}) });
  });
}
export async function signRecord(_: FormState, d: Data) {
  return attempt(async () => {
    const versionId = text(d, 'versionId'), contentHash = text(d, 'contentHash');
    await api('POST', `record-versions/${versionId}/signatures`, { contentHash, confirmation: await confirm(d, versionId, contentHash, text(d, 'meaning'), null) });
    return `/quality-records/${text(d, 'recordId')}`;
  });
}
export async function approveEvidence(_: FormState, d: Data) {
  return attempt(async () => {
    const setId = text(d, 'setId'), manifestHash = text(d, 'manifestHash'), approvalFunction = text(d, 'approvalFunction');
    await api('POST', `evidence-approvals/${setId}/signatures`, { manifestHash, approvalFunction, confirmation: await confirm(d, setId, manifestHash, 'approved', approvalFunction) });
  });
}
export async function returnEvidence(_: FormState, d: Data) { return attempt(() => api('POST', `evidence-approvals/${text(d, 'setId')}/return`, { reason: text(d, 'reason') })); }
export async function submitEvidence(_: FormState, d: Data) { return attempt(async () => `/evidence-approvals/${(await api<{ id: string }>('POST', 'evidence-approvals', { title: text(d, 'title'), recordIds: d.getAll('recordIds').map(String) })).id}`); }

const evidence = (d: Data) => { const [recordId, evidenceHash] = text(d, 'evidence').split('|'); return { recordId, evidenceHash, rationale: text(d, 'rationale') }; };
export async function addEvidence(_: FormState, d: Data) { return attempt(async () => { await api('POST', 'evidence-links', { dependentRevisionId: text(d, 'revisionId'), ...evidence(d) }); }); }
export async function assessEvidence(_: FormState, d: Data) { return attempt(() => api('POST', `evidence-links/${text(d, 'linkId')}/assessments`, { evidenceHash: text(d, 'evidenceHash'), rationale: text(d, 'rationale') })); }
export async function removeEvidence(_: FormState, d: Data) { return attempt(() => api('POST', `evidence-links/${text(d, 'linkId')}/removal`, { reason: text(d, 'reason') })); }
export async function noUpdateNeeded(_: FormState, d: Data) { return attempt(() => api('POST', `documents/revisions/${text(d, 'revisionId')}/updates/decisions`, { basedOn: text(d, 'basedOn'), reason: text(d, 'reason') })); }
export async function considerRisks(_: FormState, d: Data) { return attempt(async () => { await api('POST', `risk-evaluations/drafts/${text(d, 'revisionId')}/consideration`, { rationale: text(d, 'rationale') }); }); }

const rows = (d: Data, ...columns: string[]) => { const all = columns.map((c) => d.getAll(c).map((v) => String(v).trim())); return all[0]!.flatMap((first, i) => (first ? [all.map((c) => c[i] ?? '')] : [])); };
const day = (value: string | undefined) => value || null;
const recordPage = (r: { recordId: string }) => `/quality-records/${r.recordId}`;

export async function startTest(_: FormState, d: Data) { return attempt(async () => recordPage(await api('POST', 'tests', { protocolItemId: text(d, 'protocolItemId'), outputRevisionId: text(d, 'outputRevisionId') }))); }
export async function saveTest(_: FormState, d: Data) {
  return attempt(async () => {
    const samples = d.getAll('sample').map(String), [values, observations, results] = ['value', 'observation', 'result'].map((n) => d.getAll(n).map((v) => String(v).trim())), checks = values!.length / samples.length;
    const content = {
      testedOn: day(text(d, 'testedOn')), samples: text(d, 'samples'), notes: text(d, 'notes'), fileIds: files(d),
      equipment: rows(d, 'equipment', 'calibrationDue', 'equipmentNote').map(([name, due, note]) => ({ name, calibrationDue: day(due), note })),
      results: samples.map((sample, s) => ({ sample, entries: Array.from({ length: checks }, (_, c) => { const i = s * checks + c; return { value: values![i]!.replace(',', '.') || null, observation: observations![i], result: results![i] }; }) })),
    };
    const reason = text(d, 'reason').trim();
    await api('PUT', `tests/versions/${text(d, 'versionId')}`, { content, basedOn: text(d, 'basedOn'), ...(reason ? { reason } : {}) });
  });
}
const deviationFrom = (d: Data) => ({ description: text(d, 'description'), assessment: text(d, 'assessment'), disposition: text(d, 'disposition'), fileIds: files(d) });
export async function openDeviation(_: FormState, d: Data) { return attempt(async () => recordPage(await api('POST', 'deviations', { testId: text(d, 'testId'), ...deviationFrom(d) }))); }
export async function saveDeviation(_: FormState, d: Data) { return attempt(() => api('PUT', `deviations/versions/${text(d, 'versionId')}`, { content: deviationFrom(d), basedOn: text(d, 'basedOn') })); }

const reviewFrom = (d: Data) => ({
  productItemId: text(d, 'productItemId'), title: text(d, 'title'), heldOn: day(text(d, 'heldOn')), scope: text(d, 'scope'), guests: text(d, 'guests'), decisions: text(d, 'decisions'), fileIds: files(d), reviewedRevisionIds: d.getAll('reviewedRevisionIds').map(String),
  participants: rows(d, 'participant', 'role').map(([userId, role]) => ({ userId, role })),
  actions: rows(d, 'action', 'actionId', 'owner', 'dueOn', 'blocking').map(([what, id, ownerId, dueOn, blocking]) => ({ id: id || null, text: what, ownerId, dueOn: day(dueOn), blocking: blocking === 'yes' })),
});
export async function createReview(_: FormState, d: Data) { return attempt(async () => recordPage(await api('POST', 'design-reviews', reviewFrom(d)))); }
export async function saveReview(_: FormState, d: Data) { return attempt(() => api('PUT', `design-reviews/versions/${text(d, 'versionId')}`, { content: reviewFrom(d), basedOn: text(d, 'basedOn') })); }
export async function closeAction(_: FormState, d: Data) { return attempt(() => api('POST', `design-reviews/${text(d, 'reviewId')}/actions/${text(d, 'actionId')}/closure`, { outcome: text(d, 'outcome') })); }

export async function confirmChange(_: FormState, d: Data) { return attempt(() => api('POST', `design-reviews/${text(d, 'reviewId')}/confirmations`, { revisionId: text(d, 'revisionId'), contentHash: text(d, 'contentHash'), rationale: text(d, 'rationale') })); }

export async function correctRecord(_: FormState, d: Data) { return attempt(async () => { await api('POST', `records/${text(d, 'recordId')}/corrections`, { reason: text(d, 'reason') }); }); }
export async function cancelRecord(_: FormState, d: Data) { return attempt(() => api('POST', `records/${text(d, 'recordId')}/cancellation`, { reason: text(d, 'reason') })); }

export async function importRecords(_: FormState, d: Data): Promise<FormState> {
  const file = d.get('file');
  if (!(file instanceof File) || !file.name) return { error: 'Choose a file.' };
  if (file.size > 10 * 1024 * 1024) return { error: 'The file is larger than 10 MB.' };
  const form = new FormData(), previewHash = text(d, 'previewHash');
  form.append('name', file.name);
  form.append('productItemId', text(d, 'productItemId'));
  for (const author of d.getAll('authorIds')) form.append('authorIds', String(author));
  if (previewHash) form.append('previewHash', previewHash);
  form.append('file', file);
  if (previewHash) return attempt(async () => `/imports/${(await api<{ id: string }>('POST', 'imports', form)).id}`);
  try { return { preview: await api<Preview>('POST', 'imports/preview', form) }; } catch (e) {
    if (e instanceof Refusal) return { error: e.message };
    throw e;
  }
}
export async function undoImport(_: FormState, d: Data) { return attempt(() => api('POST', `imports/${text(d, 'importId')}/undo`, { reason: text(d, 'reason') })); }
export async function addImport(_: FormState, d: Data) { return attempt(async () => { await api('POST', `packages/${text(d, 'packageId')}/imports`, { importId: text(d, 'importId') }); }); }

export async function liftBlock(_: FormState, d: Data) { return attempt(() => api('POST', `file-blocks/${text(d, 'blockId')}/lifting`, { reason: text(d, 'reason') })); }
export async function uploadFile(_: FormState, d: Data) {
  const file = d.get('file');
  if (!(file instanceof File) || !file.name) return { error: 'Choose a file.' };
  const limit = text(d, 'kind') === 'cad' ? 100 : 25;
  if (file.size > limit * 1024 * 1024) return { error: `The file is larger than ${limit} MB.` };
  return attempt(async () => {
    const form = new FormData();
    form.append('name', file.name);
    for (const name of ['kind', 'description', 'origin', 'replacesFileId', 'replacementReason']) if (text(d, name).trim()) form.append(name, text(d, name));
    form.append('file', file);
    await api('POST', 'evidence-files', form);
  });
}

const task = (d: Data) => `agent-tasks/${text(d, 'taskId')}`;
export async function createTask(_: FormState, d: Data) {
  return attempt(async () => {
    const questions = d.getAll('question').map(String), answers = d.getAll('answer').map(String);
    const { id } = await api<{ id: string }>('POST', 'agent-tasks', {
      type: text(d, 'type'), productItemId: text(d, 'productItemId') || null, changeRequestId: text(d, 'changeRequestId') || null, goal: text(d, 'goal'), notes: text(d, 'notes'), readRevisionIds: d.getAll('read').map(String), reviseRevisionIds: d.getAll('revise').map(String),
      continuesTaskId: text(d, 'continuesTaskId') || null, answers: questions.map((question, i) => ({ question, answer: answers[i] ?? '' })),
    });
    return `/ai-tasks/${id}`;
  });
}
export async function issueTask(_: FormState, d: Data) { return attempt(() => api('POST', `${task(d)}/issue`, { snapshotHash: text(d, 'snapshotHash'), noPersonalData: d.has('noPersonalData') })); }
export async function cancelTask(_: FormState, d: Data) { return attempt(() => api('POST', `${task(d)}/cancellation`, { reason: text(d, 'reason') })); }
export type KeyState = { error?: string; made?: { key: string; address: string } };
export async function makeAgentKey(_: KeyState, d: Data): Promise<KeyState> {
  let made: KeyState['made'];
  const { error } = await attempt(async () => { made = await api<{ key: string; address: string }>('POST', `${task(d)}/key`); });
  return error ? { error } : { made: made! };
}
export async function endAgentKey(_: FormState, d: Data) { return attempt(() => api('POST', `${task(d)}/key/end`)); }
export async function submitAnswer(_: FormState, d: Data) {
  // An empty file field still arrives as a file, with a made-up name.
  const file = d.get('file'), answer = file instanceof File && file.size > 0 ? (file.size > 500_000 ? null : await file.text()) : text(d, 'text');
  if (answer === null) return { error: 'The file is larger than 500 KB.' };
  if (!answer.trim()) return { error: 'Paste the answer or choose its file.' };
  return attempt(async () => { await api('POST', `${task(d)}/proposal`, { text: answer }); });
}
const nextSuggestion = async (d: Data) => { const next = (await api<AgentTask>('GET', task(d))).suggestions.find((s) => !s.decision); return `/ai-tasks/${text(d, 'taskId')}${next ? `/${next.number}` : ''}`; };
export async function acceptSuggestion(_: FormState, d: Data) {
  return attempt(async () => {
    await api('POST', `${task(d)}/suggestions/${text(d, 'number')}/acceptance`, { content: await contentFrom(suggestedKind(text(d, 'type')), d), basis: text(d, 'basis'), checkedUnsourced: d.has('checkedUnsourced'), reassessment: text(d, 'reassessment'), reason: text(d, 'why') });
    return nextSuggestion(d);
  });
}
export async function solveGap(_: FormState, d: Data) { return attempt(() => api('POST', `${task(d)}/suggestions/${text(d, 'number')}/solution`, { note: text(d, 'note') })); }
export async function rejectSuggestion(_: FormState, d: Data) { return attempt(async () => { await api('POST', `${task(d)}/suggestions/${text(d, 'number')}/rejection`, { reason: text(d, 'reason') }); return nextSuggestion(d); }); }

export async function declareHelp(_: FormState, d: Data) { return attempt(() => api('POST', `drafts/${text(d, 'revisionId')}/ai-help`, { tool: text(d, 'tool'), use: text(d, 'use') })); }
export async function removeHelp(_: FormState, d: Data) { return attempt(() => api('POST', `ai-help/${text(d, 'helpId')}/removal`, { reason: text(d, 'reason') })); }
export async function markPersonalData(_: FormState, d: Data) { return attempt(() => api('POST', `items/${text(d, 'itemId')}/personal-data`)); }
export async function unmarkPersonalData(_: FormState, d: Data) { return attempt(() => api('POST', `items/${text(d, 'itemId')}/personal-data/removal`, { reason: text(d, 'reason') })); }

const assignment = (d: Data) => `assignments/${text(d, 'assignmentId')}`;
export async function requestAssignment(_: FormState, d: Data) { return attempt(async () => `/assignments/${(await api<{ id: string }>('POST', 'assignments', { objective: text(d, 'objective'), productItemId: text(d, 'productItemId'), firstAssessment: text(d, 'firstAssessment'), noPersonalData: d.has('noPersonalData') })).id}`); }
export async function makeAssignmentKey(_: KeyState, d: Data): Promise<KeyState> {
  let made: KeyState['made'];
  const { error } = await attempt(async () => { made = await api<{ key: string; address: string }>('POST', `assignments/${text(d, 'taskId')}/key`); });
  return error ? { error } : { made: made! };
}
export async function endAssignmentKey(_: FormState, d: Data) { return attempt(() => api('POST', `${assignment(d)}/key/end`)); }
export async function answerAgent(_: FormState, d: Data) { return attempt(() => api('POST', `${assignment(d)}/questions/${text(d, 'number')}/answer`, { answer: text(d, 'answer'), noPersonalData: d.has('noPersonalData') })); }
export async function reviewAssignment(_: FormState, d: Data) { return attempt(() => api('POST', `${assignment(d)}/reviews`, { decision: text(d, 'decision'), note: text(d, 'note'), noPersonalData: d.has('noPersonalData') })); }
const nextPrepared = async (d: Data) => { const next = (await api<Assignment>('GET', assignment(d))).prepared.find((p) => !p.decision && !p.replacedBy); return `/assignments/${text(d, 'assignmentId')}${next ? `/${next.number}` : ''}`; };
export async function acceptPrepared(_: FormState, d: Data) {
  const content = Object.fromEntries([...d.entries()].filter(([name]) => name.startsWith('field-')).map(([name, value]) => [name.slice(6), String(value).replaceAll('\r\n', '\n').trim()]));
  return attempt(async () => { await api('POST', `${assignment(d)}/prepared/${text(d, 'number')}/acceptance`, { content, basis: text(d, 'basis'), checkedUnsourced: d.has('checkedUnsourced'), reassessment: text(d, 'reassessment') }); return nextPrepared(d); });
}
export async function rejectPrepared(_: FormState, d: Data) { return attempt(async () => { await api('POST', `${assignment(d)}/prepared/${text(d, 'number')}/rejection`, { reason: text(d, 'reason') }); return nextPrepared(d); }); }
export async function acceptSourcedPrepared(_: FormState, d: Data): Promise<FormState> {
  const items = d.getAll('pick').map(String).map((entry) => { const [num, basis] = entry.split('|'); return { number: Number(num), basis: basis ?? '' }; });
  if (items.length === 0) return { error: 'Choose at least one prepared record.' };
  return attempt(async () => { await api('POST', `${assignment(d)}/prepared/acceptance`, { items }); });
}
export async function createAssignmentPackage(_: FormState, d: Data) {
  return attempt(async () => `/packages/${(await api<{ id: string }>('POST', `${assignment(d)}/package`, { title: text(d, 'title') })).id}`);
}

/** Each place in the list is one choice, named by person and function. */
export async function saveRoster(_: FormState, d: Data) {
  const entries = [...d].flatMap(([name, capacity]) => { const [field, userId, approvalFunction] = name.split(':'); return field === 'place' && capacity ? [{ userId, approvalFunction, capacity }] : []; });
  return attempt(async () => { await api('PUT', `approver-roster/drafts/${text(d, 'revisionId')}`, { entries, basedOn: text(d, 'basedOn'), ...(text(d, 'reason') ? { reason: text(d, 'reason') } : {}) }); });
}
export async function setDelegation(_: FormState, d: Data) {
  const [approvalFunction, fromUserId] = text(d, 'place').split('|'), day = (name: string) => Date.parse(`${text(d, name)}T00:00:00Z`);
  // A delegate is named in advance (DEL-1), so one that begins today begins now and not this morning.
  const startsAt = new Date(Math.max(day('from'), Date.now())).toISOString(), endsAt = new Date(day('until') + 86_400_000).toISOString();
  return attempt(async () => { await api('POST', 'delegations', { approvalFunction, fromUserId, toUserId: text(d, 'toUserId'), startsAt, endsAt, reason: text(d, 'reason') }); });
}
export async function endDelegation(_: FormState, d: Data) { return attempt(async () => { await api('POST', `delegations/${text(d, 'delegationId')}/revocation`, { reason: text(d, 'reason') }); }); }
