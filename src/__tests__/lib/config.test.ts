import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('config', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('should return default config values', async () => {
    // Set env vars
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://test-server/api');
    vi.stubEnv('NEXT_PUBLIC_WS_URL', 'ws://test-server/ws');
    vi.stubEnv('NEXT_PUBLIC_MQTT_URL', 'ws://test-server:1884');
    vi.stubEnv('NEXT_PUBLIC_DEVICE_ID', 'test-device');
    vi.stubEnv('NEXT_PUBLIC_DEVICE_API_KEY', 'test-key');

    const { getConfig } = await import('@/lib/config');
    const config = getConfig();

    expect(config.apiUrl).toBe('http://test-server/api');
    expect(config.wsUrl).toBe('ws://test-server/ws');
    expect(config.deviceId).toBe('test-device');
    expect(config.heartbeatInterval).toBe(30000);
    expect(config.idleTimeout).toBe(300000);
  });
});
