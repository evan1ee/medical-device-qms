/** A table as a document shows it. The columns are kept with the rows, so a released document reads the same after a table is redesigned. */
export type ShownTable = { name: string; wide: boolean; columns: { title: string; width: number }[]; rows: string[][] };
/** One line of the revision history. `released` is empty for the revision being approved, because its date is on the signature page. */
export type HistoryLine = { revision: string; package: number; title: string; changeRequest: string; released: string };

/** Everything a document shows from other records. Current while it is a draft, and fixed when its package is submitted (REL-4). */
export type ShownData = {
  product: string;
  /** Tables by the identifier of their place in the template. */
  tables: Record<string, ShownTable>;
  /** The revision or version of every record that the text names, such as DI-012: "revision B". */
  names: Record<string, string>;
  history: HistoryLine[];
};
