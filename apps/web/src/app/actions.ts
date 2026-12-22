'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api, Refusal, SESSION_COOKIE } from '../lib/api.ts';
import { kindBySlug, type Kind } from '../lib/kinds.ts';
import type { Content } from '../lib/types.ts';

export type FormState = { error?: string; done?: number };
type Data = FormData;
const text = (d: Data, name: string) => String(d.get(name) ?? '');

/** Runs one change. A refusal is shown on the form; success refreshes the page or moves to another one. */
async function attempt(work: () => Promise<string | void>): Promise<FormState> {
  let next: string | void;
  try { next = await work(); } catch (e) {
    if (e instanceof Refusal) return { error: e.message };
    throw e;
  }
  revalidatePath('/', 'layout');
  if (next) redirect(next);
  return { done: Date.now() };
}

export async function signIn(_: FormState, d: Data) {
  return attempt(async () => {
    const { token } = await api<{ token: string }>('POST', 'sign-in', { username: text(d, 'username'), password: text(d, 'password') });
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' });
    return '/';
  });
}
export async function changePassword(_: FormState, d: Data) {
  if (text(d, 'newPassword') !== text(d, 'repeated')) return { error: 'The new passwords are not the same.' };
  return attempt(async () => {
    await api('POST', 'change-password', { username: text(d, 'username'), currentPassword: text(d, 'currentPassword'), newPassword: text(d, 'newPassword') });
    return '/sign-in?changed=1';
  });
}
export async function signOut() {
  await api('POST', 'sign-out');
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/sign-in');
}

function contentFrom(kind: Kind, d: Data): Content {
  return Object.fromEntries(kind.fields.map((f) => {
    const value = text(d, f.name).trim();
    switch (f.input) {
      case 'number': return [f.name, value === '' ? null : value.replace(',', '.')];
      case 'record': return [f.name, value || null];
      case 'rating': return [f.name, value === '' ? null : Number(value)];
      case 'levels': return [f.name, value.split('\n').map((l) => l.trim()).filter(Boolean)];
      case 'probabilities': return [f.name, d.getAll(f.name).map(Number)]; // One entry per table cell, in order.
      case 'acceptability': return [f.name, d.getAll(f.name).map(String)];
      default: return [f.name, value];
    }
  }));
}
const kindOf = (d: Data) => { const kind = kindBySlug(text(d, 'kind')); if (!kind) throw new Refusal('Unknown kind of record.'); return kind; };

export async function createRecord(_: FormState, d: Data) {
  return attempt(async () => { const kind = kindOf(d); return `/items/${(await api<{ itemId: string }>('POST', kind.slug, contentFrom(kind, d))).itemId}`; });
}
export async function saveDraft(_: FormState, d: Data) {
  return attempt(async () => { const kind = kindOf(d); await api('PUT', `${kind.slug}/drafts/${text(d, 'revisionId')}`, { content: contentFrom(kind, d), basedOn: text(d, 'basedOn') }); });
}
export async function revise(_: FormState, d: Data) { return attempt(async () => { await api('POST', `items/${text(d, 'itemId')}/drafts`); }); }
export async function discard(_: FormState, d: Data) { return attempt(() => api('POST', `drafts/${text(d, 'revisionId')}/discard`, { reason: text(d, 'reason') })); }

const seen = (d: Data) => { const [upstreamRevisionId, upstreamHash] = text(d, 'upstream').split('|'); return { upstreamRevisionId, upstreamHash, rationale: text(d, 'rationale') }; };
export async function addLink(_: FormState, d: Data) { return attempt(async () => {
    const [type, upstreamRevisionId, upstreamHash] = text(d, 'upstream').split('|');
    await api('POST', 'links', { type, dependentRevisionId: text(d, 'revisionId'), upstreamRevisionId, upstreamHash, rationale: text(d, 'rationale') });
  }); }
export async function assessLink(_: FormState, d: Data) { return attempt(() => api('POST', `links/${text(d, 'linkId')}/assessments`, seen(d))); }
export async function removeLink(_: FormState, d: Data) { return attempt(() => api('POST', `links/${text(d, 'linkId')}/removal`, { reason: text(d, 'reason') })); }

export async function createPackage(_: FormState, d: Data) {
  return attempt(async () => {
    const [kind, path] = text(d, 'kind').split(':'), changeRequestRef = text(d, 'changeRequestRef').trim();
    return `/packages/${(await api<{ id: string }>('POST', 'packages', { kind, title: text(d, 'title'), ...(path ? { path } : {}), ...(changeRequestRef ? { changeRequestRef } : {}) })).id}`;
  });
}
const pkg = (d: Data, step: string) => `packages/${text(d, 'packageId')}/${step}`;
export async function addDraft(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'entries'), { action: 'release', revisionId: text(d, 'revisionId') })); }
export async function addWithdrawal(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'entries'), { action: 'withdraw', itemId: text(d, 'itemId'), reason: text(d, 'reason') })); }
export async function removeEntry(_: FormState, d: Data) { return attempt(() => api('DELETE', pkg(d, `entries/${text(d, 'itemId')}`))); }
export async function submitPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'submission'))); }
export async function returnPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'return'), { reason: text(d, 'reason') })); }
export async function cancelPackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'cancellation'), { reason: text(d, 'reason') })); }
export async function releasePackage(_: FormState, d: Data) { return attempt(() => api('POST', pkg(d, 'release'))); }

/** Re-authenticates and signs in one step. `manifestHash` is the content that was on the signer's screen (SIG-1, SIG-3). */
export async function signPackage(_: FormState, d: Data) {
  return attempt(async () => {
    const [meaning, approvalFunction] = text(d, 'meaning').split(':'), packageId = text(d, 'packageId'), manifestHash = text(d, 'manifestHash');
    const { confirmation } = await api<{ confirmation: string }>('POST', 'signature-confirmations', { username: text(d, 'username'), password: text(d, 'password'), packageId, manifestHash, meaning, approvalFunction: approvalFunction ?? null });
    await api('POST', `packages/${packageId}/signatures`, { manifestHash, meaning, confirmation, ...(approvalFunction ? { approvalFunction } : {}) });
  });
}
