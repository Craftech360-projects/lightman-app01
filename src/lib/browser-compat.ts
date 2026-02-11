/**
 * Browser compatibility detection utilities.
 * Used to adapt behavior based on Chromium version.
 */

export function getChromiumVersion(): number | null {
  if (typeof navigator === 'undefined') return null;
  const match = navigator.userAgent.match(/Chrome\/(\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

export function isTizen(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent.includes('Tizen');
}

export function isAndroid(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent.includes('Android');
}

export function supportsIntersectionObserver(): boolean {
  return typeof IntersectionObserver !== 'undefined';
}

export function supportsResizeObserver(): boolean {
  return typeof ResizeObserver !== 'undefined';
}

export function supportsAbortController(): boolean {
  return typeof AbortController !== 'undefined';
}

export function supportsCacheApi(): boolean {
  return typeof caches !== 'undefined';
}

export function supportsIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

/**
 * Get a summary of device capabilities.
 * Useful for heartbeat reporting and debugging.
 */
export function getDeviceCapabilities(): Record<string, unknown> {
  return {
    chromiumVersion: getChromiumVersion(),
    isTizen: isTizen(),
    isAndroid: isAndroid(),
    intersectionObserver: supportsIntersectionObserver(),
    resizeObserver: supportsResizeObserver(),
    abortController: supportsAbortController(),
    cacheApi: supportsCacheApi(),
    indexedDb: supportsIndexedDB(),
    screen: typeof screen !== 'undefined'
      ? { width: screen.width, height: screen.height }
      : null,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
  };
}
