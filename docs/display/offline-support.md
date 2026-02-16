---
title: Offline Support
description: How the LIGHTMAN Display App handles network disconnections, caches content, and gracefully degrades without a server connection.
---

# Offline Support

The LIGHTMAN Display App runs on a closed LAN inside a museum. While the network is generally reliable, displays must handle transient disconnections gracefully -- a network switch reboot, a cable being unplugged during maintenance, or a server restart should not cause visible disruption to museum visitors.

## Design Principles

1. **Never show a blank screen** -- Always display the last known content
2. **Silent recovery** -- Reconnect automatically without user intervention
3. **Cache everything needed** -- Config, playlists, and content metadata survive reboots
4. **Degrade gracefully** -- Real-time features (live updates) stop, but playback continues

## WebSocket Reconnection

The `WebSocketManager` singleton (`lib/ws.ts`) implements automatic reconnection with exponential backoff.

### Connection States

```mermaid
stateDiagram-v2
    [*] --> disconnected
    disconnected --> connecting : connect()
    connecting --> connected : onopen
    connecting --> reconnecting : onerror / timeout
    connected --> reconnecting : onclose (unexpected)
    connected --> disconnected : disconnect() (explicit)
    reconnecting --> connecting : after backoff delay
    reconnecting --> disconnected : disconnect() (explicit)
```

### Backoff Strategy

| Attempt | Delay | Cumulative |
|---|---|---|
| 1 | 1s | 1s |
| 2 | 2s | 3s |
| 3 | 4s | 7s |
| 4 | 8s | 15s |
| 5 | 16s | 31s |
| 6+ | 30s (max) | 30s intervals |

The delay formula is `min(1000 * 2^attempt, maxDelay)` where `maxDelay` defaults to 30 seconds. There is no maximum attempt limit -- the app will keep trying to reconnect indefinitely.

### Message Queue

When the WebSocket is disconnected, outbound messages (heartbeats, status updates) are queued in memory. The queue holds up to **100 messages** (oldest are dropped when full). On reconnection, the queue is flushed immediately after the `register` handshake.

```typescript
// From lib/ws.ts
send(event, payload) {
  var message = JSON.stringify({ type: event, payload: payload, timestamp: Date.now() });
  if (this.ws && this.ws.readyState === WebSocket.OPEN) {
    this.ws.send(message);
  } else {
    this.messageQueue.push(message);
    if (this.messageQueue.length > MAX_QUEUE_SIZE) {
      this.messageQueue.shift(); // Drop oldest
    }
  }
}
```

### Registration on Reconnect

After every successful WebSocket connection (including reconnections), the client sends a `register` event identifying itself:

```json
{
  "type": "register",
  "payload": {
    "deviceId": "device-uuid",
    "instanceId": "instance-uuid",
    "templateType": "video-loop"
  }
}
```

This re-establishes the device's identity with the server so that subsequent commands are routed correctly.

## MQTT Reconnection

The `MqttManager` (`lib/mqtt.ts`) uses the `mqtt` npm package which has its own built-in reconnection logic:

| Setting | Value |
|---|---|
| `reconnectPeriod` | 5000ms |
| `connectTimeout` | 10000ms |
| `keepalive` | 30s |
| `clean` | `true` |

On reconnect, the manager automatically re-subscribes to all active controller topics. The `useMqtt` hook handles this transparently -- templates do not need to manage reconnection.

::: info Reference Counting
The MQTT manager uses reference counting (`refCount`). Multiple templates can request a connection, but only the last `disconnect()` call actually tears down the MQTT client.
:::

## IndexedDB Cache

The Display App uses two IndexedDB-based caching layers for offline persistence.

### Structured Cache (`lib/cache.ts`)

Stores typed application data across four object stores:

| Store | Key | Contents |
|---|---|---|
| `configs` | `instanceId` | App instance configurations |
| `playlists` | `id` | Playlist data with item arrays |
| `content` | `id` | Content metadata (URLs, MIME types) |
| `deviceConfig` | `deviceId` | Device assignment and credentials |

```typescript
// Save config for offline use
cache.setConfig({ instanceId: 'abc', templateType: 'slideshow', ... });

// Retrieve cached config when server is unreachable
var cached = await cache.getConfig('abc');
```

### Generic Offline Cache (`lib/offlineCache.ts`)

A general-purpose key-value cache with TTL (time-to-live) support:

| Feature | Detail |
|---|---|
| Primary storage | IndexedDB (`lightman-cache` database) |
| Fallback | In-memory `Map` if IDB fails |
| Default TTL | 24 hours |
| Expiration | Checked on read; expired entries removed lazily |

```typescript
// Cache with custom TTL
await offlineCache.set('playlist:abc', playlistData, 12 * 60 * 60 * 1000); // 12 hours

// Read (returns null if expired or missing)
var data = await offlineCache.get('playlist:abc');

// Check existence
var exists = await offlineCache.has('playlist:abc');
```

::: tip Dual-write Strategy
The offline cache writes to **both** IndexedDB and memory simultaneously. This means that even if IDB fails mid-write, the in-memory copy is available for the current session.
:::

## Device Credential Persistence

Device credentials (`deviceId` and `apiKey`) are stored in **localStorage** under fixed keys:

| Key | Value |
|---|---|
| `lightman_device_id` | UUID string |
| `lightman_api_key` | API key string |

These persist across page reloads and browser restarts. The `config()` singleton reads them on first access and caches the result. After provisioning, `resetConfig()` clears the singleton so the next `config()` call picks up the new credentials.

::: warning Samsung Tizen localStorage Limit
Tizen displays have a **5 MB localStorage limit**. Only credentials and small config data should go in localStorage. All bulk data (playlists, content metadata) goes in IndexedDB.
:::

## Config Fetch Retry Logic

The `AppShell` component retries config fetching on failure:

| Parameter | Value |
|---|---|
| Max retries | 3 |
| Retry delay | 5 seconds |
| On all retries exhausted | Shows error screen with manual retry button |

```mermaid
flowchart TD
    A[Fetch config from /api/devices/{id}/config] --> B{Success?}
    B -->|Yes| C[Render template]
    B -->|No| D{Retries < 3?}
    D -->|Yes| E[Wait 5 seconds]
    E --> A
    D -->|No| F[Show error screen]
    F -->|User clicks Retry| A
```

If the config was previously cached in IndexedDB, the app can fall back to the cached version while retrying the server.

## Error Boundary Recovery

The `AppErrorBoundary` class component wraps the entire AppShell and provides automatic recovery from React rendering errors:

| Behavior | Threshold |
|---|---|
| Auto-retry after error | 10 second countdown |
| Maximum auto-retries | 3 |
| Rapid error detection | 3 errors within 60 seconds |
| Rapid error action | `window.location.reload()` |

After exhausting retries, the error boundary shows a permanent error screen with device ID and error message for support staff.

## Media Preloading

The `lib/preload.ts` module preloads images and videos into the browser cache to prevent visible loading when transitioning between content:

```typescript
// Preload with concurrency limit (default 3 parallel loads)
await preloadAssets([
  '/media/slide1.jpg',
  '/media/slide2.jpg',
  '/media/video.mp4',
], 3);
```

| Feature | Detail |
|---|---|
| Image preloading | Creates `Image` objects, resolves on `onload` |
| Video preloading | Creates `<video>` elements, resolves on `oncanplay` |
| Auto-detection | Determines image vs video by file extension |
| Concurrency limit | Default 3 parallel loads |
| Error handling | Logs warnings but does not fail the batch |

## Offline Behavior by Template

| Template | Offline Behavior |
|---|---|
| **Video Loop** | Continues playing cached video indefinitely |
| **Slideshow** | Cycles through cached playlist items; cannot fetch new items |
| **Monophone Audio** | Audio plays from browser cache; MQTT events may stop if broker is on the server |
| **Button Audio** | Same as monophone; button events require MQTT connectivity |
| **Video Sync** | Video plays from cache; monophone events require MQTT |
| **Nav Map** | Map image cached; hotspot interaction works locally |
| **Touch Scroll** | Content cached after first load; cannot reload from server |
| **Media Explorer** | Gallery works from cached playlist; cannot load new items |
| **Proximity** | Requires MQTT for sensor events; shows idle screen if disconnected |
| **Multi-Screen** | Each screen plays independently; sync stops without WebSocket |

::: warning MQTT Dependency
Templates that depend on ESP32 hardware events (monophone, buttons, proximity) require the MQTT broker to be reachable. Since the broker runs on the LIGHTMAN server, these templates will fall back to their idle state if the server goes down completely. The content itself remains cached, but hardware triggers will not work.
:::

## Watchdog

The `useWatchdog` hook monitors the app health and triggers recovery actions:

- Detects if the main thread is unresponsive
- Triggers page reload as a last resort for stuck states
- Works in conjunction with the error boundary for crash-loop detection
