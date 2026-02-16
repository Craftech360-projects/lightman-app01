---
title: Health Monitoring
description: LIGHTMAN Agent health reporting, HealthReport structure, and Watchdog self-healing system.
---

# Health Monitoring

The agent continuously monitors system health and reports metrics to the CMS server. The Watchdog service uses these metrics to trigger automated recovery actions.

## HealthMonitor

Source: `agent/src/services/health.ts`

The `HealthMonitor` collects system metrics using the `systeminformation` library every 60 seconds (configurable via `healthIntervalMs`) and sends them over WebSocket as `agent:health` messages.

### Collection Flow

1. An initial health report is sent 5 seconds after startup.
2. Subsequent reports are sent at the configured interval (default 60s).
3. Each report is a `HealthReport` object sent as `{ type: "agent:health", payload: HealthReport }`.

### HealthReport Structure

```typescript
interface HealthReport {
  cpuUsage: number;         // Current CPU load percentage (0-100)
  memTotal: number;         // Total system memory in bytes
  memUsed: number;          // Used memory in bytes
  memPercent: number;       // Memory usage percentage (0-100)
  diskTotal: number;        // Total disk space in bytes (primary disk)
  diskUsed: number;         // Used disk space in bytes
  diskPercent: number;      // Disk usage percentage (0-100)
  cpuTemp: number | null;   // CPU temperature in Celsius (null if unavailable)
  uptime: number;           // Agent process uptime in seconds
  agentVersion: string;     // Agent version from package.json

  // Raspberry Pi only (optional)
  gpuTemp?: number | null;       // GPU temperature via vcgencmd
  throttled?: number | null;     // Throttle state bitmask
  sdCardReadOnly?: boolean;      // SD card read-only detection

  // Network info (optional)
  network?: {
    interface: string;           // Primary interface name (e.g., "eth0")
    ip: string;                  // IPv4 address
    mac: string;                 // MAC address
    serverLatencyMs: number | null;  // TCP ping to CMS server in ms
  };
}
```

### Data Sources

| Metric | Source | Notes |
|--------|--------|-------|
| CPU usage | `si.currentLoad()` | Rounded to 2 decimal places |
| Memory | `si.mem()` | Percentage calculated as `used / total * 100` |
| Disk | `si.fsSize()` | Uses first/main disk partition |
| CPU temp | `si.cpuTemperature()` | `.main` field, rounded to 1 decimal; null if sensor unavailable |
| Network | `si.networkInterfaces()` | First non-internal interface with IPv4 |
| Server latency | TCP socket connect | Raw TCP connect to server host:port (5s timeout) |
| Agent version | `package.json` | Read from working directory at startup |

### Server Latency Measurement

The health monitor measures server latency using a raw TCP socket connection:

```typescript
private tcpPing(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => { socket.destroy(); resolve(false); });
    socket.connect(port, host);
  });
}
```

The latency is the time between initiating the TCP connection and receiving the `connect` event. If the connection times out or fails, `serverLatencyMs` is set to `null`.

### Server-Side Storage

The server aggregates health reports into the `device_health` table via the `healthAggregator` service. Snapshots are taken every 5 minutes and retained for 7 days. The latest health report is stored on the `devices.last_health` JSONB column for real-time access.

---

## Watchdog

Source: `agent/src/services/watchdog.ts`

The Watchdog runs a periodic check (default every 60 seconds) and takes automated recovery actions when problems are detected.

### Configuration

```typescript
interface WatchdogConfig {
  checkIntervalMs: number;             // Check interval (default: 60s)
  kioskCrashCooldownMs: number;        // Min time between kiosk restarts (default: 5min)
  highMemoryThresholdMb: number;       // Heap size threshold in MB (default: 500MB)
  highMemoryCooldownMs: number;        // Min time between memory restarts (default: 1hr)
  highDiskThresholdPercent: number;    // Disk usage threshold (default: 90%)
  highDiskCooldownMs: number;          // Min time between disk cleanups (default: 1hr)
  wsDisconnectedThresholdMs: number;   // Max WS disconnect duration (default: 10min)
  wsDisconnectedCooldownMs: number;    // Min time between WS restarts (default: 15min)
}
```

### Self-Healing Rules

#### 1. Kiosk Crash Recovery

**Trigger:** Kiosk process is not running AND no crash loop has been detected.

**Action:** Wait 3 seconds, then relaunch the kiosk browser. A crash report is sent to the server via `POST /api/devices/:id/crash-report`.

**Cooldown:** 5 minutes between restart attempts.

#### 2. High Memory Recovery

**Trigger:** System memory usage exceeds 80% AND agent heap exceeds 500MB.

**Action:** Exit the agent process (exit code 0). Systemd or the Windows service manager will restart it with a fresh memory state.

**Cooldown:** 1 hour between restarts.

#### 3. High Disk Cleanup

**Trigger:** Primary disk usage exceeds 90%.

**Action:** Run disk cleanup -- delete `lightman-*` files in `/tmp` older than 7 days.

**Cooldown:** 1 hour between cleanups.

#### 4. WebSocket Disconnect Recovery

**Trigger:** WebSocket has been disconnected for more than 10 minutes continuously.

**Action:** Exit the agent process for a full restart (the WsClient's built-in reconnect has already been failing for 10+ minutes at this point).

**Cooldown:** 15 minutes between restarts.

### Recovery Flow

```mermaid
flowchart TD
    A[Watchdog Check] --> B{Kiosk running?}
    B -->|No + No crash loop| C[Wait 3s, relaunch kiosk]
    B -->|Yes or crash loop| D{Memory high?}
    C --> D
    D -->|heap > 500MB AND mem > 80%| E[Exit process for restart]
    D -->|Normal| F{Disk > 90%?}
    F -->|Yes| G[Clean lightman-* in /tmp]
    F -->|No| H{WS disconnected > 10min?}
    G --> H
    H -->|Yes| I[Exit process for restart]
    H -->|No| J[Done]
```

### Cooldown System

Each recovery action has an independent cooldown timer. After an action is taken, the same action cannot be triggered again until the cooldown expires. This prevents recovery storms.

Cooldowns are stored in an immutable `Map` (re-created on each update, never mutated).

### Crash Reports

When the watchdog triggers a kiosk restart, it sends a crash report to the server:

```typescript
interface CrashReport {
  process: string;          // "kiosk"
  exitCode: number | null;
  signal: string | null;
  timestamp: string;        // ISO 8601
  system: {
    memPercent: number;
    diskPercent: number;
    cpuUsage: number;
    uptime: number;
  };
}
```

Sent to: `POST /api/devices/:id/crash-report`

### Monitoring Watchdog Status

Use the `maintenance:status` command to inspect watchdog state:

```json
{
  "stats": {
    "kioskRestarts": 2,
    "memoryRestarts": 0,
    "diskCleanups": 1,
    "wsRestarts": 0
  },
  "cooldowns": {
    "kiosk_crash": 180000
  }
}
```

The `cooldowns` object shows remaining cooldown time in milliseconds for each active cooldown.

## Log Forwarding

Source: `agent/src/services/logForwarder.ts`

The `LogForwarder` batches agent log entries and sends them to the server:

- **Interval:** every 30 seconds
- **Max batch size:** 100 entries (flushes early if exceeded)
- **Message type:** `agent:logs`
- **Final flush** on shutdown before the forwarder stops

Each log entry includes a timestamp, level, message, and source identifier.
