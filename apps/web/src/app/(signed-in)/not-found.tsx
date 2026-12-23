import Link from 'next/link';

export default function NotFound() {
  return <section><h1>Not found</h1><p>This record does not exist.</p><Link className="button quiet" href="/">Go to the Overview</Link></section>;
}
