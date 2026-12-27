/** A device class together with the way to this market that the law opens for it. The code is stored, so it never changes. */
export type MarketPath = { deviceClass: string; route: string; name: string };
export type MarketProfile = {
  code: string; name: string; law: string;
  /** Who decides on the product. It reads like "the FDA". */
  authority: string;
  /** Whether the law knows changes that are reported only after they were made. */
  laterReport: boolean;
  paths: MarketPath[];
};
/** One market that a product is meant for. Class and route may stay empty while they are not decided. */
export type ProductMarket = { market: string; deviceClass: string; route: string };

const path = (deviceClass: string, route: string, name: string): MarketPath => ({ deviceClass, route, name });
const euClasses = [['Is', 'Class I, sterile'], ['Im', 'Class I, with a measuring function'], ['Ir', 'Class I, reusable surgical instrument'], ['IIa', 'Class IIa'], ['IIb', 'Class IIb'], ['III', 'Class III']] as const;

/**
 * The markets this system knows. Only what the law rules out for good is left out here; whether a path is right for a
 * product is a decision of the company. In vitro diagnostic devices follow other laws and are not covered (ADR-034).
 */
export const markets: MarketProfile[] = [
  { code: 'EU', name: 'European Union', law: 'Regulation (EU) 2017/745 (MDR)', authority: 'the notified body', laterReport: false, paths: [
    path('I', 'self_declaration', 'Class I, own declaration'), ...euClasses.map(([c, name]) => path(c, 'notified_body', `${name}, notified body`))] },
  { code: 'US', name: 'United States', law: 'Federal Food, Drug, and Cosmetic Act and 21 CFR parts 800 to 898', authority: 'the FDA', laterReport: true, paths: [
    path('I', 'exempt', 'Class I, exempt from 510(k)'), path('I', '510k', 'Class I, 510(k)'), path('I', 'de_novo', 'Class I, De Novo'),
    path('II', 'exempt', 'Class II, exempt from 510(k)'), path('II', '510k', 'Class II, 510(k)'), path('II', 'de_novo', 'Class II, De Novo'),
    path('III', '510k', 'Class III, 510(k)'), path('III', 'pma', 'Class III, PMA'), path('III', 'hde', 'Class III, humanitarian device exemption')] },
  { code: 'CN', name: 'China', law: 'Regulations on the Supervision and Administration of Medical Devices (State Council Order No. 739)', authority: 'the NMPA', laterReport: true, paths: [
    path('I', 'filing', 'Class I, filing (备案)'), path('II', 'registration', 'Class II, registration (注册)'), path('III', 'registration', 'Class III, registration (注册)')] },
];
export const marketOf = (code: string): MarketProfile | undefined => markets.find((m) => m.code === code);
export const pathOf = ({ market, deviceClass, route }: ProductMarket): MarketPath | undefined => marketOf(market)?.paths.find((p) => p.deviceClass === deviceClass && p.route === route);

/** The order never matters, so it never counts as a change. Without any market nothing is stored, as before markets existed. */
export const tidyMarkets = (chosen: ProductMarket[] | null | undefined): ProductMarket[] | null => (chosen?.length ? markets.flatMap((m) => chosen.filter((c) => c.market === m.code)) : null);

/** What no draft may contain either. */
export function refusedMarkets(chosen: ProductMarket[]): string[] {
  const codes = chosen.map((c) => c.market);
  return [
    ...codes.filter((c) => !marketOf(c)).map((c) => `this system does not know the market ${c}`), ...(new Set(codes).size === codes.length ? [] : ['a market is named twice']),
    ...chosen.flatMap((c) => (marketOf(c.market) && (c.deviceClass || c.route) && !pathOf(c) ? [`${marketOf(c.market)!.name} has no such class and route`] : [])),
  ];
}
/** MKT-1: why a product cannot be released yet. */
export function marketProblems(chosen: ProductMarket[] | null | undefined): string[] {
  if (!chosen?.length) return ['it does not say which markets it is meant for (MKT-1)'];
  return [...refusedMarkets(chosen), ...chosen.filter((c) => marketOf(c.market) && !c.deviceClass && !c.route).map((c) => `the class and route for ${marketOf(c.market)!.name} are not decided (MKT-1)`)].map((p) => (p.endsWith('(MKT-1)') ? p : `${p} (MKT-1)`));
}
