import { NextRequest, NextResponse } from 'next/server';

// Mock device configs mapped by device ID
const mockConfigs: Record<string, any> = {
  'dev-local-001': {
    device: {
      id: 'dev-local-001',
      name: 'Local Dev Display',
      apiKey: 'dev-api-key-local',
      model: 'Chrome Desktop',
      platform: 'windows',
      chromiumVersion: 120,
      resolution: { width: 1920, height: 1080 },
      capabilities: ['video', 'audio', 'touch'],
    },
    assignedApp: {
      templateType: 'video-loop',
      instanceId: 'instance-dev-001',
      url: '/apps/video-loop/instance-dev-001',
      config: {
        instanceId: 'instance-dev-001',
        templateType: 'video-loop',
        deviceId: 'dev-local-001',
        videoUrl: '/mock/sample-video.mp4',
        muted: true,
        volume: 0,
        fit: 'cover',
        backgroundColor: '#000000',
      },
    },
  },
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const config = mockConfigs[id];
  if (!config) {
    return NextResponse.json(
      { success: false, error: 'Device not found' },
      { status: 404 }
    );
  }
  return NextResponse.json({ success: true, data: config });
}
