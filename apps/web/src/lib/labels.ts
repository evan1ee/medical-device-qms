/** Apart from the record kinds, so that a screen in the browser can name a code without loading them all. */
const words: Record<string, string> = { submitted: 'Waiting for triage', prepared: 'Prepared, not submitted', accepted: 'In progress', open: 'Open', complete: 'Signed',  in_review: 'In review', awaiting_release: 'Matches a draft', current: 'Checked', suspect: 'Needs a check' };
export const label = (code: string) => words[code] ?? code[0]!.toUpperCase() + code.slice(1).replaceAll('_', ' ');
