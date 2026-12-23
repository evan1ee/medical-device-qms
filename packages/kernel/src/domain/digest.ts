export type Digest = { version: 1; day: string; fromId: string; toId: string; count: number; entriesHash: string; previousHash: string | null };

const DAY = 86_400_000;
export const utcDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Days from the first digest to `lastDay` that have no digest. */
export function missingDays(days: string[], lastDay: string): string[] {
  const have = new Set(days), missing: string[] = [];
  if (days.length === 0) return [lastDay];
  for (let t = Date.parse([...days].sort()[0]!); t <= Date.parse(lastDay); t += DAY) if (!have.has(utcDay(new Date(t)))) missing.push(utcDay(new Date(t)));
  return missing;
}
