import type { Problem } from '../lib/types.ts';

/** Every error found in a file, with its place. */
export function Problems({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null;
  return <div className="scroll"><table className="found"><thead><tr><th>Sheet</th><th>Row</th><th>What to correct</th></tr></thead><tbody>{problems.map((p, i) => <tr key={i}><td>{p.sheet}</td><td>{p.row ?? 'All'}</td><td>{p.message[0]!.toUpperCase() + p.message.slice(1)}</td></tr>)}</tbody></table></div>;
}
