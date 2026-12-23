import { show } from '../../../lib/download.ts';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) { return show(`pictures/${encodeURIComponent((await params).id)}`); }
