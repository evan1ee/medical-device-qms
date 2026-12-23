import { createHash } from 'node:crypto';

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

// Object keys are sorted so that equal content always gives an equal hash.
export function canonical(value: unknown): string {
  if (value === undefined) throw new Error('undefined cannot be hashed');
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('non-finite number cannot be hashed');
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export const contentHash = (value: unknown) => sha256(canonical(value));
