import { MediaExplorerApp } from './MediaExplorerApp';

export default async function MediaExplorerPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <MediaExplorerApp instanceId={instanceId} />;
}
