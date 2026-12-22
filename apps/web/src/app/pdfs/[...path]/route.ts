import { showPdf } from '../../../lib/download.ts';

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) { return showPdf(['pdfs', ...(await params).path.map(encodeURIComponent)].join('/')); }
