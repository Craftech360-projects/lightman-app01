import { NavMapApp } from './NavMapApp';

export default async function NavMapPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <NavMapApp instanceId={instanceId} />;
}
