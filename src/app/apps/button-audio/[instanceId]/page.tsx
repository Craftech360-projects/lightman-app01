import { ButtonAudioApp } from './ButtonAudioApp';

export default async function ButtonAudioPage({
  params,
}: {
  params: Promise<{ instanceId: string }>;
}) {
  var { instanceId } = await params;
  return <ButtonAudioApp instanceId={instanceId} />;
}
