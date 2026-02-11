import { SlideshowApp } from './SlideshowApp';

export default async function SlideshowPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <SlideshowApp instanceId={instanceId} />;
}
