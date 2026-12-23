'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section role="alert"><h1>This page could not be shown</h1><p>The record may not exist, or the system is not reachable.</p><div className="actions"><button onClick={reset}>Try again</button><Link className="button quiet" href="/">Go to the Overview</Link></div></section>;
}
