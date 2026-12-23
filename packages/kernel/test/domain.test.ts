import { describe, expect, test } from 'vitest';
import { canonicalJson, contentHash, linkState, missingDays, revisionLabel, type Json } from '../src/index.ts';

describe('content hash', () => {
  test('equal content gives an equal hash, whatever the key order', () => {
    expect(contentHash({ b: [1, { d: null, c: 'x' }], a: true })).toBe(contentHash({ a: true, b: [1, { c: 'x', d: null }] }));
    expect(contentHash(['a', 'b'])).not.toBe(contentHash(['b', 'a']));
    expect(contentHash('1')).not.toBe(contentHash(1));
  });
  test('version 1 must never change: existing signatures depend on it', () => {
    expect(contentHash({ text: 'Halteraft ≥ 25 N', n: 1.5, list: [] })).toBe(FIXED);
  });
  test('values without a stable form are refused', () => {
    for (const bad of [NaN, Infinity, undefined, { a: undefined }]) expect(() => canonicalJson(bad as Json)).toThrow();
  });
});
const FIXED = 'v1:11124f71e9aacbaf94f9de687d895e4820049a7d762fa726b0e9e5e11f853b1c';

test('revision letters', () => expect([1, 2, 26, 27, 52, 53, 703].map(revisionLabel)).toEqual(['A', 'B', 'Z', 'AA', 'AZ', 'BA', 'AAA']));

test('TRC-2: link state follows the last assessed content', () => {
  expect(linkState('r', { released: 'r', draft: 'd' })).toBe('current');
  expect(linkState('d', { released: 'r', draft: 'd' })).toBe('awaiting_release');
  expect(linkState('old', { released: 'r', draft: 'd' })).toBe('suspect');
  expect(linkState(null, { released: null, draft: null })).toBe('suspect');
});

test('missing digest days', () => {
  expect(missingDays(['2026-02-27', '2026-03-01'], '2026-03-02')).toEqual(['2026-02-28', '2026-03-02']);
  expect(missingDays([], '2026-03-02')).toEqual(['2026-03-02']);
});
