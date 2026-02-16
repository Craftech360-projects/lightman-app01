---
title: MQTT Integration
description: Mosquitto broker setup and ESP32 hardware event integration for the LIGHTMAN CMS
---

# MQTT Integration

LIGHTMAN uses **MQTT** to receive real-time hardware events from ESP32 microcontrollers that power museum interactives -- monophone pickups, button presses, and proximity sensors. The broker is **Mosquitto 2.0+**.

MQTT is **optional**. If the `MQTT_URL` environment variable is not set, the MQTT client is skipped entirely at startup.

## Architecture

```
ESP32 Controllers ──MQTT──> Mosquitto Broker ──TCP──> LIGHTMAN Server
                                                         │
                                                         ├── Update device last_seen
                                                         ├── Forward event to Admin WS
                                                         └── (Future) Trigger content actions
```

## Mosquitto Broker Setup

### Install Mosquitto

```bash
# Ubuntu/Debian
sudo apt install mosquitto mosquitto-clients

# macOS
brew install mosquitto
```

### Configuration File

The project includes a config at `server/mosquitto.conf`:

```ini
# TCP listener for ESP32 hardware controllers
listener 1883

# WebSocket listener for browser-based MQTT clients (optional)
listener 1884
protocol websockets

# No authentication (closed LAN)
allow_anonymous true

# Message size limit (hardware events are small JSON payloads)
message_size_limit 1024

# Logging
log_type all
log_dest stdout

# Persistence (retain messages across broker restarts)
persistence true
persistence_location /var/lib/mosquitto/

# Connection limits
max_connections 100
```

### Start the Broker

```bash
# Using the project config
mosquitto -c server/mosquitto.conf

# Or install as a system service
sudo cp server/mosquitto.conf /etc/mosquitto/mosquitto.conf
sudo systemctl enable mosquitto
sudo systemctl start mosquitto
```

### Verify the Broker

```bash
# Subscribe to all LIGHTMAN topics
mosquitto_sub -t 'lightman/#' -v

# In another terminal, publish a test event
mosquitto_pub -t 'lightman/devices/test-esp32/events' \
  -m '{"type":"button:press","controllerId":"test-esp32","timestamp":1708000000,"buttonId":1}'
```

## Topic Structure

LIGHTMAN uses the following MQTT topic hierarchy:

| Topic Pattern | Direction | Description |
|--------------|-----------|-------------|
| `lightman/devices/{controllerId}/events` | ESP32 -> Server | Hardware events from controllers |
| `lightman/devices/{controllerId}/commands` | Server -> ESP32 | Commands to controllers (future) |

The `controllerId` is either the ESP32's MAC address or a device UUID from the database.

### Event Types

The server expects events in this JSON format on the `events` topic:

```typescript
interface HardwareEvent {
  type: 'monophone:pickup'
      | 'monophone:hangup'
      | 'button:press'
      | 'proximity:enter'
      | 'proximity:leave';
  controllerId: string;
  timestamp: number;       // Unix epoch milliseconds
  buttonId?: number;       // For button:press events
  distance?: number;       // For proximity events (cm)
}
```

**Examples:**

```json
// Monophone picked up
{
  "type": "monophone:pickup",
  "controllerId": "AA:BB:CC:DD:EE:FF",
  "timestamp": 1708000000000
}

// Button pressed
{
  "type": "button:press",
  "controllerId": "esp32-gallery-03",
  "timestamp": 1708000000000,
  "buttonId": 2
}

// Visitor entered proximity zone
{
  "type": "proximity:enter",
  "controllerId": "prox-sensor-01",
  "timestamp": 1708000000000,
  "distance": 45
}
```

## Server-Side Handling

The MQTT client is implemented in `server/src/services/mqttClient.ts`. On startup, it:

1. Connects to the broker using the `MQTT_URL` environment variable
2. Subscribes to `lightman/devices/+/events` (the `+` wildcard matches any controller ID)
3. Parses incoming JSON messages
4. Updates the controller's `last_seen` and `status` in the `devices` table (if tracked)
5. Forwards the event to the admin WebSocket as a `hardware:event` message (filtered by site)

### Connection Options

```typescript
mqtt.connect(env.MQTT_URL, {
  clientId: `lightman-server-${Date.now()}`,
  clean: true,
  connectTimeout: 5000,
  reconnectPeriod: 5000,  // Auto-reconnect every 5 seconds
});
```

The client automatically reconnects if the broker goes offline or restarts.

### Publishing Commands

The server can publish commands to ESP32 controllers:

```typescript
import { publishCommand } from './services/mqttClient.js';

publishCommand('esp32-gallery-03', {
  action: 'set_led',
  color: '#FF0000',
  brightness: 100,
});
// Publishes to: lightman/devices/esp32-gallery-03/commands
```

## CMS Server Configuration

Set the `MQTT_URL` in `server/.env`:

```ini
# Standard TCP connection
MQTT_URL=mqtt://localhost:1883

# With authentication (if you enable it in Mosquitto)
MQTT_URL=mqtt://user:password@localhost:1883
```

If `MQTT_URL` is not set or left empty, the server logs `MQTT: skipped (no MQTT_URL)` and continues without MQTT.

## Authentication for Larger Deployments

The default config uses `allow_anonymous true` since LIGHTMAN runs on a closed LAN. For larger deployments with multiple subsystems, configure password authentication:

### Create Password File

```bash
# Create a new password file
mosquitto_passwd -c /etc/mosquitto/passwd lightman-server

# Add more users
mosquitto_passwd /etc/mosquitto/passwd esp32-controller-01
```

### Update Mosquitto Config

```ini
allow_anonymous false
password_file /etc/mosquitto/passwd
```

### Update Server `.env`

```ini
MQTT_URL=mqtt://lightman-server:your-password@localhost:1883
```

## ESP32 Integration Notes

::: tip
ESP32 controllers should use the **PubSubClient** or **AsyncMqttClient** Arduino library. Connect to the Mosquitto broker's TCP port (1883) and publish JSON events to `lightman/devices/{mac-address}/events`.
:::

Key considerations for ESP32 firmware:

- Use the device's MAC address (lowercase, colon-separated) as the `controllerId`
- Send events as compact JSON (no whitespace) to stay within the 1024-byte message limit
- Include a `timestamp` from the ESP32's RTC or NTP-synced clock
- Set MQTT QoS to 1 for at-least-once delivery of important events like button presses
- Use QoS 0 for high-frequency proximity events to avoid congestion
