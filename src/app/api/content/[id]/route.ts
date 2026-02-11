import { NextRequest, NextResponse } from 'next/server';

const mockContent: Record<string, any> = {
  'content-001': {
    id: 'content-001',
    type: 'video',
    url: '/mock/sample-video.mp4',
    name: 'Sample Video',
    mimeType: 'video/mp4',
    size: 10485760,
  },
  'content-002': {
    id: 'content-002',
    type: 'image',
    url: '/mock/sample-image-1.jpg',
    name: 'Sample Image 1',
    mimeType: 'image/jpeg',
    size: 524288,
  },
  'content-003': {
    id: 'content-003',
    type: 'image',
    url: '/mock/sample-image-2.jpg',
    name: 'Sample Image 2',
    mimeType: 'image/jpeg',
    size: 412672,
  },
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const content = mockContent[id];
  if (!content) {
    return NextResponse.json(
      { success: false, error: 'Content not found' },
      { status: 404 }
    );
  }
  return NextResponse.json({ success: true, data: content });
}
