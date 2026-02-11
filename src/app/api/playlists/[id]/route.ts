import { NextRequest, NextResponse } from 'next/server';

const mockPlaylists: Record<string, any> = {
  'playlist-001': {
    id: 'playlist-001',
    name: 'Sample Slideshow',
    items: [
      { id: 'item-1', type: 'image', url: '/mock/sample-image-1.jpg', duration: 8 },
      { id: 'item-2', type: 'video', url: '/mock/sample-video.mp4' },
      { id: 'item-3', type: 'image', url: '/mock/sample-image-2.jpg', duration: 10 },
      { id: 'item-4', type: 'image', url: '/mock/sample-image-1.jpg', duration: 6 },
    ],
  },
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const playlist = mockPlaylists[id];
  if (!playlist) {
    return NextResponse.json(
      { success: false, error: 'Playlist not found' },
      { status: 404 }
    );
  }
  return NextResponse.json({ success: true, data: playlist });
}
