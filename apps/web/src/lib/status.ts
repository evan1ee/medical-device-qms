/**
 * What each state of a record means, in one place. A tone only shows a state that the API reports.
 * It never decides anything, and every badge carries its words, so nothing depends on the colour.
 */
export type Tone = 'neutral' | 'progress' | 'pending' | 'success' | 'warning' | 'critical';

/** States of revisions, packages, changes, records, evidence, links and results. */
export const tones: Record<string, Tone> = {
  draft: 'neutral', superseded: 'neutral', withdrawn: 'neutral', discarded: 'neutral', merged: 'neutral', cancelled: 'neutral', not_tested: 'neutral',
  replay: 'neutral',
  open: 'progress', accepted: 'progress', awaiting_release: 'progress',
  prepared: 'pending', submitted: 'pending', in_review: 'pending',
  released: 'success', approved: 'success', closed: 'success', complete: 'success', current: 'success', pass: 'success',
  suspect: 'warning', outdated: 'warning', returned: 'warning', expired: 'warning',
  rejected: 'critical', fail: 'critical',
};

/** Days from today to a date, counted in UTC like all times in the system. Negative once it has passed. */
export const daysUntil = (date: string): number => Math.round((Date.parse(date) - Date.parse(new Date().toISOString().slice(0, 10))) / 86_400_000);
/** From how many days ahead a date is shown as near. This only draws attention; no rule of the system depends on it. */
export const SOON_DAYS = 7;
