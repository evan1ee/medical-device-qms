import type { Doc } from './render.ts';

const pad = (n: number) => String(n).padStart(3, '0');
export const doc: Doc = {
  id: 'DOC-7', title: 'Tube clamp requirements and FMEA', revision: 'C',
  template: { id: 'TPL-1', revision: 'A', landscape: true, blocks: [
    { type: 'heading', text: 'Purpose' },
    { type: 'paragraph', text: 'Invented example. Symbols: ≤ ≥ ± μ Ω °C. Languages: Prüfung, écart, żółć, Ελληνικά.' },
    { type: 'heading', text: 'Design inputs' },
    { type: 'linkedTable', source: 'inputs', columns: [
      { title: 'ID', field: 'id', width: '10%' }, { title: 'Requirement', field: 'statement', width: '55%' }, { title: 'Acceptance criterion', field: 'criterion', width: '35%' }] },
    { type: 'heading', text: 'FMEA' },
    { type: 'linkedTable', source: 'fmea', columns: [
      { title: 'Line', field: 'id', width: '9%' }, { title: 'Trigger', field: 'trigger', width: '15%' }, { title: 'Hazardous situation', field: 'situation', width: '28%' },
      { title: 'Harm', field: 'harm', width: '20%' }, { title: 'Controls', field: 'controls', width: '28%' }] },
  ] },
  data: {
    inputs: Array.from({ length: 150 }, (_, i) => ({ id: `DI-${pad(i + 1)}`,
      statement: i === 4 ? '<script>document.title="x"</script><img src="http://evil.example/x.png"> & "quoted"' : i === 7 ? 'X'.repeat(300) : `The clamp shall meet example condition ${i + 1}. `.repeat(1 + (i % 4)),
      criterion: `≥ ${i + 1} N at 23 ± 2 °C` })),
    fmea: Array.from({ length: 60 }, (_, i) => ({ id: `FL-${pad(i + 1)}`, trigger: i % 3 ? 'Failure' : 'Normal use, no failure',
      situation: 'Tube releases while in use', harm: 'Example harm', controls: 'Example control; verified by example protocol' })),
  },
};
