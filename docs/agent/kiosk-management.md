---
title: Kiosk Management
description: LIGHTMAN Agent KioskManager — browser launch, process monitoring, crash loop detection, and auto-recovery.
---

# Kiosk Management

The `KioskManager` (`agent/src/services/kiosk.ts`) launches and manages a browser process in kiosk mode for displaying content on museum screens. It handles process lifecycle, crash detection, automatic restarts, and crash loop protection.

## Browser Launch

When `launch()` is called, the manager spawns the configured browser with kiosk flags:

```bash
chromium-browser \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  [extraArgs...] \
  <url>
```

| Flag | Purpose |
|------|---------|
| `--kiosk` | Full-screen kiosk mode, no address bar or controls |
| `--noerrdialogs` | Suppress error dialog popups |
| `--disable-infobars` | Remove info bars (e.g., "Chrome is being controlled") |
| `--disable-session-crashed-bubble` | Suppress "restore pages" prompt after crashes |

Additional flags can be added via `kiosk.extraArgs` in the configuration (e.g., `--disable-gpu`, `--force-device-scale-factor=1`).

The browser is spawned with `stdio: 'ignore'` and `detached: false`, meaning it runs as a child of the agent process and its stdout/stderr are discarded.

## Process Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Stopped
    Stopped --> Running: launch()
    Running --> Stopped: kill() / exit event
    Running --> CrashDetected: unexpected exit
    CrashDetected --> Running: auto-restart (2s delay)
    CrashDetected --> CrashLoop: >= maxCrashesInWindow
    CrashLoop --> Stopped: manual intervention required
    Stopped --> Running: launch() (reset crash loop)
    Running --> Running: navigate() (kill + relaunch)
    Running --> Running: restart()
```

## Kill Process

The `kill()` method uses a two-stage shutdown:

1. Send `SIGTERM` to the browser process
2. Wait up to 5 seconds for graceful exit
3. If still running, send `SIGKILL` (force kill)

Before sending SIGTERM, the exit event listener is replaced to prevent the crash handler from triggering an auto-restart during an intentional kill.

## Navigation

`navigate(url)` kills the current browser process and relaunches with the new URL. This is equivalent to a kill-and-launch cycle since Chromium kiosk mode does not support runtime URL changes via IPC.

## Crash Detection

The KioskManager detects crashes through two mechanisms:

### Exit Event

When the browser process emits an `exit` event with a non-zero code, the crash handler runs. This covers most crash scenarios (segfaults, OOM kills, etc.).

### Poll Timer

A poll timer runs at `pollIntervalMs` (default 10 seconds) and checks if `process.exitCode !== null`, catching cases where the exit event does not fire.

### Auto-Restart

When a crash is detected (and no crash loop), the manager:

1. Records the crash timestamp
2. Logs the crash count within the sliding window
3. Waits 2 seconds
4. Relaunches the browser with the same URL

During an intentional `restart()` call, the crash handler is suppressed via a `restarting` flag to prevent double-restart.

## Crash Loop Detection

The crash loop detector uses a sliding window algorithm:

- **Window size:** `crashWindowMs` (default: 300,000ms = 5 minutes)
- **Threshold:** `maxCrashesInWindow` (default: 10 crashes)

When the number of crashes within the window reaches the threshold, the manager sets `crashLoopDetected = true` and **stops auto-restarting**. This prevents a broken page or browser bug from causing an infinite restart loop.

```typescript
// Sliding window: keep only timestamps within the window
this.crashTimestamps = [...this.crashTimestamps, now]
  .filter((t) => t >= windowStart);

if (this.crashTimestamps.length >= this.config.maxCrashesInWindow) {
  this.crashLoopDetected = true;
  // NOT restarting
}
```

### Recovering from Crash Loop

A crash loop is automatically cleared when `launch()` is called explicitly (e.g., via `kiosk:launch` command from the Admin UI). This allows operators to investigate the issue, fix the content URL, and manually relaunch.

## KioskStatus

The `getStatus()` method returns the current state:

```typescript
interface KioskStatus {
  running: boolean;            // Is the browser process alive?
  pid: number | null;          // Browser process ID (null if not running)
  url: string | null;          // Currently loaded URL
  crashCount: number;          // Total crashes in the current window
  crashLoopDetected: boolean;  // True if crash loop threshold was reached
  uptimeMs: number | null;     // Time since last launch in ms
}
```

Query via the `kiosk:status` command:

```json
{
  "command": "kiosk:status"
}
```

Response:

```json
{
  "running": true,
  "pid": 12345,
  "url": "http://192.168.1.100:3401/display",
  "crashCount": 0,
  "crashLoopDetected": false,
  "uptimeMs": 3600000
}
```

## Watchdog Integration

The [Watchdog](./health-monitoring#watchdog) checks the kiosk status on every tick (default 60s). If the kiosk is not running and no crash loop has been detected, the watchdog triggers a restart after a 3-second delay and sends a crash report to the server.

The watchdog will **not** restart the kiosk if `crashLoopDetected` is true, respecting the crash loop protection.

## Cleanup on Shutdown

When the agent shuts down (`destroy()` method):

1. The poll timer is stopped
2. All event listeners are removed from the browser process
3. `SIGKILL` is sent to immediately terminate the browser
4. The process reference is cleared

This ensures no orphaned browser processes are left running when the agent stops.

## Configuration Reference

Configure the kiosk in `agent.config.json`:

```json
{
  "kiosk": {
    "browserPath": "chromium-browser",
    "defaultUrl": "http://192.168.1.100:3401/display",
    "extraArgs": ["--disable-gpu", "--no-sandbox"],
    "pollIntervalMs": 10000,
    "maxCrashesInWindow": 10,
    "crashWindowMs": 300000
  }
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `browserPath` | `string` | `"chromium-browser"` | Browser executable path |
| `defaultUrl` | `string` | `"http://localhost:3401/display"` | URL when none specified in launch command |
| `extraArgs` | `string[]` | `[]` | Additional Chromium flags |
| `pollIntervalMs` | `number` | `10000` | How often to poll for dead process (ms) |
| `maxCrashesInWindow` | `number` | `10` | Crashes before crash loop lockout |
| `crashWindowMs` | `number` | `300000` | Sliding window size (ms) |

If the `kiosk` section is omitted from the config, default values are used. The default URL is derived from `serverUrl` with the port replaced to `3401` and path set to `/display`.
