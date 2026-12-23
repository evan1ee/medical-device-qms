import { describe, expect, test } from 'vitest';
import { compare, parseText, TextError, writeText } from '../src/lib/text.ts';

const files = [{ id: 'f3', key: 'EF-003' }], parse = (s: string) => parseText(s, files), plain = (text: string) => ({ text, bold: false, italic: false });

describe('typing authored text', () => {
  test('paragraphs, lists, bold, italic, records and pictures', () => {
    expect(parse('First **bold *both* bold** and *italic*.\r\nSee [DI-012].\n\n- one\n- two\n1. first\n2) second\n[picture EF-003: The holder]')).toEqual([
      { type: 'paragraph', runs: [plain('First '), { text: 'bold', bold: true, italic: false }, plain(' '), { text: 'both', bold: true, italic: true }, plain(' '), { text: 'bold', bold: true, italic: false }, plain(' and '), { text: 'italic', bold: false, italic: true }, plain('.')] },
      { type: 'paragraph', runs: [plain('See '), { record: 'DI-012' }, plain('.')] },
      { type: 'list', numbered: false, items: [[plain('one')], [plain('two')]] }, { type: 'list', numbered: true, items: [[plain('first')], [plain('second')]] },
      { type: 'picture', fileId: 'f3', caption: 'The holder' }]);
  });
  test('signs that are meant literally stay as they are', () => {
    for (const s of ['5 * 3 * 2 = 30', 'a * b', '**', '[not a record]', '-5 °C to 40 °C', '2.5 mm', 'x\\*y\\*']) expect(parse(s)).toEqual([{ type: 'paragraph', runs: [plain(s.replaceAll('\\', ''))] }]);
  });
  test('a long line full of signs does not slow the page down', () => {
    const start = performance.now();
    for (const s of ['*a', '**a ', '\\*', '[A-', '* a', '***a']) parse(s.repeat(5000 / s.length));
    expect(performance.now() - start).toBeLessThan(2000);
  });
  test('text pasted from Word keeps its bullets', () => expect(parse('•\tone\n•\ttwo')).toEqual([{ type: 'list', numbered: false, items: [[plain('one')], [plain('two')]] }]));
  test('an unknown picture is refused instead of being lost', () => expect(() => parse('[picture EF-999: x]')).toThrow(TextError));
  test('opening and saving a text never changes it, for thousands of random texts', () => {
    const bits = ['*', '**', '***', '\\', '[', ']', '[DI-012]', '[picture EF-003: a]', '- ', '1. ', '2) ', '• ', '\n', '\n\n', ' ', 'a', 'b c', 'ü', '.', '-', '1', 'EF-003'];
    let seed = 7; const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    for (let i = 0; i < 20_000; i++) {
      const source = Array.from({ length: next(14) }, () => bits[next(bits.length)]).join(''), first = parse(source);
      expect(parse(writeText(first, files)), JSON.stringify(source)).toEqual(first);
    }
  });
});

test('a comparison shows what was removed and added, in reading order', () => {
  const show = (a: string, b: string) => compare([...a], [...b], (x) => x).map((c) => `${{ same: '', removed: '-', added: '+' }[c.kind]}${c.line}`).join(' ');
  expect(show('abcd', 'axcd')).toBe('a -b +x c d'); expect(show('', 'ab')).toBe('+a +b'); expect(show('ab', '')).toBe('-a -b'); expect(show('abc', 'abc')).toBe('a b c');
});
