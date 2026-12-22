import { cookies } from 'next/headers';
import { base, SESSION_COOKIE } from '../../../lib/api.ts';

/** Passes an evidence file through from the API, as a download. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const response = await fetch(`${base}/evidence-files/${encodeURIComponent((await params).id)}/content`, { cache: 'no-store', headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) return new Response(response.status === 401 ? 'Sign in first.' : 'This file cannot be downloaded.', { status: response.status });
  return new Response(response.body, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') ?? 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
}
