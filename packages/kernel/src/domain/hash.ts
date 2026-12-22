import { createHash } from 'node:crypto';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * Version 1 of the serialization used for every hash. Object keys are sorted, text is used exactly as stored,
 * and undefined or non-finite values are refused. Changing this would invalidate existing hashes:
 * add a new version instead.
 */
export function canonicalJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key] as Json)}`).join(',')}}`;
  }
  if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('value cannot be hashed');
  return JSON.stringify(value);
}

export const contentHash = (value: Json): string => `v1:${createHash('sha256').update(canonicalJson(value)).digest('hex')}`;
