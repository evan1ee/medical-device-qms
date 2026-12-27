import { dictionary } from '@zxcvbn-ts/language-common';

const common = new Set((dictionary['passwords-common'] as string[]).map((p) => p.toLowerCase()));

/** Whether guessing programs try this password early: a common one, also with digits or signs around it or written several times. */
export function isCommonPassword(password: string): boolean {
  const lower = password.normalize('NFKC').toLowerCase().trim();
  if (common.has(lower) || new Set(lower).size < 5) return true;
  const word = lower.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''), letters = lower.replace(/[^\p{L}]/gu, '');
  return [word, letters].some((w) => common.has(w) || common.has(/^(.+?)\1+$/.exec(w)?.[1] ?? ''));
}
