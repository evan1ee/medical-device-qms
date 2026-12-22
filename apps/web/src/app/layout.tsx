import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './style.css';

export const metadata: Metadata = { title: 'Medical Device QMS' };
export default function Root({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
