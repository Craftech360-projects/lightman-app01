'use client';

/**
 * Polyfills for Chromium 56 (Samsung QB13R Tizen 4.0)
 *
 * Each polyfill checks for feature existence before installing.
 * Implementations are minimal and spec-compatible for our use cases.
 *
 * IMPORTANT: This file uses `var` and `function()` — no arrow functions,
 * no `?.`, no `??`, no `const`/`let` in runtime paths. Chromium 56 safe.
 */

// ---------- Array.prototype.flat (Chrome 69) ----------
if (typeof Array.prototype.flat !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Array.prototype as any).flat = function (depth?: number): unknown[] {
    var d = typeof depth === 'number' ? depth : 1;
    if (d < 1) {
      return this.slice();
    }
    var result: unknown[] = [];
    for (var i = 0; i < this.length; i++) {
      var item = this[i];
      if (Array.isArray(item) && d > 0) {
        var flattened = (item as unknown[]).flat(d - 1);
        for (var j = 0; j < flattened.length; j++) {
          result.push(flattened[j]);
        }
      } else {
        result.push(item);
      }
    }
    return result;
  };
}

// ---------- Array.prototype.flatMap (Chrome 69) ----------
if (typeof Array.prototype.flatMap !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Array.prototype as any).flatMap = function (
    callback: (value: unknown, index: number, array: unknown[]) => unknown,
    thisArg?: unknown
  ): unknown[] {
    var mapped = this.map(callback, thisArg);
    return (mapped as unknown[]).flat(1) as unknown[];
  };
}

// ---------- Object.entries (Chrome 54 — borderline, safety net) ----------
if (typeof Object.entries !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Object as any).entries = function (obj: Record<string, unknown>): [string, unknown][] {
    var keys = Object.keys(obj);
    var result: [string, unknown][] = [];
    for (var i = 0; i < keys.length; i++) {
      result.push([keys[i], obj[keys[i]]]);
    }
    return result;
  };
}

// ---------- Object.fromEntries (Chrome 73) ----------
if (typeof Object.fromEntries !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Object as any).fromEntries = function (
    entries: Iterable<[PropertyKey, unknown]>
  ): Record<string, unknown> {
    var obj: Record<string, unknown> = {};
    var iterator = entries[Symbol.iterator]();
    var result = iterator.next();
    while (!result.done) {
      var pair = result.value;
      obj[pair[0] as string] = pair[1];
      result = iterator.next();
    }
    return obj;
  };
}

// ---------- String.prototype.replaceAll (Chrome 85) ----------
if (typeof String.prototype.replaceAll !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (String.prototype as any).replaceAll = function (
    search: string | RegExp,
    replacement: string
  ): string {
    if (search instanceof RegExp) {
      if (!search.global) {
        throw new TypeError(
          'String.prototype.replaceAll called with a non-global RegExp argument'
        );
      }
      return this.replace(search, replacement);
    }
    // Escape special regex characters in the search string
    var escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var regex = new RegExp(escaped, 'g');
    return this.replace(regex, replacement);
  };
}

// ---------- String.prototype.padStart (Chrome 57 — borderline) ----------
if (typeof String.prototype.padStart !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (String.prototype as any).padStart = function (
    targetLength: number,
    padString?: string
  ): string {
    var str = String(this);
    var pad = typeof padString === 'string' ? padString : ' ';
    targetLength = Math.floor(targetLength) || 0;
    if (targetLength <= str.length) { return str; }
    while (str.length < targetLength) {
      str = pad + str;
    }
    return str.slice(-targetLength);
  };
}

// ---------- String.prototype.padEnd (Chrome 57 — borderline) ----------
if (typeof String.prototype.padEnd !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (String.prototype as any).padEnd = function (
    targetLength: number,
    padString?: string
  ): string {
    var str = String(this);
    var pad = typeof padString === 'string' ? padString : ' ';
    targetLength = Math.floor(targetLength) || 0;
    if (targetLength <= str.length) { return str; }
    while (str.length < targetLength) {
      str = str + pad;
    }
    return str.slice(0, targetLength);
  };
}

// ---------- Promise.allSettled (Chrome 76) ----------
if (typeof Promise.allSettled !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Promise as any).allSettled = function (
    promises: Iterable<unknown>
  ): Promise<PromiseSettledResult<unknown>[]> {
    var arr = Array.from(promises);
    var wrapped = arr.map(function (p) {
      return Promise.resolve(p).then(
        function (value) {
          return { status: 'fulfilled' as const, value: value };
        },
        function (reason) {
          return { status: 'rejected' as const, reason: reason };
        }
      );
    });
    return Promise.all(wrapped);
  };
}

// ---------- globalThis (Chrome 71) ----------
(function () {
  if (typeof globalThis === 'undefined') {
    if (typeof self !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (self as any).globalThis = self;
    } else if (typeof window !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).globalThis = window;
    }
  }
})();

// ---------- queueMicrotask (Chrome 71) ----------
if (typeof queueMicrotask !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).queueMicrotask = function (callback: () => void): void {
    Promise.resolve().then(callback);
  };
}

// ---------- AbortController (Chrome 66) — basic implementation ----------
if (typeof AbortController === 'undefined') {
  var AbortSignalPolyfill = (function () {
    function AbortSignalCtor(this: {
      aborted: boolean;
      reason: unknown;
      _listeners: Array<() => void>;
    }) {
      this.aborted = false;
      this.reason = undefined;
      this._listeners = [];
    }

    AbortSignalCtor.prototype.addEventListener = function (
      event: string,
      listener: () => void
    ) {
      if (event === 'abort') {
        this._listeners.push(listener);
      }
    };

    AbortSignalCtor.prototype.removeEventListener = function (
      event: string,
      listener: () => void
    ) {
      if (event === 'abort') {
        var idx = this._listeners.indexOf(listener);
        if (idx !== -1) {
          this._listeners.splice(idx, 1);
        }
      }
    };

    AbortSignalCtor.prototype._dispatch = function () {
      for (var i = 0; i < this._listeners.length; i++) {
        try {
          this._listeners[i]();
        } catch (_e) {
          // Listener errors should not break abort flow
        }
      }
    };

    return AbortSignalCtor;
  })();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).AbortController = (function () {
    function AbortControllerCtor(this: {
      signal: { aborted: boolean; reason: unknown; _dispatch: () => void };
    }) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.signal = new (AbortSignalPolyfill as any)();
    }

    AbortControllerCtor.prototype.abort = function (reason?: unknown) {
      if (!this.signal.aborted) {
        this.signal.aborted = true;
        this.signal.reason =
          reason !== undefined
            ? reason
            : new DOMException('The operation was aborted.', 'AbortError');
        this.signal._dispatch();
      }
    };

    return AbortControllerCtor;
  })();
}

export {};
