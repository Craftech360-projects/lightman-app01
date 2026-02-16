---
title: MQTT Integration
description: How ESP32 hardware controllers communicate with the LIGHTMAN Display App through MQTT and WebSocket message forwarding.
---

# MQTT Integration

The LIGHTMAN museum installation uses **ESP32 microcontrollers** to detect physical interactions -- monophone handset pickups, button presses, and proximity sensor triggers. These events flow through an MQTT broker to the server and then to the Display App, enabling hardware-triggered content playback.

## Message Flow

```mermaid
sequenceDiagram
    participant V as Visitor
    participant E as ESP32 Controller
    participant M as Mosquitto Broker
    participant S as LIGHTMAN Server
    participant D as Display App

    V->>E: Physical action (pickup, press, approach)
    E->>M: MQTT publish to lightman/controllers/{id}/events
    M->>S: MQTT message delivered to subscriber
    S->>D: WebSocket forward as MqttEvent
    D->>D: Template reacts (play audio, show content)
```

The complete path from visitor action to content playback:

1. **Visitor** picks up a monophone, presses a button, or walks near a sensor
2. **ESP32** detects the GPIO state change and publishes an MQTT message
3. **Mosquitto broker** (running on the LIGHTMAN server) routes the message
4. **LIGHTMAN server** receives the MQTT event and forwards it via WebSocket to the correct display device
5. **Display App** receives the event through its MQTT client and the template reacts

## MQTT Topics

### Event Topics (ESP32 -> Server)

ESP32 controllers publish events to:

```
lightman/controllers/{controllerId}/events
```

The Display App subscribes to a slightly different topic path:

```
lightman/devices/{controllerId}/events
```

::: info Topic Routing
The server bridges between the `controllers` and `devices` topic namespaces. ESP32s publish to `controllers/`, and the display app subscribes to `devices/`. This separation allows the server to filter, validate, and enrich events before they reach displays.
:::

### Command Topics (Server -> ESP32)

The server can send commands back to controllers:

```
lightman/controllers/{controllerId}/commands
```

This is used for LED feedback, status queries, and firmware updates on the ESP32 side.

## Event Types

The Display App defines five hardware event types in `lib/types.ts`:

```typescript
type MqttEventType =
  | 'monophone:pickup'
  | 'monophone:hangup'
  | 'button:press'
  | 'proximity:enter'
  | 'proximity:leave';

interface MqttEvent {
  type: MqttEventType;
  controllerId: string;
  timestamp: number;
  buttonId?: number;    // for button:press
  distance?: number;    // for proximity:enter (cm)
}
```

### Monophone Events

| Event | Trigger | ESP32 Detection |
|---|---|---|
| `monophone:pickup` | Visitor lifts handset | Reed switch opens (GPIO goes HIGH) |
| `monophone:hangup` | Visitor replaces handset | Reed switch closes (GPIO goes LOW) |

**Example MQTT payload from ESP32:**

```json
{
  "type": "monophone:pickup",
  "controllerId": "monophone-F01",
  "timestamp": 1707600000
}
```

**Example hangup:**

```json
{
  "type": "monophone:hangup",
  "controllerId": "monophone-F01",
  "timestamp": 1707600045
}
```

### Button Press Events

| Event | Trigger | ESP32 Detection |
|---|---|---|
| `button:press` | Visitor presses a physical button | GPIO interrupt with debounce |

**Example payload:**

```json
{
  "type": "button:press",
  "controllerId": "buttons-F07",
  "buttonId": 3,
  "timestamp": 1707600100
}
```

The `buttonId` maps to a specific button on the panel (typically 1-8). The Display App's `ButtonAudioTemplate` matches this ID against its configured `buttons` array.

### Proximity Events

| Event | Trigger | ESP32 Detection |
|---|---|---|
| `proximity:enter` | Visitor approaches sensor range | Ultrasonic/IR sensor reads distance below threshold |
| `proximity:leave` | Visitor moves away | Sensor reads distance above threshold or times out |

**Example enter:**

```json
{
  "type": "proximity:enter",
  "controllerId": "prox-D02",
  "distance": 45,
  "timestamp": 1707600200
}
```

**Example leave:**

```json
{
  "type": "proximity:leave",
  "controllerId": "prox-D02",
  "timestamp": 1707600230
}
```

The `distance` field is in centimeters. The `ProximityTemplate` compares this against its configured `activationDistance` threshold.

## Display App MQTT Client

### MqttManager (`lib/mqtt.ts`)

The Display App includes a full MQTT client via the `mqtt` npm package (bundled with Vite node polyfills for `buffer`, `events`, `stream`, `process`).

**Connection settings:**

| Setting | Value |
|---|---|
| URL | `ws://{server}:1884` (WebSocket transport) |
| Protocol version | MQTT v4 |
| Reconnect period | 5 seconds |
| Connect timeout | 10 seconds |
| Keepalive | 30 seconds |
| Clean session | `true` |

::: tip WebSocket Transport
The MQTT client uses **WebSocket transport** (port 1884) rather than raw TCP (port 1883) because browsers cannot open raw TCP sockets. Mosquitto is configured to listen on both ports.
:::

**Lifecycle:**

```mermaid
flowchart TD
    A[Template mounts with controllerId] --> B[useMqtt hook calls mqttManager.connect]
    B --> C[MqttManager creates mqtt.connect]
    C --> D[On connect: re-subscribe all active topics]
    D --> E[On message: parse JSON, dispatch to callbacks]
    E --> F[Template receives MqttEvent via useState]
    F --> G[Template reacts to event]
    G --> H{Template unmounts?}
    H -->|No| E
    H -->|Yes| I[useMqtt cleanup: unsubscribe + decrement refCount]
    I --> J{refCount == 0?}
    J -->|Yes| K[mqttManager.disconnect - close MQTT client]
    J -->|No| L[Keep MQTT client alive for other templates]
```

### Reference Counting

Multiple templates or hooks can share a single MQTT connection. The manager tracks a `refCount`:

- Each `connect()` call increments `refCount`
- Each `disconnect()` call decrements `refCount`
- The actual MQTT client is only created on the first `connect()` and only destroyed when `refCount` reaches 0

### Topic Subscription

When a template's `useMqtt` hook subscribes to a controller, the manager subscribes to the MQTT topic:

```typescript
// Inside mqttManager.subscribe()
var topic = 'lightman/devices/' + controllerId + '/events';
this.client.subscribe(topic);
```

On reconnect, all active topics are automatically re-subscribed.

## React Hooks

### `useMqtt(options)`

Base hook that manages MQTT connection and event dispatching:

```typescript
var mqtt = useMqtt({ controllerId: 'monophone-F01' });
// mqtt.isConnected: boolean
// mqtt.lastEvent: MqttEvent | null
```

### `useMonophone(options)`

Convenience hook for monophone handset detection:

```typescript
var monophone = useMonophone({
  controllerId: 'monophone-F01',
  debounceMs: 200,  // Prevent contact bounce (default: 200ms)
});
// monophone.isPickedUp: boolean
// monophone.isConnected: boolean
```

The hook internally debounces pickup/hangup events to handle mechanical contact bounce in the reed switch. A state change is only applied after `debounceMs` of stable signal.

### `useButtonPanel(options)`

Convenience hook for multi-button panels:

```typescript
var buttons = useButtonPanel({
  controllerId: 'buttons-F07',
});
// buttons.lastButtonId: number | null
// buttons.lastPressTime: number
// buttons.isConnected: boolean
```

Templates watch `lastButtonId` and `lastPressTime` to detect new presses. The `lastPressTime` field ensures that pressing the same button twice is detected as two events.

### `useProximity(options)`

Convenience hook for proximity sensors:

```typescript
var proximity = useProximity({
  controllerId: 'prox-D02',
  activationDistance: 100,    // cm threshold
  deactivationDelay: 3000,   // ms before marking as "left"
});
// proximity.isPresent: boolean
// proximity.distance: number | null
// proximity.isConnected: boolean
```

The hook implements a **deactivation delay** -- when a `proximity:leave` event arrives, the `isPresent` state remains `true` for the configured delay period. This prevents flickering when visitors briefly step out of range.

## Hardware Setup Reference

### Monophone Controller

```
                        +--- Audio Jack (to monophone speaker)
                        |
[Windows PC] --- USB ---+--- [ESP32 Board]
                                |
                                +--- GPIO pin --- [Reed Switch in handset cradle]
                                |
                                +--- WiFi --- [MQTT Broker on LAN]
```

The Windows PC runs the Display App in Chrome kiosk mode. Audio from the `<audio>` element routes through the PC's audio output to the monophone's speaker via a cable.

### Button Panel Controller

```
[ESP32 Board] --- GPIO pins --- [Arcade buttons x5-8]
      |
      +--- WiFi --- [MQTT Broker on LAN]

[Samsung Display] --- LAN --- [LIGHTMAN Server]
```

Button panels are typically paired with a Samsung Tizen display showing the `button-audio` template.

### Proximity Sensor Controller

```
[ESP32 Board] --- GPIO/I2C --- [Ultrasonic or IR sensor]
      |
      +--- WiFi --- [MQTT Broker on LAN]

[Display Device] --- LAN --- [LIGHTMAN Server]
```

## Controller Fleet

The museum installation uses approximately 31 ESP32 controllers:

| Type | Count | MQTT Topic Pattern |
|---|---|---|
| Monophone controllers | ~18 | `lightman/controllers/monophone-{zone}/events` |
| Button panels | ~8 | `lightman/controllers/buttons-{zone}/events` |
| Proximity sensors | ~5 | `lightman/controllers/prox-{zone}/events` |

All controllers are always-on (powered via USB, ~0.5W each). They connect to the WiFi network and maintain persistent MQTT connections with 30-second keepalive.

## Troubleshooting

### Event not reaching the display

1. **Check ESP32 MQTT connection** -- Controller should show connected status on its serial output
2. **Check Mosquitto broker** -- Verify the broker is running on the server: `systemctl status mosquitto`
3. **Check topic alignment** -- The ESP32 publishes to `lightman/controllers/{id}/events`, the display subscribes to `lightman/devices/{id}/events`. Verify the server is bridging correctly.
4. **Check controllerId match** -- The template config's `controllerId` must exactly match the ESP32's ID

### Delayed or duplicate events

::: warning Contact Bounce
Mechanical switches (reed switches in monophones, arcade buttons) can produce rapid on/off signals during state changes. The `useMonophone` hook debounces by 200ms. If events still appear duplicate, increase `debounceMs` in the template configuration or add debouncing on the ESP32 firmware side.
:::

### MQTT WebSocket connection fails

The MQTT client connects via WebSocket on port **1884**. Ensure Mosquitto is configured with a WebSocket listener:

```
# mosquitto.conf
listener 1883
protocol mqtt

listener 1884
protocol websockets
```
