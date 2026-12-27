import Link from 'next/link';
import { AppSetup } from '../../components/app-setup.tsx';

export default function SetUpApp() {
  return (
    <main className="narrow">
      <p className="logo" aria-hidden="true">Q</p>
      <h1>Set up the app for sign-in codes</h1>
      <div className="card"><AppSetup /></div>
      <p><Link href="/sign-in">Back to sign-in</Link></p>
    </main>
  );
}
