import type { DeviceConfig, Playlist, ContentItem, ContentVersion } from '@/lib/types';

export const mockDeviceConfig: DeviceConfig = {
  device: {
    id: 'dev-test-001',
    name: 'Test Display',
    apiKey: 'test-api-key',
    model: 'QM43BT',
    platform: 'tizen',
    chromiumVersion: 85,
    resolution: { width: 1920, height: 1080 },
    capabilities: ['video', 'audio', 'touch'],
  },
  assignedApp: {
    templateType: 'video-loop',
    instanceId: 'instance-test-001',
    url: '/apps/video-loop/instance-test-001',
    config: {
      instanceId: 'instance-test-001',
      templateType: 'video-loop',
      deviceId: 'dev-test-001',
      videoUrl: '/mock/test-video.mp4',
      muted: true,
      volume: 0,
      fit: 'cover',
      backgroundColor: '#000000',
    },
  },
};

export const mockPlaylist: Playlist = {
  id: 'playlist-test-001',
  name: 'Test Playlist',
  items: [
    {
      id: 'item-1',
      type: 'image',
      url: '/mock/test-image-1.jpg',
      duration: 8,
    },
    {
      id: 'item-2',
      type: 'video',
      url: '/mock/test-video.mp4',
    },
    {
      id: 'item-3',
      type: 'image',
      url: '/mock/test-image-2.jpg',
      duration: 10,
    },
  ],
};

export const mockContent: ContentItem = {
  id: 'content-test-001',
  type: 'video',
  url: '/mock/test-video.mp4',
  name: 'Test Video',
  mimeType: 'video/mp4',
  size: 10485760,
};

export const mockContentVersions: ContentVersion[] = [
  {
    id: 'ver-2',
    contentId: 'content-test-001',
    version: 2,
    url: '/mock/test-video-v2.mp4',
    createdAt: '2026-02-10T12:00:00Z',
  },
  {
    id: 'ver-1',
    contentId: 'content-test-001',
    version: 1,
    url: '/mock/test-video-v1.mp4',
    createdAt: '2026-02-09T12:00:00Z',
  },
];
