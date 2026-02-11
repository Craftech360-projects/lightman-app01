import { TouchScrollApp } from './TouchScrollApp';

export default async function TouchScrollPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <TouchScrollApp instanceId={instanceId} />;
}
