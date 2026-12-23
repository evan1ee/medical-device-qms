import { download } from '../../../../lib/download.ts';

export async function GET() { return download('imports/template'); }
