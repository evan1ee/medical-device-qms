import 'server-only';
import { cookies } from 'next/headers';
import { base, SESSION_COOKIE } from './api.ts';

/** Passes a file through from the API, always as a download. */
export async function download(path: string): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const response = await fetch(`${base}/${path}`, { cache: 'no-store', headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) return new Response(response.status === 401 ? 'Sign in first.' : response.status === 409 ? ((await response.json()) as { message: string }).message : 'This file cannot be downloaded.', { status: response.status });
  return new Response(response.body, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') ?? 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
}
