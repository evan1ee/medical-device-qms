'use client';
import { useEffect, useState } from 'react';
import { Icon } from './icons.tsx';

const done = 'qms:done';
/** Called only after the API accepted a change. A refusal stays on its form instead. */
export const announce = () => window.dispatchEvent(new Event(done));

export function Toaster() {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => { setShown(Date.now()); clearTimeout(timer); timer = setTimeout(() => setShown(0), 4000); };
    window.addEventListener(done, show);
    return () => { window.removeEventListener(done, show); clearTimeout(timer); };
  }, []);
  return <div className="toasts" role="status">{shown > 0 && <p key={shown}><Icon name="check" />Request completed</p>}</div>;
}
