import { VideoLoopApp } from './VideoLoopApp';

export default async function VideoLoopPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <VideoLoopApp instanceId={instanceId} />;
}
