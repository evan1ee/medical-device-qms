import { download } from '../../../../lib/download.ts';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) { return download(`audit-packages/${encodeURIComponent((await params).id)}/content`); }
