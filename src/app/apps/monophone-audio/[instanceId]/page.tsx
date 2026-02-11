import { MonophoneAudioApp } from './MonophoneAudioApp';

export default async function MonophoneAudioPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <MonophoneAudioApp instanceId={instanceId} />;
}
