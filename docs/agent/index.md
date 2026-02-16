---
title: Agent Architecture
description: LIGHTMAN Agent architecture overview — WebSocket client, health monitoring, command execution, and provisioning.
---

# Agent Architecture

The LIGHTMAN Agent is a Node.js process that runs on each display device. It maintains a persistent WebSocket connection to the CMS server, reports hardware health metrics, executes remote commands, and manages the kiosk browser process.

**Stack:** Node.js 20+, TypeScript, `ws`, `systeminformation`, Zod

## Core Services

The agent boots through a sequential initialization in `agent/src/index.ts`:

| # | Service | Responsibility |
|---|---------|----------------|
| 1 | **Config** | Load `agent.config.json`, apply env overrides, validate with Zod |
| 2 | **Provisioning** | Obtain device identity (deviceId + apiKey) via slug-based pairing |
| 3 | **WsClient** | Persistent WebSocket to `ws://<server>/ws/agent` with auto-reconnect |
| 4 | **HealthMonitor** | Collect CPU, memory, disk, temperature every 60s and send to server |
| 5 | **LogForwarder** | Batch agent logs (30s interval, max 100) and forward over WebSocket |
| 6 | **CommandExecutor** | Registry of 40+ command handlers, dispatched by server messages |
| 7 | **KioskManager** | Launch/kill Chromium in kiosk mode, crash loop detection |
| 8 | **Watchdog** | Self-healing: auto-restart kiosk, memory pressure, disk cleanup |
| 9 | **Updater** | OTA updates with download, SHA256 verify, atomic swap, rollback |

## Communication Flow

```mermaid
sequenceDiagram
    participant Agent
    participant WsClient
    participant Server
    participant AdminUI

    Agent->>WsClient: connect()
    WsClient->>Server: WS /ws/agent?apiKey=***
    Server-->>WsClient: { type: "connected" }
    Agent->>WsClient: send({ type: "agent:register", payload: { agentVersion } })
    WsClient->>Server: agent:register

    loop Every 60s
        Agent->>WsClient: send({ type: "agent:health", payload: HealthReport })
        WsClient->>Server: agent:health
        Server->>AdminUI: Push health to admin WS
    end

    loop Every 30s
        Agent->>WsClient: send({ type: "agent:logs", payload: { entries } })
        WsClient->>Server: agent:logs
    end

    AdminUI->>Server: POST /api/devices/:id/agent-command
    Server->>WsClient: { type: "command", payload: CommandRequest }
    WsClient->>Agent: onMessage(command)
    Agent->>WsClient: send({ type: "agent:command_ack" })
    Agent->>WsClient: send({ type: "agent:command_result", payload: CommandResult })
    WsClient->>Server: agent:command_result
    Server->>AdminUI: Result via WS or HTTP response
```

## WebSocket Client

`WsClient` (`agent/src/services/websocket.ts`) manages the persistent connection to the server.

**Key behaviors:**

- **Auto-reconnect** with exponential backoff (1s base, 60s max) plus random jitter (0.5x--1.5x)
- **Message queue** holds up to 100 messages while disconnected; stale messages older than 5 minutes are discarded on reconnect
- **Ping/pong** handled automatically by the `ws` library
- Connects to `ws://<serverUrl>/ws/agent?apiKey=<encoded-key>`

```typescript
// Reconnect delay calculation
const exponential = baseDelay * Math.pow(2, reconnectAttempts);
const capped = Math.min(exponential, maxReconnectDelay);  // 60s max
const jitter = capped * (0.5 + Math.random());
```

## Provisioning

`provision()` (`agent/src/services/provisioning.ts`) obtains a device identity through these steps:

1. **Check cache** -- read `.lightman-identity.json` from disk. If valid, use it.
2. **Request provisioning** -- `GET /api/devices/provision/<slug>`.
   - If the server auto-provisions (IP match), the response contains `{ deviceId, apiKey }` immediately.
   - If pairing is required, the response contains `{ requiresPairing: true, code: "XXXX" }`.
3. **Pairing poll** -- poll `GET /api/devices/provision/<slug>/status?code=XXXX` every 5 seconds for up to 10 minutes, waiting for admin approval.
4. **Persist identity** -- write the identity to disk for subsequent boots.

## Command Execution

`CommandExecutor` (`agent/src/services/commands.ts`) implements a registry pattern:

1. **Register** -- each command module calls `register(name, handler)` at startup.
2. **Dispatch** -- incoming `{ type: "command" }` messages are routed to the matching handler.
3. **Lifecycle** -- for each command: validate, send `agent:command_ack`, execute with timeout (default 30s), send `agent:command_result`.
4. **Timeout** -- commands that exceed their timeout are rejected with a `Command timed out` error.

Built-in commands registered in `index.ts`:

| Command | Description |
|---------|-------------|
| `ping` | Returns `{ pong: true, timestamp }` |
| `status` | Returns connection state + full health report |
| `restart-agent` | Exits process (systemd restarts it) |

See [Commands Reference](./commands) for the full list of 40+ commands.

## Message Types

| Direction | Type | Description |
|-----------|------|-------------|
| Agent to Server | `agent:register` | Sent once after WS connect, includes `agentVersion` |
| Agent to Server | `agent:health` | Health report every 60s |
| Agent to Server | `agent:logs` | Batched log entries every 30s |
| Agent to Server | `agent:command_ack` | Acknowledgment of received command |
| Agent to Server | `agent:command_result` | Command execution result |
| Agent to Server | `agent:update_status` | OTA update progress |
| Server to Agent | `connected` | Server acknowledges WS connection |
| Server to Agent | `command` | Remote command request |
| Server to Agent | `agent:config` | Runtime configuration change (e.g., log level) |

## Graceful Shutdown

On `SIGTERM` or `SIGINT`, the agent shuts down in order:

1. If the OTA updater is busy, wait up to 60 seconds for it to finish.
2. Stop LogForwarder (final flush).
3. Stop Watchdog.
4. Stop HealthMonitor.
5. Destroy KioskManager (SIGKILL browser process).
6. Close WsClient (send WS close frame with code 1000).
7. Exit process.

## Raspberry Pi Detection

When running on a Raspberry Pi (detected via `/proc/device-tree/model`), the agent automatically:

- Registers RPi-specific commands (`rpi:gpu-temp`, `rpi:throttle-status`, etc.)
- Adds `gpuTemp`, `throttled`, and `sdCardReadOnly` fields to health reports
