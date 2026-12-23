'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section role="alert"><h1>This page could not be shown</h1><p>The record may not exist, or the system is not reachable.</p><button onClick={reset}>Try again</button></section>;
}
