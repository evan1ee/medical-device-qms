import { expect, test } from 'vitest';
import { correctionProblems } from '@qms/kernel';

const before = { statement: 'Holds 25 N at -5 °C, see [DI-012]', lowerLimit: '25', unit: 'N', links: ['a'] };
test.each([
  [{ statement: 'It holds 25 N at -5 °C; see [DI-012].' }, []],
  [{ statement: 'Holds 25 N at 5 °C, see [DI-012]' }, ['a number or comparison in statement changed']],
  [{ statement: 'Holds 26 N at -5 °C, see [DI-012]' }, ['a number or comparison in statement changed']],
  [{ statement: 'Holds 25 N at -5 °C, see [DI-013]' }, ['a number or comparison in statement changed']],
  [{ statement: 'Holds 25 N at -5 °C, see [DO-012]' }, ['a number or comparison in statement changed']],
  [{ statement: 'Holds ≥ 25 N at -5 °C, see [DI-012]' }, ['a number or comparison in statement changed']],
  [{ lowerLimit: '24' }, ['lower limit changed']], [{ unit: 'kN' }, ['unit changed']], [{ links: ['b'] }, ['links changed']],
  [{ newField: 'x' }, ['new field changed']], // A field nobody listed is never taken for wording.
])('CHG-7: %j', (change, problems) => { expect(correctionProblems(before, { ...before, ...change }, ['statement'])).toEqual(problems); });
test('CHG-7: content without named text fields cannot be corrected', () => { expect([correctionProblems({ text: 'a' }, { text: 'b' }, []), correctionProblems(['a'], ['b'], ['text'])]).toEqual([['text changed'], ['content changed']]); });
