import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Problem } from './types.ts';

export const SESSION_COOKIE = 'qms_session';
export const base = process.env.API_URL ?? 'http://127.0.0.1:3001';

/** A refusal by the API, with a message meant for the user. */
export class Refusal extends Error {
  /** Every error in a refused file. */
  readonly problems: Problem[];
  constructor(message: string, problems: Problem[] = []) { super(message); this.problems = problems; }
}

/** Every screen reads and changes data through the API, as the signed-in person. */
export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const response = await fetch(`${base}/${path}`, {
    method, cache: 'no-store',
    headers: { ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
  if (response.status === 401) redirect('/sign-in');
  const text = await response.text();
  if (response.ok) return (text ? JSON.parse(text) : undefined) as T;
  const refusal = parsed(text);
  throw new Refusal(readable(refusal?.message), refusal?.problems);
}
export const get = <T>(path: string) => api<T>('GET', path);

function parsed(text: string): { message?: unknown; problems?: Problem[] } | undefined {
  try { return JSON.parse(text) as { message?: unknown; problems?: Problem[] }; } catch { return undefined; }
}
function readable(message: unknown): string {
  const line = Array.isArray(message) ? message.map((m) => (typeof m === 'string' ? m : (m as { message?: string }).message ?? '')).join('; ') : message;
  const words = typeof line === 'string' && line ? line : 'Something went wrong. Try again';
  return `${words[0]!.toUpperCase()}${words.slice(1)}.`.replace(/\.\.$/, '.');
}
