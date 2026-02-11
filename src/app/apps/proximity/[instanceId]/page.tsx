import { ProximityApp } from './ProximityApp';

export default async function ProximityPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <ProximityApp instanceId={instanceId} />;
}
