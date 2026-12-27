/** A market whose rules a change must respect. The Regulatory Lead answers for each one separately (CHG-5, CHG-10). */
export type Market = { code: string; name: string; /** Reads like "the FDA". */ authority: string; /** Whether a report after the release can be enough. */ laterReport: boolean };
/** The markets of the products that a change concerns, and why they are not all known. */
export type MarketsNow = { markets: Market[]; problems: string[] };

/** What every view and decision was about before products named their markets. */
export const FIRST_MARKET = 'EU';
export const onlyFirstMarket: MarketsNow = { markets: [{ code: FIRST_MARKET, name: 'European Union', authority: 'the notified body', laterReport: false }], problems: [] };

export const sameMarkets = (now: Market[], given: { market: string }[]): boolean => now.length === given.length && now.every((m) => given.some((g) => g.market === m.code));

const words = new Intl.ListFormat('en', { type: 'conjunction' });
export const authorities = (list: Market[]): string => words.format(list.map((m) => m.authority));
