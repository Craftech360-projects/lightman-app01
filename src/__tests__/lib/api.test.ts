import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock config before importing api module
vi.mock('@/lib/config', () => ({
  config: () => ({
    apiUrl: 'http://localhost:3001/api',
    deviceApiKey: 'test-api-key-123',
  }),
}));

import {
  getDeviceConfig,
  getContent,
  getContentVersions,
  getPlaylist,
  sendHeartbeat,
  sendLog,
  fetchWithTimeout,
  ApiError,
} from '@/lib/api';
import type { HeartbeatPayload, LogEntry } from '@/lib/types';

// ==========================================
// Helpers
// ==========================================

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status: status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number, body: string = ''): Response {
  return new Response(body, { status: status });
}

// ==========================================
// Tests
// ==========================================

describe('api', () => {
  var mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  // ------------------------------------------
  // Auth Header Tests
  // ------------------------------------------

  describe('auth headers', () => {
    it('should include Authorization Bearer header on GET requests', async () => {
      var deviceConfig = {
        device: { id: 'dev-1', name: 'Test Device', apiKey: 'key' },
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(deviceConfig));

      await getDeviceConfig('dev-1');

      expect(mockFetch).toHaveBeenCalledTimes(1);
      var callArgs = mockFetch.mock.calls[0];
      var options = callArgs[1] as RequestInit;
      var headers = options.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer test-api-key-123');
      expect(headers['Content-Type']).toBe('application/json');
    });

    it('should include Authorization Bearer header on POST requests', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));

      var payload: HeartbeatPayload = {
        deviceId: 'dev-1',
        status: 'playing',
        uptime: 120,
        timestamp: Date.now(),
      };
      await sendHeartbeat('dev-1', payload);

      var callArgs = mockFetch.mock.calls[0];
      var options = callArgs[1] as RequestInit;
      var headers = options.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer test-api-key-123');
    });
  });

  // ------------------------------------------
  // URL Construction Tests
  // ------------------------------------------

  describe('URL construction', () => {
    it('should construct correct URL for getDeviceConfig', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ device: { id: 'dev-1', name: 'Test', apiKey: 'k' } })
      );
      await getDeviceConfig('dev-1');
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/devices/dev-1/config');
    });

    it('should construct correct URL for getContent', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ id: 'c-1', type: 'image', url: 'http://x', name: 'img', mimeType: 'image/png', size: 100 })
      );
      await getContent('c-1');
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/content/c-1');
    });

    it('should construct correct URL for getContentVersions', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse([]));
      await getContentVersions('c-1');
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/content/c-1/versions');
    });

    it('should construct correct URL for getPlaylist', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ id: 'pl-1', name: 'Playlist', items: [] })
      );
      await getPlaylist('pl-1');
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/playlists/pl-1');
    });

    it('should construct correct URL for sendHeartbeat', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));
      await sendHeartbeat('dev-1', {
        deviceId: 'dev-1',
        status: 'idle',
        uptime: 60,
        timestamp: Date.now(),
      });
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/devices/dev-1/heartbeat');
    });

    it('should construct correct URL for sendLog', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));
      await sendLog('dev-1', {
        level: 'info',
        message: 'test',
        timestamp: Date.now(),
      });
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/devices/dev-1/logs');
    });

    it('should encode special characters in IDs', async () => {
      mockFetch.mockResolvedValueOnce(
        jsonResponse({ id: 'c/1', type: 'image', url: 'http://x', name: 'img', mimeType: 'image/png', size: 100 })
      );
      await getContent('c/1');
      expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:3001/api/content/c%2F1');
    });
  });

  // ------------------------------------------
  // Successful Request Tests
  // ------------------------------------------

  describe('successful requests', () => {
    it('should return DeviceConfig on success', async () => {
      var expected = {
        device: { id: 'dev-1', name: 'Gallery Display', apiKey: 'key-123' },
        assignedApp: {
          templateType: 'slideshow',
          instanceId: 'inst-1',
          url: 'http://app/slideshow',
          config: {
            instanceId: 'inst-1',
            templateType: 'slideshow',
            deviceId: 'dev-1',
            playlistId: 'pl-1',
            defaultDuration: 10,
            transition: 'fade',
            transitionDuration: 500,
            fit: 'cover',
            backgroundColor: '#000',
            shuffle: false,
            loop: true,
          },
        },
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(expected));

      var result = await getDeviceConfig('dev-1');
      expect(result).toEqual(expected);
    });

    it('should return ContentItem on success', async () => {
      var expected = {
        id: 'c-1',
        type: 'image',
        url: 'http://cdn/image.jpg',
        name: 'Mona Lisa',
        mimeType: 'image/jpeg',
        size: 524288,
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(expected));

      var result = await getContent('c-1');
      expect(result).toEqual(expected);
    });

    it('should return ContentVersion array on success', async () => {
      var expected = [
        { id: 'v-1', contentId: 'c-1', version: 1, url: 'http://cdn/v1.jpg', createdAt: '2025-01-01' },
        { id: 'v-2', contentId: 'c-1', version: 2, url: 'http://cdn/v2.jpg', createdAt: '2025-02-01' },
      ];
      mockFetch.mockResolvedValueOnce(jsonResponse(expected));

      var result = await getContentVersions('c-1');
      expect(result).toEqual(expected);
    });

    it('should return Playlist on success', async () => {
      var expected = {
        id: 'pl-1',
        name: 'Main Gallery',
        items: [
          { id: 'item-1', type: 'image', url: 'http://cdn/1.jpg' },
          { id: 'item-2', type: 'video', url: 'http://cdn/2.mp4', duration: 30 },
        ],
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(expected));

      var result = await getPlaylist('pl-1');
      expect(result).toEqual(expected);
    });

    it('should unwrap ApiResponse envelope when present', async () => {
      var innerData = {
        id: 'c-1',
        type: 'image',
        url: 'http://cdn/image.jpg',
        name: 'Test',
        mimeType: 'image/png',
        size: 1024,
      };
      var envelope = { success: true, data: innerData };
      mockFetch.mockResolvedValueOnce(jsonResponse(envelope));

      var result = await getContent('c-1');
      expect(result).toEqual(innerData);
    });

    it('should send POST body for sendHeartbeat', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));

      var payload: HeartbeatPayload = {
        deviceId: 'dev-1',
        status: 'playing',
        currentContent: 'c-1',
        templateType: 'slideshow',
        uptime: 3600,
        memoryUsage: 256,
        timestamp: 1700000000000,
      };
      await sendHeartbeat('dev-1', payload);

      var callArgs = mockFetch.mock.calls[0];
      var options = callArgs[1] as RequestInit;
      expect(options.method).toBe('POST');
      expect(JSON.parse(options.body as string)).toEqual(payload);
    });

    it('should send POST body for sendLog', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));

      var log: LogEntry = {
        level: 'error',
        message: 'Content failed to load',
        context: { contentId: 'c-1', error: 'network timeout' },
        timestamp: 1700000000000,
      };
      await sendLog('dev-1', log);

      var callArgs = mockFetch.mock.calls[0];
      var options = callArgs[1] as RequestInit;
      expect(options.method).toBe('POST');
      expect(JSON.parse(options.body as string)).toEqual(log);
    });
  });

  // ------------------------------------------
  // Error Handling Tests
  // ------------------------------------------

  describe('error handling', () => {
    it('should throw ApiError on 404 without retrying', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(404, 'Not Found'));

      await expect(getContent('nonexistent')).rejects.toThrow(ApiError);

      // 404 is a 4xx error - should not retry (only 1 fetch call)
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should include status code and endpoint in ApiError', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(403, 'Forbidden'));

      try {
        await getContent('c-1');
        expect.unreachable('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        var apiErr = error as InstanceType<typeof ApiError>;
        expect(apiErr.status).toBe(403);
        expect(apiErr.endpoint).toBe('http://localhost:3001/api/content/c-1');
      }
    });

    it('should throw ApiError when ApiResponse envelope has success: false', async () => {
      var envelope = { success: false, data: null, error: 'Invalid content ID' };
      mockFetch.mockResolvedValueOnce(jsonResponse(envelope));

      await expect(getContent('c-1')).rejects.toThrow('Invalid content ID');
    });

    it('should throw ApiError on JSON parse failure', async () => {
      var badResponse = new Response('not json at all', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
      mockFetch.mockResolvedValueOnce(badResponse);

      await expect(getContent('c-1')).rejects.toThrow('Failed to parse JSON response');
    });
  });

  // ------------------------------------------
  // Retry Tests
  // ------------------------------------------

  describe('retry logic', () => {
    it('should retry on 500 server error and succeed on second attempt', async () => {
      var successData = { id: 'c-1', type: 'image', url: 'http://cdn/1.jpg', name: 'Test', mimeType: 'image/png', size: 100 };

      mockFetch
        .mockResolvedValueOnce(errorResponse(500, 'Internal Server Error'))
        .mockResolvedValueOnce(jsonResponse(successData));

      var result = await getContent('c-1');

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual(successData);
    });

    it('should retry on network error and succeed on second attempt', async () => {
      var successData = { id: 'c-1', type: 'image', url: 'http://cdn/1.jpg', name: 'Test', mimeType: 'image/png', size: 100 };

      mockFetch
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(jsonResponse(successData));

      var result = await getContent('c-1');

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual(successData);
    });

    it('should exhaust all 3 retries and throw on persistent 500', async () => {
      mockFetch
        .mockResolvedValueOnce(errorResponse(500, 'Error'))
        .mockResolvedValueOnce(errorResponse(500, 'Error'))
        .mockResolvedValueOnce(errorResponse(500, 'Error'));

      await expect(getContent('c-1')).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('should not retry on 400 client error', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(400, 'Bad Request'));

      await expect(getContent('c-1')).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should not retry on 401 unauthorized', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(401, 'Unauthorized'));

      await expect(getContent('c-1')).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should retry on 429 too many requests', async () => {
      var successData = { id: 'c-1', type: 'image', url: 'http://cdn/1.jpg', name: 'Test', mimeType: 'image/png', size: 100 };

      mockFetch
        .mockResolvedValueOnce(errorResponse(429, 'Too Many Requests'))
        .mockResolvedValueOnce(jsonResponse(successData));

      var result = await getContent('c-1');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual(successData);
    });

    it('should retry on 408 request timeout', async () => {
      var successData = { id: 'c-1', type: 'image', url: 'http://cdn/1.jpg', name: 'Test', mimeType: 'image/png', size: 100 };

      mockFetch
        .mockResolvedValueOnce(errorResponse(408, 'Request Timeout'))
        .mockResolvedValueOnce(jsonResponse(successData));

      var result = await getContent('c-1');
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual(successData);
    });
  });

  // ------------------------------------------
  // Timeout Tests
  // ------------------------------------------

  describe('timeout handling', () => {
    it('should reject with ApiError when fetch exceeds timeout', async () => {
      // Use real timers to test the actual setTimeout-based timeout mechanism
      vi.useRealTimers();
      mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      // Mock fetch to never resolve (simulates a hanging network request)
      mockFetch.mockImplementation(function () {
        return new Promise(function () { /* never resolves */ });
      });

      // Call fetchWithTimeout directly with a short 50ms timeout
      var url = 'http://localhost:3001/api/content/test';
      await expect(
        fetchWithTimeout(url, { method: 'GET' }, 50)
      ).rejects.toThrow('timed out');
    });

    it('should include URL and status 0 in timeout error', async () => {
      vi.useRealTimers();
      mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      mockFetch.mockImplementation(function () {
        return new Promise(function () { /* never resolves */ });
      });

      var url = 'http://localhost:3001/api/devices/dev-1/config';
      try {
        await fetchWithTimeout(url, { method: 'GET' }, 50);
        expect.unreachable('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        var apiErr = error as InstanceType<typeof ApiError>;
        expect(apiErr.status).toBe(0);
        expect(apiErr.endpoint).toBe(url);
        expect(apiErr.message).toContain('50ms');
      }
    });

    it('should resolve normally when fetch completes before timeout', async () => {
      vi.useRealTimers();
      mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      // Mock fetch to resolve quickly (10ms)
      var mockResponse = new Response(JSON.stringify({ ok: true }), { status: 200 });
      mockFetch.mockImplementation(function () {
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(mockResponse); }, 10);
        });
      });

      var url = 'http://localhost:3001/api/content/test';
      var response = await fetchWithTimeout(url, { method: 'GET' }, 1000);
      expect(response.status).toBe(200);
    });
  });

  // ------------------------------------------
  // HTTP Method Tests
  // ------------------------------------------

  describe('HTTP methods', () => {
    it('should use GET for getDeviceConfig', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ device: { id: 'd', name: 'D', apiKey: 'k' } }));
      await getDeviceConfig('d');
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('GET');
    });

    it('should use GET for getContent', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ id: 'c', type: 'image', url: 'u', name: 'n', mimeType: 'm', size: 0 }));
      await getContent('c');
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('GET');
    });

    it('should use GET for getContentVersions', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse([]));
      await getContentVersions('c');
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('GET');
    });

    it('should use GET for getPlaylist', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ id: 'p', name: 'P', items: [] }));
      await getPlaylist('p');
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('GET');
    });

    it('should use POST for sendHeartbeat', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));
      await sendHeartbeat('d', { deviceId: 'd', status: 'idle', uptime: 0, timestamp: 0 });
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('POST');
    });

    it('should use POST for sendLog', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: null }));
      await sendLog('d', { level: 'info', message: 'test', timestamp: 0 });
      expect((mockFetch.mock.calls[0][1] as RequestInit).method).toBe('POST');
    });
  });
});
