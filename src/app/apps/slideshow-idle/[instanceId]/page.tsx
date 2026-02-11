import { SlideshowIdleApp } from './SlideshowIdleApp';

export default async function SlideshowIdlePage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <SlideshowIdleApp instanceId={instanceId} />;
}
