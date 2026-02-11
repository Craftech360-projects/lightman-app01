import { VideoSyncApp } from './VideoSyncApp';

export default async function VideoSyncPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <VideoSyncApp instanceId={instanceId} />;
}
