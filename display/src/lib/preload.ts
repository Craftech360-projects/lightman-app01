'use client';

/**
 * Media preloading utilities for reducing startup time.
 *
 * Designed for Chromium 56 — no optional chaining or nullish coalescing.
 * Uses `var` and `function()` patterns for maximum compatibility.
 */

/**
 * Preload an image into the browser cache.
 */
export function preloadImage(url: string): Promise<void> {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () {
      resolve();
    };
    img.onerror = function () {
      reject(new Error('Failed to preload image: ' + url));
    };
    img.src = url;
  });
}

/**
 * Preload a video by buffering until the browser can begin playback.
 */
export function preloadVideo(url: string): Promise<void> {
  return new Promise(function (resolve, reject) {
    var video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;

    video.oncanplay = function () {
      video.oncanplay = null;
      video.onerror = null;
      // Release the video element
      video.src = '';
      video.load();
      resolve();
    };

    video.onerror = function () {
      video.oncanplay = null;
      video.onerror = null;
      reject(new Error('Failed to preload video: ' + url));
    };

    video.src = url;
  });
}

/**
 * Detect whether a URL points to a video based on file extension.
 */
function isVideoUrl(url: string): boolean {
  var lower = url.toLowerCase().split('?')[0];
  return (
    lower.endsWith('.mp4') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.ogv') ||
    lower.endsWith('.ogg')
  );
}

/**
 * Preload multiple assets in parallel with a concurrency limit.
 *
 * Automatically detects video vs image from URL extension.
 * Errors on individual assets are logged but do not reject the batch.
 *
 * @param urls       - Array of asset URLs to preload
 * @param concurrency - Maximum parallel preloads (default: 3)
 */
export function preloadAssets(
  urls: string[],
  concurrency?: number
): Promise<void> {
  var limit = typeof concurrency === 'number' && concurrency > 0 ? concurrency : 3;

  // Clone so we can shift off items without mutating the caller's array
  var queue = urls.slice();
  var active = 0;
  var finished = 0;
  var total = queue.length;

  if (total === 0) {
    return Promise.resolve();
  }

  return new Promise(function (resolve) {
    function next() {
      // If all items are done, resolve
      if (finished >= total) {
        resolve();
        return;
      }

      // Launch tasks up to the concurrency limit
      while (active < limit && queue.length > 0) {
        var url = queue.shift() as string;
        active = active + 1;

        var loader = isVideoUrl(url) ? preloadVideo(url) : preloadImage(url);

        loader.then(
          function () {
            active = active - 1;
            finished = finished + 1;
            next();
          },
          function (err) {
            // Log but don't fail the batch
            console.warn('[preload] ' + (err instanceof Error ? err.message : String(err)));
            active = active - 1;
            finished = finished + 1;
            next();
          }
        );
      }
    }

    next();
  });
}
