---
title: Chromium 56 Constraints
description: Compatibility constraints for targeting Chromium 56 on Samsung Tizen commercial displays.
---

# Chromium 56 Constraints

The LIGHTMAN Display App must run on **Samsung Tizen commercial displays** (QB13R, QB24C, QM32C, QM43BT, QM55BT) that ship with a frozen Chromium browser. Samsung never updates the Chromium version for a given Tizen release. The lowest version in the fleet is **Chromium 56** (Tizen 4.0, released 2017).

::: danger Critical Rule
All display app code that runs in the browser must be compatible with Chromium 56. There are no exceptions -- a single use of `?.` will crash the entire app on Tizen displays.
:::

## What Is NOT Safe

These JavaScript features are unavailable in Chromium 56 and will cause runtime errors:

| Feature | Chrome Version | Status |
|---|---|---|
| Optional chaining (`?.`) | 80 | **BANNED** |
| Nullish coalescing (`??`) | 80 | **BANNED** |
| Logical assignment (`&&=`, `\|\|=`, `??=`) | 85 | **BANNED** |
| `Array.prototype.flat()` | 69 | Polyfilled |
| `Array.prototype.flatMap()` | 69 | Polyfilled |
| `Object.fromEntries()` | 73 | Polyfilled |
| `String.prototype.replaceAll()` | 85 | Polyfilled |
| `String.prototype.padStart()` | 57 | Polyfilled |
| `String.prototype.padEnd()` | 57 | Polyfilled |
| `Promise.allSettled()` | 76 | Polyfilled |
| `globalThis` | 71 | Polyfilled |
| `queueMicrotask()` | 71 | Polyfilled |
| `AbortController` | 66 | Polyfilled |
| `ResizeObserver` | 64 | Not used |
| `IntersectionObserver` | 51 | Safe but checked |
| `const` / `let` at top level | 49 | Safe (but codebase uses `var`) |
| Arrow functions | 45 | Safe (but codebase avoids in runtime) |
| Template literals | 41 | Safe |
| `class` syntax | 49 | Safe |
| `async` / `await` | 55 | Safe |
| `Promise` | 32 | Safe |
| `Map` / `Set` | 38 | Safe |
| `Symbol` | 38 | Safe |
| `for...of` | 38 | Safe |

## Coding Patterns

The codebase enforces Chromium 56 compatibility through consistent patterns rather than relying solely on transpilation.

### Use `var` instead of relying on block scoping

The entire display app uses `var` declarations. While `const`/`let` work in Chromium 56, `var` avoids any edge cases with temporal dead zones in older engines:

```typescript
// Display app pattern
var stateTuple = useState(false);
var isActive = stateTuple[0];
var setIsActive = stateTuple[1];
```

### Use explicit `function` expressions instead of arrows

Arrow functions are technically supported, but the codebase uses `function` expressions for consistency and to avoid transpilation surprises:

```typescript
// Display app pattern
useEffect(function () {
  // effect body
  return function () {
    // cleanup
  };
}, []);
```

### Manual null checks instead of `?.` and `??`

```typescript
// WRONG - crashes on Chromium 56
var value = obj?.nested?.prop ?? 'default';

// CORRECT - display app pattern
var value = obj && obj.nested && obj.nested.prop
  ? obj.nested.prop
  : 'default';

// Also correct for simple cases
var enabled = options.enabled !== undefined ? options.enabled : true;
```

### Manual URL parsing instead of `URLSearchParams`

`URLSearchParams` exists in Chromium 56 but the codebase uses manual parsing for safety:

```typescript
function getQueryParam(name) {
  var search = window.location.search;
  if (!search || search.length < 2) return '';
  var pairs = search.substring(1).split('&');
  for (var i = 0; i < pairs.length; i++) {
    var parts = pairs[i].split('=');
    if (decodeURIComponent(parts[0]) === name) {
      return parts.length > 1 ? decodeURIComponent(parts[1]) : '';
    }
  }
  return '';
}
```

### Use `React.createElement` instead of JSX in some components

Several components (ProvisioningScreen, AppShell render methods) use `React.createElement` directly. This is not strictly required for Chromium 56 since Vite handles JSX transpilation, but it is used where explicit control over the output is preferred:

```typescript
return React.createElement('div', { style: containerStyle },
  React.createElement('div', { style: logoStyle }, 'LIGHTMAN'),
  React.createElement('div', { style: statusStyle }, 'Connecting...')
);
```

## TypeScript Configuration

The `tsconfig.app.json` enforces ES2015 output:

```json
{
  "compilerOptions": {
    "target": "ES2015",
    "lib": ["ES2015", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true
  }
}
```

Key settings:
- **`target: ES2015`** -- TypeScript emits ES2015 code (no ES2017+ features in output)
- **`lib: ["ES2015"]`** -- Type-checker only allows ES2015 standard library types

## Vite Build Configuration

The `vite.config.ts` targets ES2015 for the production bundle:

```typescript
export default defineConfig({
  base: '/display/',
  build: {
    outDir: 'dist',
    target: 'es2015',
    minify: 'terser',
    terserOptions: {
      ecma: 2015,  // Terser won't emit syntax newer than ES2015
    },
  },
});
```

::: warning Terser vs esbuild
The build uses **Terser** instead of esbuild for minification. esbuild's minifier can introduce modern syntax (like `??`) even when targeting es2015. Terser respects the `ecma` option strictly.
:::

## Polyfills

The `lib/polyfills.ts` file is imported at the very top of `main.tsx` (before React mounts) and provides runtime polyfills for features missing in Chromium 56:

| Polyfill | Needed Since Chrome | Implementation |
|---|---|---|
| `Array.prototype.flat` | 69 | Recursive flatten with depth |
| `Array.prototype.flatMap` | 69 | Map then flat(1) |
| `Object.entries` | 54 | Safety net (borderline) |
| `Object.fromEntries` | 73 | Iterator-based |
| `String.prototype.replaceAll` | 85 | Regex-based |
| `String.prototype.padStart` | 57 | Loop-based |
| `String.prototype.padEnd` | 57 | Loop-based |
| `Promise.allSettled` | 76 | Wraps each promise |
| `globalThis` | 71 | Maps to `self` or `window` |
| `queueMicrotask` | 71 | `Promise.resolve().then()` |
| `AbortController` | 66 | Custom event-based implementation |

Each polyfill checks for feature existence before installing, so they are no-ops on modern browsers.

::: tip Polyfill file itself must be Chromium 56 safe
The polyfills file uses `var`, `function()`, and no arrow functions. It cannot use the very features it polyfills.
:::

## Browser Capability Detection

The `lib/browser-compat.ts` module provides runtime detection utilities:

```typescript
getChromiumVersion()           // Returns number | null (e.g., 56)
isTizen()                      // true on Samsung Tizen displays
isAndroid()                    // true on Android devices
supportsIntersectionObserver() // Feature check
supportsResizeObserver()       // Feature check
supportsAbortController()      // Feature check (before polyfill)
supportsCacheApi()             // Feature check
supportsIndexedDB()            // Feature check
getDeviceCapabilities()        // Summary object for heartbeat reporting
```

These are used by templates and hooks to adapt behavior. For example, the offline cache falls back to an in-memory store if IndexedDB is unavailable.

## CSS Constraints

| Feature | Status | Notes |
|---|---|---|
| Flexbox | Safe | Full support in Chromium 56 |
| CSS Grid | Safe | Basic support from Chrome 57, but use with caution |
| `transform: translateZ(0)` | Safe | Used throughout for GPU compositing |
| CSS Custom Properties | Safe | Chrome 49+ |
| `backdrop-filter` | Unsafe | Chrome 76+ (used only in debug overlay) |
| `gap` in flexbox | Unsafe | Chrome 84+ (use margin instead) |

::: warning GPU Memory
Samsung Tizen displays have limited GPU memory. The codebase uses `transform: translateZ(0)` to force GPU compositing but avoids heavy CSS animations, large numbers of layered elements, and 4K images (only 4K video is hardware-accelerated).
:::

## Samsung Tizen Specific Limits

| Resource | Limit |
|---|---|
| localStorage | 5 MB |
| IndexedDB | Available but limited |
| Images | 1920x1080 max (Full HD only) |
| Video | Up to 4K, hardware accelerated (H.264, H.265, VP8/VP9) |
| Simultaneous video elements | 1 (some models support 2) |
| Network | Single tab, no service workers |
| CORS | No origin header sent; server must allow cross-origin |
