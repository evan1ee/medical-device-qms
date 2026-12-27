/** Who uses this installation. Every document names it, so a change is approved like any other setting. */
export type Company = { name: string; address: string };
export const companyProblems = (c: Company): string[] => [...(c.name.trim() ? [] : ['the name is missing']), ...(c.address.trim() ? [] : ['the address is missing'])];
