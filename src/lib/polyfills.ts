/**
 * Polyfills for Chromium 56+ compatibility.
 * Samsung QB13R Tizen 4.0 runs Chromium 56.
 * Import this at the top of the root layout or in a client-side entry point.
 */

// Promise.allSettled (added in Chrome 76)
if (typeof Promise.allSettled !== 'function') {
  Promise.allSettled = function <T extends readonly unknown[]>(
    promises: T
  ): Promise<{
    [K in keyof T]: PromiseSettledResult<Awaited<T[K]>>;
  }> {
    return Promise.all(
      Array.from(promises).map((p) =>
        Promise.resolve(p).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason })
        )
      )
    ) as Promise<any>;
  };
}

// Array.prototype.flat (added in Chrome 69)
if (!Array.prototype.flat) {
  (Array.prototype as any).flat = function (depth: number = 1): unknown[] {
    const flatten = (arr: unknown[], d: number): unknown[] => {
      return d > 0
        ? arr.reduce<unknown[]>(
            (acc, val) =>
              acc.concat(Array.isArray(val) ? flatten(val, d - 1) : val),
            []
          )
        : arr.slice();
    };
    return flatten(this, depth);
  };
}

// Array.prototype.flatMap (added in Chrome 69)
if (!Array.prototype.flatMap) {
  (Array.prototype as any).flatMap = function (
    callback: (value: unknown, index: number, array: unknown[]) => unknown,
    thisArg?: unknown
  ): unknown[] {
    return (this as unknown[]).map(callback, thisArg).flat(1);
  };
}

// Object.entries (added in Chrome 54 - should be fine but just in case)
if (!Object.entries) {
  Object.entries = function <T>(obj: Record<string, T>): [string, T][] {
    return Object.keys(obj).map((key) => [key, obj[key]]);
  };
}

// Object.fromEntries (added in Chrome 73)
if (!Object.fromEntries) {
  Object.fromEntries = function <T>(
    entries: Iterable<readonly [PropertyKey, T]>
  ): Record<string, T> {
    const obj: Record<string, T> = {};
    for (const [key, value] of entries) {
      obj[key as string] = value;
    }
    return obj;
  };
}

// String.prototype.padStart (added in Chrome 57 - borderline!)
if (!String.prototype.padStart) {
  String.prototype.padStart = function (
    targetLength: number,
    padString: string = ' '
  ): string {
    let str = String(this);
    targetLength = Math.floor(targetLength) || 0;
    if (targetLength <= str.length) return str;
    padString = padString || ' ';
    while (str.length < targetLength) {
      str = padString + str;
    }
    return str.slice(-targetLength);
  };
}

// String.prototype.padEnd (added in Chrome 57)
if (!String.prototype.padEnd) {
  String.prototype.padEnd = function (
    targetLength: number,
    padString: string = ' '
  ): string {
    let str = String(this);
    targetLength = Math.floor(targetLength) || 0;
    if (targetLength <= str.length) return str;
    padString = padString || ' ';
    while (str.length < targetLength) {
      str = str + padString;
    }
    return str.slice(0, targetLength);
  };
}

// globalThis (added in Chrome 71)
if (typeof globalThis === 'undefined') {
  (window as any).globalThis = window;
}

export {};
