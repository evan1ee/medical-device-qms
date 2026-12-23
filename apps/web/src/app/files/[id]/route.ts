import { download } from '../../../lib/download.ts';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) { return download(`evidence-files/${encodeURIComponent((await params).id)}/content`); }
