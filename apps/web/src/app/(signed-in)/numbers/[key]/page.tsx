import { redirect } from 'next/navigation';
import { get } from '../../../../lib/api.ts';

/** Leads from a number in a text, such as DI-012, to its record. */
export default async function ByNumber({ params }: { params: Promise<{ key: string }> }) {
  const { kind, id } = await get<{ kind: 'item' | 'record'; id: string }>(`numbers/${encodeURIComponent((await params).key)}`);
  redirect(kind === 'item' ? `/items/${id}` : `/quality-records/${id}`);
}
