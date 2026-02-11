import { NextRequest, NextResponse } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const versions = [
    {
      id: 'ver-2',
      contentId: id,
      version: 2,
      url: '/mock/sample-video.mp4',
      createdAt: '2026-02-10T12:00:00Z',
    },
    {
      id: 'ver-1',
      contentId: id,
      version: 1,
      url: '/mock/sample-video.mp4',
      createdAt: '2026-02-09T12:00:00Z',
    },
  ];
  return NextResponse.json({ success: true, data: versions });
}
