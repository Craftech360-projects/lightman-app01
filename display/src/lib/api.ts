'use client';

import type {
  DeviceConfig,
  ContentItem,
  ContentVersion,
  Playlist,
  HeartbeatPayload,
  LogEntry,
  ApiResponse,
} from './types';
import { config } from './config';

// ==========================================
// Error Class
// ==========================================

export class ApiError extends Error {
  status: number;
  endpoint: string;

  constructor(
    message: string,
    status: number,
    endpoint: string
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

// ==========================================
// Internal Helpers
// ==========================================

const DEFAULT_TIMEOUT = 10000; // 10 seconds
const MAX_RETRIES = 3;
const BACKOFF_BASE = 1000; // 1 second

function getAuthHeaders(): Record<string, string> {
  const cfg = config();
  return {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + cfg.deviceApiKey,
  };
}

function getBaseUrl(): string {
  return config().apiUrl;
}

function delay(ms: number): Promise<void> {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

/**
 * Wraps a fetch call with a timeout using Promise.race.
 * Uses setTimeout instead of AbortController for Chromium 56 compatibility.
 * The timeout is properly cleaned up to avoid unhandled rejections.
 */
export function fetchWithTimeout(url: string, options: RequestInit, ms: number): Promise<Response> {
  return new Promise(function (resolve, reject) {
    var settled = false;
    var timerId = setTimeout(function () {
      if (!settled) {
        settled = true;
        reject(new ApiError('Request timed out after ' + ms + 'ms', 0, url));
      }
    }, ms);

    fetch(url, options).then(
      function (response) {
        if (!settled) {
          settled = true;
          clearTimeout(timerId);
          resolve(response);
        }
      },
      function (error) {
        if (!settled) {
          settled = true;
          clearTimeout(timerId);
          reject(error);
        }
      }
    );
  });
}

/**
 * Fetches a URL with retry logic and exponential backoff.
 *
 * - Retries up to MAX_RETRIES times on failure
 * - Exponential backoff: 1s, 2s, 4s
 * - Timeout via Promise.race (Chromium 56 safe, no AbortController)
 * - Throws ApiError on non-2xx responses
 */
async function fetchWithRetry<T>(
  endpoint: string,
  options: RequestInit,
  retries: number = MAX_RETRIES,
  timeout: number = DEFAULT_TIMEOUT
): Promise<T> {
  var lastError: Error = new Error('Request failed');

  for (var attempt = 0; attempt < retries; attempt++) {
    try {
      // Fetch with timeout - uses manual setTimeout for Chromium 56 compat
      var response: Response = await fetchWithTimeout(endpoint, options, timeout);

      // Non-2xx: throw immediately (do not retry client errors 4xx)
      if (!response.ok) {
        var errorBody = '';
        try {
          errorBody = await response.text();
        } catch (_e) {
          // ignore body parse failures
        }

        var apiError = new ApiError(
          'API request failed: ' + response.status + ' ' + (errorBody || response.statusText),
          response.status,
          endpoint
        );

        // Do not retry 4xx client errors (except 408 and 429)
        if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
          throw apiError;
        }

        lastError = apiError;
        // Fall through to retry for 5xx / 408 / 429
      } else {
        // Success - parse JSON
        var data: unknown;
        try {
          data = await response.json();
        } catch (parseError) {
          throw new ApiError(
            'Failed to parse JSON response',
            response.status,
            endpoint
          );
        }

        // Unwrap ApiResponse envelope if present
        var apiResp = data as ApiResponse<T>;
        if (apiResp && typeof apiResp === 'object' && 'success' in apiResp && 'data' in apiResp) {
          if (!apiResp.success) {
            throw new ApiError(
              apiResp.error || 'API returned unsuccessful response',
              response.status,
              endpoint
            );
          }
          return apiResp.data;
        }

        // No envelope - return raw data
        return data as T;
      }
    } catch (error) {
      // If this is a non-retryable ApiError (4xx), rethrow immediately
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) {
        throw error;
      }

      // JSON parse failure is not retryable
      if (error instanceof ApiError && error.message === 'Failed to parse JSON response') {
        throw error;
      }

      // API-level errors from successful HTTP responses (e.g. success: false envelope) are not retryable
      if (error instanceof ApiError && error.status >= 200 && error.status < 300) {
        throw error;
      }

      lastError = error instanceof Error ? error : new Error(String(error));
    }

    // Exponential backoff before next attempt (skip delay after last attempt)
    if (attempt < retries - 1) {
      var backoffMs = BACKOFF_BASE * Math.pow(2, attempt); // 1s, 2s, 4s
      await delay(backoffMs);
    }
  }

  throw lastError;
}

// ==========================================
// API Functions
// ==========================================

/**
 * Fetch device configuration from the CMS.
 */
export async function getDeviceConfig(deviceId: string): Promise<DeviceConfig> {
  var url = getBaseUrl() + '/devices/' + encodeURIComponent(deviceId) + '/config';
  return fetchWithRetry<DeviceConfig>(url, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
}

/**
 * Fetch a single content item by ID.
 */
export async function getContent(contentId: string): Promise<ContentItem> {
  var url = getBaseUrl() + '/content/' + encodeURIComponent(contentId);
  return fetchWithRetry<ContentItem>(url, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
}

/**
 * Fetch all versions of a content item.
 */
export async function getContentVersions(contentId: string): Promise<ContentVersion[]> {
  var url = getBaseUrl() + '/content/' + encodeURIComponent(contentId) + '/versions';
  return fetchWithRetry<ContentVersion[]>(url, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
}

/**
 * Fetch a playlist by ID.
 */
export async function getPlaylist(playlistId: string): Promise<Playlist> {
  var url = getBaseUrl() + '/playlists/' + encodeURIComponent(playlistId);
  var raw = await fetchWithRetry<Record<string, unknown>>(url, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  // Map server items (content.type nested) to flat PlaylistItem format
  var rawItems = (raw.items as Array<Record<string, unknown>>) || [];
  var items = rawItems.map(function (item) {
    var content = (item.content || {}) as Record<string, unknown>;
    var rawConfig = item.config;
    var itemConfig: Record<string, unknown> | null = null;
    if (rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)) {
      itemConfig = rawConfig as Record<string, unknown>;
    } else if (typeof rawConfig === 'string') {
      try {
        var parsed = JSON.parse(rawConfig) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          itemConfig = parsed as Record<string, unknown>;
        }
      } catch (_e) {
        itemConfig = null;
      }
    }
    return {
      id: String(item.id || ''),
      type: (content.type || 'image') as 'image' | 'video',
      url: String(item.url || ''),
      duration: typeof item.duration === 'number' ? item.duration : undefined,
      metadata: itemConfig || undefined,
    };
  });
  return { id: String(raw.id || ''), name: String(raw.name || ''), items: items };
}

/**
 * Send a heartbeat payload to the CMS.
 */
export async function sendHeartbeat(deviceId: string, payload: HeartbeatPayload): Promise<void> {
  var url = getBaseUrl() + '/devices/' + encodeURIComponent(deviceId) + '/heartbeat';
  await fetchWithRetry<void>(url, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
}

/**
 * Send a log entry to the CMS.
 */
export async function sendLog(deviceId: string, log: LogEntry): Promise<void> {
  var url = getBaseUrl() + '/devices/' + encodeURIComponent(deviceId) + '/logs';
  await fetchWithRetry<void>(url, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(log),
  });
}
