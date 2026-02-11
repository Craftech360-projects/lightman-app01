import { MultiScreenApp } from './MultiScreenApp';
export default async function MultiScreenPage({ params }: { params: Promise<{ instanceId: string }>; }) { var { instanceId } = await params; return <MultiScreenApp instanceId={instanceId} />; }
