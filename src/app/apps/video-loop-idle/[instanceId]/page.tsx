import { VideoLoopIdleApp } from './VideoLoopIdleApp';

export default async function VideoLoopIdlePage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <VideoLoopIdleApp instanceId={instanceId} />;
}
