import 'server-only';
import { cookies } from 'next/headers';
import { base, SESSION_COOKIE } from './api.ts';

/** Passes a file through from the API, always as a download. */
export const download = (path: string) => pass(path, () => 'application/octet-stream');
/** Passes a picture through. The API has proven that it is one; any other type becomes a download. */
export const show = (path: string) => pass(path, (type) => (type === 'image/png' || type === 'image/jpeg' ? type : 'application/octet-stream'));
/** Passes a PDF through that the system made itself. */
export const showPdf = (path: string) => pass(path, (type) => (type === 'application/pdf' ? type : 'application/octet-stream'));
/** For a download that is recorded, such as handing over a task. */
export const downloadRecorded = (path: string) => pass(path, () => 'application/octet-stream', 'POST');
async function pass(path: string, typeFor: (type: string | null) => string, method = 'GET'): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const response = await fetch(`${base}/${path}`, { method, cache: 'no-store', headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) return new Response(response.status === 401 ? 'Sign in first.' : response.status === 409 ? ((await response.json()) as { message: string }).message : 'This file cannot be opened.', { status: response.status });
  return new Response(response.body, { headers: { 'content-type': typeFor(response.headers.get('content-type')), 'content-disposition': response.headers.get('content-disposition') ?? 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
}
