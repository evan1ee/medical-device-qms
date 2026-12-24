import { Panel } from '../../../../components/panel.tsx';

export default async function Beside({ params }: { params: Promise<{ path: string[] }> }) { return <Panel path={`/${(await params).path.join('/')}`} />; }
