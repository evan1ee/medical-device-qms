import { downloadRecorded } from '../../../../lib/download.ts';

/** POST, because every handover is recorded and a link could be opened by accident. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) { return downloadRecorded(`agent-tasks/${encodeURIComponent((await params).id)}/file`); }
